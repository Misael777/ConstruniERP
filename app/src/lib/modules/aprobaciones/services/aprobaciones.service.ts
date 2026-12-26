/**
 * Solicitudes de aprobación (campanita de notificaciones) — a pedido del usuario: un usuario SIN
 * rango de administrador ya no puede eliminar/editar un cliente o cerrar/editar una venta
 * directamente. En su lugar se crea una fila acá, visible para todos los administradores; cualquiera
 * puede aprobarla (aplica el cambio real, reusando la MISMA lógica que un admin usa al actuar
 * directo) o rechazarla (no toca el registro original). Ver solicitud_aprobacion_migration.sql.
 *
 * Recibe el SupabaseClient como parámetro — mismo criterio que el resto de los servicios del ERP,
 * para funcionar igual en web y en Tauri (sin servidor embebido).
 */

import { borrarArchivosDriveHuerfanos } from '$lib/shared/borrarArchivosDrive';
import type { SupabaseClient } from '@supabase/supabase-js';
import { permisosState } from '$lib/stores/permisos.svelte';
import { getOrCrearCentroCostoParaEntidad, getOrCrearCentroCostoCompartido, actualizarSaldoCentroCostoProyecto, darDeBajaCentroCostoDeEntidad, restaurarCentroCostoDeEntidad, getMontoRecibidoPorCentroCosto } from '$lib/modules/centro-costos/services/centroCostos.service';
import { createTransaccion, desaprobarTransaccion, type Transaccion } from '$lib/modules/transacciones/services/transacciones.service';
import { asegurarCuentaCobrarDeVenta } from '$lib/modules/cuentas-cobrar/services/cuentasCobrar.service';
import { asegurarCuentaObra, registrarArmadas } from '$lib/modules/cobranza-obra/services/cobranzaObra.service';
import { porcentajeDetraccion } from '$lib/shared/detraccion';
import { generarVentasXLSX } from '$lib/modules/ventas/services/ventasExport.service';
import { generarClientesXLSX } from '$lib/modules/clientes/services/clientesExport.service';
import { describeError } from '$lib/shared/describeError';
import { darDeBajaProveedor } from '$lib/modules/proveedores/services/proveedores.service';

// 'exportacion' (tipo_entidad) / 'exportar' (tipo_accion): a diferencia de editar/eliminar/cerrar_venta,
// una exportación no apunta a una fila puntual — id_entidad queda null para este caso (ver migración
// solicitud_aprobacion_exportar_aviso_migration.sql, que también vuelve la columna nullable).
// 'transaccion' (tipo_entidad) / 'quitar_aprobacion' (tipo_accion): a pedido explícito del usuario,
// reemplaza el botón instantáneo "Quitar aprobación" de TransaccionModal.svelte para quien no es
// administrador — solo pide el desbloqueo (sin payload_cambios), ver el dispatch en aprobarSolicitud.
// 'crear' (con tipo_entidad 'proveedor' o 'cliente'): alta hecha desde el formulario de Transacciones por alguien
// que no es administrador (pedido de la clienta, 22/12/2026). Ya está creado: Aprobar lo deja como está y
// Rechazar lo da de baja (ver aprobarSolicitud/rechazarSolicitud).
export type TipoEntidadSolicitud = 'cliente' | 'proyecto' | 'exportacion' | 'transaccion' | 'proveedor';
export type TipoAccionSolicitud = 'editar' | 'eliminar' | 'cerrar_venta' | 'exportar' | 'quitar_aprobacion' | 'crear';
export type EstadoSolicitud = 'pendiente' | 'aprobado' | 'rechazado';

export interface SolicitudAprobacion {
	id_solicitud: number;
	tipo_entidad: TipoEntidadSolicitud;
	id_entidad: number | null;
	tipo_accion: TipoAccionSolicitud;
	descripcion_entidad: string | null;
	payload_cambios: Record<string, unknown> | null;
	/** Solo para tipo_accion 'editar': valor de cada campo de payload_cambios ANTES de este pedido —
	 * mismas claves que payload_cambios. Permite resaltar en la campanita cuáles campos son un cambio
	 * real (ver descripcionCampoCambiado en NotificacionesBell.svelte). Null en solicitudes creadas
	 * antes de esta columna, o en cualquier tipo_accion que no sea 'editar'. */
	payload_anterior: Record<string, unknown> | null;
	solicitado_por: string | null;
	solicitado_por_id: string | null;
	estado: EstadoSolicitud;
	resuelto_por: string | null;
	resuelto_en: string | null;
	created_at: string;
	visto_por_solicitante: boolean;
	/** Igual que visto_por_solicitante pero del lado admin — solo se usa para los AVISOS informativos
	 * de cierre de venta (ver getAvisosInformativos), no para las solicitudes pendientes normales. */
	visto_por_admin: boolean;
}

/** Ticket #131: categoría de cada solicitud (pestañas de la campana y permiso de aprobación por categoría en Roles). */
export type CategoriaSolicitud = 'finanzas' | 'ventas' | 'proyectos' | 'comercial';
export const CATEGORIAS_SOLICITUD: { id: CategoriaSolicitud; label: string }[] = [
	{ id: 'finanzas', label: 'Finanzas' },
	{ id: 'ventas', label: 'Ventas' },
	{ id: 'proyectos', label: 'Proyectos' },
	{ id: 'comercial', label: 'Comercial' }
];
export function categoriaSolicitud(s: Pick<SolicitudAprobacion, 'tipo_entidad' | 'descripcion_entidad'> & { tipo_accion?: TipoAccionSolicitud }): CategoriaSolicitud {
	if (s.tipo_entidad === 'transaccion' || s.tipo_entidad === 'proveedor' || s.tipo_accion === 'crear') return 'finanzas';
	if (s.tipo_entidad === 'cliente') return 'comercial';
	if (s.tipo_entidad === 'exportacion') return /cliente/i.test(s.descripcion_entidad ?? '') ? 'comercial' : 'ventas';
	return 'ventas'; // 'proyecto' = una venta
}
/** Permiso (Roles y Permisos) para aprobar las solicitudes de una categoría. El administrador aprueba todas. */
export const permisoAprobar = (c: CategoriaSolicitud) => `aprobar_solicitudes_${c}`;

export interface ServiceResult {
	success: boolean;
	message?: string;
}

const TABLE_NAME = 'solicitud_aprobacion';

/** Crea una solicitud — resuelve "quién la pide" internamente (permisosState.userName +
 * auth.getUser().id) para que cada llamador no tenga que repetirlo. */
