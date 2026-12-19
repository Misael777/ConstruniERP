-- SOLO LECTURA
WITH dev(n, v) AS (VALUES
('apertura_financiera.apertura_financiera_fuente_check','auditoria_externa,estado_de_cuenta_bancario,migracion_inicial,otro'),
('centro_costo.centro_costo_estado_check','activo,baja'),
('centro_costo.centro_costo_tipo_check','area,bolsa general,cliente,consultoria,empleado,obra,otro,prestamo,proveedor,proyecto,subcontratista'),
('cobros.cobros_estado_cobro_check','cancelado,cobrado,programado'),
('conciliacion_financiera.conciliacion_financiera_estado_check','con_diferencia,cuadrada'),
('conciliacion_financiera.conciliacion_financiera_tipo_check','banco_manual,interna'),
('cronograma_dependencia.cronograma_dependencia_tipo_dependencia_check','FF,FS,SF,SS'),
('cuenta_banco.cuenta_banco_estado_check','activa,autorizada,inactiva,no_autorizada'),
('cuenta_banco.cuenta_banco_tipo_cuenta_check','ahorros,corriente,efectivo,mancomunada,plazo_fijo,sueldo'),
('cuenta_banco.cuenta_banco_tipo_moneda_check','dolares,otro,soles'),
('cuentas_pagar.cuentas_pagar_frecuencia_pago_check','mensual,quincenal,semanal,sin_periodicidad'),
('documento_proyecto.documento_proyecto_estado_check','aprobado,borrador,rechazado,revision'),
('empleados.empleados_estado_check','activo,baja'),
('factura.factura_estado_check','anulada,borrador,emitida'),
('incidencia.incidencia_estado_check','ADJUSTMENT_REQUIRED,CAUSE_IDENTIFIED,CLOSED,INVESTIGATING,OPEN,RESOLVED'),
('incidencia.incidencia_severidad_check','alta,baja,critica,media'),
('incidencia.incidencia_tipo_entidad_check','centro_costo,conciliacion,cuenta_banco,otro,revision_financiera,transaccion'),
('incidencia_evento.incidencia_evento_tipo_evento_check','ajuste_registrado,cambio_estado,creacion,nota'),
('pagos.pagos_estado_pago_check','cancelado,pagado,programado'),
('proyecto.chk_proyecto_tipo_venta','consultoria,obra'),
('restriccion.restriccion_estado_check','abierta,en_seguimiento,resuelta'),
('solicitud_aprobacion.solicitud_aprobacion_estado_check','aprobado,pendiente,rechazado'),
('solicitud_aprobacion.solicitud_aprobacion_tipo_accion_check','cerrar_venta,editar,eliminar,exportar,quitar_aprobacion'),
('solicitud_aprobacion.solicitud_aprobacion_tipo_entidad_check','cliente,exportacion,proyecto,transaccion'),
('ticket.ticket_estado_check','abierto,aprobado,cerrado,en_progreso,rechazado,resuelto'),
('ticket.ticket_prioridad_check','alta,baja,critica,media'),
('ticket.ticket_tipo_check','incidencia,reclamo,requerimiento,sugerencia'),
('transaccion.transaccion_documento_pendiente_check','no,si'),
('transaccion.transaccion_estado_check','activo,anulado,consulta'),
('transaccion.transaccion_tipo_alcance_check','externa,interna'),
('transaccion.transaccion_tipo_check','egreso,financiamiento,ingreso,transferencia'),
('transaccion.transaccion_tipo_moneda_check','dolares,soles')
), prod AS (
  SELECT conrelid::regclass || '.' || conname AS n,
         (SELECT string_agg(m[1], ',' ORDER BY m[1] COLLATE "C") FROM regexp_matches(pg_get_constraintdef(oid), '''([^'']*)''', 'g') m) AS v
  FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype = 'c'
)
SELECT d.n AS regla, d.v AS dev, p.v AS produccion FROM dev d LEFT JOIN prod p ON p.n = d.n WHERE d.v IS DISTINCT FROM p.v ORDER BY 1;
