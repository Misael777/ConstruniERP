-- Finanzas → Planificación Financiera → Deudas (Fase 1, 31/12/2026; diseño «Deudas» de Miro).
-- Cada deuda (préstamo, tarjeta, leasing, préstamo de socio…) pertenece a un centro de costo, y sus cuotas se
-- generan como Cuentas por Pagar normales (cuentas_pagar.id_deuda), que se pagan en Transacciones como siempre.
-- El acreedor es un proveedor porque la Cuenta por Pagar lo exige. Sin datos: nadie tiene deudas al correrla.
-- Requiere 20261231100000_fin_planificacion_base.sql (permisos). Idempotente.

CREATE SEQUENCE IF NOT EXISTS public.fin_deuda_codigo_seq;

CREATE TABLE IF NOT EXISTS public.fin_deuda (
    id_deuda bigserial PRIMARY KEY,
    codigo varchar(20) NOT NULL DEFAULT ('DEU-' || lpad(nextval('public.fin_deuda_codigo_seq')::text, 3, '0')),
    tipo varchar(30) NOT NULL,
    id_proveedor bigint NOT NULL REFERENCES public.proveedor (id_proveedor),
    id_centro_costo bigint NOT NULL REFERENCES public.centro_costo (id_centro_costo),
    destino varchar(200),
    moneda varchar(3) NOT NULL DEFAULT 'PEN',
    tipo_cambio numeric(10,4),
    monto_original numeric(14,2) NOT NULL,
    saldo_inicial numeric(14,2) NOT NULL,
    cuota numeric(14,2) NOT NULL,
    frecuencia varchar(20) NOT NULL DEFAULT 'mensual',
    numero_cuotas integer,
    fecha_primer_vencimiento date NOT NULL,
    tasa_anual numeric(7,3),
    prioridad varchar(10) NOT NULL DEFAULT 'media',
    estado varchar(20) NOT NULL DEFAULT 'activa',
    id_cuenta_banco bigint REFERENCES public.cuenta_banco (id_cuenta_banco),
    observacion text,
    activo boolean NOT NULL DEFAULT true,
    usuario_registro varchar(150),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fin_deuda_codigo_uq UNIQUE (codigo),
    CONSTRAINT fin_deuda_tipo_check CHECK (tipo IN ('tarjeta_credito', 'prestamo_efectivo', 'prestamo_bancario', 'leasing', 'prestamo_socio', 'linea_credito', 'otro')),
    CONSTRAINT fin_deuda_moneda_check CHECK (moneda IN ('PEN', 'USD')),
    CONSTRAINT fin_deuda_cambio_check CHECK (moneda = 'PEN' OR tipo_cambio > 0),
    CONSTRAINT fin_deuda_montos_check CHECK (monto_original > 0 AND saldo_inicial >= 0 AND cuota > 0),
    CONSTRAINT fin_deuda_frecuencia_check CHECK (frecuencia IN ('semanal', 'quincenal', 'mensual', 'trimestral', 'unica')),
    CONSTRAINT fin_deuda_cuotas_check CHECK (numero_cuotas IS NULL OR numero_cuotas > 0),
    CONSTRAINT fin_deuda_tasa_check CHECK (tasa_anual IS NULL OR tasa_anual >= 0),
    CONSTRAINT fin_deuda_prioridad_check CHECK (prioridad IN ('alta', 'media', 'baja')),
    CONSTRAINT fin_deuda_estado_check CHECK (estado IN ('activa', 'cancelada', 'refinanciada'))
);
ALTER SEQUENCE public.fin_deuda_codigo_seq OWNED BY public.fin_deuda.codigo;
CREATE INDEX IF NOT EXISTS fin_deuda_centro_idx ON public.fin_deuda (id_centro_costo);
CREATE INDEX IF NOT EXISTS fin_deuda_proveedor_idx ON public.fin_deuda (id_proveedor);

-- Cuotas de la deuda = Cuentas por Pagar.
ALTER TABLE public.cuentas_pagar ADD COLUMN IF NOT EXISTS id_deuda bigint REFERENCES public.fin_deuda (id_deuda) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS cuentas_pagar_deuda_idx ON public.cuentas_pagar (id_deuda) WHERE id_deuda IS NOT NULL;

CREATE OR REPLACE FUNCTION public.fin_deuda_tocar() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_deuda_tocar ON public.fin_deuda;
CREATE TRIGGER fin_deuda_tocar BEFORE UPDATE ON public.fin_deuda FOR EACH ROW EXECUTE FUNCTION public.fin_deuda_tocar();

-- Permisos: ver con ver_finanzas_planificacion; registrar, editar y dar de baja con editar_finanzas_planificacion;
-- el borrado definitivo solo el administrador y solo si está dada de baja.
ALTER TABLE public.fin_deuda ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_deuda FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fin_deuda TO authenticated;
GRANT ALL ON public.fin_deuda TO service_role;
GRANT USAGE ON SEQUENCE public.fin_deuda_id_deuda_seq, public.fin_deuda_codigo_seq TO authenticated, service_role;

DROP POLICY IF EXISTS fin_deuda_leer ON public.fin_deuda;
CREATE POLICY fin_deuda_leer ON public.fin_deuda FOR SELECT TO authenticated USING (tiene_permiso('ver_finanzas_planificacion'));
DROP POLICY IF EXISTS fin_deuda_crear ON public.fin_deuda;
CREATE POLICY fin_deuda_crear ON public.fin_deuda FOR INSERT TO authenticated WITH CHECK (tiene_permiso('editar_finanzas_planificacion'));
DROP POLICY IF EXISTS fin_deuda_editar ON public.fin_deuda;
CREATE POLICY fin_deuda_editar ON public.fin_deuda FOR UPDATE TO authenticated
    USING (tiene_permiso('editar_finanzas_planificacion')) WITH CHECK (tiene_permiso('editar_finanzas_planificacion'));
DROP POLICY IF EXISTS fin_deuda_borrar ON public.fin_deuda;
CREATE POLICY fin_deuda_borrar ON public.fin_deuda FOR DELETE TO authenticated USING (is_admin() AND NOT activo);

NOTIFY pgrst, 'reload schema';