export async function crearSolicitud(
	client: SupabaseClient,
	params: {
		tipoEntidad: TipoEntidadSolicitud;
		idEntidad: number | null;
		tipoAccion: TipoAccionSolicitud;
		descripcionEntidad?: string | null;
		payloadCambios?: Record<string, unknown> | null;
		/** Solo tiene sentido junto a tipoAccion: 'editar' — snapshot del valor de cada campo de
		 * payloadCambios ANTES de este pedido (mismas claves), para que la campanita pueda resaltar
		 * cuáles campos realmente cambian (ver payload_anterior en el tipo SolicitudAprobacion). */
		payloadAnterior?: Record<string, unknown> | null;
		/** true = la acción YA se aplicó directo (ej. un asesor cerrando su propia venta libremente,
		 * sin pasar por aprobación) — la fila se inserta ya 'aprobado'/auto-resuelta, como un AVISO
		 * informativo para los admins (ver getAvisosInformativos), no como algo pendiente de su acción. */
		autoResuelto?: boolean;
	}
): Promise<ServiceResult> {
	try {
		const { data: userData } = await client.auth.getUser();
		const solicitanteNombre = permisosState.userName || null;
		const { error } = await client.from(TABLE_NAME).insert({
			tipo_entidad: params.tipoEntidad,
			id_entidad: params.idEntidad,
			tipo_accion: params.tipoAccion,
			descripcion_entidad: params.descripcionEntidad ?? null,
			payload_cambios: params.payloadCambios ?? null,
			payload_anterior: params.payloadAnterior ?? null,
			solicitado_por: solicitanteNombre,
			solicitado_por_id: userData?.user?.id ?? null,
			estado: params.autoResuelto ? 'aprobado' : 'pendiente',
			resuelto_por: params.autoResuelto ? solicitanteNombre : null,
			resuelto_en: params.autoResuelto ? new Date().toISOString() : null
		});
		if (error) return { success: false, message: error.message };
		return { success: true };
	} catch (err: any) {
		return { success: false, message: err?.message || String(err) };
	}
}

export async function getSolicitudesPendientes(client: SupabaseClient): Promise<SolicitudAprobacion[]> {
	const { data, error } = await client
		.from(TABLE_NAME)
		.select('*')
		.eq('estado', 'pendiente')
		.order('created_at', { ascending: false });
	if (error) throw error;
	return (data ?? []) as SolicitudAprobacion[];
}

/** Solicitudes YA resueltas (aprobadas o rechazadas) por CUALQUIER admin — a pedido del usuario: una
 * vez que un admin aprueba/rechaza, el resto debe poder ver el resultado (y quién lo resolvió), no
 * solo dejar de ver la solicitud sin explicación. De solo lectura — sin Aprobar/Rechazar, esos botones
 * son exclusivos de las pendientes (getSolicitudesPendientes). Excluye los avisos informativos
 * (cerrar_venta auto-resueltos por el propio solicitante) — esos ya se muestran aparte, ver
 * getAvisosInformativos, para no duplicarlos en las dos secciones. */
export async function getSolicitudesResueltas(client: SupabaseClient): Promise<SolicitudAprobacion[]> {
	const { data, error } = await client
		.from(TABLE_NAME)
		.select('*')
		.neq('estado', 'pendiente')
		.order('resuelto_en', { ascending: false })
		.limit(100); // ticket #99: el buscador y el filtro por estado del admin trabajan sobre estas
	if (error) throw error;
	return ((data ?? []) as SolicitudAprobacion[]).filter(
		(s) => !(s.tipo_accion === 'cerrar_venta' && s.resuelto_por === s.solicitado_por)
	);
}

/** Solicitudes del USUARIO ACTUAL (cualquier estado) — para que el propio solicitante vea en su
 * campanita si sigue pendiente, o si ya fue aprobada/rechazada. */
export async function getMisSolicitudes(client: SupabaseClient): Promise<SolicitudAprobacion[]> {
	const { data: userData } = await client.auth.getUser();
	if (!userData?.user?.id) return [];
	const { data, error } = await client
		.from(TABLE_NAME)
		.select('*')
		.eq('solicitado_por_id', userData.user.id)
		.order('created_at', { ascending: false });
	if (error) throw error;
	return (data ?? []) as SolicitudAprobacion[];
}

/** Marca como vistas (por el solicitante) las solicitudes ya resueltas que le pertenecen — se llama
 * cuando abre el panel de su campanita, para que el badge de "no leídas" baje a 0. */
export async function marcarSolicitudesVistas(client: SupabaseClient, ids: number[]): Promise<ServiceResult> {
	if (ids.length === 0) return { success: true };
	const { error } = await client.from(TABLE_NAME).update({ visto_por_solicitante: true }).in('id_solicitud', ids);
	if (error) return { success: false, message: error.message };
	return { success: true };
}

/** Avisos informativos para los admins: ventas cerradas DIRECTO por su propio asesor, sin pasar por
 * aprobación (a pedido del usuario: cerrar una venta ya no requiere aprobación, pero los admins deben
 * enterarse igual). Son filas 'cerrar_venta' + estado='aprobado' donde resuelto_por === solicitado_por
 * (se auto-resolvieron solas, ver crearSolicitud con autoResuelto) — un cierre aprobado de verdad por
 * un admin nunca pasa por esta tabla (cerrarVentaAprobada se llama directo, sin crear solicitud), así
 * que esa condición alcanza para no mezclar avisos con aprobaciones reales pasadas. Son de solo
 * lectura — no tienen Aprobar/Rechazar, solo se marcan como vistas (ver marcarAvisosVistos). */
export async function getAvisosInformativos(client: SupabaseClient): Promise<SolicitudAprobacion[]> {
	const { data, error } = await client
		.from(TABLE_NAME)
		.select('*')
		.eq('tipo_accion', 'cerrar_venta')
		.eq('estado', 'aprobado')
		.order('created_at', { ascending: false })
		.limit(30);
	if (error) throw error;
	return ((data ?? []) as SolicitudAprobacion[]).filter((s) => s.resuelto_por && s.resuelto_por === s.solicitado_por);
}

/** Marca como vistos (por algún admin) los avisos informativos indicados — el estado de "visto" es
 * compartido entre todos los admins (una vez que alguno lo vio, se considera atendido), a diferencia
 * de visto_por_solicitante que es individual por definición (cada solicitud tiene un único dueño). */
export async function marcarAvisosVistos(client: SupabaseClient, ids: number[]): Promise<ServiceResult> {
	if (ids.length === 0) return { success: true };
	const { error } = await client.from(TABLE_NAME).update({ visto_por_admin: true }).in('id_solicitud', ids);
	if (error) return { success: false, message: error.message };
	return { success: true };
}

const NOTIFICACION_TABLE = 'solicitud_notificacion';

/** Trae, para el USUARIO ACTUAL, el último estado de cada solicitud por el que YA fue notificado
 * (sonido + toast nativo) — null si nunca se le notificó nada de esa solicitud todavía. Es una fila
 * por (solicitud, usuario): a diferencia de un booleano compartido en la propia solicitud, cada admin
 * (o el solicitante) lleva su PROPIO registro — así una solicitud vista por un admin no "silencia" a
 * los demás. Se usa para detectar el flanco: si el estado ACTUAL de la solicitud es distinto a esto,
 * corresponde notificar de nuevo (ver marcarNotificaciones). */
