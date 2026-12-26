-- Recursos Humanos → Formación → «Mis cursos» (diseño de la clienta, 22/12/2026): cada trabajador ve los cursos que
-- CONSTRUNI le asignó y los organiza: horarios por día, actividades pendientes (una por lección del curso, más las
-- que agregue) con fecha programada y fecha límite, y las marca como hechas. El avance del curso (avance_pct) se
-- calcula con las lecciones hechas; aprobar o desaprobar sigue siendo de RR. HH. (fn_formacion_registrar_avance).
--  - formacion_curso.imagen: foto del curso para las tarjetas.
--  - formacion_horario / formacion_actividad: por etapa asignada (formacion_avance). La app no escribe directo:
--    fn_formacion_guardar_planificacion valida que sea el propio trabajador o alguien con ver_rrhh_formacion.
--  - fn_formacion_mis_cursos: lo que ve el trabajador (aunque no tenga permiso de Formación), solo de su ficha.
--  - fn_formacion_guardar_niveles ahora conserva los niveles y lecciones que vienen con su id: editar el curso ya no
--    borra el avance de quienes lo están llevando.
-- Requiere 20261224100000_rrhh_formacion_niveles. Idempotente.

ALTER TABLE public.formacion_curso ADD COLUMN IF NOT EXISTS imagen varchar(500);
ALTER TABLE public.formacion_curso DROP CONSTRAINT IF EXISTS formacion_curso_imagen_check;
ALTER TABLE public.formacion_curso ADD CONSTRAINT formacion_curso_imagen_check CHECK (imagen IS NULL OR imagen ~ '^(/[A-Za-z0-9._-]+|https://\S+)$');

-- Reordenar niveles y lecciones conservando su id: el orden se valida al final de la transacción.
DO $$
BEGIN
    ALTER TABLE public.formacion_curso_nivel DROP CONSTRAINT IF EXISTS formacion_curso_nivel_id_curso_orden_key;
    ALTER TABLE public.formacion_curso_nivel ADD CONSTRAINT formacion_curso_nivel_id_curso_orden_key UNIQUE (id_curso, orden) DEFERRABLE INITIALLY DEFERRED;
    ALTER TABLE public.formacion_curso_leccion DROP CONSTRAINT IF EXISTS formacion_curso_leccion_id_nivel_orden_key;
    ALTER TABLE public.formacion_curso_leccion ADD CONSTRAINT formacion_curso_leccion_id_nivel_orden_key UNIQUE (id_nivel, orden) DEFERRABLE INITIALLY DEFERRED;
END $$;

CREATE TABLE IF NOT EXISTS public.formacion_horario (
    id_horario bigserial PRIMARY KEY,
    id_avance bigint NOT NULL REFERENCES public.formacion_avance (id_avance) ON DELETE CASCADE,
    dia smallint NOT NULL CHECK (dia BETWEEN 1 AND 7), -- 1 = lunes … 7 = domingo
    frecuencia varchar(10) NOT NULL DEFAULT 'semanal' CHECK (frecuencia IN ('semanal', 'quincenal', 'mensual')),
    desde time NOT NULL,
    hasta time NOT NULL,
    CHECK (hasta > desde)
);
CREATE INDEX IF NOT EXISTS formacion_horario_avance_idx ON public.formacion_horario (id_avance);

CREATE TABLE IF NOT EXISTS public.formacion_actividad (
    id_actividad bigserial PRIMARY KEY,
    id_avance bigint NOT NULL REFERENCES public.formacion_avance (id_avance) ON DELETE CASCADE,
    id_leccion bigint REFERENCES public.formacion_curso_leccion (id_leccion) ON DELETE CASCADE, -- NULL = agregada por el trabajador
    titulo varchar(150),
    orden smallint NOT NULL DEFAULT 0,
    fecha_programada date,
    fecha_limite date,
    hecha_at timestamptz,
    CHECK (id_leccion IS NOT NULL OR btrim(COALESCE(titulo, '')) <> ''),
    UNIQUE (id_avance, id_leccion)
);
CREATE INDEX IF NOT EXISTS formacion_actividad_avance_idx ON public.formacion_actividad (id_avance);
CREATE INDEX IF NOT EXISTS formacion_actividad_leccion_idx ON public.formacion_actividad (id_leccion);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['formacion_horario', 'formacion_actividad'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
        EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
        EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_leer', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (tiene_permiso(''ver_rrhh_formacion''))', t || '_leer', t);
    END LOOP;
END $$;

