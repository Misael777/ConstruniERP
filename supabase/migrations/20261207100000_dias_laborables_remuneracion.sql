-- Ticket #165 (05/12/2026): "cuando dice semanal, es por 6 días trabajados de la semana, no 7". Cada remuneración
-- indica sus días laborables por semana: 6 (lunes a sábado) o 7 (con domingo). El tareo reparte el monto del periodo
-- entre esos días (semanal con 6 días = monto ÷ 6).
--  - personal_remuneracion_historial.dias_laborables: el de cada tramo del historial.
--  - personal.dias_laborables: copia de la remuneración vigente (igual que periodicidad_pago / monto_pago).
-- NULL = por defecto: 6 en semanal y 7 en quincenal/mensual (ver diasLaborables en personal.service.ts), así que no
-- cambia datos existentes. Idempotente.

ALTER TABLE public.personal_remuneracion_historial ADD COLUMN IF NOT EXISTS dias_laborables smallint;
DO $$ BEGIN
    ALTER TABLE public.personal_remuneracion_historial
        ADD CONSTRAINT personal_remuneracion_dias_laborables_check CHECK (dias_laborables IS NULL OR dias_laborables IN (6, 7));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.personal ADD COLUMN IF NOT EXISTS dias_laborables smallint;
DO $$ BEGIN
    ALTER TABLE public.personal
        ADD CONSTRAINT personal_dias_laborables_check CHECK (dias_laborables IS NULL OR dias_laborables IN (6, 7));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

NOTIFY pgrst, 'reload schema';