export async function getEstadosNotificados(client: SupabaseClient, idsSolicitud: number[]): Promise<Map<number, string | null>> {
	if (idsSolicitud.length === 0) return new Map();
	const { data: userData } = await client.auth.getUser();
	if (!userData?.user?.id) return new Map();
	const { data, error } = await client
		.from(NOTIFICACION_TABLE)
		.select('id_solicitud, estado_anterior')
		.eq('usuario_id', userData.user.id)
		.in('id_solicitud', idsSolicitud);
	if (error) throw error;
	return new Map((data ?? []).map((r: any) => [r.id_solicitud, r.estado_anterior as string | null]));
}

/** Registra, para el usuario actual, que ya fue notificado del estado ACTUAL de estas solicitudes —
 * upsert (una fila por usuario+solicitud) para que el próximo poll no vuelva a sonar mientras el
 * estado no cambie de nuevo (y si cambia — ej. pendiente -> aprobado — sí vuelva a sonar, porque el
 * estado_anterior guardado ya no coincide con el estado nuevo). */
export async function marcarNotificaciones(client: SupabaseClient, items: { idSolicitud: number; estado: string }[]): Promise<ServiceResult> {
	if (items.length === 0) return { success: true };
	const { data: userData } = await client.auth.getUser();
	if (!userData?.user?.id) return { success: false, message: 'No se pudo resolver el usuario actual.' };
	const filas = items.map((i) => ({
		id_solicitud: i.idSolicitud,
		usuario_id: userData.user!.id,
		estado_anterior: i.estado,
		notificado_en: new Date().toISOString()
	}));
	const { error } = await client.from(NOTIFICACION_TABLE).upsert(filas, { onConflict: 'id_solicitud,usuario_id' });
	if (error) return { success: false, message: error.message };
	return { success: true };
}

/** A pedido del usuario: el centro de costo de un proyecto no se puede eliminar (y se elimina/da de baja junto
 * con su venta) mientras tenga abonos pendientes — Cuentas por Cobrar o por Pagar activas con saldo pendiente
 * sobre ese centro de costo (o, en Cobrar, vinculadas al proyecto). Devuelve el mensaje para el usuario, o ''
 * si no hay nada pendiente. */
export async function mensajeProyectoConCuentasPendientes(client: SupabaseClient, idProyecto: number, nombreProyecto?: string): Promise<string> {
	const { data: centros, error: errCentros } = await client.from('centro_costo').select('id_centro_costo').eq('id_proyecto', idProyecto);
	if (errCentros) throw errCentros;
	const ids = (centros ?? []).map((c: { id_centro_costo: number }) => c.id_centro_costo);

	let cobrar = client.from('cuentas_cobrar').select('saldo_pendiente').eq('activo', true).gt('saldo_pendiente', 0);
	cobrar = ids.length ? cobrar.or(`id_proyecto.eq.${idProyecto},id_centro_costo.in.(${ids.join(',')})`) : cobrar.eq('id_proyecto', idProyecto);
	const pagar = ids.length
		? client.from('cuentas_pagar').select('saldo_pendiente').eq('activo', true).gt('saldo_pendiente', 0).in('id_centro_costo', ids)
		: null;

	const [rCobrar, rPagar] = await Promise.all([cobrar, pagar ?? Promise.resolve({ data: [], error: null })]);
	if (rCobrar.error) throw rCobrar.error;
	if (rPagar.error) throw rPagar.error;

	const suma = (filas: { saldo_pendiente: number }[] | null) => (filas ?? []).reduce((s, f) => s + Number(f.saldo_pendiente), 0);
	const formato = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	const partes: string[] = [];
	const nCobrar = rCobrar.data?.length ?? 0;
	const nPagar = rPagar.data?.length ?? 0;
	if (nCobrar) partes.push(`${nCobrar} cuenta${nCobrar === 1 ? '' : 's'} por cobrar con ${formato(suma(rCobrar.data as any))} pendiente${nCobrar === 1 ? '' : 's'}`);
	if (nPagar) partes.push(`${nPagar} cuenta${nPagar === 1 ? '' : 's'} por pagar con ${formato(suma(rPagar.data as any))} pendiente${nPagar === 1 ? '' : 's'}`);
	if (!partes.length) return '';

	const quien = nombreProyecto ? `"${nombreProyecto}"` : 'este proyecto';
	return `No se puede eliminar: el centro de costo del proyecto ${quien} tiene abonos pendientes — ${partes.join(' y ')}. Complétalos o da de baja esas cuentas primero en Finanzas.`;
}

/** Borra una venta (proyecto) y todo lo que cuelga de ella sin ON DELETE CASCADE — mismo cuerpo que
 * el viejo `performDelete` de comercial/ventas/+page.svelte, ahora reusable tanto por un admin que
 * elimina directo como por la aprobación de una solicitud de un no-admin. */
export async function eliminarVentaCascade(client: SupabaseClient, idProyecto: number): Promise<ServiceResult> {
	let step = 'inicio';
	try {
		step = 'verificar abonos pendientes';
		const bloqueo = await mensajeProyectoConCuentasPendientes(client, idProyecto);
		if (bloqueo) return { success: false, message: bloqueo };

		step = 'borrar presupuesto';
		let { error } = await client.from('presupuesto').delete().eq('id_proyecto', idProyecto);
		if (error) throw error;

		step = 'borrar adelanto';
		({ error } = await client.from('adelanto').delete().eq('id_proyecto', idProyecto));
		if (error) throw error;

		step = 'borrar contrato_proyecto';
		({ error } = await client.from('contrato_proyecto').delete().eq('id_proyecto', idProyecto));
		if (error) throw error;

		// cuentas_cobrar tiene FK nullable — se desvincula para conservar el historial de cobros
		step = 'desvincular cuentas_cobrar';
		({ error } = await client.from('cuentas_cobrar').update({ id_proyecto: null }).eq('id_proyecto', idProyecto));
		if (error) throw error;

		// El resto de las referencias tienen ON DELETE CASCADE y se borran solas
		// Ticket #123: contrato y documentos (proformas, etc.) de la venta, leídos antes de borrar.
		const [{ data: proy }, { data: docs }] = await Promise.all([
			client.from('proyecto').select('contrato').eq('id_proyecto', idProyecto).maybeSingle(),
			client.from('documento_proyecto').select('storage_url').eq('id_proyecto', idProyecto)
		]);
		const enlaces = [proy?.contrato, ...(docs ?? []).map((d: any) => d.storage_url)];

		step = 'borrar proyecto';
		({ error } = await client.from('proyecto').delete().eq('id_proyecto', idProyecto));
		if (error) throw error;

		void borrarArchivosDriveHuerfanos(client, enlaces);
		return { success: true };
	} catch (err: any) {
		return { success: false, message: `Paso: ${step}. ${err?.message || String(err)}` };
	}
}

