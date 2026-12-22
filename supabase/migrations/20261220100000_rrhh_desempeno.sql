-- Recursos Humanos → Desempeño (plan aprobado por el usuario, 20/12/2026), etapas 0 y 1: una nota por trabajador y
-- periodo con 6 parámetros (asistencia, productividad, calidad, seguridad, competencias y formación) y pesos por grupo.
--  - desempeno_grupo: pesos (suman 100), frecuencia y cobertura mínima de Obreros, Oficina y Jefaturas.
--  - desempeno_evaluacion: la evaluación. Guarda COPIA de pesos, notas y detalle: al cerrarla nada la altera después.
--    Un parámetro sin registros queda «sin información» (puntaje null), nunca en 0 ni en 100. Si la suma de pesos con
--    información no llega a la cobertura mínima, no hay nota final (puntaje null = incompleta).
--  - Productividad, calidad y seguridad aún no tienen registro en el ERP (etapas 3 a 5): siempre «sin información».
--  - personal.grupo_desempeno: grupo puesto a mano; null = lo deduce la app por cargo y régimen.
--  - rrhh_competencia: a qué grupos se aplica (grupos) y qué significa cada nota de 1 a 5 (escala). Las que ya se miden
--    con datos (calidad, normas y puntualidad) no se aplican en Desempeño; siguen igual en Evaluaciones.
--  - Evalúa el jefe inmediato (con ver_rrhh_desempeno) o RR. HH. (aprobar_evaluaciones); nadie se evalúa a sí mismo,
--    salvo un administrador. Se escribe solo por las funciones.
-- Requiere 20261217120000, 20261219110000 y 20261219140000. No modifica datos de trabajadores. Idempotente.

-- ───────────── Columnas nuevas en tablas existentes ─────────────
ALTER TABLE public.personal ADD COLUMN IF NOT EXISTS grupo_desempeno text
    CHECK (grupo_desempeno IS NULL OR grupo_desempeno IN ('obrero', 'oficina', 'jefatura'));

