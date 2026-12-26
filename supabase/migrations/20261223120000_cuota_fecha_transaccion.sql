-- Ticket #171 (Romina, 10/12/2026): en Cuentas por Cobrar, al pasar una cuota a "Cobrado" se abre la transacción de
-- respaldo con la fecha de la cuota; si ahí se cambia la fecha (p. ej. a 2025), la cuota se quedaba con la fecha
-- vieja: fn_confirmar_cobro / fn_confirmar_pago copian estado, transacción y monto, pero no la fecha.
--
-- Regla: una cuota cobrada/pagada lleva la fecha de su transacción (el movimiento real de dinero).
--  1. Al vincular la cuota a su transacción (confirmar cobro/pago, o insertar ya cobrada/pagada), toma su fecha.
--  2. Si después se edita la fecha de la transacción (desde cualquier pantalla), las cuotas vinculadas la siguen.
-- No cambia datos existentes (la corrección de los registros ya afectados va aparte). Idempotente.

CREATE OR REPLACE FUNCTION public.fn_cobro_fecha_de_transaccion()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_fecha date;
BEGIN
    IF NEW.id_transaccion IS NOT NULL AND NEW.estado_cobro = 'cobrado'
       AND (TG_OP = 'INSERT' OR NEW.id_transaccion IS DISTINCT FROM OLD.id_transaccion OR OLD.estado_cobro IS DISTINCT FROM 'cobrado') THEN
        SELECT fecha INTO v_fecha FROM transaccion WHERE id_transaccion = NEW.id_transaccion;
        IF v_fecha IS NOT NULL THEN NEW.fecha_cobro := v_fecha; END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.fn_pago_fecha_de_transaccion()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_fecha date;
BEGIN
    IF NEW.id_transaccion IS NOT NULL AND NEW.estado_pago = 'pagado'
       AND (TG_OP = 'INSERT' OR NEW.id_transaccion IS DISTINCT FROM OLD.id_transaccion OR OLD.estado_pago IS DISTINCT FROM 'pagado') THEN
        SELECT fecha INTO v_fecha FROM transaccion WHERE id_transaccion = NEW.id_transaccion;
        IF v_fecha IS NOT NULL THEN NEW.fecha_pago := v_fecha; END IF;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_cobro_fecha_de_transaccion ON public.cobros;
CREATE TRIGGER trg_cobro_fecha_de_transaccion BEFORE INSERT OR UPDATE OF id_transaccion, estado_cobro ON public.cobros
    FOR EACH ROW EXECUTE FUNCTION public.fn_cobro_fecha_de_transaccion();

DROP TRIGGER IF EXISTS trg_pago_fecha_de_transaccion ON public.pagos;
CREATE TRIGGER trg_pago_fecha_de_transaccion BEFORE INSERT OR UPDATE OF id_transaccion, estado_pago ON public.pagos
    FOR EACH ROW EXECUTE FUNCTION public.fn_pago_fecha_de_transaccion();

-- La transacción cambia de fecha → sus cuotas cobradas/pagadas también.
CREATE OR REPLACE FUNCTION public.fn_transaccion_fecha_a_cuotas()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NEW.fecha IS DISTINCT FROM OLD.fecha AND NEW.fecha IS NOT NULL THEN
        UPDATE cobros SET fecha_cobro = NEW.fecha
         WHERE id_transaccion = NEW.id_transaccion AND estado_cobro = 'cobrado' AND fecha_cobro IS DISTINCT FROM NEW.fecha;
        UPDATE pagos SET fecha_pago = NEW.fecha
         WHERE id_transaccion = NEW.id_transaccion AND estado_pago = 'pagado' AND fecha_pago IS DISTINCT FROM NEW.fecha;
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.fn_transaccion_fecha_a_cuotas() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_transaccion_fecha_a_cuotas ON public.transaccion;
CREATE TRIGGER trg_transaccion_fecha_a_cuotas AFTER UPDATE OF fecha ON public.transaccion
    FOR EACH ROW EXECUTE FUNCTION public.fn_transaccion_fecha_a_cuotas();
