-- RR. HH. → Subcontratistas conectado con Finanzas (Fase 1, tickets #191, #189, #188, #194, #195, #190).
--
-- #191  Una valorización APROBADA es una Cuenta por Pagar: al aprobarla se crea sola (proveedor del subcontratista,
--       centro de costo del contrato, monto = neto). Solo contratos en soles; los de dólares siguen con el pago manual.
--       Si se observa o se elimina sin pagos, su cuenta se borra; con pagos, se bloquea (primero se anulan los pagos).
-- #189/#188  El pago se registra en Transacciones (vinculado a esa cuenta). Cuando la cuenta queda en saldo 0 la
--       valorización pasa sola a "Pagada" (fecha y N° de transacción); si se anula el pago, vuelve a "Aprobada".
--       Desde RR. HH. ya no se marca "pagada" a mano en contratos en soles con cuenta por pagar.
-- #194  fn_rrhh_subcontratista_pagos: egresos de Transacciones hechos a cada subcontratista (cualquier obra), con la
--       valorización que pagan si la hay. Solo lectura, para quien ve Subcontratistas.
-- #190  fn_rrhh_subcontratista_tareo: lo enviado del tareo de los trabajadores de cada subcontratista (personal con el
--       RUC del subcontratista como empleador), por obra y periodo, con lo pagado de su planilla.
-- #195  fn_resumen_pagos_centro: lo pagado a la fecha y lo pendiente (cuentas por pagar) de un proveedor/subcontratista.
--
-- Datos existentes: las valorizaciones ya APROBADAS en soles reciben su cuenta por pagar (al final del archivo).
-- Idempotente.

ALTER TABLE public.rrhh_valorizacion
    ADD COLUMN IF NOT EXISTS id_cuenta_pagar bigint REFERENCES public.cuentas_pagar (id_cuenta_pagar) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS rrhh_valorizacion_cxp_idx ON public.rrhh_valorizacion (id_cuenta_pagar);

-- ───────────── Crear la cuenta por pagar de una valorización ─────────────
CREATE OR REPLACE FUNCTION public.fn_rrhh_valorizacion_crear_cxp(p_id_subcontrato bigint, p_numero smallint, p_fecha date, p_neto numeric)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    c       rrhh_subcontrato;
    v_prov  bigint;
    v_razon text;
    v_base  numeric;
    v_cxp   bigint;
    v_num   text;
BEGIN
    SELECT * INTO c FROM rrhh_subcontrato WHERE id_subcontrato = p_id_subcontrato;
    IF NOT FOUND OR c.moneda <> 'PEN' OR coalesce(p_neto, 0) <= 0 THEN
        RETURN NULL;
    END IF;
    SELECT s.id_proveedor, p.razon_social INTO v_prov, v_razon
      FROM rrhh_subcontratista s JOIN proveedor p ON p.id_proveedor = s.id_proveedor
     WHERE s.id_subcontratista = c.id_subcontratista;
    IF v_prov IS NULL THEN RETURN NULL; END IF;

    v_num := coalesce(nullif(btrim(c.numero), ''), 'SC-' || c.id_subcontrato);
    v_base := CASE WHEN c.incluye_igv AND c.igv_pct > 0 THEN round(p_neto / (1 + c.igv_pct / 100), 2) ELSE p_neto END;

    INSERT INTO cuentas_pagar (id_proveedor, id_centro_costo, num_documento, monto_comprometido, monto_pagado, saldo_pendiente,
                               monto_imponible, monto_igv, fecha_emision, fecha_vencimiento, estado, observacion,
                               frecuencia_pago, usuario_registro, responsable)
    VALUES (v_prov, c.id_centro_costo, left(format('VAL-%s %s', lpad(p_numero::text, 2, '0'), v_num), 20), p_neto, 0, p_neto,
            v_base, p_neto - v_base, p_fecha, NULL, 'pendiente',
            left(format('Valorización N° %s del subcontrato %s · %s', lpad(p_numero::text, 2, '0'), v_num, btrim(v_razon)), 200),
            'sin_periodicidad', 'sistema', 'Subcontratistas')
    RETURNING id_cuenta_pagar INTO v_cxp;
    RETURN v_cxp;
