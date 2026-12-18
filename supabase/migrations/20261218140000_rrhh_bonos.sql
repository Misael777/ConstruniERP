-- Recursos Humanos → Bonos e Incentivos (pedido del usuario, 18/12/2026, con imagen del Dashboard General).
--  - rrhh_bono_programa: programas de bonos (por desempeño, productividad en obra, cumplimiento de metas, incentivos
--    especiales, asistencia y puntualidad…), con periodicidad, vigencia, presupuesto y obra opcional.
--    Estado activo / pausado / finalizado / baja (dar de baja; el borrado real solo lo hace un admin con contraseña).
--  - rrhh_bono: cada bono o incentivo a un trabajador de Personal. Flujo: pendiente (solicitud) → aprobado / rechazado
--    → pagado (con fecha y referencia del pago). 'baja' = anulado (se restaura o se borra solo como admin).
--  - Permisos: ver_rrhh_bonos (ya existe: ver y solicitar bonos) y aprobar_bonos (nuevo: aprobar / rechazar, registrar
--    pagos y administrar programas). El administrador tiene ambos (is_admin en tiene_permiso).
-- No modifica datos existentes. Idempotente.

CREATE TABLE IF NOT EXISTS public.rrhh_bono_programa (
    id_programa      serial PRIMARY KEY,
    nombre           varchar(120) NOT NULL,
    tipo             varchar(30) NOT NULL,
    descripcion      text,
    criterio         text,
    periodicidad     varchar(15) NOT NULL DEFAULT 'mensual',
    fecha_inicio     date NOT NULL,
    fecha_fin        date,
    presupuesto      numeric(14, 2) NOT NULL DEFAULT 0,
    monto_referencial numeric(12, 2),
    id_centro_costo  integer REFERENCES public.centro_costo (id_centro_costo) ON DELETE SET NULL,
    estado           varchar(12) NOT NULL DEFAULT 'activo',
    usuario          varchar(120),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT rrhh_bono_programa_tipo_check CHECK (tipo IN ('desempeno', 'productividad', 'metas', 'especial', 'asistencia', 'otro')),
    CONSTRAINT rrhh_bono_programa_periodicidad_check CHECK (periodicidad IN ('mensual', 'trimestral', 'semestral', 'anual', 'unico')),
    CONSTRAINT rrhh_bono_programa_estado_check CHECK (estado IN ('activo', 'pausado', 'finalizado', 'baja')),
    CONSTRAINT rrhh_bono_programa_montos_check CHECK (presupuesto >= 0 AND (monto_referencial IS NULL OR monto_referencial >= 0)),
    CONSTRAINT rrhh_bono_programa_fechas_check CHECK (fecha_fin IS NULL OR fecha_fin >= fecha_inicio),
    CONSTRAINT rrhh_bono_programa_nombre_check CHECK (btrim(nombre) <> '')
);
CREATE UNIQUE INDEX IF NOT EXISTS rrhh_bono_programa_nombre_uidx ON public.rrhh_bono_programa (lower(btrim(nombre)));

