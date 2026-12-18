-- Recursos Humanos → Subcontratistas → Nuevo Subcontrato, paso 3 "Alcance del Trabajo" (pedido del usuario, 18/12/2026,
-- con imagen). Amplía rrhh_subcontrato (la descripción general del alcance sigue en la columna alcance):
--  - objetivo: objetivo del servicio / trabajo.
--  - actividades (jsonb): [{descripcion, partida, unidad, cantidad, observacion}] actividades y trabajos incluidos.
--  - entregables (jsonb): [{nombre, descripcion, fecha}] entregables / hitos esperados.
--  - exclusiones (jsonb): [{descripcion}] trabajos NO incluidos.
--  - responsabilidades (jsonb): [texto] responsabilidades del subcontratista marcadas.
--  - normas (jsonb): [texto] normas, códigos y estándares aplicables marcados.
--  - observacion_alcance: observaciones del alcance.
-- No modifica datos existentes (las listas nuevas empiezan vacías). Idempotente.

ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS objetivo text;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS actividades jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS entregables jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS exclusiones jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS responsabilidades jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS normas jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS observacion_alcance text;

DO $$ BEGIN
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_alcance_listas_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_alcance_listas_check
        CHECK (jsonb_typeof(actividades) = 'array' AND jsonb_typeof(entregables) = 'array' AND jsonb_typeof(exclusiones) = 'array'
               AND jsonb_typeof(responsabilidades) = 'array' AND jsonb_typeof(normas) = 'array');
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_alcance_textos_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_alcance_textos_check
        CHECK (char_length(coalesce(objetivo, '')) <= 2000 AND char_length(coalesce(observacion_alcance, '')) <= 2000);
END $$;

NOTIFY pgrst, 'reload schema';
