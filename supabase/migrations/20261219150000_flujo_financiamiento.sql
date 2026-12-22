-- Ticket #172: Control Financiero → Flujo y financiamiento.
-- Los montos salen siempre de `transaccion`; aquí solo se guarda cómo se ordenan:
--  - flujo_concepto: filas agregadas, renombradas u ocultas ("Editar conceptos"). `clave` = fila del catálogo de la app;
--    NULL = fila agregada por el usuario.
--  - flujo_regla: a qué fila van los pagos de una categoría.
--  - flujo_asignacion: un pago puntual movido a otra fila (manda sobre la regla).
-- En obra la configuración es por obra (id_centro_costo); en consultoría y corporativo es una sola (NULL).
-- `concepto` = clave del catálogo o 'c<id_concepto>'. Si la fila ya no existe, el pago vuelve a su fila habitual.
-- No modifica tablas existentes. Idempotente.

CREATE TABLE IF NOT EXISTS public.flujo_concepto (
    id_concepto bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ambito varchar(12) NOT NULL CHECK (ambito IN ('obra', 'consultoria', 'corporativo')),
    id_centro_costo bigint REFERENCES public.centro_costo (id_centro_costo) ON DELETE CASCADE,
    clave varchar(40),
    grupo varchar(40) NOT NULL,
    nombre varchar(80) NOT NULL CHECK (btrim(nombre) <> ''),
    oculto boolean NOT NULL DEFAULT false,
    usuario varchar(200),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT flujo_concepto_centro_check CHECK ((ambito = 'obra') = (id_centro_costo IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS flujo_concepto_clave_uidx ON public.flujo_concepto (ambito, COALESCE(id_centro_costo, 0), clave) WHERE clave IS NOT NULL;
CREATE INDEX IF NOT EXISTS flujo_concepto_centro_idx ON public.flujo_concepto (id_centro_costo);

CREATE TABLE IF NOT EXISTS public.flujo_regla (
    id_regla bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ambito varchar(12) NOT NULL CHECK (ambito IN ('obra', 'consultoria', 'corporativo')),
    id_centro_costo bigint REFERENCES public.centro_costo (id_centro_costo) ON DELETE CASCADE,
    entrada boolean NOT NULL,
    categoria varchar(50) NOT NULL,
    concepto varchar(40) NOT NULL,
    usuario varchar(200),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT flujo_regla_centro_check CHECK ((ambito = 'obra') = (id_centro_costo IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS flujo_regla_uidx ON public.flujo_regla (ambito, COALESCE(id_centro_costo, 0), entrada, categoria);
CREATE INDEX IF NOT EXISTS flujo_regla_centro_idx ON public.flujo_regla (id_centro_costo);

CREATE TABLE IF NOT EXISTS public.flujo_asignacion (
    id_transaccion bigint PRIMARY KEY REFERENCES public.transaccion (id_transaccion) ON DELETE CASCADE,
    concepto varchar(40) NOT NULL,
    usuario varchar(200),
    updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['flujo_concepto', 'flujo_regla', 'flujo_asignacion']
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
        EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_permiso', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (tiene_permiso(%L)) WITH CHECK (tiene_permiso(%L))',
                       t || '_permiso', t, 'ver_finanzas_dashboard', 'ver_finanzas_dashboard');
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