-- ───────────── Quién es el usuario ─────────────
/** Ficha de Personal (vigente) enlazada al usuario actual del ERP. */
CREATE OR REPLACE FUNCTION public.fn_formacion_mi_personal() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p.id_personal FROM personal p JOIN empleados e ON e.id = p.id_empleado
    WHERE e.auth_user_id = auth.uid() AND auth.uid() IS NOT NULL AND p.estado <> 'baja' ORDER BY p.id_personal LIMIT 1;
$$;

-- ───────────── Lo que ve el trabajador ─────────────
-- p_personal NULL = mis cursos. Con un id, solo quien tiene ver_rrhh_formacion (o es esa persona).
CREATE OR REPLACE FUNCTION public.fn_formacion_mis_cursos(p_personal bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_yo bigint := fn_formacion_mi_personal();
    v_per bigint := COALESCE(p_personal, v_yo);
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Inicia sesión.' USING ERRCODE = '42501'; END IF;
    IF v_per IS NULL THEN RAISE EXCEPTION 'Tu usuario no está enlazado a una ficha de Personal. Pide a RR. HH. que la enlace.'; END IF;
    IF v_per IS DISTINCT FROM v_yo AND NOT tiene_permiso('ver_rrhh_formacion') THEN
        RAISE EXCEPTION 'Solo puedes ver tus propios cursos.' USING ERRCODE = '42501';
    END IF;
    RETURN COALESCE((
        SELECT jsonb_agg(x ORDER BY x.orden_estado, x.fecha_limite, x.id_avance)
        FROM (
            SELECT v.id_avance, a.id_asignacion, a.titulo AS asignacion, v.orden, v.fecha_inicio, v.fecha_limite, v.resultado, v.avance_pct, v.nota,
                   v.fecha_fin, v.certificado_url,
                   CASE v.resultado WHEN 'en_curso' THEN 0 WHEN 'pendiente' THEN 1 WHEN 'desaprobado' THEN 2 ELSE 3 END AS orden_estado,
                   -- Bloqueada: la ruta exige aprobar antes la etapa previa.
                   (a.respetar_orden AND v.requisito IS NOT NULL AND EXISTS (
                       SELECT 1 FROM formacion_avance r WHERE r.id_asignacion = v.id_asignacion AND r.orden = v.requisito AND r.resultado <> 'aprobado')) AS bloqueada,
                   jsonb_build_object('id_curso', c.id_curso, 'codigo', c.codigo, 'nombre', c.nombre, 'categoria', c.categoria, 'modalidad', c.modalidad,
                       'horas', c.horas, 'imagen', c.imagen, 'materiales', c.materiales, 'enlace', c.enlace, 'lugar', c.lugar, 'descripcion', c.descripcion,
                       'requiere_evaluacion', c.requiere_evaluacion, 'nota_minima', c.nota_minima) AS curso,
                   COALESCE((SELECT jsonb_agg(jsonb_build_object('id_leccion', l.id_leccion, 'nivel', n.orden, 'nivel_titulo', n.titulo, 'orden', l.orden,
                                 'tipo', l.tipo, 'titulo', l.titulo, 'xp', l.xp, 'enlace', l.enlace) ORDER BY n.orden, l.orden)
                             FROM formacion_curso_nivel n JOIN formacion_curso_leccion l USING (id_nivel) WHERE n.id_curso = c.id_curso), '[]'::jsonb) AS lecciones,
                   COALESCE((SELECT jsonb_agg(jsonb_build_object('dia', h.dia, 'frecuencia', h.frecuencia, 'desde', to_char(h.desde, 'HH24:MI'), 'hasta', to_char(h.hasta, 'HH24:MI'))
                                 ORDER BY h.dia, h.desde, h.id_horario)
                             FROM formacion_horario h WHERE h.id_avance = v.id_avance), '[]'::jsonb) AS horarios,
                   COALESCE((SELECT jsonb_agg(jsonb_build_object('id_leccion', t.id_leccion, 'titulo', t.titulo, 'orden', t.orden, 'fecha_programada', t.fecha_programada,
                                 'fecha_limite', t.fecha_limite, 'hecha_at', t.hecha_at) ORDER BY t.orden, t.id_actividad)
                             FROM formacion_actividad t WHERE t.id_avance = v.id_avance), '[]'::jsonb) AS actividades
            FROM formacion_avance v
            JOIN formacion_asignacion a ON a.id_asignacion = v.id_asignacion
            JOIN formacion_curso c ON c.id_curso = v.id_curso
            WHERE a.id_personal = v_per AND a.estado = 'activa'
        ) x
    ), '[]'::jsonb);
END $$;

-- ───────────── Organizar curso ─────────────
-- p_horarios: [{dia, frecuencia, desde 'HH:MI', hasta 'HH:MI'}]
-- p_actividades: [{id_leccion | titulo, fecha_programada, fecha_limite, hecha}] en el orden de la lista. Reemplaza lo anterior.
CREATE OR REPLACE FUNCTION public.fn_formacion_guardar_planificacion(p_avance bigint, p_horarios jsonb, p_actividades jsonb) RETURNS smallint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v formacion_avance;
    a formacion_asignacion;
    c formacion_curso;
    x jsonb;
    v_orden int := 0;
    v_total int;
    v_hechas int;
    v_pct smallint;
    v_bloq boolean;
    v_previas jsonb; -- cuándo se marcó cada actividad ya hecha (se conserva al volver a guardar)
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Inicia sesión.' USING ERRCODE = '42501'; END IF;
    SELECT * INTO v FROM formacion_avance WHERE id_avance = p_avance FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El curso asignado no existe.'; END IF;
    SELECT * INTO a FROM formacion_asignacion WHERE id_asignacion = v.id_asignacion;
    IF a.id_personal IS DISTINCT FROM fn_formacion_mi_personal() AND NOT tiene_permiso('ver_rrhh_formacion') THEN
        RAISE EXCEPTION 'Solo puedes organizar tus propios cursos.' USING ERRCODE = '42501';
    END IF;
    IF a.estado <> 'activa' THEN RAISE EXCEPTION 'La asignación fue dada de baja.'; END IF;
    SELECT * INTO c FROM formacion_curso WHERE id_curso = v.id_curso;
    IF jsonb_typeof(COALESCE(p_horarios, '[]'::jsonb)) <> 'array' OR jsonb_typeof(COALESCE(p_actividades, '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'Datos no válidos.'; END IF;
    IF jsonb_array_length(COALESCE(p_horarios, '[]'::jsonb)) > 14 THEN RAISE EXCEPTION 'Puedes registrar hasta 14 horarios por curso.'; END IF;
    IF jsonb_array_length(COALESCE(p_actividades, '[]'::jsonb)) > 80 THEN RAISE EXCEPTION 'Puedes registrar hasta 80 actividades por curso.'; END IF;
    v_bloq := a.respetar_orden AND v.requisito IS NOT NULL AND EXISTS (
        SELECT 1 FROM formacion_avance r WHERE r.id_asignacion = v.id_asignacion AND r.orden = v.requisito AND r.resultado <> 'aprobado');

    DELETE FROM formacion_horario WHERE id_avance = p_avance;
    INSERT INTO formacion_horario (id_avance, dia, frecuencia, desde, hasta)
    SELECT p_avance, h.dia, COALESCE(h.frecuencia, 'semanal'), h.desde, h.hasta
    FROM jsonb_to_recordset(COALESCE(p_horarios, '[]'::jsonb)) AS h(dia smallint, frecuencia text, desde time, hasta time);

    SELECT COALESCE(jsonb_agg(jsonb_build_object('id_leccion', id_leccion, 'titulo', titulo, 'hecha_at', hecha_at)), '[]'::jsonb) INTO v_previas
    FROM formacion_actividad WHERE id_avance = p_avance AND hecha_at IS NOT NULL;
    DELETE FROM formacion_actividad WHERE id_avance = p_avance;
    FOR x IN SELECT * FROM jsonb_array_elements(COALESCE(p_actividades, '[]'::jsonb)) LOOP
        v_orden := v_orden + 1;
        IF NULLIF(x->>'id_leccion', '') IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM formacion_curso_leccion l JOIN formacion_curso_nivel n USING (id_nivel) WHERE l.id_leccion = (x->>'id_leccion')::bigint AND n.id_curso = v.id_curso) THEN
            RAISE EXCEPTION 'Una actividad no es una lección de este curso. Recarga la página.';
        END IF;
        IF NULLIF(x->>'id_leccion', '') IS NULL AND btrim(COALESCE(x->>'titulo', '')) = '' THEN RAISE EXCEPTION 'La actividad % no tiene nombre.', v_orden; END IF;
        IF COALESCE((x->>'hecha')::boolean, false) AND v_bloq THEN
            RAISE EXCEPTION 'Este curso se habilita al aprobar la etapa % de la ruta.', v.requisito;
        END IF;
        INSERT INTO formacion_actividad (id_avance, id_leccion, titulo, orden, fecha_programada, fecha_limite, hecha_at)
        VALUES (p_avance, NULLIF(x->>'id_leccion', '')::bigint,
                CASE WHEN NULLIF(x->>'id_leccion', '') IS NULL THEN left(btrim(x->>'titulo'), 150) END, v_orden,
                NULLIF(x->>'fecha_programada', '')::date, NULLIF(x->>'fecha_limite', '')::date,
                CASE WHEN COALESCE((x->>'hecha')::boolean, false) THEN COALESCE(
                    (SELECT (t->>'hecha_at')::timestamptz FROM jsonb_array_elements(v_previas) t
                     WHERE (t->>'id_leccion')::bigint = NULLIF(x->>'id_leccion', '')::bigint
                        OR (t->>'id_leccion' IS NULL AND NULLIF(x->>'id_leccion', '') IS NULL AND t->>'titulo' = left(btrim(x->>'titulo'), 150)) LIMIT 1), now()) END);
    END LOOP;

    -- Avance = lecciones hechas / lecciones del curso. Sin lecciones, lo sigue registrando RR. HH.
    SELECT count(*), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM formacion_actividad t WHERE t.id_avance = p_avance AND t.id_leccion = l.id_leccion AND t.hecha_at IS NOT NULL))
    INTO v_total, v_hechas
    FROM formacion_curso_leccion l JOIN formacion_curso_nivel n USING (id_nivel) WHERE n.id_curso = v.id_curso;
    v_pct := CASE WHEN v_total > 0 THEN round(100.0 * v_hechas / v_total) ELSE v.avance_pct END;
    IF v.resultado IN ('pendiente', 'en_curso') AND v_total > 0 AND v_pct IS DISTINCT FROM v.avance_pct THEN
        UPDATE formacion_avance SET avance_pct = v_pct, resultado = CASE WHEN v_pct > 0 THEN 'en_curso' ELSE resultado END, updated_at = now() WHERE id_avance = p_avance;
        INSERT INTO formacion_evento (id_asignacion, texto, usuario)
        VALUES (v.id_asignacion, format('Avance de lecciones en «%s»: %s de %s (%s%%)', c.nombre, v_hechas, v_total, v_pct), fn_formacion_usuario());
    END IF;
    RETURN COALESCE(v_pct, v.avance_pct);
