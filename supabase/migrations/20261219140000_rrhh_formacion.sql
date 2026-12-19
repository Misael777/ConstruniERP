-- Recursos Humanos → Formación (diseño de la clienta, 19/12/2026): catálogo de cursos, rutas de capacitación (etapas
-- con plazo y requisito previo), asignación a empleados de la ficha de Personal, avance, historial y certificados.
--  - Las etapas se COPIAN a formacion_avance al asignar: cambiar la ruta después no altera lo ya asignado.
--  - Asignar, registrar avance, ampliar plazo y recordar van por funciones (validan permiso y reglas). La app no
--    escribe directo en formacion_avance ni en formacion_evento.
--  - Avisos: al celular (push del ERP) del empleado y de su jefe, si tienen usuario del ERP. El ERP no envía correos.
--  - Cada mañana (pg_cron, 8:05 Lima): recordatorios y renovación de certificados por vencer.
--  - Permiso nuevo ver_rrhh_formacion; no se asigna a ningún rol (el administrador ve todo). Idempotente.
-- Requiere 20261130090000_push_finanzas_personal_obras y 20261217100000_permisos_recursos_humanos.

INSERT INTO public.permisos (nombre, descripcion) VALUES ('ver_rrhh_formacion', 'Ver Recursos Humanos → Formación')
ON CONFLICT (nombre) DO NOTHING;

-- ───────────── Tablas ─────────────
CREATE TABLE IF NOT EXISTS public.formacion_curso (
    id_curso bigserial PRIMARY KEY,
    codigo varchar(20) NOT NULL CHECK (btrim(codigo) <> ''),
    nombre varchar(150) NOT NULL CHECK (btrim(nombre) <> ''),
    categoria varchar(40) NOT NULL,
    nivel varchar(12) NOT NULL DEFAULT 'basico' CHECK (nivel IN ('basico', 'intermedio', 'avanzado')),
    descripcion varchar(2000),
    objetivos varchar(2000),
    modalidad varchar(12) NOT NULL DEFAULT 'presencial' CHECK (modalidad IN ('presencial', 'virtual', 'mixta')),
    horas numeric(6, 1) NOT NULL DEFAULT 1 CHECK (horas > 0),
    tipo varchar(10) NOT NULL DEFAULT 'interno' CHECK (tipo IN ('interno', 'externo')),
    responsable varchar(150),
    costo numeric(10, 2) NOT NULL DEFAULT 0 CHECK (costo >= 0),
    capacidad integer CHECK (capacidad IS NULL OR capacidad > 0),
    lugar varchar(500),
    requiere_evaluacion boolean NOT NULL DEFAULT true,
    nota_minima numeric(4, 1) CHECK (nota_minima IS NULL OR nota_minima BETWEEN 0 AND 20),
    asistencia_minima numeric(5, 2) CHECK (asistencia_minima IS NULL OR asistencia_minima BETWEEN 0 AND 100),
    intentos smallint CHECK (intentos IS NULL OR intentos BETWEEN 1 AND 20),
    emite_certificado boolean NOT NULL DEFAULT true,
    vigencia_meses smallint CHECK (vigencia_meses IS NULL OR vigencia_meses BETWEEN 1 AND 120),
    al_vencer varchar(10) NOT NULL DEFAULT 'nada' CHECK (al_vencer IN ('asignar', 'avisar', 'nada')),
    materiales jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(materiales) = 'array'),
    enlace varchar(500),
    estado varchar(10) NOT NULL DEFAULT 'borrador' CHECK (estado IN ('activo', 'borrador', 'inactivo', 'baja')),
    estado_previo varchar(10),
    usuario varchar(150),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS formacion_curso_codigo_uq ON public.formacion_curso (lower(btrim(codigo)));

CREATE TABLE IF NOT EXISTS public.formacion_ruta (
    id_ruta bigserial PRIMARY KEY,
    nombre varchar(150) NOT NULL CHECK (btrim(nombre) <> ''),
    descripcion varchar(2000),
    area varchar(20) CHECK (area IS NULL OR area IN ('Obra', 'Consultoría', 'Corporativo')),
    cargo varchar(100),
    id_centro_costo integer REFERENCES public.centro_costo (id_centro_costo) ON DELETE SET NULL,
    plazo_dias integer NOT NULL DEFAULT 30 CHECK (plazo_dias BETWEEN 1 AND 1095),
    obligatoria boolean NOT NULL DEFAULT true,
    asignar_nuevos boolean NOT NULL DEFAULT false,
    respetar_orden boolean NOT NULL DEFAULT true,
    estado varchar(10) NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'publicada', 'baja')),
    estado_previo varchar(10),
    usuario varchar(150),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS formacion_ruta_centro_idx ON public.formacion_ruta (id_centro_costo);

