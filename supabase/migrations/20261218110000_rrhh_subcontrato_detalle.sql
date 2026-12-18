-- Recursos Humanos → Subcontratistas → Nuevo Subcontrato (pedido del usuario, 18/12/2026, con imagen).
-- Amplía rrhh_subcontrato (migración 20261218100000) con lo que pide el formulario completo:
--  - fecha_contrato, igv_pct, forma_pago, garantia_pct (fiel cumplimiento), valor_referencial (sin IGV).
--  - partidas (jsonb): estructura por partidas [{codigo, descripcion, unidad, metrado, precio_unitario}] (modalidad
--    por partidas o mixto). planilla (jsonb): [{cargo, cantidad, categoria, sueldo, beneficios}] y duracion_meses
--    (modalidad por planilla o mixto). Son la base del valor del contrato; se guardan tal como se pactaron.
--  - estado 'borrador' (Guardar borrador del formulario).
-- rrhh_subcontratista: + experiencia (obras similares).
-- rrhh_subcontratista_documento: + tipos cronograma, presupuesto y garantia.
-- No modifica datos existentes. Idempotente.

ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS fecha_contrato date;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS igv_pct numeric(5, 2) NOT NULL DEFAULT 18;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS forma_pago varchar(40);
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS garantia_pct numeric(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS valor_referencial numeric(14, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS partidas jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS planilla jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS duracion_meses numeric(5, 1);

DO $$ BEGIN
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_igv_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_igv_check CHECK (igv_pct BETWEEN 0 AND 100);
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_garantia_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_garantia_check CHECK (garantia_pct BETWEEN 0 AND 100);
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_duracion_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_duracion_check CHECK (duracion_meses IS NULL OR duracion_meses > 0);
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_estado_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_estado_check
        CHECK (estado IN ('borrador', 'activo', 'finalizado', 'resuelto', 'baja'));
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_partidas_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_partidas_check
        CHECK (jsonb_typeof(partidas) = 'array' AND jsonb_typeof(planilla) = 'array');

    ALTER TABLE public.rrhh_subcontratista_documento DROP CONSTRAINT IF EXISTS rrhh_subcontratista_documento_tipo_check;
    ALTER TABLE public.rrhh_subcontratista_documento ADD CONSTRAINT rrhh_subcontratista_documento_tipo_check
        CHECK (tipo IN ('contrato', 'sctr', 'poliza', 'carta_fianza', 'ficha_ruc', 'vigencia_poder', 'cronograma', 'presupuesto', 'garantia', 'otro'));
END $$;

ALTER TABLE public.rrhh_subcontratista ADD COLUMN IF NOT EXISTS experiencia text;

NOTIFY pgrst, 'reload schema';
