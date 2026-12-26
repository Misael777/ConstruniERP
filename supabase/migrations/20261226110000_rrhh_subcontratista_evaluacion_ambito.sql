-- Subcontratistas → Evaluación de desempeño por ámbito del servicio (pedido 26/12/2026, con imágenes):
-- Obra (10 criterios), Consultoría (8) y Corporativo (8), cada uno con su ponderación (suma 100).
--  - ambito: 'obra' | 'consultoria' | 'corporativo'. Las evaluaciones anteriores quedan como 'obra'.
--  - criterios: [{clave, nombre, peso, puntaje}] — una fila por criterio; los pesos suman 100.
--  - calidad/plazo/seguridad/orden pasan a opcionales (solo las evaluaciones anteriores los usan como único detalle;
--    las nuevas los llenan si el ámbito tiene ese criterio, para no romper reportes que los lean).
--  - puntaje: con criterios, lo calcula la base (promedio ponderado, un decimal); sin criterios queda el de antes.
-- Idempotente.

ALTER TABLE public.rrhh_subcontratista_evaluacion
    ADD COLUMN IF NOT EXISTS ambito text NOT NULL DEFAULT 'obra',
    ADD COLUMN IF NOT EXISTS criterios jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rrhh_sub_eval_ambito_check') THEN
        ALTER TABLE public.rrhh_subcontratista_evaluacion
            ADD CONSTRAINT rrhh_sub_eval_ambito_check CHECK (ambito IN ('obra', 'consultoria', 'corporativo'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rrhh_sub_eval_criterios_arreglo') THEN
        ALTER TABLE public.rrhh_subcontratista_evaluacion
            ADD CONSTRAINT rrhh_sub_eval_criterios_arreglo CHECK (jsonb_typeof(criterios) = 'array');
    END IF;
END $$;

ALTER TABLE public.rrhh_subcontratista_evaluacion
    ALTER COLUMN calidad DROP NOT NULL,
    ALTER COLUMN plazo DROP NOT NULL,
    ALTER COLUMN seguridad DROP NOT NULL,
    ALTER COLUMN orden DROP NOT NULL;

-- Valida los criterios y calcula la nota (no se confía en la nota que manda la app).
CREATE OR REPLACE FUNCTION public.fn_rrhh_sub_eval_nota() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    c jsonb;
    v_peso numeric;
    v_punt numeric;
    v_total numeric := 0;
    v_suma numeric := 0;
BEGIN
    IF jsonb_array_length(NEW.criterios) = 0 THEN
        IF NEW.calidad IS NULL OR NEW.plazo IS NULL OR NEW.seguridad IS NULL OR NEW.orden IS NULL THEN
            RAISE EXCEPTION 'Califica los criterios de la evaluación.';
        END IF;
        RETURN NEW;
    END IF;
    IF jsonb_array_length(NEW.criterios) > 20 THEN RAISE EXCEPTION 'Demasiados criterios.'; END IF;
    FOR c IN SELECT * FROM jsonb_array_elements(NEW.criterios) LOOP
        IF jsonb_typeof(c) <> 'object' OR coalesce(btrim(c->>'clave'), '') = '' OR coalesce(btrim(c->>'nombre'), '') = ''
           OR jsonb_typeof(c->'peso') <> 'number' OR jsonb_typeof(c->'puntaje') <> 'number' THEN
            RAISE EXCEPTION 'Criterio mal formado.';
        END IF;
        v_peso := (c->>'peso')::numeric;
        v_punt := (c->>'puntaje')::numeric;
        IF v_peso <= 0 OR v_peso > 100 THEN RAISE EXCEPTION 'La ponderación de «%» debe estar entre 1 y 100.', c->>'nombre'; END IF;
        IF v_punt < 0 OR v_punt > 100 THEN RAISE EXCEPTION 'La calificación de «%» va de 0 a 100.', c->>'nombre'; END IF;
        v_total := v_total + v_peso;
        v_suma := v_suma + v_peso * v_punt;
    END LOOP;
    IF v_total <> 100 THEN RAISE EXCEPTION 'Las ponderaciones deben sumar 100 (suman %).', v_total; END IF;
    NEW.puntaje := round(v_suma / 100, 1);
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_rrhh_sub_eval_nota ON public.rrhh_subcontratista_evaluacion;
CREATE TRIGGER trg_rrhh_sub_eval_nota BEFORE INSERT OR UPDATE ON public.rrhh_subcontratista_evaluacion
    FOR EACH ROW EXECUTE FUNCTION public.fn_rrhh_sub_eval_nota();

NOTIFY pgrst, 'reload schema';
