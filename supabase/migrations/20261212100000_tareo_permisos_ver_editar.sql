-- Pedido de la clienta (12/12/2026): en Roles y Permisos, el tareo separado en VER y EDITAR por cada tipo
-- (Obra, Consultoría, Corporativo). Si a una persona solo se le marca Ver, lo ve sin poder cambiar nada; si se le
-- marcan los dos, edita. "Enviar a Cuentas por Pagar" queda aparte (el permiso aprobar_tareo de siempre).
--
--   ver_tareo_obra / ver_tareo_consultoria / ver_tareo_corporativo       → ve esa pestaña del tareo
--   editar_tareo_obra / editar_tareo_consultoria / editar_tareo_corporativo → corrige días, feriados, horas extra,
--                                                                          cargo del día, bonos y aprueba filas
--   aprobar_tareo                                                         → envía a Cuentas por Pagar (sin cambios)
--
-- Cambio de criterio: editar/aprobar ya NO depende de ser jefe inmediato del trabajador (ticket #170: "está mal
-- ello"); lo decide la casilla Editar. Para que nadie pierda lo que hoy hace, al correr esta migración:
--   · roles con aprobar_tareo        → Ver y Editar en los tres tipos (hoy ya corrigen todo el tareo)
--   · roles con ver_rrhh_asistencia  → Ver en los tres tipos
--   · roles de quien es jefe inmediato de alguien → Ver y Editar del tipo de sus trabajadores (hoy aprueban su tareo)
-- Después la administradora ajusta las casillas a su gusto. Idempotente.

-- 1) Permisos nuevos ------------------------------------------------------------------------------------------------
INSERT INTO public.permisos (nombre, descripcion)
SELECT v.nombre, v.descripcion
FROM (VALUES
    ('ver_tareo_obra', 'Tareo de Obra: ver'),
    ('editar_tareo_obra', 'Tareo de Obra: editar (corregir días, horas extra, cargo del día, bonos y aprobar)'),
    ('ver_tareo_consultoria', 'Tareo de Consultoría: ver'),
    ('editar_tareo_consultoria', 'Tareo de Consultoría: editar (corregir días, horas extra, bonos y aprobar)'),
    ('ver_tareo_corporativo', 'Tareo de Corporativo: ver'),
    ('editar_tareo_corporativo', 'Tareo de Corporativo: editar (corregir días, horas extra, bonos y aprobar)')
) AS v(nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM public.permisos p WHERE p.nombre = v.nombre);

UPDATE public.permisos SET descripcion = 'Tareo: enviar a Cuentas por Pagar' WHERE nombre = 'aprobar_tareo';

-- 2) Otorgamiento inicial (nadie pierde lo que hoy puede hacer) ----------------------------------------------------
INSERT INTO public.roles_permisos (rol_id, permiso_id)
SELECT DISTINCT rp.rol_id, nuevo.id
FROM public.roles_permisos rp
JOIN public.permisos viejo ON viejo.id = rp.permiso_id AND viejo.nombre = 'aprobar_tareo'
JOIN public.permisos nuevo ON nuevo.nombre IN ('ver_tareo_obra', 'editar_tareo_obra', 'ver_tareo_consultoria',
                                               'editar_tareo_consultoria', 'ver_tareo_corporativo', 'editar_tareo_corporativo')
WHERE NOT EXISTS (SELECT 1 FROM public.roles_permisos x WHERE x.rol_id = rp.rol_id AND x.permiso_id = nuevo.id);

INSERT INTO public.roles_permisos (rol_id, permiso_id)
SELECT DISTINCT rp.rol_id, nuevo.id
FROM public.roles_permisos rp
JOIN public.permisos viejo ON viejo.id = rp.permiso_id AND viejo.nombre = 'ver_rrhh_asistencia'
JOIN public.permisos nuevo ON nuevo.nombre IN ('ver_tareo_obra', 'ver_tareo_consultoria', 'ver_tareo_corporativo')
WHERE NOT EXISTS (SELECT 1 FROM public.roles_permisos x WHERE x.rol_id = rp.rol_id AND x.permiso_id = nuevo.id);

-- 3) Tipo de tareo de un centro de costo (mismo criterio que la app: esCentroObra / esCentroCorporativo) ------------
CREATE OR REPLACE FUNCTION public.fn_tareo_ambito(p_id_centro_costo bigint) RETURNS text
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
    SELECT CASE
        WHEN fn_centro_es_obra(p_id_centro_costo) THEN 'obra'
        WHEN EXISTS (SELECT 1 FROM centro_costo WHERE id_centro_costo = p_id_centro_costo AND tipo = 'bolsa general') THEN 'corporativo'
        ELSE 'consultoria'
    END;