/** Datos sugeridos para el egreso de devolución que se le propone al usuario al dar de baja una venta
 * cerrada (ver darDeBajaVenta) — NO es una transacción ya creada: el llamador (comercial/ventas/
 * +page.svelte) los usa para abrir TransaccionModal en modo 'create' ya prellenado, así el usuario
 * adjunta el comprobante correspondiente y completa el resto antes de guardar de verdad. */
export interface TransaccionSugeridaBaja {
	idCentroCostoOrigen: number;
	idCentroCostoDestino: number;
	montoTotal: number;
	descripcion: string;
	clienteNombre: string;
	proyectoNombre: string;
}

/** Da de baja una venta ya cerrada (estado_proyecto: 'venta_cerrada' -> 'baja') — a diferencia de
 * eliminarVentaCascade, no borra ningún dato: solo marca el proyecto como inactivo, reemplazando al
 * botón de Eliminar en la tabla/modal una vez que la venta está cerrada. `estado_proyecto` es VARCHAR
 * libre (sin CHECK en BD), así que no hace falta migración para agregar este valor.
 *
 * A pedido del usuario: el centro de costo que se generó para este proyecto (getOrCrearCentroCostoParaEntidad,
 * tipo 'proyecto' — solo existe para ventas de Obra, no las de Consultoría, que comparten uno entre
 * varias) se da de baja junto con el proyecto (ver darDeBajaCentroCostoDeEntidad en
 * centroCostos.service.ts). Es secundario al cambio de estado del proyecto: si falla, se loguea pero
 * no tumba una baja que ya se aplicó correctamente — mismo criterio que actualizarSaldoCentroCostoProyecto
 * en cerrarVentaAprobada.
 *
 * A pedido explícito del usuario: dar de baja una venta cerrada NO da de baja sus transacciones — las
 * ya registradas quedan intactas, activas, contando igual en los cálculos. En vez de eso, si el
 * proyecto llegó a recibir algún ingreso (ver getMontoRecibidoPorCentroCosto), se devuelve en `data`
 * la sugerencia de un EGRESO de devolución — origen: el centro de costo del PROYECTO, destino: el
 * centro de costo del CLIENTE, por el monto realmente recibido — para que el usuario la complete y
 * confirme en el popup de Transacciones (mismo patrón que el adelanto inicial, ver
 * onTransaccionSugerida en NuevaVentaModal.svelte). */
export async function darDeBajaVenta(client: SupabaseClient, idProyecto: number): Promise<ServiceResult & { data?: TransaccionSugeridaBaja }> {
	const { data: proyecto, error: proyectoError } = await client
		.from('proyecto')
		.select('id_cliente, nombre_proyecto, cliente:id_cliente(nombre)')
		.eq('id_proyecto', idProyecto)
		.maybeSingle();
	if (proyectoError) return { success: false, message: proyectoError.message };
	if (!proyecto) return { success: false, message: 'No se encontró la venta.' };

	// Dar de baja la venta da de baja su centro de costo: no se permite con abonos pendientes (pedido del usuario).
	const bloqueo = await mensajeProyectoConCuentasPendientes(client, idProyecto, proyecto.nombre_proyecto ?? undefined);
	if (bloqueo) return { success: false, message: bloqueo };

	const { error } = await client
		.from('proyecto')
		.update({ estado_proyecto: 'baja' })
		.eq('id_proyecto', idProyecto);
	if (error) return { success: false, message: error.message };

	const centroResult = await darDeBajaCentroCostoDeEntidad(client, 'proyecto', idProyecto);
	if (!centroResult.success) {
		console.warn(`[aprobaciones.service] La venta #${idProyecto} se dio de baja, pero no se pudo dar de baja su centro de costo: ${centroResult.message}`);
	}

	const { data: centros } = await client.from('centro_costo').select('id_centro_costo').eq('id_proyecto', idProyecto);
	const idCentroProyecto = centros?.[0]?.id_centro_costo ?? null;
	if (!idCentroProyecto) return { success: true };

	const montos = await getMontoRecibidoPorCentroCosto(client, [idCentroProyecto]);
	const montoRecibido = montos[idCentroProyecto] ?? 0;
	if (montoRecibido <= 0) return { success: true };

	const clienteNombre = (proyecto as any).cliente?.nombre || `Cliente #${proyecto.id_cliente}`;
	const idCentroCliente = await getOrCrearCentroCostoParaEntidad(client, 'cliente', proyecto.id_cliente, clienteNombre);
	if (!idCentroCliente) {
		console.warn(`[aprobaciones.service] La venta #${idProyecto} se dio de baja, pero no se pudo obtener el centro de costo del cliente para sugerir el egreso de devolución.`);
		return { success: true };
	}

	return {
		success: true,
		data: {
			idCentroCostoOrigen: idCentroProyecto,
			idCentroCostoDestino: idCentroCliente,
			montoTotal: montoRecibido,
			descripcion: `Baja de venta - ${proyecto.nombre_proyecto} (proyecto #${idProyecto})`,
			clienteNombre,
			proyectoNombre: proyecto.nombre_proyecto
		}
	};
}

/** Restaura una venta dada de baja (contraparte de darDeBajaVenta) — se usa desde la sección
 * "Eliminados" de Ventas (solo-admin). No requiere contraseña. Recupera el estado que tenía ANTES de
 * la baja: 'venta_cerrada' si ya tiene una proforma marcada como final (es_proforma_final), 'activo'
 * (en negociación) si no — darDeBajaVenta no guarda el estado previo en ningún lado, así que se infiere
 * de la proforma, que sí persiste sin importar el estado del proyecto. */
export async function restaurarVenta(client: SupabaseClient, idProyecto: number): Promise<ServiceResult> {
	const { data: proformaFinal } = await client
		.from('documento_proyecto')
		.select('id_documento')
		.eq('id_proyecto', idProyecto)
		.eq('es_proforma_final', true)
		.maybeSingle();
	const estadoRestaurado = proformaFinal ? 'venta_cerrada' : 'activo';

	const { error } = await client.from('proyecto').update({ estado_proyecto: estadoRestaurado }).eq('id_proyecto', idProyecto);
	if (error) return { success: false, message: error.message };

	const centroResult = await restaurarCentroCostoDeEntidad(client, 'proyecto', idProyecto);
	if (!centroResult.success) {
		console.warn(`[aprobaciones.service] La venta #${idProyecto} se restauró, pero no se pudo restaurar su centro de costo: ${centroResult.message}`);
	}

	return { success: true, message: 'Venta restaurada correctamente' };
}

export interface ClienteDependencias {
	tieneConflictos: boolean;
	proyectos: number;
	cuentasCobrar: number;
	transacciones: number;
	/** Mensaje legible listo para mostrar (vacío si no hay conflictos). */
	detalle: string;
}

/** Revisa qué le impide a un cliente ser eliminado: ventas (`proyecto`) y `cuentas_cobrar` ya están
 * protegidas por FK en la BD (RESTRICT), pero `transaccion.id_centro_costo_origen/destino` NO tiene
 * FK real hacia `centro_costo` (confirmado contra el schema) — sin este chequeo, el
 * ON DELETE CASCADE de cliente -> centro_costo borraría el centro de costo del cliente y dejaría esas
 * transacciones huérfanas en silencio. Se usa ANTES de intentar el DELETE tanto si actúa un admin
 * directo como si se está aprobando la solicitud de un no-admin (ver deleteClienteCascade). */