END $$;
REVOKE ALL ON FUNCTION public.fn_rrhh_valorizacion_crear_cxp(bigint, smallint, date, numeric) FROM PUBLIC, anon, authenticated;

-- Pagado (en soles) de una cuenta por pagar.
CREATE OR REPLACE FUNCTION public.fn_cxp_pagado(p_id_cuenta_pagar bigint) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT coalesce(sum(monto), 0) FROM pagos WHERE id_cuenta_pagar = p_id_cuenta_pagar AND estado_pago = 'pagado'
$$;
REVOKE ALL ON FUNCTION public.fn_cxp_pagado(bigint) FROM PUBLIC, anon, authenticated;

-- ───────────── Valorización → cuenta por pagar ─────────────
-- BEFORE: corre después de trg_rrhh_valorizacion_flujo (orden alfabético), con la transición ya validada.
CREATE OR REPLACE FUNCTION public.fn_rrhh_valorizacion_cxp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_pagado numeric;
    v_sync   boolean := coalesce(current_setting('rrhh.sync_cxp', true), '') = '1';
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.id_cuenta_pagar IS NOT NULL THEN
            v_pagado := fn_cxp_pagado(OLD.id_cuenta_pagar);
            IF v_pagado > 0 THEN
                RAISE EXCEPTION 'La valorización N° % ya tiene pagos registrados en Transacciones (S/ %). Anula esas transacciones antes de eliminarla.',
                    OLD.numero, to_char(v_pagado, 'FM999G999G990D00') USING ERRCODE = 'P0001';
            END IF;
        END IF;
        RETURN OLD;
    END IF;

    -- Aprobada: nace su cuenta por pagar.
    IF NEW.estado = 'aprobada' AND OLD.estado = 'pendiente' AND NEW.id_cuenta_pagar IS NULL THEN
        NEW.id_cuenta_pagar := fn_rrhh_valorizacion_crear_cxp(NEW.id_subcontrato, NEW.numero, NEW.fecha, NEW.monto_neto);
    END IF;

    -- Observada: su cuenta se borra si no tiene pagos.
    IF NEW.estado = 'observada' AND OLD.estado <> 'observada' AND OLD.id_cuenta_pagar IS NOT NULL THEN
        v_pagado := fn_cxp_pagado(OLD.id_cuenta_pagar);
        IF v_pagado > 0 THEN
            RAISE EXCEPTION 'La valorización N° % ya tiene pagos registrados en Transacciones (S/ %). Anula esas transacciones antes de observarla.',
                OLD.numero, to_char(v_pagado, 'FM999G999G990D00') USING ERRCODE = 'P0001';
        END IF;
        NEW.id_cuenta_pagar := NULL;  -- la cuenta se borra en trg_rrhh_valorizacion_cxp_limpiar (AFTER)
    END IF;

    -- Con cuenta por pagar, "pagada" la decide Transacciones (ver fn_cxp_sync_valorizacion).
    IF NEW.estado IS DISTINCT FROM OLD.estado AND (NEW.estado = 'pagada' OR OLD.estado = 'pagada')
       AND coalesce(NEW.id_cuenta_pagar, OLD.id_cuenta_pagar) IS NOT NULL AND NOT v_sync THEN
        RAISE EXCEPTION 'El pago de esta valorización se registra (o se anula) en Finanzas → Transacciones, vinculado a su cuenta por pagar.'
            USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_rrhh_valorizacion_zz_cxp ON public.rrhh_valorizacion;
CREATE TRIGGER trg_rrhh_valorizacion_zz_cxp BEFORE UPDATE OR DELETE ON public.rrhh_valorizacion
    FOR EACH ROW EXECUTE FUNCTION public.fn_rrhh_valorizacion_cxp();