$$;

-- Jefes inmediatos: Ver y Editar del tipo de sus trabajadores (hoy aprueban su tareo).
INSERT INTO public.roles_permisos (rol_id, permiso_id)
SELECT DISTINCT e.rol_id, nuevo.id
FROM public.personal p
JOIN public.empleados e ON e.id = p.id_jefe_inmediato AND e.rol_id IS NOT NULL
JOIN public.permisos nuevo ON nuevo.nombre IN ('ver_tareo_' || fn_tareo_ambito(p.id_centro_costo), 'editar_tareo_' || fn_tareo_ambito(p.id_centro_costo))
WHERE p.estado = 'activo'
  AND NOT EXISTS (SELECT 1 FROM public.roles_permisos x WHERE x.rol_id = e.rol_id AND x.permiso_id = nuevo.id);

-- ¿Quien llama puede editar el tareo de ese centro? NULL = cualquier tipo (feriados de todas las obras).
CREATE OR REPLACE FUNCTION public.fn_tareo_puede_editar(p_id_centro_costo bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    SELECT is_admin() OR CASE
        WHEN p_id_centro_costo IS NULL THEN
            tiene_permiso('editar_tareo_obra') OR tiene_permiso('editar_tareo_consultoria') OR tiene_permiso('editar_tareo_corporativo')
        ELSE tiene_permiso('editar_tareo_' || fn_tareo_ambito(p_id_centro_costo))
    END;
$$;
REVOKE ALL ON FUNCTION public.fn_tareo_puede_editar(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_tareo_puede_editar(bigint) TO authenticated;

-- 4) Corregir días y feriados: con Editar (antes: aprobar_tareo) ---------------------------------------------------
DROP POLICY IF EXISTS tareo_ajuste_escribir ON public.tareo_ajuste;
CREATE POLICY tareo_ajuste_escribir ON public.tareo_ajuste FOR ALL TO authenticated
    USING (fn_tareo_puede_editar(id_centro_costo)) WITH CHECK (fn_tareo_puede_editar(id_centro_costo));
DROP POLICY IF EXISTS tareo_feriado_escribir ON public.tareo_feriado;
CREATE POLICY tareo_feriado_escribir ON public.tareo_feriado FOR ALL TO authenticated
    USING (fn_tareo_puede_editar(id_centro_costo)) WITH CHECK (fn_tareo_puede_editar(id_centro_costo));

-- 5) Bonos y Fecha CxP: con Editar o con Enviar --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_tareo_guardar_trabajador(
    p_id_centro_costo bigint, p_semana_inicio date, p_id_personal bigint, p_bonos numeric, p_fecha_cxp date, p_periodo text DEFAULT 'semanal'
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_tareo bigint;
BEGIN
    IF NOT (fn_tareo_puede_editar(p_id_centro_costo) OR tiene_permiso('aprobar_tareo')) THEN
        RAISE EXCEPTION 'No tienes permiso para editar este tareo.' USING ERRCODE = '42501';
    END IF;
    v_tareo := fn_tareo_asegurar(p_id_centro_costo, p_semana_inicio, p_periodo);
    INSERT INTO tareo_trabajador (id_tareo, id_personal, bonos, fecha_cxp)
    VALUES (v_tareo, p_id_personal, GREATEST(COALESCE(p_bonos, 0), 0), p_fecha_cxp)
    ON CONFLICT (id_tareo, id_personal) DO UPDATE SET bonos = EXCLUDED.bonos, fecha_cxp = EXCLUDED.fecha_cxp;
END $$;

-- 6) Horas extra: con Editar (antes: jefe inmediato o administrador) -----------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_tareo_horas_extra(p_id_personal bigint, p_id_centro_costo bigint, p_fecha date, p_minutos integer, p_observacion text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_quien text;
BEGIN
    IF NOT fn_tareo_puede_editar(p_id_centro_costo) THEN
        RAISE EXCEPTION 'No tienes permiso para editar este tareo (horas extra).' USING ERRCODE = '42501', HINT = 'SIN_EDITAR';
    END IF;
    SELECT nombre INTO v_quien FROM empleados WHERE auth_user_id = auth.uid() LIMIT 1;
    IF COALESCE(p_minutos, 0) <= 0 THEN
        DELETE FROM tareo_extra WHERE id_personal = p_id_personal AND id_centro_costo = p_id_centro_costo AND fecha = p_fecha;
        RETURN;
    END IF;
    INSERT INTO tareo_extra (id_personal, id_centro_costo, fecha, minutos, observacion, registrado_por, updated_at)
    VALUES (p_id_personal, p_id_centro_costo, p_fecha, LEAST(p_minutos, 1440), left(NULLIF(btrim(p_observacion), ''), 200), left(COALESCE(v_quien, 'Administrador'), 200), now())
    ON CONFLICT (id_personal, id_centro_costo, fecha) DO UPDATE
        SET minutos = EXCLUDED.minutos, observacion = EXCLUDED.observacion, registrado_por = EXCLUDED.registrado_por, updated_at = now();
END $$;

-- 7) Aprobar filas: con Editar (antes: jefe inmediato o administrador) ---------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_tareo_aprobar(p_id_centro_costo bigint, p_inicio date, p_items jsonb, p_periodo text DEFAULT 'semanal')
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
    v_tareo bigint;
    v_item jsonb;
    v_p personal;
    v_total numeric;
    v_quien text;
    v_n integer := 0;
    v_planillas bigint[] := '{}';
    v_pl bigint;