export async function getClienteDependencias(client: SupabaseClient, idCliente: number): Promise<ClienteDependencias> {
	const { count: proyectos } = await client
		.from('proyecto')
		.select('id_proyecto', { count: 'exact', head: true })
		.eq('id_cliente', idCliente);

	const { count: cuentasCobrar } = await client
		.from('cuentas_cobrar')
		.select('id_cuenta_cobrar', { count: 'exact', head: true })
		.eq('id_cliente', idCliente);

	let transacciones = 0;
	const { data: centro } = await client
		.from('centro_costo')
		.select('id_centro_costo')
		.eq('id_cliente', idCliente)
		.maybeSingle();
	if (centro?.id_centro_costo) {
		const { count } = await client
			.from('transaccion')
			.select('id_transaccion', { count: 'exact', head: true })
			.or(`id_centro_costo_origen.eq.${centro.id_centro_costo},id_centro_costo_destino.eq.${centro.id_centro_costo}`);
		transacciones = count ?? 0;
	}

	const partes: string[] = [];
	if (proyectos) partes.push(`${proyectos} venta(s)/proyecto(s)`);
	if (cuentasCobrar) partes.push(`${cuentasCobrar} cuenta(s) por cobrar`);
	if (transacciones) partes.push(`${transacciones} transacción(es)`);

	return {
		tieneConflictos: partes.length > 0,
		proyectos: proyectos ?? 0,
		cuentasCobrar: cuentasCobrar ?? 0,
		transacciones,
		detalle:
			partes.length > 0
				? `No se puede eliminar: tiene ${partes.join(', ')} vinculada(s). Elimina o desvincula esas referencias primero.`
				: ''
	};
}

/** Borra un cliente — primero verifica dependencias (ver getClienteDependencias) para devolver un
 * mensaje legible en vez de un error crudo de FK, o de dejar transacciones huérfanas. Si no hay
 * ninguna referencia, el DELETE se propaga solo a su centro de costo (ON DELETE CASCADE en la BD). */
export async function deleteClienteCascade(client: SupabaseClient, idCliente: number): Promise<ServiceResult> {
	// Primero el caso más común, con su propio mensaje: proyectos activos (a pedido del usuario).
	const bloqueo = await mensajeClienteConProyectosActivos(client, idCliente);
	if (bloqueo) return { success: false, message: bloqueo };
	const dependencias = await getClienteDependencias(client, idCliente);
	if (dependencias.tieneConflictos) return { success: false, message: dependencias.detalle };

	const { error } = await client.from('cliente').delete().eq('id_cliente', idCliente);
	if (error) return { success: false, message: `Es posible que esté referenciado en otras tablas. ${error.message}` };
	return { success: true };
}

/** Da de baja un cliente (reemplaza al borrado real, ver ClientesTable.svelte/comercial/clientes/
 * +page.svelte) — mismo patrón que darDeBajaVenta: marca `cliente.estado = 'baja'` y da de baja el
 * centro de costo que se generó para él (ver darDeBajaCentroCostoDeEntidad en centroCostos.service.ts).
 * Es secundario al cambio de estado del cliente: si falla, se loguea pero no tumba una baja que ya se
 * aplicó correctamente. */
/** Proyectos (ventas) ACTIVOS de un cliente: todo proyecto que no esté dado de baja (en negociación o venta
 * cerrada). A pedido del usuario, un cliente con proyectos activos no se puede dar de baja ni eliminar. */
export async function getProyectosActivosDeCliente(client: SupabaseClient, idCliente: number): Promise<{ id_proyecto: number; nombre_proyecto: string | null }[]> {
	const { data, error } = await client
		.from('proyecto')
		.select('id_proyecto, nombre_proyecto')
		.eq('id_cliente', idCliente)
		.or('estado_proyecto.is.null,estado_proyecto.neq.baja');
	if (error) throw error;
	return (data ?? []) as { id_proyecto: number; nombre_proyecto: string | null }[];
}

/** Mensaje para el usuario cuando el cliente tiene proyectos activos ('' si no tiene ninguno). */
export async function mensajeClienteConProyectosActivos(client: SupabaseClient, idCliente: number, nombreCliente?: string): Promise<string> {
	const proyectos = await getProyectosActivosDeCliente(client, idCliente);
	if (proyectos.length === 0) return '';
	const nombres = proyectos.slice(0, 3).map((p) => p.nombre_proyecto || `Proyecto #${p.id_proyecto}`);
	const resto = proyectos.length > 3 ? ` y ${proyectos.length - 3} más` : '';
	const quien = nombreCliente ? `"${nombreCliente}"` : 'Este cliente';
	return `No se puede eliminar: ${quien} tiene ${proyectos.length === 1 ? 'un proyecto activo' : `${proyectos.length} proyectos activos`} (${nombres.join(', ')}${resto}). Da de baja primero ${proyectos.length === 1 ? 'ese proyecto' : 'esos proyectos'} en Comercial > Ventas.`;
}

export async function darDeBajaCliente(client: SupabaseClient, idCliente: number): Promise<ServiceResult> {
	// A pedido del usuario: no se puede dar de baja un cliente enlazado a un proyecto activo.
	const bloqueo = await mensajeClienteConProyectosActivos(client, idCliente);
	if (bloqueo) return { success: false, message: bloqueo };

	const { error } = await client.from('cliente').update({ estado: 'baja' }).eq('id_cliente', idCliente);
	// describeError (no solo error.message) para que el toast.error del llamador muestre code/details/
	// hint también — ej. "Could not find the 'estado' column..." trae code=PGRST204, útil para
	// diagnosticar sin depender de la consola (no hay una accesible en el .exe empaquetado).
	if (error) return { success: false, message: describeError(error) };

	const centroResult = await darDeBajaCentroCostoDeEntidad(client, 'cliente', idCliente);
	if (!centroResult.success) {
		console.warn(`[aprobaciones.service] El cliente #${idCliente} se dio de baja, pero no se pudo dar de baja su centro de costo: ${centroResult.message}`);
	}

	return { success: true, message: 'Cliente dado de baja correctamente' };
}

/** Restaura un cliente dado de baja (contraparte de darDeBajaCliente) — se usa desde la sección
 * "Eliminados" de Clientes (solo-admin). No requiere contraseña, a diferencia del borrado permanente:
 * no es una acción destructiva, se puede volver a dar de baja después sin pérdida de datos. */
