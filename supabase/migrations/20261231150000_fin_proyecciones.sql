-- Finanzas → Planificación Financiera → Proyecciones e Inversiones (Fase 6, 31/12/2026; diseño «Proyecciones e
-- Inversiones» de Miro).
--  · fin_plan_anual: plan de un año, ejecutado (real) o proyectado. Cada monto es opcional: vacío = se calcula con el
--    ERP (Transacciones e Inversiones programadas); con valor = manda lo ingresado a mano (p. ej. 2025, cuando el ERP
--    aún no tenía todos los movimientos). inversion_areas guarda, también a mano, la inversión por área
--    ({"tecnologia": 30000, ...}) para los años sin inversiones registradas en el ERP.
--  · fin_escenario: escenarios financieros del año (conservador / base / agresivo) por concepto.
-- Sin datos: todo empieza vacío. Requiere 20261231100000_fin_planificacion_base.sql (permisos) y
-- 20261231110000_fin_deuda.sql (función fin_deuda_tocar). Idempotente.

CREATE TABLE IF NOT EXISTS public.fin_plan_anual (
    anio smallint NOT NULL,
    tipo varchar(12) NOT NULL,
    facturacion numeric(14,2),
    utilidad_neta numeric(14,2),
    inversion_total numeric(14,2),
    recursos_propios numeric(14,2),
    financiamiento_externo numeric(14,2),
    impacto_ventas_pct numeric(7,2),
    inversion_areas jsonb,
    observacion text,
    usuario_registro varchar(150),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fin_plan_anual_pk PRIMARY KEY (anio, tipo),
    CONSTRAINT fin_plan_anual_anio_check CHECK (anio BETWEEN 2000 AND 2100),
    CONSTRAINT fin_plan_anual_tipo_check CHECK (tipo IN ('real', 'proyectado')),
    CONSTRAINT fin_plan_anual_montos_check CHECK (
        coalesce(facturacion, 0) >= 0 AND coalesce(inversion_total, 0) >= 0
        AND coalesce(recursos_propios, 0) >= 0 AND coalesce(financiamiento_externo, 0) >= 0
    ),
    CONSTRAINT fin_plan_anual_areas_check CHECK (inversion_areas IS NULL OR jsonb_typeof(inversion_areas) = 'object')
);

CREATE TABLE IF NOT EXISTS public.fin_escenario (
    anio smallint NOT NULL,
    concepto varchar(20) NOT NULL,
    conservador numeric(14,2),
    base numeric(14,2),
    agresivo numeric(14,2),
    usuario_registro varchar(150),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fin_escenario_pk PRIMARY KEY (anio, concepto),
    CONSTRAINT fin_escenario_anio_check CHECK (anio BETWEEN 2000 AND 2100),
    -- margen y roi en %; el resto en soles.
    CONSTRAINT fin_escenario_concepto_check CHECK (concepto IN ('facturacion', 'utilidad', 'margen', 'inversion', 'roi', 'punto_equilibrio'))
);

DROP TRIGGER IF EXISTS fin_plan_anual_tocar ON public.fin_plan_anual;
CREATE TRIGGER fin_plan_anual_tocar BEFORE UPDATE ON public.fin_plan_anual FOR EACH ROW EXECUTE FUNCTION public.fin_deuda_tocar();
DROP TRIGGER IF EXISTS fin_escenario_tocar ON public.fin_escenario;
CREATE TRIGGER fin_escenario_tocar BEFORE UPDATE ON public.fin_escenario FOR EACH ROW EXECUTE FUNCTION public.fin_deuda_tocar();

-- Permisos: ver con ver_finanzas_planificacion; crear, editar y borrar con editar_finanzas_planificacion (son valores
-- de un plan, no registros con historia: se pueden limpiar sin «dar de baja»).
ALTER TABLE public.fin_plan_anual ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_plan_anual FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fin_plan_anual TO authenticated;
GRANT ALL ON public.fin_plan_anual TO service_role;
DROP POLICY IF EXISTS fin_plan_anual_leer ON public.fin_plan_anual;
CREATE POLICY fin_plan_anual_leer ON public.fin_plan_anual FOR SELECT TO authenticated USING (tiene_permiso('ver_finanzas_planificacion'));
DROP POLICY IF EXISTS fin_plan_anual_crear ON public.fin_plan_anual;
CREATE POLICY fin_plan_anual_crear ON public.fin_plan_anual FOR INSERT TO authenticated WITH CHECK (tiene_permiso('editar_finanzas_planificacion'));
DROP POLICY IF EXISTS fin_plan_anual_editar ON public.fin_plan_anual;
CREATE POLICY fin_plan_anual_editar ON public.fin_plan_anual FOR UPDATE TO authenticated
    USING (tiene_permiso('editar_finanzas_planificacion')) WITH CHECK (tiene_permiso('editar_finanzas_planificacion'));
DROP POLICY IF EXISTS fin_plan_anual_borrar ON public.fin_plan_anual;
CREATE POLICY fin_plan_anual_borrar ON public.fin_plan_anual FOR DELETE TO authenticated USING (tiene_permiso('editar_finanzas_planificacion'));

ALTER TABLE public.fin_escenario ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_escenario FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fin_escenario TO authenticated;
GRANT ALL ON public.fin_escenario TO service_role;
DROP POLICY IF EXISTS fin_escenario_leer ON public.fin_escenario;
CREATE POLICY fin_escenario_leer ON public.fin_escenario FOR SELECT TO authenticated USING (tiene_permiso('ver_finanzas_planificacion'));
DROP POLICY IF EXISTS fin_escenario_crear ON public.fin_escenario;
CREATE POLICY fin_escenario_crear ON public.fin_escenario FOR INSERT TO authenticated WITH CHECK (tiene_permiso('editar_finanzas_planificacion'));
DROP POLICY IF EXISTS fin_escenario_editar ON public.fin_escenario;
CREATE POLICY fin_escenario_editar ON public.fin_escenario FOR UPDATE TO authenticated
    USING (tiene_permiso('editar_finanzas_planificacion')) WITH CHECK (tiene_permiso('editar_finanzas_planificacion'));
DROP POLICY IF EXISTS fin_escenario_borrar ON public.fin_escenario;
CREATE POLICY fin_escenario_borrar ON public.fin_escenario FOR DELETE TO authenticated USING (tiene_permiso('editar_finanzas_planificacion'));

NOTIFY pgrst, 'reload schema';
