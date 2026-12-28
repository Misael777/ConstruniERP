-- Ticket #204 (Romina, 26/12/2026): no a todos se les evalúa. En la ficha del trabajador se indica si tiene evaluación
-- periódica y cada cuánto (semanal, mensual, trimestral, semestral, anual o una única vez con fecha límite).
-- Evaluaciones → Pendientes lista solo a quienes la tienen, con la fecha en que vence y su alerta.
-- Sin datos: todos quedan «sin evaluación periódica» hasta que RR. HH. lo marque en la ficha.

ALTER TABLE public.personal
    ADD COLUMN IF NOT EXISTS evaluacion_periodica boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS evaluacion_periodicidad text,
    ADD COLUMN IF NOT EXISTS evaluacion_fecha_limite date;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_evaluacion_periodicidad_check') THEN
        ALTER TABLE public.personal ADD CONSTRAINT personal_evaluacion_periodicidad_check
            CHECK (evaluacion_periodicidad IS NULL OR evaluacion_periodicidad IN ('semanal', 'mensual', 'trimestral', 'semestral', 'anual', 'unica'));
    END IF;
    -- Con evaluación periódica hay que decir cada cuánto; «una única vez» lleva su fecha límite.
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'personal_evaluacion_periodica_datos') THEN
        ALTER TABLE public.personal ADD CONSTRAINT personal_evaluacion_periodica_datos
            CHECK (NOT evaluacion_periodica OR (evaluacion_periodicidad IS NOT NULL AND (evaluacion_periodicidad <> 'unica' OR evaluacion_fecha_limite IS NOT NULL)));
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';