CREATE TABLE IF NOT EXISTS public.rrhh_bono (
    id_bono               serial PRIMARY KEY,
    id_personal           integer NOT NULL REFERENCES public.personal (id_personal) ON DELETE RESTRICT,
    id_programa           integer REFERENCES public.rrhh_bono_programa (id_programa) ON DELETE SET NULL,
    tipo                  varchar(30) NOT NULL,
    id_centro_costo       integer REFERENCES public.centro_costo (id_centro_costo) ON DELETE SET NULL,
    periodo               char(7) NOT NULL,
    monto                 numeric(12, 2) NOT NULL,
    motivo                text,
    solicitado_por        varchar(120),
    fecha_solicitud       date NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Lima')::date),
    estado                varchar(12) NOT NULL DEFAULT 'pendiente',
    revisado_por          varchar(120),
    fecha_revision        timestamptz,
    comentario_revision   text,
    fecha_pago_programada date,
    fecha_pago            date,
    referencia_pago       varchar(80),
    usuario               varchar(120),
    created_at            timestamptz NOT NULL DEFAULT now(),
    updated_at            timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT rrhh_bono_tipo_check CHECK (tipo IN ('desempeno', 'productividad', 'metas', 'especial', 'asistencia', 'otro')),
    CONSTRAINT rrhh_bono_estado_check CHECK (estado IN ('pendiente', 'aprobado', 'rechazado', 'pagado', 'baja')),
    CONSTRAINT rrhh_bono_monto_check CHECK (monto > 0),
    CONSTRAINT rrhh_bono_periodo_check CHECK (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT rrhh_bono_pago_check CHECK (estado <> 'pagado' OR fecha_pago IS NOT NULL),
    CONSTRAINT rrhh_bono_rechazo_check CHECK (estado <> 'rechazado' OR btrim(coalesce(comentario_revision, '')) <> '')
);
CREATE INDEX IF NOT EXISTS rrhh_bono_periodo_idx ON public.rrhh_bono (periodo);
CREATE INDEX IF NOT EXISTS rrhh_bono_personal_idx ON public.rrhh_bono (id_personal);
CREATE INDEX IF NOT EXISTS rrhh_bono_programa_idx ON public.rrhh_bono (id_programa);

-- updated_at (misma función de los demás módulos de RR. HH.)
DROP TRIGGER IF EXISTS rrhh_bono_programa_updated_at ON public.rrhh_bono_programa;
CREATE TRIGGER rrhh_bono_programa_updated_at BEFORE UPDATE ON public.rrhh_bono_programa FOR EACH ROW EXECUTE FUNCTION public.fn_rrhh_updated_at();
DROP TRIGGER IF EXISTS rrhh_bono_updated_at ON public.rrhh_bono;
CREATE TRIGGER rrhh_bono_updated_at BEFORE UPDATE ON public.rrhh_bono FOR EACH ROW EXECUTE FUNCTION public.fn_rrhh_updated_at();

INSERT INTO permisos (nombre, descripcion) VALUES
    ('aprobar_bonos', 'Recursos Humanos → Bonos e Incentivos: aprobar o rechazar bonos, registrar pagos y administrar programas')
ON CONFLICT (nombre) DO NOTHING;

ALTER TABLE public.rrhh_bono_programa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rrhh_bono ENABLE ROW LEVEL SECURITY;

-- Programas: los ve quien ve Bonos; solo aprobar_bonos los crea o cambia.
DROP POLICY IF EXISTS rrhh_bono_programa_leer ON public.rrhh_bono_programa;
CREATE POLICY rrhh_bono_programa_leer ON public.rrhh_bono_programa FOR SELECT TO authenticated
    USING (tiene_permiso('ver_rrhh_bonos') OR tiene_permiso('aprobar_bonos'));
DROP POLICY IF EXISTS rrhh_bono_programa_escribir ON public.rrhh_bono_programa;
CREATE POLICY rrhh_bono_programa_escribir ON public.rrhh_bono_programa FOR ALL TO authenticated
    USING (tiene_permiso('aprobar_bonos')) WITH CHECK (tiene_permiso('aprobar_bonos'));

-- Bonos: quien ve Bonos los lee y solicita (pendiente) y puede corregir o anular los suyos mientras no se aprueben;
-- aprobar, rechazar, pagar y borrar es solo de aprobar_bonos.
DROP POLICY IF EXISTS rrhh_bono_leer ON public.rrhh_bono;
CREATE POLICY rrhh_bono_leer ON public.rrhh_bono FOR SELECT TO authenticated
    USING (tiene_permiso('ver_rrhh_bonos') OR tiene_permiso('aprobar_bonos'));
DROP POLICY IF EXISTS rrhh_bono_crear ON public.rrhh_bono;
CREATE POLICY rrhh_bono_crear ON public.rrhh_bono FOR INSERT TO authenticated
    WITH CHECK (tiene_permiso('aprobar_bonos') OR (tiene_permiso('ver_rrhh_bonos') AND estado = 'pendiente'));
DROP POLICY IF EXISTS rrhh_bono_editar ON public.rrhh_bono;
CREATE POLICY rrhh_bono_editar ON public.rrhh_bono FOR UPDATE TO authenticated
    USING (tiene_permiso('aprobar_bonos') OR (tiene_permiso('ver_rrhh_bonos') AND estado IN ('pendiente', 'rechazado', 'baja')))
    WITH CHECK (tiene_permiso('aprobar_bonos') OR (tiene_permiso('ver_rrhh_bonos') AND estado IN ('pendiente', 'baja')));
DROP POLICY IF EXISTS rrhh_bono_borrar ON public.rrhh_bono;
CREATE POLICY rrhh_bono_borrar ON public.rrhh_bono FOR DELETE TO authenticated
    USING (tiene_permiso('aprobar_bonos'));

NOTIFY pgrst, 'reload schema';