-- AFTER: la cuenta que dejó de usarse se borra cuando la valorización ya no la referencia (borrarla en el BEFORE
-- haría que la llave foránea intente modificar la misma fila que se está actualizando).
CREATE OR REPLACE FUNCTION public.fn_rrhh_valorizacion_cxp_limpiar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF OLD.id_cuenta_pagar IS NOT NULL AND (TG_OP = 'DELETE' OR NEW.id_cuenta_pagar IS DISTINCT FROM OLD.id_cuenta_pagar)
       AND fn_cxp_pagado(OLD.id_cuenta_pagar) = 0 THEN
        DELETE FROM cuentas_pagar WHERE id_cuenta_pagar = OLD.id_cuenta_pagar;
    END IF;
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_rrhh_valorizacion_cxp_limpiar ON public.rrhh_valorizacion;
CREATE TRIGGER trg_rrhh_valorizacion_cxp_limpiar AFTER UPDATE OR DELETE ON public.rrhh_valorizacion
    FOR EACH ROW EXECUTE FUNCTION public.fn_rrhh_valorizacion_cxp_limpiar();

-- ───────────── Cuenta por pagar → valorización (pagada / aprobada) ─────────────
CREATE OR REPLACE FUNCTION public.fn_cxp_sync_valorizacion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v       rrhh_valorizacion;
    v_fecha date;
    v_ref   text;
BEGIN
    SELECT * INTO v FROM rrhh_valorizacion WHERE id_cuenta_pagar = NEW.id_cuenta_pagar;
    IF NOT FOUND THEN RETURN NULL; END IF;

    PERFORM set_config('rrhh.sync_cxp', '1', true);
    IF NEW.saldo_pendiente <= 0 AND NEW.monto_pagado > 0 AND v.estado = 'aprobada' THEN
        SELECT max(p.fecha_pago), left('Transacción N° ' || string_agg(DISTINCT p.id_transaccion::text, ', '), 120)
          INTO v_fecha, v_ref
          FROM pagos p WHERE p.id_cuenta_pagar = NEW.id_cuenta_pagar AND p.estado_pago = 'pagado';
        UPDATE rrhh_valorizacion
           SET estado = 'pagada', fecha_pago = coalesce(v_fecha, current_date), referencia_pago = v_ref
         WHERE id_valorizacion = v.id_valorizacion;
    ELSIF NEW.saldo_pendiente > 0 AND v.estado = 'pagada' THEN
        UPDATE rrhh_valorizacion SET estado = 'aprobada' WHERE id_valorizacion = v.id_valorizacion;
    END IF;
    PERFORM set_config('rrhh.sync_cxp', '', true);
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_cxp_sync_valorizacion ON public.cuentas_pagar;
CREATE TRIGGER trg_cxp_sync_valorizacion AFTER UPDATE OF saldo_pendiente, monto_pagado, estado ON public.cuentas_pagar
    FOR EACH ROW WHEN (NEW.saldo_pendiente IS DISTINCT FROM OLD.saldo_pendiente OR NEW.estado IS DISTINCT FROM OLD.estado)
    EXECUTE FUNCTION public.fn_cxp_sync_valorizacion();

