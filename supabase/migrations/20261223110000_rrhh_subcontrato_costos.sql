-- Recursos Humanos → Subcontratistas → Nuevo Subcontrato, paso 4 (ticket #180, 21/12/2026): "Costos de Personal y
-- Equipos". La planilla pasa a ser un tarifario (cargo, periodicidad, sueldo, beneficios) y se agrega equipos (jsonb):
-- [{nombre, unidad (hora|dia|semana|mes), tarifa}] con el alquiler de herramientas y maquinaria. Son tarifas
-- referenciales: no suman al monto del contrato. Idempotente.

ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS equipos jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$ BEGIN
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_equipos_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_equipos_check
        CHECK (jsonb_typeof(equipos) = 'array');
END $$;

NOTIFY pgrst, 'reload schema';
