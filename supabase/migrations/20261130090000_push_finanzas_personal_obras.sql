-- Ticket #113 (respuesta de la clienta, 28/11/2026): más avisos al celular, agrupados como en su imagen.
--   Finanzas : cada ingreso o egreso registrado → administrador, socio y quien tenga acceso a Transacciones
--              (ver_finanzas_transacciones). No le llega a quien lo registró.
--   Personal : trabajador nuevo y vencimientos (SCTR, examen médico, seguros y contrato) → quien tenga acceso a Personal
--              (ver_rrhh_personal). Los vencimientos se revisan cada mañana (8:00 Lima, pg_cron): avisa 30, 7, 1 días antes
--              y el día (SCTR: 7, 1 y el día).
--   Obras    : requerimiento de personal, valorización registrada y documento subido a una obra → quien tenga acceso a
--              Obras (ver_proyectos_obra). No le llega a quien lo registró.
-- La Edge Function notificar-push no cambia (arma el envío con fn_push_destinatarios). No modifica datos. Idempotente.

-- Usuarios activos que reciben avisos de un área: los del permiso (y administrador y socio si p_con_directivos).
CREATE OR REPLACE FUNCTION public.fn_push_usuarios_area(p_permiso text, p_con_directivos boolean DEFAULT false, p_excluir text DEFAULT NULL)
RETURNS TABLE (auth_user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    SELECT DISTINCT e.auth_user_id
    FROM empleados e
    JOIN roles r ON r.id = e.rol_id
    WHERE e.estado = 'activo' AND e.auth_user_id IS NOT NULL
      AND (p_excluir IS NULL OR lower(btrim(e.nombre)) <> lower(btrim(p_excluir)))
      AND ((p_con_directivos AND r.nombre IN ('administrador', 'socio'))
           OR EXISTS (SELECT 1 FROM roles_permisos rp JOIN permisos p ON p.id = rp.permiso_id
                      WHERE rp.rol_id = e.rol_id AND p.nombre = p_permiso));
$$;
REVOKE ALL ON FUNCTION public.fn_push_usuarios_area(text, boolean, text) FROM PUBLIC, anon, authenticated;

-- Nombre legible de un centro de costo (si es de un proyecto, el nombre del proyecto).
CREATE OR REPLACE FUNCTION public.fn_push_nombre_centro(p_id bigint)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    SELECT COALESCE(p.nombre_proyecto, cc.nombre, '')::text
    FROM centro_costo cc LEFT JOIN proyecto p ON p.id_proyecto = cc.id_proyecto
    WHERE cc.id_centro_costo = p_id;
$$;
REVOKE ALL ON FUNCTION public.fn_push_nombre_centro(bigint) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_push_destinatarios(p_tabla text, p_id bigint, p_evento text)
RETURNS TABLE (auth_user_id uuid, titulo text, cuerpo text, categoria text, categoria_nombre text, url text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
    s solicitud_aprobacion;
    t ticket;
    v_cat text;
    v_nombre text;
    v_accion text;
    v_titulo text;
    v_cuerpo text;
    v_url text;
    v_excluir text;
    r record;
BEGIN
    IF p_tabla = 'solicitud' THEN
        SELECT * INTO s FROM solicitud_aprobacion WHERE id_solicitud = p_id;
        IF NOT FOUND THEN RETURN; END IF;
        v_cat := CASE
            WHEN s.tipo_entidad = 'transaccion' THEN 'finanzas'
            WHEN s.tipo_entidad = 'cliente' THEN 'comercial'
            WHEN s.tipo_entidad = 'exportacion' AND s.descripcion_entidad ILIKE '%cliente%' THEN 'comercial'
            ELSE 'ventas' END;
        v_nombre := CASE v_cat WHEN 'finanzas' THEN 'Finanzas' WHEN 'comercial' THEN 'Comercial' ELSE 'Ventas' END;
        v_accion := CASE s.tipo_accion WHEN 'editar' THEN 'Editar' WHEN 'eliminar' THEN 'Eliminar' WHEN 'cerrar_venta' THEN 'Cerrar venta'
            WHEN 'exportar' THEN 'Exportar' WHEN 'quitar_aprobacion' THEN 'Quitar aprobación' ELSE s.tipo_accion END;
        IF p_evento = 'nueva' AND s.estado = 'pendiente' THEN
            RETURN QUERY
            SELECT DISTINCT e.auth_user_id,
                   format('%s · por aprobar', v_accion),
                   format('%s%s', COALESCE(s.descripcion_entidad, ''), CASE WHEN s.solicitado_por IS NOT NULL THEN E'\nSolicitado por: ' || s.solicitado_por ELSE '' END),
                   v_cat, v_nombre, '/dashboard'::text
            FROM empleados e
            JOIN roles r2 ON r2.id = e.rol_id
            WHERE e.estado = 'activo' AND e.auth_user_id IS NOT NULL
              AND e.auth_user_id IS DISTINCT FROM s.solicitado_por_id
              AND (r2.nombre = 'administrador' OR EXISTS (
                    SELECT 1 FROM roles_permisos rp JOIN permisos p ON p.id = rp.permiso_id
                    WHERE rp.rol_id = e.rol_id AND p.nombre = 'aprobar_solicitudes_' || CASE WHEN v_cat = 'finanzas' THEN 'finanzas' WHEN v_cat = 'comercial' THEN 'comercial' ELSE 'ventas' END));
        ELSIF p_evento = 'resuelta' AND s.estado <> 'pendiente' AND s.solicitado_por_id IS NOT NULL THEN
            RETURN QUERY SELECT s.solicitado_por_id,
                   format('Solicitud %s', CASE WHEN s.estado = 'aprobado' THEN 'aprobada' ELSE 'rechazada' END),
                   format('%s · %s%s', v_accion, COALESCE(s.descripcion_entidad, ''), CASE WHEN s.resuelto_por IS NOT NULL THEN E'\nPor: ' || s.resuelto_por ELSE '' END),
                   v_cat, v_nombre, '/dashboard'::text;
        END IF;
        RETURN;
    END IF;

    IF p_tabla = 'ticket' THEN
        SELECT * INTO t FROM ticket WHERE id_ticket = p_id;
        IF NOT FOUND THEN RETURN; END IF;
        IF p_evento = 'nueva' THEN
            RETURN QUERY
            SELECT DISTINCT e.auth_user_id, format('Ticket nuevo #%s', t.id_ticket), format('%s%s', t.titulo, CASE WHEN t.creado_por IS NOT NULL THEN E'\nReportado por: ' || t.creado_por ELSE '' END),
                   'soporte'::text, 'Soporte'::text, '/soporte/developer'::text
            FROM empleados e JOIN roles r2 ON r2.id = e.rol_id
            WHERE e.estado = 'activo' AND e.auth_user_id IS NOT NULL AND r2.nombre = 'developer' AND e.auth_user_id IS DISTINCT FROM t.creado_por_id;
        ELSIF p_evento = 'estado' AND t.creado_por_id IS NOT NULL THEN
            RETURN QUERY SELECT t.creado_por_id, format('Ticket #%s: %s', t.id_ticket, t.estado), t.titulo::text, 'soporte'::text, 'Soporte'::text, '/soporte/tickets'::text;
        END IF;
        RETURN;
    END IF;

    -- ── Finanzas: ingreso o egreso registrado ──
    IF p_tabla = 'transaccion' THEN
        SELECT tr.tipo, tr.monto_total, tr.tipo_moneda, tr.categoria, tr.usuario_registro, tr.id_centro_costo_origen, tr.id_centro_costo_destino
        INTO r FROM transaccion tr WHERE tr.id_transaccion = p_id;
        IF NOT FOUND OR r.tipo NOT IN ('ingreso', 'egreso') THEN RETURN; END IF;
        v_titulo := format('%s registrado · %s %s', CASE WHEN r.tipo = 'ingreso' THEN 'Ingreso' ELSE 'Egreso' END,
                           CASE WHEN upper(COALESCE(r.tipo_moneda, '')) IN ('USD', 'DOLARES', 'DÓLARES') THEN 'US$' ELSE 'S/' END,
                           to_char(COALESCE(r.monto_total, 0), 'FM999,999,999,990.00'));
        v_cuerpo := concat_ws(' · ', NULLIF(fn_push_nombre_centro(CASE WHEN r.tipo = 'ingreso' THEN r.id_centro_costo_destino ELSE r.id_centro_costo_origen END), ''), NULLIF(r.categoria, ''))
                    || CASE WHEN r.usuario_registro IS NOT NULL THEN E'\nRegistrado por: ' || r.usuario_registro ELSE '' END;
        RETURN QUERY SELECT u.auth_user_id, v_titulo, v_cuerpo, 'finanzas'::text, 'Finanzas'::text, '/finanzas/tranzacciones'::text
                     FROM fn_push_usuarios_area('ver_finanzas_transacciones', true, r.usuario_registro) u;
        RETURN;
    END IF;

    -- ── Personal: trabajador nuevo ──
    IF p_tabla = 'personal' THEN
        SELECT concat_ws(' ', pe.nombres, pe.apellidos) AS n, pe.nombre, pe.cargo, pe.id_centro_costo INTO r FROM personal pe WHERE pe.id_personal = p_id;
        IF NOT FOUND THEN RETURN; END IF;
        v_cuerpo := concat_ws(' · ', COALESCE(NULLIF(btrim(r.n), ''), r.nombre, 'Trabajador'), NULLIF(r.cargo, ''), NULLIF(fn_push_nombre_centro(r.id_centro_costo), ''));
        RETURN QUERY SELECT u.auth_user_id, 'Trabajador nuevo registrado'::text, v_cuerpo, 'personal'::text, 'Personal'::text, '/rrhh/personal'::text
                     FROM fn_push_usuarios_area('ver_rrhh_personal') u;
        RETURN;
    END IF;

    -- ── Personal: vencimiento (p_evento = 'Etiqueta|AAAA-MM-DD') ──
    IF p_tabla = 'vencimiento' THEN
        SELECT concat_ws(' ', pe.nombres, pe.apellidos) AS n, pe.nombre INTO r FROM personal pe WHERE pe.id_personal = p_id AND pe.estado <> 'baja';
        IF NOT FOUND THEN RETURN; END IF;
        DECLARE
            v_etq text := split_part(p_evento, '|', 1);
            v_fecha date := NULLIF(split_part(p_evento, '|', 2), '')::date;
            v_dias int := v_fecha - (now() AT TIME ZONE 'America/Lima')::date;
        BEGIN
            v_titulo := format('%s %s', v_etq, CASE WHEN v_dias < 0 THEN 'vencido' WHEN v_dias = 0 THEN 'vence hoy' WHEN v_dias = 1 THEN 'vence mañana' ELSE format('vence en %s días', v_dias) END);
            v_cuerpo := format('%s · %s', COALESCE(NULLIF(btrim(r.n), ''), r.nombre, 'Trabajador'), to_char(v_fecha, 'DD/MM/YYYY'));
        END;
        RETURN QUERY SELECT u.auth_user_id, v_titulo, v_cuerpo, 'personal'::text, 'Personal'::text, '/rrhh/personal'::text
                     FROM fn_push_usuarios_area('ver_rrhh_personal') u;
        RETURN;
    END IF;

    -- ── Obras: requerimiento de personal ──
    IF p_tabla = 'requerimiento' THEN
        SELECT q.cantidad, q.cargo, q.semana_inicio, q.usuario, q.id_centro_costo INTO r FROM tareo_requerimiento q WHERE q.id_requerimiento = p_id;
        IF NOT FOUND THEN RETURN; END IF;
        v_titulo := 'Requerimiento de personal';
        v_cuerpo := format('%s %s · %s', r.cantidad, r.cargo, fn_push_nombre_centro(r.id_centro_costo))
                    || CASE WHEN r.semana_inicio IS NOT NULL THEN E'\nSemana del ' || to_char(r.semana_inicio, 'DD/MM/YYYY') ELSE '' END;
        v_excluir := r.usuario;
        RETURN QUERY SELECT u.auth_user_id, v_titulo, v_cuerpo, 'obras'::text, 'Obras'::text, '/rrhh/asistencia'::text
                     FROM fn_push_usuarios_area('ver_proyectos_obra', false, v_excluir) u;
        RETURN;
    END IF;

    -- ── Obras: valorización registrada ──
    IF p_tabla = 'valorizacion' THEN
        SELECT v.semana_numero, v.monto_total, v.porcentaje_acumulado, v.usuario_registro, p.nombre_proyecto INTO r
        FROM valorizacion_semanal v JOIN proyecto p ON p.id_proyecto = v.id_proyecto WHERE v.id_valorizacion = p_id;
        IF NOT FOUND THEN RETURN; END IF;
        v_titulo := format('Valorización registrada · S/ %s', to_char(COALESCE(r.monto_total, 0), 'FM999,999,999,990.00'));
        v_cuerpo := format('%s · Semana %s%s', r.nombre_proyecto, r.semana_numero, CASE WHEN r.porcentaje_acumulado IS NOT NULL THEN format(' · %s%% acumulado', round(r.porcentaje_acumulado, 1)) ELSE '' END);
        RETURN QUERY SELECT u.auth_user_id, v_titulo, v_cuerpo, 'obras'::text, 'Obras'::text, '/proyectos/obra'::text
                     FROM fn_push_usuarios_area('ver_proyectos_obra', false, r.usuario_registro) u;
        RETURN;
    END IF;

    -- ── Obras: documento subido a una obra ──
    IF p_tabla = 'documento' THEN
        SELECT d.nombre, d.tipo_documento, d.creado_por, d.id_proyecto, p.nombre_proyecto, p.tipo_venta INTO r
        FROM documento_proyecto d JOIN proyecto p ON p.id_proyecto = d.id_proyecto WHERE d.id_documento = p_id;
        IF NOT FOUND OR r.tipo_venta IS DISTINCT FROM 'obra' THEN RETURN; END IF;
        v_cuerpo := concat_ws(' · ', r.nombre, r.nombre_proyecto) || CASE WHEN r.creado_por IS NOT NULL THEN E'\nSubido por: ' || r.creado_por ELSE '' END;
        RETURN QUERY SELECT u.auth_user_id, 'Documento nuevo en la obra'::text, v_cuerpo, 'obras'::text, 'Obras'::text, format('/proyectos/gestion/%s', r.id_proyecto)
                     FROM fn_push_usuarios_area('ver_proyectos_obra', false, r.creado_por) u;
        RETURN;
    END IF;
END $$;

-- ── Triggers (pg_net, asíncronos: no frenan el guardado) ──
CREATE OR REPLACE FUNCTION public.trg_push_insercion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
    IF TG_TABLE_NAME = 'transaccion' THEN
        IF NEW.tipo IN ('ingreso', 'egreso') THEN PERFORM fn_push_enviar('transaccion', NEW.id_transaccion, 'nueva'); END IF;
    ELSIF TG_TABLE_NAME = 'personal' THEN
        PERFORM fn_push_enviar('personal', NEW.id_personal, 'nueva');
    ELSIF TG_TABLE_NAME = 'tareo_requerimiento' THEN
        PERFORM fn_push_enviar('requerimiento', NEW.id_requerimiento, 'nueva');
    ELSIF TG_TABLE_NAME = 'valorizacion_semanal' THEN
        PERFORM fn_push_enviar('valorizacion', NEW.id_valorizacion, 'nueva');
    ELSIF TG_TABLE_NAME = 'documento_proyecto' THEN
        PERFORM fn_push_enviar('documento', NEW.id_documento, 'nueva');
    END IF;
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'push no enviado: %', SQLERRM;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.trg_push_insercion() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS push_transaccion ON public.transaccion;
CREATE TRIGGER push_transaccion AFTER INSERT ON public.transaccion FOR EACH ROW EXECUTE FUNCTION public.trg_push_insercion();
DROP TRIGGER IF EXISTS push_personal ON public.personal;
CREATE TRIGGER push_personal AFTER INSERT ON public.personal FOR EACH ROW EXECUTE FUNCTION public.trg_push_insercion();
DROP TRIGGER IF EXISTS push_requerimiento ON public.tareo_requerimiento;
CREATE TRIGGER push_requerimiento AFTER INSERT ON public.tareo_requerimiento FOR EACH ROW EXECUTE FUNCTION public.trg_push_insercion();
DROP TRIGGER IF EXISTS push_valorizacion ON public.valorizacion_semanal;
CREATE TRIGGER push_valorizacion AFTER INSERT ON public.valorizacion_semanal FOR EACH ROW EXECUTE FUNCTION public.trg_push_insercion();
DROP TRIGGER IF EXISTS push_documento ON public.documento_proyecto;
CREATE TRIGGER push_documento AFTER INSERT ON public.documento_proyecto FOR EACH ROW EXECUTE FUNCTION public.trg_push_insercion();

-- ── Vencimientos de Personal: revisión diaria ──
-- Último registro de cada tipo (el mismo criterio que las alertas de la app). Avisa a 30, 7, 1 y 0 días (SCTR: 7, 1, 0).
CREATE OR REPLACE FUNCTION public.fn_push_vencimientos() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
    v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
    v_n int := 0;
    r record;
BEGIN
    FOR r IN
        WITH venc AS (
            SELECT pe.id_personal, 'SCTR'::text AS etq, pe.sctr_vencimiento AS fecha, true AS corto FROM personal pe WHERE pe.estado <> 'baja' AND pe.sctr_vencimiento IS NOT NULL
            UNION ALL
            SELECT pe.id_personal, 'Examen médico', pe.examen_medico_vencimiento, false FROM personal pe WHERE pe.estado <> 'baja' AND pe.examen_medico_vencimiento IS NOT NULL
            UNION ALL
            (SELECT DISTINCT ON (s.id_personal, s.tipo) s.id_personal,
                   CASE s.tipo WHEN 'sctr_salud' THEN 'SCTR salud' WHEN 'sctr_pension' THEN 'SCTR pensión' WHEN 'vida_ley' THEN 'Vida Ley' ELSE initcap(replace(s.tipo, '_', ' ')) END,
                   s.fecha_fin, s.tipo IN ('sctr_salud', 'sctr_pension')
            FROM personal_seguro s JOIN personal pe ON pe.id_personal = s.id_personal AND pe.estado <> 'baja'
            WHERE s.fecha_fin IS NOT NULL ORDER BY s.id_personal, s.tipo, s.fecha_fin DESC)
            UNION ALL
            (SELECT DISTINCT ON (c.id_personal) c.id_personal, 'Contrato', c.fecha_fin, false
            FROM personal_contrato c JOIN personal pe ON pe.id_personal = c.id_personal AND pe.estado <> 'baja'
            WHERE c.fecha_fin IS NOT NULL ORDER BY c.id_personal, c.fecha_fin DESC)
        )
        SELECT * FROM venc
        WHERE (fecha - v_hoy) = ANY (CASE WHEN corto THEN ARRAY[7, 1, 0] ELSE ARRAY[30, 7, 1, 0] END)
    LOOP
        PERFORM fn_push_enviar('vencimiento', r.id_personal, r.etq || '|' || r.fecha::text);
        v_n := v_n + 1;
    END LOOP;
    RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.fn_push_vencimientos() FROM PUBLIC, anon, authenticated;

-- Programación diaria 8:00 Lima (13:00 UTC). Si pg_cron no está habilitado en el proyecto, la migración sigue y avisa.
DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'push_vencimientos_personal';
    PERFORM cron.schedule('push_vencimientos_personal', '0 13 * * *', 'SELECT public.fn_push_vencimientos();');
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'pg_cron no disponible (%): habilítalo en Database > Extensions y vuelve a correr este bloque.', SQLERRM;
END $$;

NOTIFY pgrst, 'reload schema';