BEGIN
    IF NOT fn_tareo_puede_editar(p_id_centro_costo) THEN
        RAISE EXCEPTION 'No tienes permiso para editar ni aprobar este tareo.' USING ERRCODE = '42501', HINT = 'SIN_EDITAR';
    END IF;
    SELECT nombre INTO v_quien FROM empleados WHERE auth_user_id = auth.uid() LIMIT 1;
    v_tareo := fn_tareo_asegurar(p_id_centro_costo, p_inicio, p_periodo);
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) LOOP
        SELECT * INTO v_p FROM personal WHERE id_personal = (v_item->>'id_personal')::bigint;
        IF NOT FOUND THEN RAISE EXCEPTION 'Trabajador % no encontrado.', v_item->>'id_personal'; END IF;
        v_total := round(COALESCE((v_item->>'total')::numeric, 0), 2);
        INSERT INTO tareo_trabajador (id_tareo, id_personal, minutos, tarifa_hora, total, aprobado_monto, aprobado_por, aprobado_en)
        VALUES (v_tareo, v_p.id_personal, COALESCE((v_item->>'minutos')::int, 0), COALESCE((v_item->>'tarifa_hora')::numeric, 0),
                v_total, v_total, left(COALESCE(v_quien, 'Administrador'), 200), now())
        ON CONFLICT (id_tareo, id_personal) DO UPDATE
            SET minutos = EXCLUDED.minutos, tarifa_hora = EXCLUDED.tarifa_hora, total = EXCLUDED.total,
                aprobado_monto = EXCLUDED.aprobado_monto, aprobado_por = EXCLUDED.aprobado_por, aprobado_en = EXCLUDED.aprobado_en;
        v_n := v_n + 1;
        v_pl := fn_planilla_buscar(p_id_centro_costo, fn_planilla_grupo(v_p.periodicidad_pago), p_inicio, fn_planilla_dueno(p_id_centro_costo, v_p.id_personal));
        IF v_pl IS NOT NULL THEN v_planillas := array_append(v_planillas, v_pl); END IF;
    END LOOP;
    PERFORM fn_planilla_recalcular(x) FROM (SELECT DISTINCT unnest(v_planillas) AS x) s;
    RETURN v_n;
END $$;

-- 8) Cargo del día: con Editar ---------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_tareo_cargo_dia(p_id_personal bigint, p_id_centro_costo bigint, p_fecha date, p_cargo text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_quien text;
BEGIN
    IF NOT fn_tareo_puede_editar(p_id_centro_costo) THEN
        RAISE EXCEPTION 'No tienes permiso para editar este tareo (cargo del día).' USING ERRCODE = '42501', HINT = 'SIN_EDITAR';
    END IF;
    IF NULLIF(btrim(p_cargo), '') IS NULL THEN
        DELETE FROM tareo_cargo_dia WHERE id_personal = p_id_personal AND id_centro_costo = p_id_centro_costo AND fecha = p_fecha;
        RETURN;
    END IF;
    SELECT nombre INTO v_quien FROM empleados WHERE auth_user_id = auth.uid() LIMIT 1;
    INSERT INTO tareo_cargo_dia (id_personal, id_centro_costo, fecha, cargo, registrado_por, updated_at)
    VALUES (p_id_personal, p_id_centro_costo, p_fecha, left(btrim(p_cargo), 120), left(COALESCE(v_quien, 'Administrador'), 200), now())
    ON CONFLICT (id_personal, id_centro_costo, fecha) DO UPDATE
        SET cargo = EXCLUDED.cargo, registrado_por = EXCLUDED.registrado_por, updated_at = now();
END $$;

NOTIFY pgrst, 'reload schema';
