-- Recursos Humanos → Contratos → Nuevo contrato (página de 5 secciones).
--  - personal_contrato.estado admite 'borrador' (la ficha, las alertas y el Dashboard solo leen 'activo', no lo ven).
--  - personal_contrato.estado_previo: al restaurar un contrato dado de baja vuelve como estaba (borrador o activo).
--  - rrhh_contrato_detalle (1 a 1): modalidad, puesto, jornada, remuneración y documentos. Va aparte porque
--    personal_contrato la lee cualquier usuario con sesión; el detalle (sueldo, cuenta) exige ver_rrhh_contratos.
-- Requiere 20261219120000_rrhh_contratos_personal y 20261217100000_permisos_recursos_humanos. Idempotente.

ALTER TABLE public.personal_contrato ADD COLUMN IF NOT EXISTS estado_previo varchar(10);
ALTER TABLE public.personal_contrato DROP CONSTRAINT IF EXISTS personal_contrato_estado_check;
ALTER TABLE public.personal_contrato ADD CONSTRAINT personal_contrato_estado_check CHECK (estado IN ('activo', 'baja', 'borrador'));

CREATE TABLE IF NOT EXISTS public.rrhh_contrato_detalle (
    id_contrato bigint PRIMARY KEY REFERENCES public.personal_contrato (id_contrato) ON DELETE CASCADE,
    modalidad varchar(30),
    causa_objetiva varchar(1000),
    periodo_prueba smallint CHECK (periodo_prueba IS NULL OR periodo_prueba IN (0, 3, 6, 12)),
    cargo varchar(100),
    area varchar(20),
    id_jefe integer REFERENCES public.empleados (id) ON DELETE SET NULL,
    jefe varchar(150),
    jornada varchar(20),
    id_centro_costo integer REFERENCES public.centro_costo (id_centro_costo) ON DELETE SET NULL,
    lugar varchar(250),
    sueldo numeric(12, 2) CHECK (sueldo IS NULL OR sueldo >= 0),
    sistema_pension varchar(30),
    asignacion_familiar boolean NOT NULL DEFAULT false,
    cuenta_abono varchar(120),
    plantilla varchar(20),
    firma varchar(12) CHECK (firma IS NULL OR firma IN ('digital', 'manuscrita')),
    adjuntos jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(adjuntos) = 'array'),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rrhh_contrato_detalle_jefe_idx ON public.rrhh_contrato_detalle (id_jefe);
CREATE INDEX IF NOT EXISTS rrhh_contrato_detalle_centro_idx ON public.rrhh_contrato_detalle (id_centro_costo);

ALTER TABLE public.rrhh_contrato_detalle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rrhh_contrato_detalle FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rrhh_contrato_detalle TO authenticated;
GRANT ALL ON public.rrhh_contrato_detalle TO service_role;
DROP POLICY IF EXISTS rrhh_contrato_detalle_permiso ON public.rrhh_contrato_detalle;
CREATE POLICY rrhh_contrato_detalle_permiso ON public.rrhh_contrato_detalle FOR ALL TO authenticated
    USING (tiene_permiso('ver_rrhh_contratos')) WITH CHECK (tiene_permiso('ver_rrhh_contratos'));

NOTIFY pgrst, 'reload schema';