END $$;

-- ───────────── Guardar niveles conservando lo que ya existe ─────────────
-- Cada nivel y lección puede traer su id (id_nivel / id_leccion): se actualiza. Sin id se crea; los que faltan se borran.
CREATE OR REPLACE FUNCTION public.fn_formacion_guardar_niveles(p_curso bigint, p_niveles jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    n jsonb;
    l jsonb;
    v_orden int := 0;
    v_lorden int;
    v_nivel bigint;
    v_leccion bigint;
    v_niveles bigint[] := '{}';
    v_lecciones bigint[] := '{}';
BEGIN
    PERFORM fn_formacion_exigir_permiso();
    IF jsonb_typeof(COALESCE(p_niveles, '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'Los niveles no son válidos.'; END IF;
    IF jsonb_array_length(COALESCE(p_niveles, '[]'::jsonb)) > 20 THEN RAISE EXCEPTION 'Un curso admite como máximo 20 niveles.'; END IF;
    PERFORM 1 FROM formacion_curso WHERE id_curso = p_curso AND estado <> 'baja' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El curso no existe o fue dado de baja.'; END IF;

    -- Ids que se conservan: deben ser de este curso.
    FOR n IN SELECT * FROM jsonb_array_elements(COALESCE(p_niveles, '[]'::jsonb)) LOOP
        IF NULLIF(n->>'id_nivel', '') IS NOT NULL THEN
            IF NOT EXISTS (SELECT 1 FROM formacion_curso_nivel WHERE id_nivel = (n->>'id_nivel')::bigint AND id_curso = p_curso) THEN
                RAISE EXCEPTION 'Un nivel no pertenece a este curso. Recarga la página.';
            END IF;
            v_niveles := v_niveles || (n->>'id_nivel')::bigint;
        END IF;
        FOR l IN SELECT * FROM jsonb_array_elements(COALESCE(n->'lecciones', '[]'::jsonb)) LOOP
            IF NULLIF(l->>'id_leccion', '') IS NOT NULL THEN
                IF NOT EXISTS (SELECT 1 FROM formacion_curso_leccion x JOIN formacion_curso_nivel y USING (id_nivel) WHERE x.id_leccion = (l->>'id_leccion')::bigint AND y.id_curso = p_curso) THEN
                    RAISE EXCEPTION 'Una lección no pertenece a este curso. Recarga la página.';
                END IF;
                v_lecciones := v_lecciones || (l->>'id_leccion')::bigint;
            END IF;
        END LOOP;
    END LOOP;
    DELETE FROM formacion_curso_leccion x USING formacion_curso_nivel y
    WHERE x.id_nivel = y.id_nivel AND y.id_curso = p_curso AND NOT (x.id_leccion = ANY (v_lecciones));
    -- Los niveles sobrantes se borran al final: antes, sus lecciones conservadas pasan a su nuevo nivel.

    FOR n IN SELECT * FROM jsonb_array_elements(COALESCE(p_niveles, '[]'::jsonb)) LOOP
        v_orden := v_orden + 1;
        IF btrim(COALESCE(n->>'titulo', '')) = '' THEN RAISE EXCEPTION 'El nivel % no tiene nombre.', v_orden; END IF;
        IF jsonb_typeof(COALESCE(n->'lecciones', '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'Las lecciones del nivel % no son válidas.', v_orden; END IF;
        IF jsonb_array_length(COALESCE(n->'lecciones', '[]'::jsonb)) > 30 THEN RAISE EXCEPTION 'El nivel «%» tiene más de 30 lecciones.', n->>'titulo'; END IF;
        v_nivel := NULLIF(n->>'id_nivel', '')::bigint;
        IF v_nivel IS NULL THEN
            INSERT INTO formacion_curso_nivel (id_curso, orden, titulo, descripcion, personaje, personaje_nombre)
            VALUES (p_curso, v_orden, btrim(n->>'titulo'), NULLIF(btrim(COALESCE(n->>'descripcion', '')), ''),
                    NULLIF(btrim(COALESCE(n->>'personaje', '')), ''), NULLIF(btrim(COALESCE(n->>'personaje_nombre', '')), ''))
            RETURNING id_nivel INTO v_nivel;
            v_niveles := v_niveles || v_nivel;
        ELSE
            UPDATE formacion_curso_nivel SET orden = v_orden, titulo = btrim(n->>'titulo'), descripcion = NULLIF(btrim(COALESCE(n->>'descripcion', '')), ''),
                personaje = NULLIF(btrim(COALESCE(n->>'personaje', '')), ''), personaje_nombre = NULLIF(btrim(COALESCE(n->>'personaje_nombre', '')), '')
            WHERE id_nivel = v_nivel;
        END IF;
        v_lorden := 0;
        FOR l IN SELECT * FROM jsonb_array_elements(COALESCE(n->'lecciones', '[]'::jsonb)) LOOP
            v_lorden := v_lorden + 1;
            IF btrim(COALESCE(l->>'titulo', '')) = '' THEN RAISE EXCEPTION 'La lección % del nivel «%» no tiene nombre.', v_lorden, n->>'titulo'; END IF;
            v_leccion := NULLIF(l->>'id_leccion', '')::bigint;
            IF v_leccion IS NULL THEN
                INSERT INTO formacion_curso_leccion (id_nivel, orden, tipo, titulo, xp, duracion_min, enlace, descripcion)
                VALUES (v_nivel, v_lorden, l->>'tipo', btrim(l->>'titulo'), COALESCE(NULLIF(l->>'xp', '')::int, 0),
                        NULLIF(l->>'duracion_min', '')::int, NULLIF(btrim(COALESCE(l->>'enlace', '')), ''), NULLIF(btrim(COALESCE(l->>'descripcion', '')), ''));
            ELSE
                UPDATE formacion_curso_leccion SET id_nivel = v_nivel, orden = v_lorden, tipo = l->>'tipo', titulo = btrim(l->>'titulo'),
                    xp = COALESCE(NULLIF(l->>'xp', '')::int, 0), duracion_min = NULLIF(l->>'duracion_min', '')::int,
                    enlace = NULLIF(btrim(COALESCE(l->>'enlace', '')), ''), descripcion = NULLIF(btrim(COALESCE(l->>'descripcion', '')), '')
                WHERE id_leccion = v_leccion;
            END IF;
        END LOOP;
    END LOOP;
    DELETE FROM formacion_curso_nivel WHERE id_curso = p_curso AND NOT (id_nivel = ANY (v_niveles));
    UPDATE formacion_curso SET updated_at = now() WHERE id_curso = p_curso;
END $$;

REVOKE ALL ON FUNCTION public.fn_formacion_mi_personal() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_formacion_mis_cursos(bigint), public.fn_formacion_guardar_planificacion(bigint, jsonb, jsonb),
    public.fn_formacion_guardar_niveles(bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_formacion_mis_cursos(bigint), public.fn_formacion_guardar_planificacion(bigint, jsonb, jsonb),
    public.fn_formacion_guardar_niveles(bigint, jsonb) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