CREATE TABLE IF NOT EXISTS public.formacion_ruta_etapa (
    id_etapa bigserial PRIMARY KEY,
    id_ruta bigint NOT NULL REFERENCES public.formacion_ruta (id_ruta) ON DELETE CASCADE,
    id_curso bigint NOT NULL REFERENCES public.formacion_curso (id_curso) ON DELETE RESTRICT,
    orden smallint NOT NULL CHECK (orden > 0),
    dia_inicio integer NOT NULL CHECK (dia_inicio >= 1),
    dia_fin integer NOT NULL,
    requisito smallint CHECK (requisito IS NULL OR requisito < orden), -- orden de la etapa previa
    obligatoria boolean NOT NULL DEFAULT true,
    CHECK (dia_fin >= dia_inicio),
    UNIQUE (id_ruta, orden),
    UNIQUE (id_ruta, id_curso)
);
CREATE INDEX IF NOT EXISTS formacion_ruta_etapa_curso_idx ON public.formacion_ruta_etapa (id_curso);

CREATE TABLE IF NOT EXISTS public.formacion_asignacion (
    id_asignacion bigserial PRIMARY KEY,
    id_ruta bigint REFERENCES public.formacion_ruta (id_ruta) ON DELETE RESTRICT, -- NULL = renovación de un curso suelto
    titulo varchar(180) NOT NULL,
    id_personal bigint NOT NULL REFERENCES public.personal (id_personal) ON DELETE CASCADE,
    fecha_inicio date NOT NULL,
    fecha_limite date NOT NULL,
    respetar_orden boolean NOT NULL DEFAULT true,
    id_responsable integer REFERENCES public.empleados (id) ON DELETE SET NULL, -- NULL = jefe directo
    recordatorio_dias smallint NOT NULL DEFAULT 3 CHECK (recordatorio_dias BETWEEN 0 AND 30), -- 0 = sin recordatorio
    notificar_empleado boolean NOT NULL DEFAULT true,
    notificar_jefe boolean NOT NULL DEFAULT true,
    origen varchar(12) NOT NULL DEFAULT 'manual' CHECK (origen IN ('manual', 'automatica', 'renovacion')),
    completada_at date,
    estado varchar(10) NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'baja')),
    usuario varchar(150),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (fecha_limite >= fecha_inicio)
);
CREATE INDEX IF NOT EXISTS formacion_asignacion_personal_idx ON public.formacion_asignacion (id_personal);
CREATE INDEX IF NOT EXISTS formacion_asignacion_responsable_idx ON public.formacion_asignacion (id_responsable);
-- Una sola asignación en curso por ruta y persona.
CREATE UNIQUE INDEX IF NOT EXISTS formacion_asignacion_en_curso_uq ON public.formacion_asignacion (id_ruta, id_personal)
    WHERE estado = 'activa' AND completada_at IS NULL;

