-- Ticket #134 (rechazo 05/12/2026, caso Guillermo: dos CxP de planilla, S/ 5,166.67 en vez de 5,000 y una CxP de
-- diciembre sin tareo aprobado). Requiere 20261125120000.
--
-- 1) Monto: la estimación de un sueldo semanal/quincenal/mensual era sueldo ÷ 7/15/30 × días del periodo, así que un
--    mes de 31 días (o la quincena 16–31) salía de más (5,000 ÷ 30 × 31 = 5,166.67). Ahora es sueldo ÷ días del propio
--    periodo × días por cubrir: el periodo completo es exactamente el sueldo (y sigue prorrateando ingresos y ceses).
-- 2) CxP huérfanas: si a un trabajador le cambian la periodicidad (semanal → mensual), la planilla del grupo anterior
--    no se volvía a calcular y quedaba con la estimación vieja. fn_planilla_proyectar_todo ahora también recalcula
--    las planillas del periodo en curso (su estimación queda en 0 si ya nadie es de ese grupo).
-- 3) Una CxP de planilla que solo es estimación (sin tareo enviado, aprobado ni reservado) queda marcada con
--    cuentas_pagar.solo_proyeccion; Cuentas por Pagar la oculta por defecto (botón para verlas). Sigue contando en el
--    flujo proyectado igual que antes.
--
-- AL APLICARLA recalcula, UNA vez, las planillas desde el 30/11/2026 que aún no tienen pagos reales (solo cuotas
-- "Proyección de planilla"): corrige los montos de diciembre y la CxP semanal huérfana. No toca cuotas pagadas ni
-- tareos enviados. Idempotente.

ALTER TABLE public.cuentas_pagar ADD COLUMN IF NOT EXISTS solo_proyeccion boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.fn_planilla_recalcular(p_id_planilla bigint)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
    v_pl planilla;
    v_total numeric;
    v_pago bigint;
    v_fechas date[];
    v_montos numeric[];
    i integer;
