-- Recursos Humanos → Formación → Editar curso → «Niveles y lecciones» (diseño de la clienta, 22/12/2026).
-- Cada curso puede tener una ruta de aprendizaje: niveles (con su personaje) y, en cada nivel, lecciones
-- (video, lectura, práctica o quiz) que otorgan XP.
--  - personaje: imagen del nivel (una de la app, p. ej. /snoopy-casco.webp, o una subida a Drive con «Subir personaje»).
--  - formacion_curso.cambiar_personaje: si es false, todos los niveles usan el mismo personaje.
--  - formacion_curso.personajes: imágenes subidas para este curso [{nombre, url}], para volver a elegirlas.
--  - La app no escribe directo en niveles ni lecciones: fn_formacion_guardar_niveles reemplaza la ruta completa
--    del curso en una sola operación (valida permiso y límites).
--  - Los cursos existentes quedan sin niveles: todo sigue funcionando igual. Idempotente.
-- Requiere 20261219140000_rrhh_formacion.

ALTER TABLE public.formacion_curso ADD COLUMN IF NOT EXISTS cambiar_personaje boolean NOT NULL DEFAULT true;
ALTER TABLE public.formacion_curso ADD COLUMN IF NOT EXISTS personajes jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.formacion_curso DROP CONSTRAINT IF EXISTS formacion_curso_personajes_check;
ALTER TABLE public.formacion_curso ADD CONSTRAINT formacion_curso_personajes_check CHECK (jsonb_typeof(personajes) = 'array' AND jsonb_array_length(personajes) <= 20);

CREATE TABLE IF NOT EXISTS public.formacion_curso_nivel (
    id_nivel bigserial PRIMARY KEY,
    id_curso bigint NOT NULL REFERENCES public.formacion_curso (id_curso) ON DELETE CASCADE,
    orden smallint NOT NULL CHECK (orden BETWEEN 1 AND 20),
    titulo varchar(120) NOT NULL CHECK (btrim(titulo) <> ''),
    descripcion varchar(500),
    personaje varchar(500) CHECK (personaje IS NULL OR personaje ~ '^(/[A-Za-z0-9._-]+|https://\S+)$'),
    personaje_nombre varchar(60),
    UNIQUE (id_curso, orden)
);

CREATE TABLE IF NOT EXISTS public.formacion_curso_leccion (
    id_leccion bigserial PRIMARY KEY,
    id_nivel bigint NOT NULL REFERENCES public.formacion_curso_nivel (id_nivel) ON DELETE CASCADE,
    orden smallint NOT NULL CHECK (orden BETWEEN 1 AND 30),
    tipo varchar(10) NOT NULL CHECK (tipo IN ('video', 'lectura', 'practica', 'quiz')),
    titulo varchar(150) NOT NULL CHECK (btrim(titulo) <> ''),
    xp smallint NOT NULL DEFAULT 10 CHECK (xp BETWEEN 0 AND 1000),
    duracion_min smallint CHECK (duracion_min IS NULL OR duracion_min BETWEEN 1 AND 600),
    enlace varchar(500) CHECK (enlace IS NULL OR enlace ~* '^https?://\S+$'),
    descripcion varchar(1000),
    UNIQUE (id_nivel, orden)
);
CREATE INDEX IF NOT EXISTS formacion_curso_leccion_nivel_idx ON public.formacion_curso_leccion (id_nivel);

-- ───────────── Permisos: solo lectura desde la app ─────────────
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['formacion_curso_nivel', 'formacion_curso_leccion'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
        EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
        EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_leer', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (tiene_permiso(''ver_rrhh_formacion''))', t || '_leer', t);
    END LOOP;
END $$;

-- ───────────── Guardar la ruta de aprendizaje del curso ─────────────
-- p_niveles: [{titulo, descripcion, personaje, personaje_nombre, lecciones: [{tipo, titulo, xp, duracion_min, enlace, descripcion}]}]
-- en el orden en que se muestran. Reemplaza lo que había.
CREATE OR REPLACE FUNCTION public.fn_formacion_guardar_niveles(p_curso bigint, p_niveles jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    n jsonb;
    l jsonb;
    v_orden int := 0;
    v_lorden int;
    v_nivel bigint;
BEGIN
    PERFORM fn_formacion_exigir_permiso();
    IF jsonb_typeof(COALESCE(p_niveles, '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'Los niveles no son válidos.'; END IF;
    IF jsonb_array_length(COALESCE(p_niveles, '[]'::jsonb)) > 20 THEN RAISE EXCEPTION 'Un curso admite como máximo 20 niveles.'; END IF;
    PERFORM 1 FROM formacion_curso WHERE id_curso = p_curso AND estado <> 'baja' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'El curso no existe o fue dado de baja.'; END IF;

    DELETE FROM formacion_curso_nivel WHERE id_curso = p_curso;
    FOR n IN SELECT * FROM jsonb_array_elements(COALESCE(p_niveles, '[]'::jsonb)) LOOP
        v_orden := v_orden + 1;
        IF btrim(COALESCE(n->>'titulo', '')) = '' THEN RAISE EXCEPTION 'El nivel % no tiene nombre.', v_orden; END IF;
        IF jsonb_typeof(COALESCE(n->'lecciones', '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'Las lecciones del nivel % no son válidas.', v_orden; END IF;
        IF jsonb_array_length(COALESCE(n->'lecciones', '[]'::jsonb)) > 30 THEN RAISE EXCEPTION 'El nivel «%» tiene más de 30 lecciones.', n->>'titulo'; END IF;
        INSERT INTO formacion_curso_nivel (id_curso, orden, titulo, descripcion, personaje, personaje_nombre)
        VALUES (p_curso, v_orden, btrim(n->>'titulo'), NULLIF(btrim(COALESCE(n->>'descripcion', '')), ''),
                NULLIF(btrim(COALESCE(n->>'personaje', '')), ''), NULLIF(btrim(COALESCE(n->>'personaje_nombre', '')), ''))
        RETURNING id_nivel INTO v_nivel;
        v_lorden := 0;
        FOR l IN SELECT * FROM jsonb_array_elements(COALESCE(n->'lecciones', '[]'::jsonb)) LOOP
            v_lorden := v_lorden + 1;
            IF btrim(COALESCE(l->>'titulo', '')) = '' THEN RAISE EXCEPTION 'La lección % del nivel «%» no tiene nombre.', v_lorden, n->>'titulo'; END IF;
            INSERT INTO formacion_curso_leccion (id_nivel, orden, tipo, titulo, xp, duracion_min, enlace, descripcion)
            VALUES (v_nivel, v_lorden, l->>'tipo', btrim(l->>'titulo'), COALESCE(NULLIF(l->>'xp', '')::int, 0),
                    NULLIF(l->>'duracion_min', '')::int, NULLIF(btrim(COALESCE(l->>'enlace', '')), ''), NULLIF(btrim(COALESCE(l->>'descripcion', '')), ''));
        END LOOP;
    END LOOP;
    UPDATE formacion_curso SET updated_at = now() WHERE id_curso = p_curso;
END $$;

REVOKE ALL ON FUNCTION public.fn_formacion_guardar_niveles(bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_formacion_guardar_niveles(bigint, jsonb) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