CREATE TABLE IF NOT EXISTS public.formacion_avance (
    id_avance bigserial PRIMARY KEY,
    id_asignacion bigint NOT NULL REFERENCES public.formacion_asignacion (id_asignacion) ON DELETE CASCADE,
    id_curso bigint NOT NULL REFERENCES public.formacion_curso (id_curso) ON DELETE RESTRICT,
    orden smallint NOT NULL,
    requisito smallint,
    obligatoria boolean NOT NULL DEFAULT true,
    fecha_inicio date NOT NULL,
    fecha_limite date NOT NULL,
    resultado varchar(12) NOT NULL DEFAULT 'pendiente' CHECK (resultado IN ('pendiente', 'en_curso', 'aprobado', 'desaprobado')),
    avance_pct smallint NOT NULL DEFAULT 0 CHECK (avance_pct BETWEEN 0 AND 100),
    nota numeric(4, 1) CHECK (nota IS NULL OR nota BETWEEN 0 AND 20),
    asistencia numeric(5, 2) CHECK (asistencia IS NULL OR asistencia BETWEEN 0 AND 100),
    intentos smallint NOT NULL DEFAULT 0, -- veces desaprobado
    fecha_fin date,
    certificado_url text,
    certificado_vence date,
    vencimiento_atendido boolean NOT NULL DEFAULT false, -- ya se avisó o se asignó su renovación
    comentario varchar(1000),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id_asignacion, orden)
);
CREATE INDEX IF NOT EXISTS formacion_avance_curso_idx ON public.formacion_avance (id_curso);
CREATE INDEX IF NOT EXISTS formacion_avance_vence_idx ON public.formacion_avance (certificado_vence) WHERE certificado_vence IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.formacion_evento (
    id_evento bigserial PRIMARY KEY,
    id_asignacion bigint NOT NULL REFERENCES public.formacion_asignacion (id_asignacion) ON DELETE CASCADE,
    texto varchar(500) NOT NULL,
    usuario varchar(150) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS formacion_evento_asignacion_idx ON public.formacion_evento (id_asignacion);

-- ───────────── Permisos ─────────────
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['formacion_curso', 'formacion_ruta', 'formacion_ruta_etapa', 'formacion_asignacion', 'formacion_avance', 'formacion_evento'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
        EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
        EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_leer', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (tiene_permiso(''ver_rrhh_formacion''))', t || '_leer', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['formacion_curso', 'formacion_ruta', 'formacion_asignacion'] LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_editar', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (tiene_permiso(''ver_rrhh_formacion'')) WITH CHECK (tiene_permiso(''ver_rrhh_formacion''))', t || '_editar', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_borrar', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (is_admin() AND estado = ''baja'')', t || '_borrar', t);
        EXECUTE format('GRANT DELETE ON public.%I TO authenticated', t);
    END LOOP;
END $$;
DROP POLICY IF EXISTS formacion_curso_crear ON public.formacion_curso;
CREATE POLICY formacion_curso_crear ON public.formacion_curso FOR INSERT TO authenticated WITH CHECK (tiene_permiso('ver_rrhh_formacion'));
GRANT INSERT, UPDATE ON public.formacion_curso TO authenticated;
-- Rutas y asignaciones: desde la app solo se cambia el estado (baja / restaurar); lo demás va por las funciones.
GRANT UPDATE (estado, estado_previo) ON public.formacion_ruta TO authenticated;
GRANT UPDATE (estado) ON public.formacion_asignacion TO authenticated;
GRANT USAGE ON SEQUENCE public.formacion_curso_id_curso_seq TO authenticated, service_role;

-- ───────────── Funciones ─────────────
CREATE OR REPLACE FUNCTION public.fn_formacion_usuario() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE((SELECT nombre FROM empleados WHERE auth_user_id = auth.uid() LIMIT 1), 'Sistema');
$$;

CREATE OR REPLACE FUNCTION public.fn_formacion_exigir_permiso() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    -- Sin usuario solo llega el mantenimiento (service role / SQL Editor): anon no puede ejecutar estas funciones.
    IF auth.uid() IS NOT NULL AND NOT tiene_permiso('ver_rrhh_formacion') THEN
        RAISE EXCEPTION 'No tienes permiso para Formación.' USING ERRCODE = '42501';
    END IF;
END $$;

-- Área de un centro de costo: misma regla que areaDeCentro() de la app.
CREATE OR REPLACE FUNCTION public.fn_formacion_area(p_centro bigint) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE((SELECT CASE
        WHEN cc.tipo = 'proyecto' AND p.tipo_venta IS DISTINCT FROM 'consultoria' THEN 'Obra'
        WHEN cc.tipo IN ('consultoria', 'proyecto') THEN 'Consultoría'
        ELSE 'Corporativo' END
        FROM centro_costo cc LEFT JOIN proyecto p ON p.id_proyecto = cc.id_proyecto WHERE cc.id_centro_costo = p_centro), 'Corporativo');
$$;

-- Guarda la ruta con sus etapas en una sola operación. Publicar exige al menos una etapa y cursos activos.
CREATE OR REPLACE FUNCTION public.fn_formacion_guardar_ruta(p_id bigint, p_ruta jsonb, p_etapas jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_id bigint := p_id;
    r formacion_ruta;
BEGIN
    PERFORM fn_formacion_exigir_permiso();
    r := jsonb_populate_record(NULL::formacion_ruta, p_ruta);
    IF r.estado IS NULL OR r.estado NOT IN ('borrador', 'publicada') THEN RAISE EXCEPTION 'Estado de ruta no válido.'; END IF;
    IF v_id IS NULL THEN
        INSERT INTO formacion_ruta (nombre, descripcion, area, cargo, id_centro_costo, plazo_dias, obligatoria, asignar_nuevos, respetar_orden, estado, usuario)
        VALUES (btrim(r.nombre), NULLIF(btrim(r.descripcion), ''), r.area, NULLIF(btrim(r.cargo), ''), r.id_centro_costo, r.plazo_dias, r.obligatoria, r.asignar_nuevos, r.respetar_orden, r.estado, fn_formacion_usuario())
        RETURNING id_ruta INTO v_id;
    ELSE
        UPDATE formacion_ruta SET nombre = btrim(r.nombre), descripcion = NULLIF(btrim(r.descripcion), ''), area = r.area, cargo = NULLIF(btrim(r.cargo), ''),
            id_centro_costo = r.id_centro_costo, plazo_dias = r.plazo_dias, obligatoria = r.obligatoria, asignar_nuevos = r.asignar_nuevos,
            respetar_orden = r.respetar_orden, estado = r.estado, updated_at = now()
        WHERE id_ruta = v_id AND estado <> 'baja';
        IF NOT FOUND THEN RAISE EXCEPTION 'La ruta no existe o fue dada de baja.'; END IF;
        DELETE FROM formacion_ruta_etapa WHERE id_ruta = v_id;
    END IF;
    INSERT INTO formacion_ruta_etapa (id_ruta, id_curso, orden, dia_inicio, dia_fin, requisito, obligatoria)
    SELECT v_id, e.id_curso, e.orden, e.dia_inicio, e.dia_fin, e.requisito, COALESCE(e.obligatoria, true)
    FROM jsonb_to_recordset(p_etapas) AS e(id_curso bigint, orden smallint, dia_inicio int, dia_fin int, requisito smallint, obligatoria boolean);
    IF EXISTS (SELECT 1 FROM formacion_ruta_etapa WHERE id_ruta = v_id AND dia_fin > r.plazo_dias) THEN
        RAISE EXCEPTION 'Hay etapas que terminan después del plazo total de la ruta.';
    END IF;
    IF r.estado = 'publicada' THEN
        IF NOT EXISTS (SELECT 1 FROM formacion_ruta_etapa WHERE id_ruta = v_id) THEN RAISE EXCEPTION 'Agrega al menos un curso antes de publicar.'; END IF;
        IF EXISTS (SELECT 1 FROM formacion_ruta_etapa e JOIN formacion_curso c USING (id_curso) WHERE e.id_ruta = v_id AND c.estado <> 'activo') THEN
            RAISE EXCEPTION 'La ruta tiene cursos que no están activos.';
        END IF;
    END IF;
    RETURN v_id;
END $$;

-- Interna: crea las asignaciones con su copia de etapas. Omite a quien ya la tiene en curso o completada.
CREATE OR REPLACE FUNCTION public.fn_formacion_asignar_interno(
    p_ruta bigint, p_personal bigint[], p_inicio date, p_limite date, p_responsable int, p_recordatorio int, p_empleado boolean, p_jefe boolean, p_origen text, p_usuario text
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    r formacion_ruta;
    v_per bigint;
    v_asig bigint;
    v_n int := 0;
BEGIN
    SELECT * INTO r FROM formacion_ruta WHERE id_ruta = p_ruta AND estado = 'publicada';
    IF NOT FOUND THEN RAISE EXCEPTION 'Solo se asignan rutas publicadas.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM formacion_ruta_etapa WHERE id_ruta = p_ruta) THEN RAISE EXCEPTION 'La ruta no tiene cursos.'; END IF;
    FOR v_per IN
        SELECT pe.id_personal FROM personal pe
        WHERE pe.id_personal = ANY (p_personal) AND pe.estado <> 'baja'
          AND NOT EXISTS (SELECT 1 FROM formacion_asignacion a WHERE a.id_ruta = p_ruta AND a.id_personal = pe.id_personal AND a.estado = 'activa')
        ORDER BY pe.id_personal
    LOOP
        v_asig := NULL;
        INSERT INTO formacion_asignacion (id_ruta, titulo, id_personal, fecha_inicio, fecha_limite, respetar_orden, id_responsable, recordatorio_dias, notificar_empleado, notificar_jefe, origen, usuario)
        VALUES (p_ruta, r.nombre, v_per, p_inicio, p_limite, r.respetar_orden, p_responsable, p_recordatorio, p_empleado, p_jefe, p_origen, p_usuario)
        ON CONFLICT DO NOTHING RETURNING id_asignacion INTO v_asig;
        CONTINUE WHEN v_asig IS NULL; -- la asignó otra persona en este mismo momento
        INSERT INTO formacion_avance (id_asignacion, id_curso, orden, requisito, obligatoria, fecha_inicio, fecha_limite)
        SELECT v_asig, e.id_curso, e.orden, e.requisito, e.obligatoria, LEAST(p_inicio + e.dia_inicio - 1, p_limite), LEAST(p_inicio + e.dia_fin, p_limite)
        FROM formacion_ruta_etapa e WHERE e.id_ruta = p_ruta;
        INSERT INTO formacion_evento (id_asignacion, texto, usuario)
        VALUES (v_asig, format('Se asignó la ruta «%s»', r.nombre) || CASE WHEN p_origen = 'automatica' THEN ' (asignación automática por nuevo ingreso)' ELSE '' END, p_usuario);
        IF p_empleado OR p_jefe THEN PERFORM fn_push_enviar('formacion', v_asig, 'asignada'); END IF;
        v_n := v_n + 1;
    END LOOP;
    RETURN v_n;
END $$;

CREATE OR REPLACE FUNCTION public.fn_formacion_asignar(
    p_ruta bigint, p_personal bigint[], p_inicio date, p_limite date, p_responsable int DEFAULT NULL, p_recordatorio int DEFAULT 3, p_empleado boolean DEFAULT true, p_jefe boolean DEFAULT true
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM fn_formacion_exigir_permiso();
    RETURN fn_formacion_asignar_interno(p_ruta, p_personal, p_inicio, p_limite, p_responsable, p_recordatorio, p_empleado, p_jefe, 'manual', fn_formacion_usuario());
END $$;

-- Registra (o corrige) el resultado de una etapa, con las reglas del curso.
CREATE OR REPLACE FUNCTION public.fn_formacion_registrar_avance(
    p_avance bigint, p_resultado text, p_fecha date DEFAULT NULL, p_pct int DEFAULT NULL, p_nota numeric DEFAULT NULL, p_asistencia numeric DEFAULT NULL, p_certificado text DEFAULT NULL, p_comentario text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v formacion_avance;
    a formacion_asignacion;
    c formacion_curso;
    v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
BEGIN
    PERFORM fn_formacion_exigir_permiso();
    SELECT * INTO v FROM formacion_avance WHERE id_avance = p_avance;
    IF NOT FOUND THEN RAISE EXCEPTION 'La etapa no existe.'; END IF;
    SELECT * INTO a FROM formacion_asignacion WHERE id_asignacion = v.id_asignacion FOR UPDATE;
    SELECT * INTO v FROM formacion_avance WHERE id_avance = p_avance FOR UPDATE;
    SELECT * INTO c FROM formacion_curso WHERE id_curso = v.id_curso;
    IF a.estado <> 'activa' THEN RAISE EXCEPTION 'La asignación fue dada de baja.'; END IF;
    IF p_resultado IS NULL OR p_resultado NOT IN ('en_curso', 'aprobado', 'desaprobado') THEN RAISE EXCEPTION 'Resultado no válido.'; END IF;
    IF a.respetar_orden AND v.requisito IS NOT NULL AND EXISTS (
        SELECT 1 FROM formacion_avance x WHERE x.id_asignacion = v.id_asignacion AND x.orden = v.requisito AND x.resultado <> 'aprobado') THEN
        RAISE EXCEPTION 'Esta etapa se habilita al aprobar la etapa %.', v.requisito;
    END IF;
    IF p_resultado <> 'en_curso' THEN
        IF p_fecha IS NULL OR p_fecha > v_hoy THEN RAISE EXCEPTION 'La fecha de finalización es obligatoria y no puede ser futura.'; END IF;
        IF v.resultado <> 'aprobado' AND c.intentos IS NOT NULL AND v.intentos >= c.intentos THEN
            RAISE EXCEPTION 'Ya usó los % intentos permitidos del curso.', c.intentos;
        END IF;
    END IF;
    IF p_resultado = 'aprobado' THEN
        IF c.requiere_evaluacion AND c.nota_minima IS NOT NULL AND COALESCE(p_nota, -1) < c.nota_minima THEN
            RAISE EXCEPTION 'Para aprobar, la nota debe ser % o más.', trim_scale(c.nota_minima);
        END IF;
        IF c.asistencia_minima IS NOT NULL AND COALESCE(p_asistencia, -1) < c.asistencia_minima THEN
            RAISE EXCEPTION 'Para aprobar, la asistencia debe ser % %% o más.', trim_scale(c.asistencia_minima);
        END IF;
    END IF;
    UPDATE formacion_avance SET
        resultado = p_resultado,
        avance_pct = CASE p_resultado WHEN 'aprobado' THEN 100 WHEN 'en_curso' THEN COALESCE(p_pct, 0) ELSE 0 END,
        nota = CASE WHEN p_resultado = 'en_curso' THEN NULL ELSE p_nota END,
        asistencia = p_asistencia,
        fecha_fin = CASE WHEN p_resultado = 'en_curso' THEN NULL ELSE p_fecha END,
        intentos = v.intentos + CASE WHEN p_resultado = 'desaprobado' THEN 1 ELSE 0 END,
        certificado_url = CASE WHEN p_resultado = 'aprobado' THEN p_certificado END,
        certificado_vence = CASE WHEN p_resultado = 'aprobado' AND c.emite_certificado AND c.vigencia_meses IS NOT NULL THEN (p_fecha + make_interval(months => c.vigencia_meses))::date END,
        vencimiento_atendido = false,
        comentario = NULLIF(btrim(p_comentario), ''),
        updated_at = now()
    WHERE id_avance = p_avance;
    INSERT INTO formacion_evento (id_asignacion, texto, usuario) VALUES (v.id_asignacion,
        CASE WHEN v.resultado = p_resultado AND p_resultado = 'aprobado' THEN format('Se corrigió la aprobación de «%s»', c.nombre)
             WHEN p_resultado = 'aprobado' THEN format('Se registró la aprobación de «%s»', c.nombre)
             WHEN p_resultado = 'desaprobado' THEN format('Se registró «%s» como desaprobado', c.nombre)
             ELSE format('Se registró un avance de %s%% en «%s»', COALESCE(p_pct, 0), c.nombre) END, fn_formacion_usuario());
    -- Completa = todas las etapas obligatorias aprobadas (si ninguna es obligatoria, todas).
    UPDATE formacion_asignacion s SET completada_at = CASE
        WHEN NOT EXISTS (SELECT 1 FROM formacion_avance x WHERE x.id_asignacion = s.id_asignacion AND x.resultado <> 'aprobado'
             AND (x.obligatoria OR NOT EXISTS (SELECT 1 FROM formacion_avance y WHERE y.id_asignacion = s.id_asignacion AND y.obligatoria)))
        THEN COALESCE(s.completada_at, p_fecha, v_hoy) END
    WHERE s.id_asignacion = v.id_asignacion;
    IF a.completada_at IS NULL AND EXISTS (SELECT 1 FROM formacion_asignacion WHERE id_asignacion = a.id_asignacion AND completada_at IS NOT NULL) THEN
        INSERT INTO formacion_evento (id_asignacion, texto, usuario) VALUES (a.id_asignacion, format('Completó «%s»', a.titulo), 'Sistema');
    END IF;
END $$;

-- Nueva fecha límite: las etapas sin aprobar se corren los mismos días.
CREATE OR REPLACE FUNCTION public.fn_formacion_ampliar_plazo(p_asignacion bigint, p_limite date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a formacion_asignacion;
BEGIN
    PERFORM fn_formacion_exigir_permiso();
    SELECT * INTO a FROM formacion_asignacion WHERE id_asignacion = p_asignacion AND estado = 'activa' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La asignación no existe o fue dada de baja.'; END IF;
    IF a.completada_at IS NOT NULL THEN RAISE EXCEPTION 'La ruta ya está completada.'; END IF;
    IF p_limite IS NULL OR p_limite <= a.fecha_limite THEN RAISE EXCEPTION 'La nueva fecha debe ser posterior a la actual.'; END IF;
    UPDATE formacion_avance SET fecha_limite = fecha_limite + (p_limite - a.fecha_limite), updated_at = now() WHERE id_asignacion = p_asignacion AND resultado <> 'aprobado';
    UPDATE formacion_asignacion SET fecha_limite = p_limite WHERE id_asignacion = p_asignacion;
    INSERT INTO formacion_evento (id_asignacion, texto, usuario)
    VALUES (p_asignacion, format('Se amplió el plazo del %s al %s', to_char(a.fecha_limite, 'DD/MM/YYYY'), to_char(p_limite, 'DD/MM/YYYY')), fn_formacion_usuario());
END $$;

-- Recordatorio a empleado y responsable. Devuelve a cuántas asignaciones se les pudo avisar (alguien con celular registrado).
CREATE OR REPLACE FUNCTION public.fn_formacion_recordar_interno(p_asignaciones bigint[], p_usuario text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_id bigint;
    v_con boolean;
    v_n int := 0;
BEGIN
    FOR v_id IN SELECT id_asignacion FROM formacion_asignacion WHERE id_asignacion = ANY (p_asignaciones) AND estado = 'activa' AND completada_at IS NULL LOOP
        SELECT EXISTS (SELECT 1 FROM fn_push_destinatarios('formacion', v_id, 'recordatorio') d JOIN dispositivo_push p ON p.auth_user_id = d.auth_user_id) INTO v_con;
        IF v_con THEN
            PERFORM fn_push_enviar('formacion', v_id, 'recordatorio');
            v_n := v_n + 1;
        END IF;
        INSERT INTO formacion_evento (id_asignacion, texto, usuario)
        VALUES (v_id, CASE WHEN v_con THEN 'Se envió un recordatorio al celular' ELSE 'Recordatorio sin enviar: ni el empleado ni su responsable tienen la app del ERP en el celular' END, p_usuario);
    END LOOP;
    RETURN v_n;
END $$;
CREATE OR REPLACE FUNCTION public.fn_formacion_recordar(p_asignaciones bigint[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM fn_formacion_exigir_permiso();
    RETURN fn_formacion_recordar_interno(p_asignaciones, fn_formacion_usuario());
END $$;

-- ───────────── Nuevos ingresos ─────────────
-- Al registrar la ficha (o al completar su documento, si vino del huellero), asigna las rutas de su público objetivo.
CREATE OR REPLACE FUNCTION public.trg_formacion_nuevo_ingreso() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    r record;
    v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
    v_inicio date := GREATEST(COALESCE(NEW.fecha_ingreso, v_hoy), v_hoy);
BEGIN
    IF NEW.estado = 'baja' OR NULLIF(btrim(NEW.numero_documento), '') IS NULL OR NEW.vinculo = 'subcontratista' OR NEW.regimen = 'subcontrata'
       OR COALESCE(NEW.fecha_ingreso, v_hoy) < v_hoy - 30 OR NEW.fecha_cese IS NOT NULL THEN RETURN NULL; END IF;
    IF TG_OP = 'UPDATE' THEN
        IF NULLIF(btrim(OLD.numero_documento), '') IS NOT NULL THEN RETURN NULL; END IF;
    END IF;
    FOR r IN SELECT * FROM formacion_ruta WHERE estado = 'publicada' AND asignar_nuevos
        AND (area IS NULL OR area = fn_formacion_area(NEW.id_centro_costo))
        AND (cargo IS NULL OR lower(btrim(cargo)) = lower(btrim(NEW.cargo)))
        AND (id_centro_costo IS NULL OR id_centro_costo = NEW.id_centro_costo)
    LOOP
        PERFORM fn_formacion_asignar_interno(r.id_ruta, ARRAY[NEW.id_personal]::bigint[], v_inicio, v_inicio + r.plazo_dias, NULL, 3, true, true, 'automatica', 'Sistema');
    END LOOP;
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Formación: no se asignaron las rutas del nuevo ingreso: %', SQLERRM; -- nunca impide guardar la ficha
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS zz_formacion_nuevo_ingreso ON public.personal;
CREATE TRIGGER zz_formacion_nuevo_ingreso AFTER INSERT OR UPDATE OF numero_documento ON public.personal
    FOR EACH ROW EXECUTE FUNCTION public.trg_formacion_nuevo_ingreso();

-- ───────────── Revisión diaria ─────────────
CREATE OR REPLACE FUNCTION public.fn_formacion_diaria() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
    v_ids bigint[];
    v_asig bigint;
    r record;
BEGIN
    -- Recordatorio N días antes del plazo de cada etapa habilitada.
    SELECT array_agg(DISTINCT a.id_asignacion) INTO v_ids
    FROM formacion_asignacion a JOIN formacion_avance v USING (id_asignacion) JOIN personal pe ON pe.id_personal = a.id_personal
    WHERE a.estado = 'activa' AND a.completada_at IS NULL AND a.recordatorio_dias > 0 AND pe.estado <> 'baja' AND (pe.fecha_cese IS NULL OR pe.fecha_cese >= v_hoy)
      AND v.resultado <> 'aprobado' AND v.fecha_limite = v_hoy + a.recordatorio_dias
      AND NOT (a.respetar_orden AND v.requisito IS NOT NULL AND EXISTS (SELECT 1 FROM formacion_avance x WHERE x.id_asignacion = v.id_asignacion AND x.orden = v.requisito AND x.resultado <> 'aprobado'));
    IF v_ids IS NOT NULL THEN PERFORM fn_formacion_recordar_interno(v_ids, 'Automático'); END IF;

    -- Certificados que vencen en 30 días o menos: renueva o avisa, una sola vez. No aplica si ya lo está llevando o lo aprobó otra vez.
    FOR r IN
        SELECT v.id_avance, v.certificado_vence, v.id_asignacion, v.id_curso, a.id_personal, a.id_responsable, c.nombre, c.al_vencer, c.estado AS estado_curso
        FROM formacion_avance v JOIN formacion_asignacion a USING (id_asignacion) JOIN formacion_curso c USING (id_curso) JOIN personal pe ON pe.id_personal = a.id_personal
        WHERE a.estado = 'activa' AND v.resultado = 'aprobado' AND NOT v.vencimiento_atendido AND c.al_vencer <> 'nada'
          AND v.certificado_vence <= v_hoy + 30 AND pe.estado <> 'baja' AND (pe.fecha_cese IS NULL OR pe.fecha_cese >= v_hoy)
          AND NOT EXISTS (SELECT 1 FROM formacion_avance w JOIN formacion_asignacion b USING (id_asignacion)
              WHERE b.id_personal = a.id_personal AND b.estado = 'activa' AND w.id_curso = v.id_curso AND w.id_avance <> v.id_avance
                AND ((w.resultado <> 'aprobado' AND b.completada_at IS NULL) OR w.fecha_fin > v.fecha_fin))
        ORDER BY v.id_avance
    LOOP
        IF r.al_vencer = 'asignar' AND r.estado_curso = 'activo' THEN
            INSERT INTO formacion_asignacion (id_ruta, titulo, id_personal, fecha_inicio, fecha_limite, id_responsable, origen, usuario)
            VALUES (NULL, 'Renovación: ' || r.nombre, r.id_personal, v_hoy, GREATEST(r.certificado_vence, v_hoy + 15), r.id_responsable, 'renovacion', 'Sistema')
            RETURNING id_asignacion INTO v_asig;
            INSERT INTO formacion_avance (id_asignacion, id_curso, orden, fecha_inicio, fecha_limite)
            VALUES (v_asig, r.id_curso, 1, v_hoy, GREATEST(r.certificado_vence, v_hoy + 15));
            INSERT INTO formacion_evento (id_asignacion, texto, usuario)
            VALUES (v_asig, format('Renovación automática: el certificado de «%s» vence el %s', r.nombre, to_char(r.certificado_vence, 'DD/MM/YYYY')), 'Sistema');
            PERFORM fn_push_enviar('formacion', v_asig, 'asignada');
        ELSE
            INSERT INTO formacion_evento (id_asignacion, texto, usuario)
            VALUES (r.id_asignacion, format('El certificado de «%s» vence el %s', r.nombre, to_char(r.certificado_vence, 'DD/MM/YYYY')), 'Sistema');
            PERFORM fn_push_enviar('formacion', r.id_asignacion, 'certificado|' || r.id_curso);
        END IF;
        UPDATE formacion_avance SET vencimiento_atendido = true WHERE id_avance = r.id_avance;
    END LOOP;
END $$;

-- ───────────── Avisos al celular ─────────────
-- Igual que en 20261130090000; solo se agrega el bloque 'formacion' al final.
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

    -- ── Formación: ruta asignada, recordatorio o certificado por vencer (empleado, jefe directo o responsable) ──
    IF p_tabla = 'formacion' THEN
        SELECT a.*, COALESCE(NULLIF(btrim(concat_ws(' ', pe.nombres, pe.apellidos)), ''), pe.nombre, 'Trabajador') AS persona, pe.id_empleado, pe.id_jefe_inmediato
        INTO r FROM formacion_asignacion a JOIN personal pe ON pe.id_personal = a.id_personal WHERE a.id_asignacion = p_id AND a.estado = 'activa';
        IF NOT FOUND THEN RETURN; END IF;
        v_titulo := CASE WHEN p_evento = 'asignada' THEN 'Formación asignada' WHEN p_evento LIKE 'certificado|%' THEN 'Certificado por vencer' ELSE 'Recordatorio de formación' END;
        IF p_evento LIKE 'certificado|%' THEN
            SELECT format('%s · %s vence el %s', r.persona, c.nombre, to_char(v.certificado_vence, 'DD/MM/YYYY')) INTO v_cuerpo
            FROM formacion_avance v JOIN formacion_curso c USING (id_curso) WHERE v.id_asignacion = p_id AND v.id_curso = split_part(p_evento, '|', 2)::bigint LIMIT 1;
        ELSE
            v_cuerpo := format('%s · %s · hasta el %s', r.persona, r.titulo, to_char(r.fecha_limite, 'DD/MM/YYYY'));
        END IF;
        RETURN QUERY SELECT DISTINCT e.auth_user_id, v_titulo, v_cuerpo, 'personal'::text, 'Personal'::text, '/dashboard'::text
                     FROM empleados e
                     WHERE e.estado = 'activo' AND e.auth_user_id IS NOT NULL
                       AND ((r.notificar_empleado AND e.id = r.id_empleado)
                            OR (p_evento <> 'asignada' AND e.id = r.id_responsable)
                            OR ((r.notificar_jefe OR (p_evento <> 'asignada' AND r.id_responsable IS NULL))
                                AND (e.id = r.id_jefe_inmediato OR e.id IN (SELECT j.id_empleado FROM personal_jefe j WHERE j.id_personal = r.id_personal))));
        RETURN;
    END IF;
END $$;

-- Las funciones internas no se llaman desde la app; las demás, solo con sesión.
REVOKE ALL ON FUNCTION public.fn_formacion_usuario(), public.fn_formacion_exigir_permiso(), public.fn_formacion_area(bigint),
    public.fn_formacion_asignar_interno(bigint, bigint[], date, date, int, int, boolean, boolean, text, text), public.fn_formacion_recordar_interno(bigint[], text),
    public.trg_formacion_nuevo_ingreso(), public.fn_formacion_diaria() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_formacion_guardar_ruta(bigint, jsonb, jsonb), public.fn_formacion_asignar(bigint, bigint[], date, date, int, int, boolean, boolean),
    public.fn_formacion_registrar_avance(bigint, text, date, int, numeric, numeric, text, text), public.fn_formacion_ampliar_plazo(bigint, date), public.fn_formacion_recordar(bigint[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_formacion_guardar_ruta(bigint, jsonb, jsonb), public.fn_formacion_asignar(bigint, bigint[], date, date, int, int, boolean, boolean),
    public.fn_formacion_registrar_avance(bigint, text, date, int, numeric, numeric, text, text), public.fn_formacion_ampliar_plazo(bigint, date), public.fn_formacion_recordar(bigint[]) TO authenticated, service_role;

-- 8:05 Lima (13:05 UTC). Si pg_cron no está habilitado, la migración sigue y avisa.
DO $$
BEGIN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'formacion_diaria';
    PERFORM cron.schedule('formacion_diaria', '5 13 * * *', 'SELECT public.fn_formacion_diaria();');
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'pg_cron no disponible (%): habilítalo en Database > Extensions y vuelve a correr este bloque.', SQLERRM;
END $$;

NOTIFY pgrst, 'reload schema';