export async function restaurarCliente(client: SupabaseClient, idCliente: number): Promise<ServiceResult> {
	const { error } = await client.from('cliente').update({ estado: 'activo' }).eq('id_cliente', idCliente);
	if (error) return { success: false, message: describeError(error) };

	const centroResult = await restaurarCentroCostoDeEntidad(client, 'cliente', idCliente);
	if (!centroResult.success) {
		console.warn(`[aprobaciones.service] El cliente #${idCliente} se restauró, pero no se pudo restaurar su centro de costo: ${centroResult.message}`);
	}

	return { success: true, message: 'Cliente restaurado correctamente' };
}

export interface CerrarVentaParams {
	idProyecto: number;
	proyectoNombre: string;
	tipoVenta: 'consultoria' | 'obra';
	idCliente: number;
	clienteNombre: string;
	selectedFinalId: number;
	montoFinalVenta: number;
	/** true = el adelanto ya se registró antes (al crear la venta u otra vez) — no hace falta crear
	 * la transacción de nuevo, solo fijar la proforma final y cerrar. */
	adelantoYaRegistrado: boolean;
	/** Requeridos solo si !adelantoYaRegistrado. `comprobanteUrl` ya debe estar subido — este
	 * servicio NO sube archivos, solo registra la transacción con la URL que le pasen (el upload lo
	 * hace el llamador, admin directo o solicitante, antes de invocar esto). */
	adelantoMonto?: number;
	adelantoFecha?: string;
	comprobanteUrl?: string;
	/** Ticket #102: el adelanto en varias armadas (depósitos), cada una con su comprobante ya subido. Si viene,
	 * reemplaza a adelantoMonto/adelantoFecha/comprobanteUrl (que quedan para solicitudes viejas). */
	adelantos?: { monto: number; fecha: string; comprobanteUrl: string; observacion?: string | null; detraccionCobrada?: boolean }[];
	/** Finanzas de Obras: Adelanto 2, 3… (cada uno con sus armadas). Solo para ventas de Obra. */
	adelantosExtra?: { monto: number; fecha: string; comprobanteUrl: string; observacion?: string | null; detraccionCobrada?: boolean }[][];
	/** Resto de "Información general" + "Características del proyecto" a persistir junto con el cierre
	 * (ver handleCerrarVenta en NuevaVentaModal.svelte) — mismas columnas que actualiza "Guardar
	 * cambios", MENOS precio_venta/costo_estima/estado_proyecto, que este servicio ya fija a partir de
	 * montoFinalVenta. Opcional por compatibilidad con llamadores viejos (aprobarSolicitud, para
	 * 'cerrar_venta' históricas sin payload_cambios). */
	datosProyecto?: Record<string, unknown>;
}

/** Cierra una venta: crea la transacción del adelanto si hace falta, fija la proforma final y pasa
 * el proyecto a 'venta_cerrada' — mismo cuerpo que el viejo `handleCerrarVenta` de
 * NuevaVentaModal.svelte, ahora reusable tanto por un admin que cierra directo como por la
 * aprobación de una solicitud 'cerrar_venta' de un no-admin (con el payload que ese solicitante ya
 * armó, incluyendo el comprobante ya subido).
 *
 * `data` viene con la transacción del adelanto SOLO cuando esta llamada la creó recién (!
 * adelantoYaRegistrado) — a pedido del usuario, el llamador (NuevaVentaModal.svelte) la usa para
 * abrir el popup de Transacciones ya prellenado, así el usuario completa ahí los datos que el cierre
 * de venta no pide (tipo de documento, N° de documento, forma/medio de pago, categoría). Si el
 * adelanto ya estaba registrado de antes, no hay nada nuevo que abrir y `data` queda undefined. */