BEGIN
    SELECT * INTO v_pl FROM planilla WHERE id_planilla = p_id_planilla;
    IF NOT FOUND OR v_pl.id_cuenta_pagar IS NULL THEN RETURN; END IF;

    DELETE FROM planilla_proyeccion WHERE id_planilla = v_pl.id_planilla;

    -- (1) Estimado: días del periodo no cubiertos por un tareo (enviado, aprobado o reservado) × S/ por día.
    INSERT INTO planilla_proyeccion (id_planilla, id_personal, concepto, fecha, dias, monto)
    SELECT v_pl.id_planilla, p.id_personal, 'estimado', v_pl.fin, count(*),
           round(sum(CASE WHEN p.periodicidad_pago = 'diaria' THEN p.monto_pago
                          ELSE p.monto_pago / (v_pl.fin - v_pl.inicio + 1) END), 2)
    FROM personal p
    CROSS JOIN LATERAL generate_series(GREATEST(v_pl.inicio, COALESCE(p.fecha_ingreso, v_pl.inicio)),
                                       LEAST(v_pl.fin, COALESCE(p.fecha_cese, v_pl.fin)), interval '1 day') AS g(dia)
    WHERE p.id_centro_costo = v_pl.id_centro_costo
      AND (v_pl.id_personal IS NULL OR p.id_personal = v_pl.id_personal)
      AND p.estado = 'activo'
      AND COALESCE(p.monto_pago, 0) > 0
      AND fn_planilla_grupo(p.periodicidad_pago) = v_pl.grupo
      AND (p.periodicidad_pago <> 'diaria' OR (
            CASE WHEN EXISTS (SELECT 1 FROM horario_dia hd WHERE hd.id_horario = p.id_horario)
                 THEN EXISTS (SELECT 1 FROM horario_dia hd WHERE hd.id_horario = p.id_horario AND hd.dia = extract(isodow FROM g.dia)::int)
                 ELSE extract(isodow FROM g.dia) < 7 END))
      AND NOT EXISTS (
            SELECT 1 FROM tareo_trabajador tt JOIN tareo_semana ts ON ts.id_tareo = tt.id_tareo
            WHERE tt.id_personal = p.id_personal AND ts.id_centro_costo = v_pl.id_centro_costo
              AND (tt.enviado > 0 OR tt.aprobado_monto IS NOT NULL OR tt.reserva_monto IS NOT NULL)
              AND g.dia::date BETWEEN ts.semana_inicio AND fn_tareo_fin(ts.periodo, ts.semana_inicio))
    GROUP BY p.id_personal
    HAVING round(sum(CASE WHEN p.periodicidad_pago = 'diaria' THEN p.monto_pago
                          ELSE p.monto_pago / (v_pl.fin - v_pl.inicio + 1) END), 2) > 0;

    -- (2) Saldo de tareos enviados en parte; (3) aprobado o (4) reservado, aún sin enviar.
    INSERT INTO planilla_proyeccion (id_planilla, id_personal, concepto, fecha, dias, monto)
    SELECT v_pl.id_planilla, id_personal, concepto, fecha, NULL, round(sum(monto), 2)
    FROM (
        SELECT tt.id_personal,
               CASE WHEN tt.enviado > 0 THEN 'saldo_tareo' WHEN tt.aprobado_monto IS NOT NULL THEN 'aprobado' ELSE 'reserva' END AS concepto,
               CASE WHEN tt.enviado > 0 THEN v_pl.fin ELSE COALESCE(tt.reserva_fecha, v_pl.fin) END AS fecha,
               CASE WHEN tt.enviado > 0 THEN GREATEST(tt.total - tt.enviado, 0) ELSE COALESCE(tt.aprobado_monto, tt.reserva_monto) END AS monto
        FROM tareo_trabajador tt
        JOIN tareo_semana ts ON ts.id_tareo = tt.id_tareo
        JOIN personal p ON p.id_personal = tt.id_personal
        WHERE ts.id_centro_costo = v_pl.id_centro_costo
          AND (v_pl.id_personal IS NULL OR tt.id_personal = v_pl.id_personal)
          AND (tt.enviado > 0 OR tt.aprobado_monto IS NOT NULL OR tt.reserva_monto IS NOT NULL)
          AND fn_planilla_grupo(p.periodicidad_pago) = v_pl.grupo
          AND ts.semana_inicio BETWEEN v_pl.inicio AND v_pl.fin
    ) x
    GROUP BY id_personal, concepto, fecha
    HAVING round(sum(monto), 2) > 0;

    -- Cuotas "Proyección de planilla": una por fecha.
    SELECT COALESCE(array_agg(fecha ORDER BY fecha), '{}'), COALESCE(array_agg(monto ORDER BY fecha), '{}')
      INTO v_fechas, v_montos
    FROM (SELECT fecha, sum(monto) AS monto FROM planilla_proyeccion WHERE id_planilla = v_pl.id_planilla GROUP BY fecha HAVING sum(monto) > 0) s;

    FOR i IN 1 .. COALESCE(array_length(v_fechas, 1), 0) LOOP
        v_pago := NULL;
        SELECT id_pago INTO v_pago FROM pagos
        WHERE id_cuenta_pagar = v_pl.id_cuenta_pagar AND estado_pago = 'programado' AND referencia = 'Proyección de planilla' AND fecha_pago = v_fechas[i]
        ORDER BY id_pago LIMIT 1;
        IF v_pago IS NULL THEN
            SELECT id_pago INTO v_pago FROM pagos
            WHERE id_cuenta_pagar = v_pl.id_cuenta_pagar AND estado_pago = 'programado' AND referencia = 'Proyección de planilla'
              AND fecha_pago <> ALL (v_fechas)
            ORDER BY id_pago LIMIT 1;
        END IF;
        IF v_pago IS NULL THEN
            INSERT INTO pagos (id_cuenta_pagar, monto, fecha_pago, estado_pago, referencia, usuario_registro)
            VALUES (v_pl.id_cuenta_pagar, v_montos[i], v_fechas[i], 'programado', 'Proyección de planilla', 'sistema');
        ELSE
            UPDATE pagos SET monto = v_montos[i], fecha_pago = v_fechas[i] WHERE id_pago = v_pago;
        END IF;
    END LOOP;

    DELETE FROM pagos pg
    WHERE pg.id_cuenta_pagar = v_pl.id_cuenta_pagar AND pg.estado_pago = 'programado' AND pg.referencia = 'Proyección de planilla'
      AND (pg.fecha_pago <> ALL (v_fechas)
           OR EXISTS (SELECT 1 FROM pagos o
                      WHERE o.id_cuenta_pagar = pg.id_cuenta_pagar AND o.estado_pago = 'programado'
                        AND o.referencia = 'Proyección de planilla' AND o.fecha_pago = pg.fecha_pago AND o.id_pago < pg.id_pago));

    SELECT COALESCE(sum(monto), 0) INTO v_total FROM pagos WHERE id_cuenta_pagar = v_pl.id_cuenta_pagar AND estado_pago <> 'cancelado';
    UPDATE cuentas_pagar SET monto_comprometido = v_total, monto_imponible = v_total WHERE id_cuenta_pagar = v_pl.id_cuenta_pagar;
    PERFORM fn_recalcular_cuenta_pagar(v_pl.id_cuenta_pagar);

    -- Ticket #134: ¿es SOLO una estimación? (sin tareo enviado, aprobado ni reservado, y sin cuotas reales).
    UPDATE cuentas_pagar SET solo_proyeccion = (
        NOT EXISTS (SELECT 1 FROM pagos WHERE id_cuenta_pagar = v_pl.id_cuenta_pagar AND estado_pago <> 'cancelado'
                                         AND referencia IS DISTINCT FROM 'Proyección de planilla')
        AND NOT EXISTS (SELECT 1 FROM planilla_proyeccion WHERE id_planilla = v_pl.id_planilla AND concepto <> 'estimado'))
    WHERE id_cuenta_pagar = v_pl.id_cuenta_pagar;