-- ───────────── #194 Pagos hechos en Transacciones a cada subcontratista ─────────────
CREATE OR REPLACE FUNCTION public.fn_rrhh_subcontratista_pagos()
RETURNS TABLE (id_transaccion bigint, fecha date, id_proveedor bigint, id_centro_costo_origen bigint, categoria text,
               descripcion text, tipo_moneda text, monto_total numeric, monto_soles numeric, id_valorizacion bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NOT tiene_permiso('ver_rrhh_subcontratistas') THEN
        RAISE EXCEPTION 'Sin permiso para ver subcontratistas.' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT t.id_transaccion::bigint, t.fecha::date, cc.id_proveedor::bigint, t.id_centro_costo_origen::bigint, t.categoria::text,
           t.descripcion::text, coalesce(t.tipo_moneda, 'soles')::text, t.monto_total::numeric, fn_monto_soles_transaccion(t),
           (SELECT v.id_valorizacion FROM pagos p JOIN rrhh_valorizacion v ON v.id_cuenta_pagar = p.id_cuenta_pagar
             WHERE p.id_transaccion = t.id_transaccion LIMIT 1)::bigint
      FROM transaccion t
      JOIN centro_costo cc ON cc.id_centro_costo = t.id_centro_costo_destino
     WHERE t.tipo = 'egreso' AND t.estado = 'activo'
       AND cc.id_proveedor IN (SELECT s.id_proveedor FROM rrhh_subcontratista s)
     ORDER BY t.fecha DESC, t.id_transaccion DESC;
END $$;
REVOKE ALL ON FUNCTION public.fn_rrhh_subcontratista_pagos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_rrhh_subcontratista_pagos() TO authenticated;

-- ───────────── #190 Tareo enviado de los trabajadores de cada subcontratista ─────────────
CREATE OR REPLACE FUNCTION public.fn_rrhh_subcontratista_tareo()
RETURNS TABLE (id_subcontratista bigint, id_centro_costo bigint, inicio date, fin date, trabajadores integer,
               enviado numeric, pagado numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NOT tiene_permiso('ver_rrhh_subcontratistas') THEN
        RAISE EXCEPTION 'Sin permiso para ver subcontratistas.' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT s.id_subcontratista::bigint, pl.id_centro_costo::bigint, pl.inicio, pl.fin,
           count(DISTINCT tt.id_personal)::integer,
           sum(e.monto)::numeric,
           coalesce(sum(e.monto) FILTER (WHERE pg.estado_pago = 'pagado'), 0)::numeric
      FROM tareo_envio e
      JOIN tareo_trabajador tt ON tt.id_tareo_trabajador = e.id_tareo_trabajador
      JOIN personal pe ON pe.id_personal = tt.id_personal
      JOIN planilla pl ON pl.id_planilla = e.id_planilla
      JOIN proveedor pr ON pr.ruc = pe.empleador_ruc
      JOIN rrhh_subcontratista s ON s.id_proveedor = pr.id_proveedor
      LEFT JOIN pagos pg ON pg.id_pago = e.id_pago
     WHERE pe.empleador_ruc IS NOT NULL
     GROUP BY s.id_subcontratista, pl.id_centro_costo, pl.inicio, pl.fin
     ORDER BY pl.inicio DESC;
END $$;
REVOKE ALL ON FUNCTION public.fn_rrhh_subcontratista_tareo() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_rrhh_subcontratista_tareo() TO authenticated;

-- ───────────── #195 Pagado y por pagar de un proveedor / subcontratista ─────────────
CREATE OR REPLACE FUNCTION public.fn_resumen_pagos_centro(p_id_centro_costo bigint)
RETURNS TABLE (pagado numeric, por_pagar numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_prov bigint;
BEGIN
    IF NOT tiene_permiso('ver_finanzas_transacciones') THEN
        RAISE EXCEPTION 'Sin permiso para ver transacciones.' USING ERRCODE = '42501';
    END IF;
    SELECT cc.id_proveedor INTO v_prov FROM centro_costo cc WHERE cc.id_centro_costo = p_id_centro_costo;
    RETURN QUERY SELECT
        (SELECT coalesce(sum(fn_monto_soles_transaccion(t)), 0) FROM transaccion t
          WHERE t.tipo = 'egreso' AND t.estado = 'activo' AND t.id_centro_costo_destino = p_id_centro_costo)::numeric,
        (SELECT coalesce(sum(c.saldo_pendiente), 0) FROM cuentas_pagar c
          WHERE v_prov IS NOT NULL AND c.id_proveedor = v_prov AND c.activo AND NOT coalesce(c.solo_proyeccion, false))::numeric;
END $$;
REVOKE ALL ON FUNCTION public.fn_resumen_pagos_centro(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_resumen_pagos_centro(bigint) TO authenticated;

-- ───────────── Datos existentes: aprobadas en soles sin cuenta por pagar ─────────────
UPDATE public.rrhh_valorizacion v
   SET id_cuenta_pagar = public.fn_rrhh_valorizacion_crear_cxp(v.id_subcontrato, v.numero, v.fecha, v.monto_neto)
 WHERE v.estado = 'aprobada' AND v.id_cuenta_pagar IS NULL;

NOTIFY pgrst, 'reload schema';
