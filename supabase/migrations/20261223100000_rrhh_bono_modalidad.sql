-- Recursos Humanos → Bonos e Incentivos: modalidades (diseño de la clienta, 22/12/2026: «Resumen» y «Nuevo bono o incentivo»).
--  - modalidad: monetario (transferencia, efectivo, por planilla), en especie (vales, regalos, canastas) o beneficio
--    (capacitaciones, cursos, días libres, seguros…). tipo_incentivo debe corresponder a la modalidad.
--  - cantidad × valor_unitario = monto (lo calcula la base). Ej.: 1 vale de S/ 100 por persona.
--  - detalle (ej. «Curso de Revit»), fecha_vencimiento (vales) y lote (bonos creados juntos para varios beneficiarios).
--  - Estado nuevo 'borrador': lo ve solo su autor y quien aprueba; «Enviar a aprobación» lo pasa a 'pendiente'.
--  - 'pagado' sigue siendo «ya se entregó» (pago, entrega del vale o regalo, o beneficio otorgado).
-- Los bonos existentes quedan como monetario / transferencia, con cantidad 1 y valor = monto. Idempotente.
-- Requiere 20261218140000_rrhh_bonos y 20261219110000_rrhh_bono_autor_y_supervisor.

ALTER TABLE public.rrhh_bono ADD COLUMN IF NOT EXISTS modalidad varchar(12) NOT NULL DEFAULT 'monetario';
ALTER TABLE public.rrhh_bono ADD COLUMN IF NOT EXISTS tipo_incentivo varchar(30) NOT NULL DEFAULT 'transferencia';
ALTER TABLE public.rrhh_bono ADD COLUMN IF NOT EXISTS detalle varchar(200);
ALTER TABLE public.rrhh_bono ADD COLUMN IF NOT EXISTS cantidad integer NOT NULL DEFAULT 1;
ALTER TABLE public.rrhh_bono ADD COLUMN IF NOT EXISTS valor_unitario numeric(12, 2);
ALTER TABLE public.rrhh_bono ADD COLUMN IF NOT EXISTS fecha_vencimiento date;
ALTER TABLE public.rrhh_bono ADD COLUMN IF NOT EXISTS lote uuid;
CREATE INDEX IF NOT EXISTS rrhh_bono_lote_idx ON public.rrhh_bono (lote) WHERE lote IS NOT NULL;

UPDATE public.rrhh_bono SET valor_unitario = monto WHERE valor_unitario IS NULL;

-- monto = cantidad × valor unitario. Si no llega el valor unitario (pantallas anteriores), es el monto con cantidad 1.
CREATE OR REPLACE FUNCTION public.fn_rrhh_bono_monto() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF NEW.valor_unitario IS NULL THEN
        NEW.cantidad := 1;
        NEW.valor_unitario := NEW.monto;
    ELSIF TG_OP = 'UPDATE' AND NEW.monto IS DISTINCT FROM OLD.monto AND NEW.valor_unitario = OLD.valor_unitario AND NEW.cantidad = OLD.cantidad THEN
        -- Solo cambió el monto (pantallas anteriores): se toma como valor de una unidad.
        NEW.cantidad := 1;
        NEW.valor_unitario := NEW.monto;
    END IF;
    NEW.monto := round(NEW.cantidad * NEW.valor_unitario, 2);
    NEW.detalle := nullif(btrim(coalesce(NEW.detalle, '')), '');
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS rrhh_bono_monto ON public.rrhh_bono;
CREATE TRIGGER rrhh_bono_monto BEFORE INSERT OR UPDATE ON public.rrhh_bono
    FOR EACH ROW EXECUTE FUNCTION public.fn_rrhh_bono_monto();

ALTER TABLE public.rrhh_bono ALTER COLUMN valor_unitario SET NOT NULL;

ALTER TABLE public.rrhh_bono DROP CONSTRAINT IF EXISTS rrhh_bono_modalidad_check;
ALTER TABLE public.rrhh_bono ADD CONSTRAINT rrhh_bono_modalidad_check CHECK (
    (modalidad = 'monetario' AND tipo_incentivo IN ('transferencia', 'efectivo', 'planilla'))
    OR (modalidad = 'especie' AND tipo_incentivo IN ('vale_supermercado', 'vale_combustible', 'vale_otro', 'regalo', 'canasta', 'otro_especie'))
    OR (modalidad = 'beneficio' AND tipo_incentivo IN ('capacitacion', 'curso', 'dia_libre', 'seguro', 'otro_beneficio'))
);
ALTER TABLE public.rrhh_bono DROP CONSTRAINT IF EXISTS rrhh_bono_cantidad_check;
ALTER TABLE public.rrhh_bono ADD CONSTRAINT rrhh_bono_cantidad_check CHECK (cantidad BETWEEN 1 AND 999 AND valor_unitario > 0);
ALTER TABLE public.rrhh_bono DROP CONSTRAINT IF EXISTS rrhh_bono_vencimiento_check;
ALTER TABLE public.rrhh_bono ADD CONSTRAINT rrhh_bono_vencimiento_check CHECK (
    fecha_vencimiento IS NULL OR (modalidad = 'especie' AND (fecha_pago_programada IS NULL OR fecha_vencimiento >= fecha_pago_programada))
);
ALTER TABLE public.rrhh_bono DROP CONSTRAINT IF EXISTS rrhh_bono_estado_check;
ALTER TABLE public.rrhh_bono ADD CONSTRAINT rrhh_bono_estado_check CHECK (estado IN ('borrador', 'pendiente', 'aprobado', 'rechazado', 'pagado', 'baja'));

-- Borradores: solo su autor y quien aprueba.
DROP POLICY IF EXISTS rrhh_bono_leer ON public.rrhh_bono;
CREATE POLICY rrhh_bono_leer ON public.rrhh_bono FOR SELECT TO authenticated
    USING (tiene_permiso('aprobar_bonos')
        OR (tiene_permiso('ver_rrhh_bonos') AND (estado <> 'borrador' OR creado_por = (SELECT auth.uid()))));
DROP POLICY IF EXISTS rrhh_bono_crear ON public.rrhh_bono;
CREATE POLICY rrhh_bono_crear ON public.rrhh_bono FOR INSERT TO authenticated
    WITH CHECK (tiene_permiso('aprobar_bonos') OR (tiene_permiso('ver_rrhh_bonos') AND estado IN ('borrador', 'pendiente')));
DROP POLICY IF EXISTS rrhh_bono_editar ON public.rrhh_bono;
CREATE POLICY rrhh_bono_editar ON public.rrhh_bono FOR UPDATE TO authenticated
    USING (tiene_permiso('aprobar_bonos')
        OR (tiene_permiso('ver_rrhh_bonos') AND creado_por = (SELECT auth.uid()) AND estado IN ('borrador', 'pendiente', 'rechazado')))
    WITH CHECK (tiene_permiso('aprobar_bonos')
        OR (tiene_permiso('ver_rrhh_bonos') AND creado_por = (SELECT auth.uid()) AND estado IN ('borrador', 'pendiente', 'baja')));

NOTIFY pgrst, 'reload schema';