END $function$;


-- Proyección del periodo actual (obras agrupadas; Consultoría y Corporativo, una por trabajador) y, además, las
-- planillas ya creadas del periodo en curso que el bucle no visita (grupo que quedó sin trabajadores).
CREATE OR REPLACE FUNCTION public.fn_planilla_proyectar_todo()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    r record;
    v_n integer := 0;
    v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
    v_hechas bigint[] := '{}';
    v_id bigint;
BEGIN
    FOR r IN
        SELECT DISTINCT p.id_centro_costo, fn_planilla_grupo(p.periodicidad_pago) AS grupo, fn_planilla_dueno(p.id_centro_costo, p.id_personal) AS dueno
        FROM personal p
        WHERE p.estado = 'activo' AND p.id_centro_costo IS NOT NULL AND COALESCE(p.monto_pago, 0) > 0
    LOOP
        -- false: si el usuario eliminó la CxP de este periodo, no se vuelve a crear.
        v_id := fn_planilla_asegurar(r.id_centro_costo, r.grupo, v_hoy, false, r.dueno);
        PERFORM fn_planilla_recalcular(v_id);
        IF v_id IS NOT NULL THEN v_hechas := v_hechas || v_id; END IF;
        v_n := v_n + 1;
    END LOOP;
    FOR v_id IN
        SELECT id_planilla FROM planilla
        WHERE id_cuenta_pagar IS NOT NULL AND v_hoy BETWEEN inicio AND fin AND id_planilla <> ALL (v_hechas)
    LOOP
        PERFORM fn_planilla_recalcular(v_id);
        v_n := v_n + 1;
    END LOOP;
    RETURN v_n;
END $function$;

-- Corrección única (ver cabecera).
DO $$
DECLARE v_id bigint;
BEGIN
    FOR v_id IN
        SELECT pl.id_planilla FROM planilla pl
        WHERE pl.id_cuenta_pagar IS NOT NULL AND pl.fin >= DATE '2026-11-30'
          AND NOT EXISTS (SELECT 1 FROM pagos pg WHERE pg.id_cuenta_pagar = pl.id_cuenta_pagar AND pg.estado_pago <> 'cancelado'
                                                  AND pg.referencia IS DISTINCT FROM 'Proyección de planilla')
    LOOP
        PERFORM fn_planilla_recalcular(v_id);
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