DO $$
BEGIN
    -- Solo la primera vez: al repetir la migración no se pisa lo que RR. HH. haya cambiado.
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'rrhh_competencia' AND column_name = 'grupos') THEN
        ALTER TABLE public.rrhh_competencia
            ADD COLUMN grupos text[] NOT NULL DEFAULT '{obrero,oficina,jefatura}' CHECK (grupos <@ '{obrero,oficina,jefatura}'::text[]),
            ADD COLUMN escala text[] NOT NULL DEFAULT '{}' CHECK (cardinality(escala) IN (0, 5));
        UPDATE public.rrhh_competencia c SET grupos = v.grupos::text[], escala = v.escala
        FROM (VALUES
            ('Dominio Técnico', '{obrero,oficina,jefatura}', ARRAY[
                'No conoce las tareas básicas de su puesto.', 'Necesita ayuda constante para su trabajo habitual.',
                'Hace solo lo habitual; pide apoyo en lo nuevo.', 'Resuelve sin ayuda casi todo lo de su puesto.',
                'Domina su especialidad y enseña a los demás.']),
            ('Uso de Software', '{oficina}', ARRAY[
                'No usa las herramientas del puesto.', 'Las usa con errores frecuentes o mucha ayuda.',
                'Las usa bien en lo habitual.', 'Las aprovecha para trabajar mejor y más rápido.',
                'Las domina y ayuda a otros a usarlas.']),
            ('Resolución de Problemas', '{obrero,oficina,jefatura}', ARRAY[
                'No avisa de los problemas.', 'Avisa tarde o sin información.',
                'Avisa a tiempo y pide indicaciones.', 'Avisa y propone una solución que funciona.',
                'Se anticipa y evita que el problema ocurra.']),
            ('Innovación y Mejora', '{oficina,jefatura}', ARRAY[
                'Rechaza cualquier cambio.', 'Cambia solo cuando se le exige.',
                'Acepta las mejoras que se le proponen.', 'Propone mejoras útiles de vez en cuando.',
                'Propone y pone en marcha mejoras con resultados.']),
            ('Trabajo en Equipo', '{obrero,oficina,jefatura}', ARRAY[
                'Genera conflictos o no colabora.', 'Colabora solo si se lo ordenan.',
                'Colabora cuando se lo piden.', 'Ofrece ayuda y coordina bien con los demás.',
                'Mejora el resultado de todo el equipo.']),
            ('Comunicación', '{obrero,oficina,jefatura}', ARRAY[
                'No informa lo que los demás necesitan saber.', 'Informa tarde o de forma confusa.',
                'Informa lo necesario cuando se lo piden.', 'Informa con claridad y a tiempo.',
                'Explica lo difícil con claridad y escucha a los demás.']),
            ('Liderazgo', '{jefatura}', ARRAY[
                'Su equipo trabaja sin dirección.', 'Da indicaciones poco claras o cambia sin avisar.',
                'Reparte el trabajo y controla que se cumpla.', 'Orienta, corrige y reconoce a su equipo.',
                'Forma personas capaces de reemplazarlo.']),
            ('Responsabilidad', '{obrero,oficina,jefatura}', ARRAY[
                'Deja tareas sin hacer y no avisa.', 'Necesita supervisión constante para cumplir.',
                'Cumple lo asignado con seguimiento normal.', 'Cumple sin que haya que recordárselo.',
                'Asume el resultado completo, incluso ante imprevistos.']),
            ('Adaptabilidad', '{obrero,oficina,jefatura}', ARRAY[
                'No acepta cambios de tarea o de lugar.', 'Se adapta con mucha dificultad.',
                'Se adapta con un tiempo razonable.', 'Se adapta rápido y sin bajar su rendimiento.',
                'Se adapta rápido y ayuda a otros a hacerlo.'])
        ) AS v(nombre, grupos, escala) WHERE c.nombre = v.nombre;
        UPDATE public.rrhh_competencia SET grupos = '{}' WHERE nombre IN ('Calidad de Entregables', 'Cumplimiento de Normas', 'Puntualidad y Asistencia');
    END IF;
END $$;

-- ───────────── Pesos por grupo ─────────────
CREATE TABLE IF NOT EXISTS public.desempeno_grupo (
    grupo text PRIMARY KEY CHECK (grupo IN ('obrero', 'oficina', 'jefatura')),
    frecuencia text NOT NULL CHECK (frecuencia IN ('mensual', 'trimestral')),
    asistencia smallint NOT NULL CHECK (asistencia >= 0),
    productividad smallint NOT NULL CHECK (productividad >= 0),
    calidad smallint NOT NULL CHECK (calidad >= 0),
    seguridad smallint NOT NULL CHECK (seguridad >= 0),
    competencias smallint NOT NULL CHECK (competencias >= 0),
    formacion smallint NOT NULL CHECK (formacion >= 0),
    cobertura_minima smallint NOT NULL DEFAULT 70 CHECK (cobertura_minima BETWEEN 1 AND 100),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT desempeno_grupo_suma_100 CHECK (asistencia + productividad + calidad + seguridad + competencias + formacion = 100)
);
INSERT INTO public.desempeno_grupo (grupo, frecuencia, asistencia, productividad, calidad, seguridad, competencias, formacion) VALUES
    ('obrero', 'mensual', 20, 30, 20, 20, 5, 5),
    ('oficina', 'trimestral', 10, 35, 25, 5, 15, 10),
    ('jefatura', 'trimestral', 5, 40, 15, 15, 20, 5)
ON CONFLICT (grupo) DO NOTHING;

