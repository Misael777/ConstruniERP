-- Proveedor o cliente nuevo registrado desde el formulario de Transacciones por alguien que no es administrador
-- (pedido de la clienta, 22/12/2026): llega un aviso a la campanita de los administradores para revisarlo.
-- Aprobar = queda como está; Rechazar = se da de baja. Nuevos valores: tipo_entidad 'proveedor', tipo_accion 'crear'.
ALTER TABLE public.solicitud_aprobacion DROP CONSTRAINT IF EXISTS solicitud_aprobacion_tipo_entidad_check;
ALTER TABLE public.solicitud_aprobacion ADD CONSTRAINT solicitud_aprobacion_tipo_entidad_check
	CHECK (tipo_entidad::text = ANY (ARRAY['cliente', 'proyecto', 'exportacion', 'transaccion', 'proveedor']::text[]));

ALTER TABLE public.solicitud_aprobacion DROP CONSTRAINT IF EXISTS solicitud_aprobacion_tipo_accion_check;
ALTER TABLE public.solicitud_aprobacion ADD CONSTRAINT solicitud_aprobacion_tipo_accion_check
	CHECK (tipo_accion::text = ANY (ARRAY['editar', 'eliminar', 'cerrar_venta', 'exportar', 'quitar_aprobacion', 'crear']::text[]));