export async function cerrarVentaAprobada(
	client: SupabaseClient,
	params: CerrarVentaParams,
	usuarioEmail: string | null,
	usuarioNombre: string | null
): Promise<ServiceResult & { data?: Transaccion }> {
	try {
		// A pedido del usuario: cerrar una venta SIEMPRE asegura el centro de costo del proyecto —
		// antes solo se creaba de pasada al registrar la transacción del adelanto (y solo si
		// !adelantoYaRegistrado), así que una venta cuyo adelanto ya estaba registrado podía cerrarse
		// sin que su centro de costo llegara a existir nunca. Mismo criterio que al crear la venta
		// (crearVentaYSubirDocumentos): Consultoría comparte UN centro de costo entre todas sus ventas,
		// Obra tiene uno propio por proyecto.
		const idCentroProyecto = params.tipoVenta === 'consultoria'
			? await getOrCrearCentroCostoCompartido(client, 'consultoria', params.idProyecto, params.proyectoNombre)
			: await getOrCrearCentroCostoParaEntidad(client, 'proyecto', params.idProyecto, params.proyectoNombre);
		if (!idCentroProyecto) {
			console.warn(`[aprobaciones.service] No se pudo asegurar el centro de costo del proyecto #${params.idProyecto} al cerrar la venta.`);
		}

		let transaccionAdelanto: Transaccion | undefined;
		if (!params.adelantoYaRegistrado) {
			// Ticket #102: una transacción por armada; las solicitudes viejas traen un solo adelanto suelto.
			const armadas = params.adelantos?.length
				? params.adelantos
				: params.comprobanteUrl && params.adelantoMonto
					? [{ monto: Number(params.adelantoMonto), fecha: params.adelantoFecha ?? '', comprobanteUrl: params.comprobanteUrl, observacion: null }]
					: [];
			if (armadas.length === 0 || armadas.some((a) => !a.comprobanteUrl || !(Number(a.monto) > 0) || !a.fecha)) {
				return { success: false, message: 'Falta el comprobante, el monto o la fecha del adelanto.' };
			}
			if (!idCentroProyecto) return { success: false, message: 'No se pudo obtener el centro de costo del proyecto.' };

			const idCentroCliente = await getOrCrearCentroCostoParaEntidad(client, 'cliente', params.idCliente, params.clienteNombre);
			if (!idCentroCliente) return { success: false, message: 'No se pudo obtener el centro de costo del cliente.' };

			if (params.tipoVenta === 'obra') {
				// Finanzas de Obras: Cuenta por Cobrar de la obra + un grupo por adelanto, cada armada como cuota cobrada con
				// su transacción (fn_confirmar_cobro, ver cobranzaObra.service.ts).
				const cta = await asegurarCuentaObra(
					client,
					{
						idProyecto: params.idProyecto,
						idCliente: params.idCliente,
						idCentroCosto: Number(idCentroProyecto),
						montoVenta: Number(params.montoFinalVenta),
						fechaVenta: String(params.datosProyecto?.fecha_inicio_plan ?? armadas[0].fecha),
						responsable: (params.datosProyecto?.responsable as string | undefined) ?? usuarioNombre ?? null,
						proyectoNombre: params.proyectoNombre
					},
					usuarioNombre ?? usuarioEmail
				);
				if ('error' in cta) return { success: false, message: `No se pudo crear la Cuenta por Cobrar de la obra: ${cta.error}` };
				for (const lista of [armadas, ...(params.adelantosExtra ?? [])].filter((l) => l.length > 0)) {
					const r = await registrarArmadas(client, {
						idCuentaCobrar: cta.idCuentaCobrar,
						idCentroCliente: Number(idCentroCliente),
						idCentroProyecto: Number(idCentroProyecto),
						armadas: lista.map((a) => ({ monto: Number(a.monto), fecha: a.fecha, comprobanteUrl: a.comprobanteUrl, observacion: a.observacion ?? null, detraccionCobrada: !!(a as any).detraccionCobrada })),
						usuarioEmail,
						usuarioNombre,
						detraccionPct: porcentajeDetraccion(params.datosProyecto?.detraccion_porcentaje)
					});
					if (!r.success) return { success: false, message: r.message };
					if (!transaccionAdelanto && r.transacciones[0]) {
						const { data: tx } = await client.from('transaccion').select('*').eq('id_transaccion', r.transacciones[0]).single();
						transaccionAdelanto = (tx as Transaccion) ?? undefined;
					}
				}
			} else {
				for (const [i, armada] of armadas.entries()) {
					const etiquetaArmada = armadas.length > 1 ? ` (${i + 1}/${armadas.length})` : '';
					const transResult = await createTransaccion(
						client,
						{
							tipo_alcance: 'externa',
							id_centro_costo_origen: idCentroCliente,
							id_centro_costo_destino: idCentroProyecto,
							fecha: armada.fecha,
							monto_total: Number(armada.monto),
							tipo: 'ingreso',
							// tipo_moneda es obligatorio en `transaccion` (ver transaccion.config.ts) — 'soles'
							// porque adelantoMonto siempre llega en Soles desde NuevaVentaModal.svelte. Sin esto,
							// createTransaccion fallaba con "Revisa los campos marcados" (validatePayload) y ni la
							// transacción del adelanto ni el cierre de la venta se completaban.
							tipo_moneda: 'soles',
							// categoria pasó a ser obligatoria en transaccion.config.ts (a pedido del usuario) —
							// 'Adelanto' es la categoría de Ingreso correcta para este movimiento (ver el catálogo
							// de esa config). Sin esto, cerrar una venta con un adelanto todavía no registrado
							// volvía a fallar con "Revisa los campos marcados", esta vez por falta de categoria.
							categoria: 'Adelanto',
							estado: 'activo',
							comprobante_url: armada.comprobanteUrl,
							tipo_transaccion: '1', // N° de cuota: todas las armadas son el "Adelanto" (ver acuerdoDePago.ts)
							descripcion: `Adelanto inicial${etiquetaArmada}${armada.observacion?.trim() ? ` - ${armada.observacion.trim()}` : ''} - ${params.proyectoNombre} (proyecto #${params.idProyecto})`
						},
						usuarioEmail,
						usuarioNombre
					);
					if (!transResult.success) {
						const yaCreadas = i > 0 ? ` Ya se registraron ${i} de ${armadas.length} armadas; revisa Transacciones antes de reintentar.` : '';
						return { success: false, message: (transResult.message || 'No se pudo registrar la transacción del adelanto.') + yaCreadas };
					}
					transaccionAdelanto ??= transResult.data;
				}
			}
		}

		const { error: clearError } = await client
			.from('documento_proyecto')
			.update({ es_proforma_final: false })
			.eq('id_proyecto', params.idProyecto)
			.eq('es_proforma_final', true);
		if (clearError) return { success: false, message: clearError.message };

		const { error: setError } = await client
			.from('documento_proyecto')
			.update({ es_proforma_final: true })
			.eq('id_documento', params.selectedFinalId);
		if (setError) return { success: false, message: setError.message };

		// A pedido del usuario: cerrar la venta también graba todos los datos de "Información general" y
		// "Características del proyecto" recopilados en el formulario (antes solo se guardaban al
		// presionar "Guardar cambios" — si se cerraba directo sin pasar por ahí, se perdían). Las claves
		// explícitas van DESPUÉS del spread para que ganen sobre cualquier valor que datosProyecto
		// pudiera traer por error — costo_estima se mantiene igual a precio_venta, mismo criterio que en
		// creación/edición.
		const { error: closeError } = await client
			.from('proyecto')
			.update({
				...(params.datosProyecto ?? {}),
				estado_proyecto: 'venta_cerrada',
				precio_venta: Number(params.montoFinalVenta),
				costo_estima: Number(params.montoFinalVenta),
				// Vínculo explícito con la transacción que cierra la venta (ver proyecto_reversion_venta_
				// migration.sql) — a pedido explícito del usuario: si esta transacción se anula, el proyecto
				// debe volver a 'activo'. Solo se conoce cuando el adelanto se crea recién acá; si ya estaba
				// registrado de antes (adelantoYaRegistrado) no hay forma de saber cuál transacción vieja
				// era, así que se deja tal cual estaba (no se pisa con null un vínculo ya guardado antes).
				...(transaccionAdelanto ? { id_transaccion_cierre: transaccionAdelanto.id_transaccion } : {})
			})
			.eq('id_proyecto', params.idProyecto);
		if (closeError) return { success: false, message: closeError.message };

		// A pedido del usuario: al cerrar la venta, el saldo del centro de costo del proyecto debe
		// reflejar el monto total de la venta MENOS el adelanto ya cobrado (ver
		// actualizarSaldoCentroCostoProyecto) — corre DESPUÉS del UPDATE de arriba para que el monto
		// total que lee ya incluya el precio_venta final de esta venta. Secundario al cierre: si falla,
		// no debe tumbar un cierre que ya se aplicó correctamente (se loguea, nunca lanza).
		if (idCentroProyecto) {
			await actualizarSaldoCentroCostoProyecto(client, idCentroProyecto);
		}

		// A pedido del usuario: toda venta cerrada tiene su Cuenta por Cobrar (si ya la tiene, no hace nada).
		// Secundario al cierre: si falla, la venta igual queda cerrada y se avisa en el mensaje.
		// Obra: su cuenta ya la aseguró asegurarCuentaObra arriba (o al crear la venta); acá solo se completa si la venta
		// se cerró con el adelanto ya registrado de antes (adelantos sueltos → Adelanto 1).
		const cuenta =
			params.tipoVenta === 'obra' && idCentroProyecto
				? await asegurarCuentaObra(
						client,
						{
							idProyecto: params.idProyecto,
							idCliente: params.idCliente,
							idCentroCosto: Number(idCentroProyecto),
							montoVenta: Number(params.montoFinalVenta),
							fechaVenta: String(params.datosProyecto?.fecha_inicio_plan ?? params.adelantoFecha ?? new Date().toISOString().slice(0, 10)),
							responsable: (params.datosProyecto?.responsable as string | undefined) ?? usuarioNombre ?? null,
							proyectoNombre: params.proyectoNombre
						},
						usuarioNombre ?? usuarioEmail
					).then((r) => ({ mensaje: 'error' in r ? r.error : null }))
				: await asegurarCuentaCobrarDeVenta(
			client,
			{
				idProyecto: params.idProyecto,
				idCliente: params.idCliente,
				idCentroCosto: idCentroProyecto ? Number(idCentroProyecto) : null,
				montoVenta: Number(params.montoFinalVenta),
				fechaVenta: String(params.datosProyecto?.fecha_inicio_plan ?? params.adelantoFecha ?? new Date().toISOString().slice(0, 10)),
				responsable: (params.datosProyecto?.responsable as string | undefined) ?? usuarioNombre ?? null,
				proyectoNombre: params.proyectoNombre
			},
			usuarioNombre ?? usuarioEmail
		);
		if (cuenta.mensaje) console.warn('[aprobaciones.service] No se creó la Cuenta por Cobrar de la venta:', cuenta.mensaje);

		return {
			success: true,
			data: transaccionAdelanto,
			...(cuenta.mensaje ? { message: `Venta cerrada, pero no se creó su Cuenta por Cobrar: ${cuenta.mensaje}` } : {})
		};
	} catch (err: any) {
		return { success: false, message: err?.message || String(err) };
	}
}