-- ───────────── Evaluaciones ─────────────
CREATE TABLE IF NOT EXISTS public.desempeno_evaluacion (
    id_desempeno bigserial PRIMARY KEY,
    id_personal bigint NOT NULL REFERENCES public.personal (id_personal) ON DELETE CASCADE,
    grupo text NOT NULL CHECK (grupo IN ('obrero', 'oficina', 'jefatura')),
    cargo varchar(150),
    area varchar(20),
    frecuencia text NOT NULL CHECK (frecuencia IN ('mensual', 'trimestral')),
    periodo varchar(7) NOT NULL CHECK (periodo ~ '^\d{4}-(0[1-9]|1[0-2]|T[1-4])$'), -- 'AAAA-MM' o 'AAAA-T1'…'AAAA-T4'
    inicio date NOT NULL,
    fin date NOT NULL,
    -- [{clave, peso, sugerido, puntaje, motivo, detalle}], una por parámetro.
    parametros jsonb NOT NULL CHECK (jsonb_typeof(parametros) = 'array'),
    -- [{id_competencia, nombre, calificacion 0–5, nivel}]: 0 = sin calificar; nivel = lo que significaba esa nota.
    competencias jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(competencias) = 'array'),
    comentario varchar(2000),
    cobertura smallint NOT NULL DEFAULT 0,
    cobertura_minima smallint NOT NULL,
    puntaje numeric(4, 1),
    estado text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'cerrada', 'baja')),
    estado_previo text,
    evaluador varchar(150) NOT NULL,
    cerrada_en timestamptz,
    historial jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{texto, usuario, fecha}]
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS desempeno_evaluacion_unica ON public.desempeno_evaluacion (id_personal, periodo) WHERE estado <> 'baja';
CREATE INDEX IF NOT EXISTS desempeno_evaluacion_periodo_idx ON public.desempeno_evaluacion (periodo);

-- ───────────── Acceso ─────────────
ALTER TABLE public.desempeno_grupo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.desempeno_evaluacion ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.desempeno_grupo, public.desempeno_evaluacion FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.desempeno_grupo TO authenticated;
GRANT SELECT, DELETE ON public.desempeno_evaluacion TO authenticated;
GRANT ALL ON public.desempeno_grupo, public.desempeno_evaluacion TO service_role;

DROP POLICY IF EXISTS desempeno_grupo_leer ON public.desempeno_grupo;
CREATE POLICY desempeno_grupo_leer ON public.desempeno_grupo FOR SELECT TO authenticated
    USING (tiene_permiso('ver_rrhh_desempeno') OR tiene_permiso('aprobar_evaluaciones'));
DROP POLICY IF EXISTS desempeno_grupo_editar ON public.desempeno_grupo;
CREATE POLICY desempeno_grupo_editar ON public.desempeno_grupo FOR UPDATE TO authenticated
    USING (tiene_permiso('aprobar_evaluaciones')) WITH CHECK (tiene_permiso('aprobar_evaluaciones'));
DROP POLICY IF EXISTS desempeno_evaluacion_leer ON public.desempeno_evaluacion;
CREATE POLICY desempeno_evaluacion_leer ON public.desempeno_evaluacion FOR SELECT TO authenticated
    USING (tiene_permiso('ver_rrhh_desempeno') OR tiene_permiso('aprobar_evaluaciones'));
DROP POLICY IF EXISTS desempeno_evaluacion_borrar ON public.desempeno_evaluacion;
CREATE POLICY desempeno_evaluacion_borrar ON public.desempeno_evaluacion FOR DELETE TO authenticated USING (is_admin() AND estado = 'baja');
DROP POLICY IF EXISTS rrhh_competencia_leer_desempeno ON public.rrhh_competencia;
CREATE POLICY rrhh_competencia_leer_desempeno ON public.rrhh_competencia FOR SELECT TO authenticated USING (tiene_permiso('ver_rrhh_desempeno'));

UPDATE public.permisos SET descripcion = 'Ver Recursos Humanos → Desempeño (notas del personal) y evaluar a quienes tiene a cargo' WHERE nombre = 'ver_rrhh_desempeno';

