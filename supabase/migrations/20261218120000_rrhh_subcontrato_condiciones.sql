-- Recursos Humanos → Subcontratistas → Nuevo Subcontrato, paso 2 "Tipo y Condiciones" (pedido del usuario, 18/12/2026,
-- con imagen). Amplía rrhh_subcontrato (migraciones 20261218100000 y 20261218110000):
--  - clase_contrato: Subcontrato de Ejecución / de Servicios / Suministro con Instalación (tipo_contrato sigue siendo el rubro).
--  - plazo_ejecucion + plazo_unidad (días calendario / días hábiles / meses), contado desde la fecha de inicio.
--  - jornada (diurno / nocturno / mixta) y horario referencial (horario_inicio, horario_fin).
--  - lugar_ejecucion, periodicidad_pago.
--  - penalidad_unidad: penalidad_diaria es un monto por día (como hasta ahora) o un % diario del contrato.
--  - otras_penalidades, clausulas_especiales.
-- Los contratos existentes conservan su significado (penalidad_unidad = 'monto_diario'). No modifica datos. Idempotente.

ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS clase_contrato varchar(30) NOT NULL DEFAULT 'ejecucion';
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS plazo_ejecucion integer;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS plazo_unidad varchar(20) NOT NULL DEFAULT 'dias_calendario';
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS jornada varchar(10) NOT NULL DEFAULT 'diurno';
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS horario_inicio time;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS horario_fin time;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS lugar_ejecucion varchar(200);
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS periodicidad_pago varchar(30);
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS penalidad_unidad varchar(20) NOT NULL DEFAULT 'monto_diario';
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS otras_penalidades text;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS clausulas_especiales text;

DO $$ BEGIN
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_clase_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_clase_check
        CHECK (clase_contrato IN ('ejecucion', 'servicios', 'suministro_instalacion'));
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_plazo_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_plazo_check
        CHECK ((plazo_ejecucion IS NULL OR plazo_ejecucion > 0) AND plazo_unidad IN ('dias_calendario', 'dias_habiles', 'meses'));
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_jornada_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_jornada_check CHECK (jornada IN ('diurno', 'nocturno', 'mixta'));
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_penalidad_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_penalidad_check
        CHECK (penalidad_unidad IN ('monto_diario', 'pct_diario') AND penalidad_diaria >= 0
               AND (penalidad_unidad <> 'pct_diario' OR penalidad_diaria <= 100));
END $$;

NOTIFY pgrst, 'reload schema';