/** Aprueba una solicitud: aplica el cambio real (según tipo_accion) y, solo si tiene éxito, marca
 * la solicitud como 'aprobado'. Si la aplicación falla, la solicitud queda 'pendiente' — no se
 * pierde por un error transitorio (el admin puede reintentar). */
export async function aprobarSolicitud(client: SupabaseClient, idSolicitud: number, resueltoPor: string | null): Promise<ServiceResult> {
	const { data: solicitud, error: fetchError } = await client
		.from(TABLE_NAME)
		.select('*')
		.eq('id_solicitud', idSolicitud)
		.single();
	if (fetchError || !solicitud) return { success: false, message: fetchError?.message || 'Solicitud no encontrada.' };

	let result: ServiceResult;
	// Solo la rama 'exportar' completa esto — el archivo generado se guarda en payload_cambios de la
	// MISMA solicitud (junto con el UPDATE de estado más abajo) para que el solicitante lo descargue
	// desde su propia campanita (ver descargarArchivoSolicitud en NotificacionesBell.svelte). Genérico
	// a propósito: cualquier módulo futuro con su propio botón "Exportar" que siga este mismo patrón
	// (guardar archivoContenido/archivoNombre/archivoMime acá) queda soportado sin tocar la campanita.
	let payloadCambiosExtra: Record<string, unknown> | null = null;

	if (solicitud.tipo_accion === 'eliminar') {
		result = solicitud.tipo_entidad === 'cliente'
			? await deleteClienteCascade(client, solicitud.id_entidad)
			: await eliminarVentaCascade(client, solicitud.id_entidad);
	} else if (solicitud.tipo_accion === 'cerrar_venta') {
		const { data: userData } = await client.auth.getUser();
		result = await cerrarVentaAprobada(client, solicitud.payload_cambios as unknown as CerrarVentaParams, userData?.user?.email ?? null, resueltoPor);
	} else if (solicitud.tipo_accion === 'exportar') {
		// "Aprobar" acá significa: el admin genera el export EN NOMBRE de quien lo pidió
		// (solicitado_por_id filtra a las ventas de esa persona, no todo el portafolio) — a pedido del
		// usuario, ya NO se descarga en el navegador del admin; el archivo queda guardado en la propia
		// solicitud para que el solicitante lo descargue desde su campanita. `modulo` en payload_cambios
		// (fijado al crear la solicitud, ver comercial/ventas|clientes/+page.svelte) distingue de cuál
		// módulo es el pedido — ambos comparten el mismo tipo_accion 'exportar'. Solicitudes viejas sin
		// `modulo` (creadas antes de agregar Exportar a Clientes) caen a Ventas por compatibilidad.
		const modulo = (solicitud.payload_cambios as any)?.modulo === 'clientes' ? 'clientes' : 'ventas';
		const generado = modulo === 'clientes'
			? await generarClientesXLSX(client)
			: await generarVentasXLSX(client, solicitud.solicitado_por_id);
		if (generado.success) {
			payloadCambiosExtra = {
				archivoContenido: generado.archivo.contenido,
				archivoNombre: generado.archivo.nombre,
				archivoMime: generado.archivo.mime
			};
			result = { success: true };
		} else {
			result = { success: false, message: generado.message };
		}
	} else if (solicitud.tipo_accion === 'crear') {
		// Alta ya hecha desde Transacciones: aprobar solo la da por revisada.
		result = { success: true };
	} else if (solicitud.tipo_accion === 'quitar_aprobacion') {
		// Mismo efecto que el botón "Quitar aprobación" que hoy usa un Admin directo en
		// TransaccionModal.svelte — acá lo corre el admin que resuelve la solicitud, no quien la pidió.
		result = await desaprobarTransaccion(client, solicitud.id_entidad as number, true);
	} else {
		const table = solicitud.tipo_entidad === 'cliente' ? 'cliente' : 'proyecto';
		const pk = solicitud.tipo_entidad === 'cliente' ? 'id_cliente' : 'id_proyecto';
		const { error } = await client.from(table).update(solicitud.payload_cambios ?? {}).eq(pk, solicitud.id_entidad);
		result = error ? { success: false, message: error.message } : { success: true };
	}

	if (!result.success) return result;

	// El cambio de estado por sí solo ya es lo que hace que el próximo poll del solicitante vuelva a
	// notificar (ver getEstadosNotificados/marcarNotificaciones — comparan contra este `estado` nuevo,
	// que no va a coincidir con lo último que ese usuario tenía registrado).
	const { error: updateError } = await client
		.from(TABLE_NAME)
		.update({
			estado: 'aprobado',
			resuelto_por: resueltoPor,
			resuelto_en: new Date().toISOString(),
			...(payloadCambiosExtra ? { payload_cambios: payloadCambiosExtra } : {})
		})
		.eq('id_solicitud', idSolicitud);
	if (updateError) return { success: false, message: updateError.message };

	return { success: true };
}

export async function rechazarSolicitud(client: SupabaseClient, idSolicitud: number, resueltoPor: string | null): Promise<ServiceResult> {
	// Alta de proveedor/cliente hecha desde Transacciones: rechazarla la da de baja (las transacciones que ya la
	// usan no cambian). Si no se puede dar de baja, la solicitud sigue pendiente.
	const { data: solicitud } = await client.from(TABLE_NAME).select('tipo_accion, tipo_entidad, id_entidad').eq('id_solicitud', idSolicitud).maybeSingle();
	if (solicitud?.tipo_accion === 'crear' && solicitud.id_entidad) {
		const baja =
			solicitud.tipo_entidad === 'proveedor'
				? await darDeBajaProveedor(client, solicitud.id_entidad)
				: await darDeBajaCliente(client, solicitud.id_entidad);
		if (!baja.success) return baja;
	}
	const { error } = await client
		.from(TABLE_NAME)
		.update({ estado: 'rechazado', resuelto_por: resueltoPor, resuelto_en: new Date().toISOString() })
		.eq('id_solicitud', idSolicitud);
	if (error) return { success: false, message: error.message };
	return { success: true };
}