-- Días corregidos en el tareo y feriados: ahora también para quien entra a Desempeño.
CREATE OR REPLACE FUNCTION public.fn_rrhh_dias_corregidos(p_id_personal integer, p_desde date, p_hasta date)
RETURNS TABLE (fecha date, estado text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT DISTINCT ON (x.fecha) x.fecha, x.estado
    FROM (
        SELECT a.fecha, a.estado::text AS estado, CASE WHEN a.estado = 'asistio' THEN 1 ELSE 2 END AS orden
        FROM tareo_ajuste a
        WHERE a.id_personal = p_id_personal
        UNION ALL
        SELECT f.fecha, 'feriado', 3
        FROM tareo_feriado f
        WHERE f.id_centro_costo IS NULL
           OR f.id_centro_costo = (SELECT p.id_centro_costo FROM personal p WHERE p.id_personal = p_id_personal)
    ) x
    WHERE x.fecha BETWEEN p_desde AND p_hasta
      AND (tiene_permiso('ver_rrhh_evaluaciones') OR tiene_permiso('aprobar_evaluaciones') OR tiene_permiso('ver_rrhh_desempeno'))
    ORDER BY x.fecha, x.orden, x.estado
$$;

-- ───────────── Funciones ─────────────
CREATE OR REPLACE FUNCTION public.fn_desempeno_puede_evaluar(p_personal bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT is_admin() OR (
        (tiene_permiso('aprobar_evaluaciones') OR (tiene_permiso('ver_rrhh_desempeno') AND fn_es_jefe_de(p_personal)))
        AND NOT EXISTS (SELECT 1 FROM personal p JOIN empleados e ON e.id = p.id_empleado WHERE p.id_personal = p_personal AND e.auth_user_id = auth.uid())
    );
$$;

-- Formación del periodo: cursos obligatorios con plazo vencido en él, terminados en él o atrasados de antes.
-- A tiempo 100, terminado tarde 50, sin terminar 0. Lo que aún no vence no cuenta. Sin cursos: puntaje null.
CREATE OR REPLACE FUNCTION public.fn_desempeno_formacion(p_personal bigint, p_desde date, p_hasta date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    WITH cursos AS (
        SELECT v.fecha_limite, (v.resultado = 'aprobado' AND v.fecha_fin <= p_hasta) AS hecho, v.fecha_fin
        FROM formacion_avance v JOIN formacion_asignacion a USING (id_asignacion)
        WHERE a.id_personal = p_personal AND a.estado = 'activa' AND v.obligatoria
          AND (tiene_permiso('ver_rrhh_desempeno') OR tiene_permiso('aprobar_evaluaciones'))
    ), contados AS (
        SELECT CASE WHEN hecho AND fecha_fin <= fecha_limite THEN 100 WHEN hecho THEN 50 ELSE 0 END AS nota
        FROM cursos
        WHERE CASE WHEN hecho THEN fecha_fin >= p_desde
                   ELSE fecha_limite <= p_hasta AND fecha_limite < (now() AT TIME ZONE 'America/Lima')::date END
    )
    SELECT jsonb_build_object('a_tiempo', count(*) FILTER (WHERE nota = 100), 'tarde', count(*) FILTER (WHERE nota = 50),
        'sin_terminar', count(*) FILTER (WHERE nota = 0), 'puntaje', round(avg(nota), 1)) FROM contados;
$$;

-- Guarda el borrador y, si p_cerrar, la cierra. p: {id_personal, grupo, periodo, cargo, area, comentario,
--   asistencia: {sugerido, detalle}, ajustes: {asistencia|formacion: {puntaje, motivo}}, competencias: [{id_competencia, calificacion}]}
-- Pesos, competencias, formación y nota final los calcula la base.
CREATE OR REPLACE FUNCTION public.fn_desempeno_guardar(p jsonb, p_cerrar boolean DEFAULT false) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_personal bigint := (p->>'id_personal')::bigint;
    v_periodo text := p->>'periodo';
    v_usuario text := fn_formacion_usuario();
    v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
    g desempeno_grupo;
    ev desempeno_evaluacion;
    v_inicio date; v_fin date;
    v_comp jsonb; v_param jsonb := '[]'::jsonb; v_form jsonb;
    v_clave text; v_peso numeric; v_sug numeric; v_nota numeric; v_motivo text; v_det text;
    v_suma numeric := 0; v_cob numeric := 0; v_faltan integer;
    v_hist jsonb := '[]'::jsonb;
    v_id bigint;
BEGIN
    IF NOT fn_desempeno_puede_evaluar(v_personal) THEN
        RAISE EXCEPTION 'Solo el jefe inmediato del trabajador o RR. HH. puede evaluarlo, y nadie puede evaluarse a sí mismo.' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO g FROM desempeno_grupo WHERE grupo = p->>'grupo';
    IF NOT FOUND THEN RAISE EXCEPTION 'El grupo de evaluación no es válido.'; END IF;

    IF g.frecuencia = 'mensual' AND v_periodo ~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
        v_inicio := (v_periodo || '-01')::date;
        v_fin := (v_inicio + interval '1 month - 1 day')::date;
    ELSIF g.frecuencia = 'trimestral' AND v_periodo ~ '^\d{4}-T[1-4]$' THEN
        v_inicio := make_date(left(v_periodo, 4)::int, right(v_periodo, 1)::int * 3 - 2, 1);
        v_fin := (v_inicio + interval '3 months - 1 day')::date;
    ELSE
        RAISE EXCEPTION 'El periodo no corresponde a la frecuencia del grupo.';
    END IF;
    IF v_inicio > v_hoy THEN RAISE EXCEPTION 'Ese periodo todavía no empieza.'; END IF;

    SELECT * INTO ev FROM desempeno_evaluacion WHERE id_personal = v_personal AND periodo = v_periodo AND estado <> 'baja' FOR UPDATE;
    IF ev.estado = 'cerrada' THEN RAISE EXCEPTION 'Esta evaluación ya está cerrada. RR. HH. puede reabrirla.'; END IF;

    -- Competencias vigentes del grupo, con la calificación enviada.
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id_competencia', x.id_competencia, 'nombre', x.nombre, 'calificacion', x.cal, 'nivel', CASE WHEN x.cal > 0 THEN x.escala[x.cal] END) ORDER BY x.tipo DESC, x.orden, x.nombre), '[]'::jsonb),
           round(avg(NULLIF(x.cal, 0)) / 5 * 100, 1), count(*) FILTER (WHERE x.cal = 0)
      INTO v_comp, v_nota, v_faltan
    FROM (
        SELECT c.*, LEAST(5, GREATEST(0, COALESCE((SELECT (e->>'calificacion')::int FROM jsonb_array_elements(COALESCE(p->'competencias', '[]'::jsonb)) e
                                                  WHERE (e->>'id_competencia')::bigint = c.id_competencia LIMIT 1), 0))) AS cal
        FROM rrhh_competencia c WHERE c.activo AND g.grupo = ANY (c.grupos)
    ) x;
    v_form := fn_desempeno_formacion(v_personal, v_inicio, v_fin);

    FOREACH v_clave IN ARRAY ARRAY['asistencia', 'productividad', 'calidad', 'seguridad', 'competencias', 'formacion'] LOOP
        v_peso := (to_jsonb(g)->>v_clave)::numeric;
        v_motivo := NULL; v_det := NULL;
        v_sug := CASE v_clave
            WHEN 'asistencia' THEN round((p#>>'{asistencia,sugerido}')::numeric, 1)
            WHEN 'competencias' THEN v_nota
            WHEN 'formacion' THEN (v_form->>'puntaje')::numeric END;
        IF v_sug NOT BETWEEN 0 AND 100 THEN RAISE EXCEPTION 'La nota de % debe estar entre 0 y 100.', v_clave; END IF;
        DECLARE v_final numeric := v_sug; v_aj numeric;
        BEGIN
            IF v_clave IN ('asistencia', 'formacion') THEN
                v_aj := round(NULLIF(p#>>ARRAY['ajustes', v_clave, 'puntaje'], '')::numeric, 1);
                IF v_aj IS NOT NULL AND v_aj IS DISTINCT FROM v_sug THEN
                    v_motivo := NULLIF(left(btrim(p#>>ARRAY['ajustes', v_clave, 'motivo']), 500), '');
                    IF v_sug IS NULL THEN RAISE EXCEPTION 'No se puede poner nota a un parámetro sin información.'; END IF;
                    IF v_aj NOT BETWEEN 0 AND 100 THEN RAISE EXCEPTION 'La nota ajustada debe estar entre 0 y 100.'; END IF;
                    IF v_motivo IS NULL THEN RAISE EXCEPTION 'Escribe el motivo del ajuste de la nota.'; END IF;
                    v_final := v_aj;
                END IF;
                v_det := CASE WHEN v_clave = 'asistencia' THEN left(p#>>'{asistencia,detalle}', 500)
                    WHEN v_sug IS NOT NULL THEN format('%s a tiempo, %s con retraso, %s sin terminar', v_form->>'a_tiempo', v_form->>'tarde', v_form->>'sin_terminar') END;
            END IF;
            IF v_final IS NOT NULL THEN
                v_cob := v_cob + v_peso;
                v_suma := v_suma + v_peso * v_final;
            END IF;
            v_param := v_param || jsonb_build_object('clave', v_clave, 'peso', v_peso, 'sugerido', v_sug, 'puntaje', v_final, 'motivo', v_motivo, 'detalle', v_det);
        END;
    END LOOP;

    IF p_cerrar THEN
        IF v_fin > v_hoy THEN RAISE EXCEPTION 'El periodo termina el %. Hasta ese día solo se puede guardar el borrador.', to_char(v_fin, 'DD/MM/YYYY'); END IF;
        IF v_faltan > 0 THEN RAISE EXCEPTION 'Faltan calificar % competencias.', v_faltan; END IF;
    END IF;

    IF ev.id_desempeno IS NULL THEN v_hist := jsonb_build_array(jsonb_build_object('texto', 'Evaluación creada', 'usuario', v_usuario, 'fecha', now())); END IF;
    IF p_cerrar THEN v_hist := v_hist || jsonb_build_object('texto', 'Evaluación cerrada', 'usuario', v_usuario, 'fecha', now()); END IF;

    IF ev.id_desempeno IS NULL THEN
        INSERT INTO desempeno_evaluacion (id_personal, grupo, frecuencia, periodo, inicio, fin, parametros, cobertura_minima, evaluador)
        VALUES (v_personal, g.grupo, g.frecuencia, v_periodo, v_inicio, v_fin, v_param, g.cobertura_minima, v_usuario) RETURNING id_desempeno INTO v_id;
    ELSE
        v_id := ev.id_desempeno;
    END IF;
    UPDATE desempeno_evaluacion SET
        grupo = g.grupo, frecuencia = g.frecuencia, cargo = NULLIF(left(btrim(p->>'cargo'), 150), ''), area = NULLIF(left(p->>'area', 20), ''),
        parametros = v_param, competencias = v_comp, comentario = NULLIF(left(btrim(p->>'comentario'), 2000), ''),
        cobertura = v_cob, cobertura_minima = g.cobertura_minima,
        puntaje = CASE WHEN v_cob >= g.cobertura_minima AND v_cob > 0 THEN round(v_suma / v_cob, 1) END,
        estado = CASE WHEN p_cerrar THEN 'cerrada' ELSE 'borrador' END, cerrada_en = CASE WHEN p_cerrar THEN now() END,
        evaluador = v_usuario, historial = historial || v_hist, updated_at = now()
    WHERE id_desempeno = v_id;
    RETURN v_id;
EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Otra persona acaba de crear la evaluación de este trabajador en ese periodo. Recarga la página.';
END $$;

-- Reabrir (RR. HH., con motivo), dar de baja (RR. HH., o el evaluador si es borrador) y restaurar (administrador).
CREATE OR REPLACE FUNCTION public.fn_desempeno_cambiar_estado(p_id bigint, p_accion text, p_motivo text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    ev desempeno_evaluacion;
    v_motivo text := NULLIF(left(btrim(p_motivo), 500), '');
    v_texto text;
BEGIN
    SELECT * INTO ev FROM desempeno_evaluacion WHERE id_desempeno = p_id FOR UPDATE;
    IF NOT FOUND OR NOT (tiene_permiso('ver_rrhh_desempeno') OR tiene_permiso('aprobar_evaluaciones')) THEN
        RAISE EXCEPTION 'La evaluación no existe o no tienes permiso.' USING ERRCODE = '42501';
    END IF;
    IF p_accion = 'reabrir' AND ev.estado = 'cerrada' THEN
        IF NOT (tiene_permiso('aprobar_evaluaciones') AND fn_desempeno_puede_evaluar(ev.id_personal)) THEN RAISE EXCEPTION 'Solo RR. HH. puede reabrir una evaluación, y nadie la suya.' USING ERRCODE = '42501'; END IF;
        IF v_motivo IS NULL THEN RAISE EXCEPTION 'Escribe el motivo para reabrirla.'; END IF;
        UPDATE desempeno_evaluacion SET estado = 'borrador', cerrada_en = NULL WHERE id_desempeno = p_id;
        v_texto := 'Evaluación reabierta: ' || v_motivo;
    ELSIF p_accion = 'baja' AND ev.estado <> 'baja' THEN
        IF NOT (fn_desempeno_puede_evaluar(ev.id_personal) AND (ev.estado = 'borrador' OR tiene_permiso('aprobar_evaluaciones'))) THEN
            RAISE EXCEPTION 'No puedes dar de baja esta evaluación.' USING ERRCODE = '42501';
        END IF;
        UPDATE desempeno_evaluacion SET estado_previo = estado, estado = 'baja' WHERE id_desempeno = p_id;
        v_texto := 'Dada de baja';
    ELSIF p_accion = 'restaurar' AND ev.estado = 'baja' THEN
        IF NOT is_admin() THEN RAISE EXCEPTION 'Solo un administrador puede restaurar.' USING ERRCODE = '42501'; END IF;
        IF EXISTS (SELECT 1 FROM desempeno_evaluacion WHERE id_personal = ev.id_personal AND periodo = ev.periodo AND estado <> 'baja') THEN
            RAISE EXCEPTION 'Este trabajador ya tiene otra evaluación en ese periodo.';
        END IF;
        UPDATE desempeno_evaluacion SET estado = COALESCE(estado_previo, 'borrador'), estado_previo = NULL WHERE id_desempeno = p_id;
        v_texto := 'Restaurada';
    ELSE
        RAISE EXCEPTION 'La evaluación ya cambió de estado. Recarga la página.';
    END IF;
    UPDATE desempeno_evaluacion SET historial = historial || jsonb_build_object('texto', v_texto, 'usuario', fn_formacion_usuario(), 'fecha', now()), updated_at = now() WHERE id_desempeno = p_id;
END $$;

REVOKE ALL ON FUNCTION public.fn_rrhh_dias_corregidos(integer, date, date), public.fn_desempeno_puede_evaluar(bigint), public.fn_desempeno_formacion(bigint, date, date),
    public.fn_desempeno_guardar(jsonb, boolean), public.fn_desempeno_cambiar_estado(bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_rrhh_dias_corregidos(integer, date, date), public.fn_desempeno_puede_evaluar(bigint), public.fn_desempeno_formacion(bigint, date, date),
    public.fn_desempeno_guardar(jsonb, boolean), public.fn_desempeno_cambiar_estado(bigint, text, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
