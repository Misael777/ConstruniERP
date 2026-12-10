/**
 * Servicio de acceso a datos para "transaccion" + su detalle "trans_detalle".
 * Recibe el SupabaseClient como parámetro; se invoca client-side con el cliente anon
 * ($lib/supabaseClient) para funcionar igual en web y en Tauri (Windows/Android) sin
 * servidor embebido. AJUSTAR: la BD no tiene RLS real todavía, ver nota en +page.svelte.
 */

import { borrarArchivosDriveHuerfanos, enlacesDeTransacciones } from '$lib/shared/borrarArchivosDrive';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FieldOption } from '$lib/shared/fieldConfig';
import { validatePayload, buildWritablePayload, translateSupabaseError, translateRpcError, formatCurrency } from '$lib/shared/fieldConfig';
import { nombreCuota, contarArmadasAdelanto } from '$lib/shared/acuerdoDePago';
import { nombreDetraccion } from '$lib/shared/detraccion';
import {
	TABLE_NAME,
	PK_COLUMN,
	SEARCHABLE_COLUMNS,
	DEFAULT_PAGE_SIZE,
	DEFAULT_SORT_FIELD,
	DEFAULT_SORT_DIR,
	FIELDS_CONFIG
} from '../config/transaccion.config';
import {
	TABLE_NAME as DETALLE_TABLE,
	PK_COLUMN as DETALLE_PK,
	PARENT_FK_COLUMN,
	FIELDS_CONFIG as DETALLE_FIELDS
} from '../config/transDetalle.config';
// Import "cruzado": cuentasCobrar/cuentasPagar también importan de este archivo (createTransaccion,
// construirPayloadTransaccionPor*). Es un ciclo de módulos seguro porque ambos lados solo usan estas
// funciones DENTRO de otras funciones (nunca en el top-level), ver deleteTransaccion más abajo.
import { recalcularCuentaCobrar } from '../../cuentas-cobrar/services/cuentasCobrar.service';
import { recalcularCuentaPagar } from '../../cuentas-pagar/services/cuentasPagar.service';
import { recalcularSaldoCuentaBanco } from '../../cuentas-bancarias/services/cuentaBanco.service';
import { getOrCrearCentroCostoParaEntidad } from '../../centro-costos/services/centroCostos.service';
import { generarCodigoProyecto, type ProyectoCodigoFields } from '$lib/shared/codigoProyecto';
import { montoSoles, type ConMoneda } from '$lib/shared/moneda';

// Embed + label de Centro de Costo reutilizados en TODAS las funciones getCentroCostoOptions* de más
// abajo — mismo criterio que CENTRO_COSTO_EMBED/centroCostoLabel en cuentasPagar.service.ts: si el
// centro está vinculado a un proyecto, `centro_costo.nombre` guarda el id_proyecto crudo (ilegible,
// ej. "82"), así que hay que recalcular el código real vía generarCodigoProyecto en vez de mostrarlo
// tal cual.
const CENTRO_COSTO_PROYECTO_EMBED =
	'proyecto:id_proyecto(tipo_venta, tip_proyecto, estado_predio, tipo_edifica, tipo_obra, tipo_tramite, tipo_intervencion, tipo_edificacion_obra, mes_obra, anio_obra, nro_pisos, distrito, ubicacion, fecha_inicio_plan, created_at, cliente:id_cliente(nombre))';

// Mismo motivo que CENTRO_COSTO_PROYECTO_EMBED, pero para un centro vinculado DIRECTAMENTE a un
// cliente (no a un proyecto): `centro_costo.nombre` también guarda ahí el id_cliente crudo (ver
// getOrCrearCentroCostoParaEntidad en centroCostos.service.ts, que guarda `nombre: String(idEntidad)`
// para CUALQUIER tipo de entidad, no solo proyecto) — hay que resolver el nombre real vía el embed.
const CENTRO_COSTO_CLIENTE_EMBED = 'cliente:id_cliente(nombre)';
// Mismos motivos que arriba, para centros vinculados a un proveedor o a un empleado.
const CENTRO_COSTO_PROVEEDOR_EMBED = 'proveedor:id_proveedor(razon_social)';
const CENTRO_COSTO_EMPLEADO_EMBED = 'empleado:id_empleado(nombre)';

/** Los cuatro embeds juntos — para cualquier consulta a `centro_costo` que necesite mostrar el NOMBRE
 * real de un centro vinculado a una entidad (ver centroCostoNombreVisible). Ticket #25: Control
 * Financiero mostraba "CLI-37 — 37" porque no los usaba. */
export const CENTRO_COSTO_EMBEDS_NOMBRE = `${CENTRO_COSTO_PROYECTO_EMBED}, ${CENTRO_COSTO_CLIENTE_EMBED}, ${CENTRO_COSTO_PROVEEDOR_EMBED}, ${CENTRO_COSTO_EMPLEADO_EMBED}`;

type CentroCostoConEmbeds = {
	codigo: string;
	nombre: string;
	proyecto?: ProyectoCodigoFields | ProyectoCodigoFields[] | null;
	cliente?: { nombre: string } | { nombre: string }[] | null;
	proveedor?: { razon_social: string } | { razon_social: string }[] | null;
	empleado?: { nombre: string } | { nombre: string }[] | null;
};

/** Nombre "de verdad" de un centro de costo, sin el código: el de su proyecto/cliente/proveedor/empleado
 * si está vinculado a uno (`centro_costo.nombre` guarda ahí solo el id crudo, ver el comentario de
 * CENTRO_COSTO_CLIENTE_EMBED), o su propio `nombre` si es uno manual. */
export function centroCostoNombreVisible(c: CentroCostoConEmbeds): string {
	const proyecto = Array.isArray(c.proyecto) ? c.proyecto[0] : c.proyecto;
	if (proyecto) return generarCodigoProyecto(proyecto);
	const cliente = Array.isArray(c.cliente) ? c.cliente[0] : c.cliente;
	if (cliente) return cliente.nombre;
	const proveedor = Array.isArray(c.proveedor) ? c.proveedor[0] : c.proveedor;
	if (proveedor) return proveedor.razon_social;
	const empleado = Array.isArray(c.empleado) ? c.empleado[0] : c.empleado;
	if (empleado) return empleado.nombre;
	return c.nombre;
}

function centroCostoOptionLabel(c: CentroCostoConEmbeds): string {
	return `${c.codigo} - ${centroCostoNombreVisible(c)}`;
}

export interface Transaccion {
	id_transaccion: number;
	id_centro_costo_origen: number;
	id_centro_costo_destino: number;
	fecha: string;
	id_nombre: string | null;
	tipo_documento: string | null;
	num_documento: string | null;
	tipo_transaccion: string | null;
	/** Número de operación del boucher/comprobante — se lee solo vía OCR al subir el archivo (ver
	 * "N° de Operación (reconocido)" en TransaccionModal.svelte), igual que fecha/monto_total. Ver
	 * transaccion_num_operacion_migration.sql. */
	num_operacion: string | null;
	/** Sub-tipo de gasto — solo aplica a Egreso en proyectos de Obra (ver TIPOS_GASTO_OBRA en
	 * TransaccionModal.svelte). Ver transaccion_tipo_gasto_migration.sql. */
	tipo_gasto: string | null;
	/** Correlativo del PDF "RECIBO - TRANSFERENCIA INTERNA" (ver comprobanteTransferenciaInterna.ts) —
	 * solo aplica a transacciones con tipo_alcance='interna'; se asigna UNA sola vez al crearse (no
	 * cambia si se edita después). Ver transaccion_num_comprobante_interno_migration.sql. */
	num_comprobante_interno: number | null;
	/** Correlativo del PDF "RECIBO DE PAGO" en Efectivo (ver reciboPagoEfectivo.ts) — solo aplica a
	 * transacciones Externa+Ingreso+Efectivo; se asigna UNA sola vez al generarse el recibo (no cambia si
	 * se edita después). Ver transaccion_num_recibo_pago_migration.sql. */
	num_recibo_pago: number | null;
	/** Correlativo del PDF "RECIBO DE PAGO" NO Efectivo (ver reciboPagoEfectivo.ts) — a pedido explícito
	 * del usuario, es un recibo DIFERENTE del de arriba (otro color de fondo) con su propia numeración
	 * serial independiente, no comparte el correlativo con num_recibo_pago. Solo aplica a Externa+Ingreso
	 * con medio_pago distinto de Efectivo. Ver transaccion_num_recibo_pago_no_efectivo_migration.sql. */
	num_recibo_pago_no_efectivo: number | null;
	/** Correlativo del PDF "RECIBO DE PAGO A PROVEEDOR" (ver reciboPagoProveedor.ts) — solo aplica a
	 * transacciones Externa+Egreso+Efectivo; es un documento DIFERENTE de los dos de arriba (la empresa
	 * entrega el dinero, no lo recibe) con su propia numeración serial independiente. Se asigna UNA sola
	 * vez al generarse el recibo. Ver transaccion_num_recibo_pago_proveedor_migration.sql. */
	num_recibo_pago_proveedor: number | null;
	forma_pago: string | null;
	descripcion: string | null;
	tipo: string | null;
	monto_total: number;
	medio_pago: string | null;
	cuente_origen: string | null;
	cuente_destino: string | null;
	estado: string | null;
	usuario_registro: string | null;
	created_at: string;
	/** Comprobante (imagen o PDF) de respaldo, subido a Google Drive — ver TransaccionModal.svelte.
	 * Toda transacción debe tener uno; nullable solo por transacciones creadas antes de esta migración. */
	comprobante_url: string | null;
	/** Factura o boleta de venta — adjunto SEPARADO y OPCIONAL del comprobante de pago, ver
	 * transaccion_factura_migration.sql. A diferencia de comprobante_url, nunca es obligatorio. */
	factura_url: string | null;
	/** PDF del comprobante que el propio ERP autogenera (Boucher Transferencia Interna / Recibo de Pago /
	 * Recibo de Pago a Proveedor), subido a Google Drive — a pedido explícito del usuario, es un espacio
	 * SEPARADO de comprobante_url (que sube el usuario a mano) y de la tabla de comprobantes_pago
	 * (documentos de terceros): antes reusaba comprobante_url y eso pisaba/borraba el boucher que el
	 * usuario había subido. Ver transaccion_comprobante_autogenerado_migration.sql. */
	comprobante_autogenerado_url: string | null;
	/** Factura (submódulo Facturación) que ya facturó esta transacción — null = sin factura (azul lino en
	 * Nueva Factura). Ver factura_migration.sql / fn_emitir_factura. */
	id_factura?: number | null;
	/** true = un administrador confirmó que el comprobante es correcto. A partir de ahí, esta transacción
	 * queda bloqueada para TODOS, sin excepción de administrador (a pedido explícito del usuario) — ver
	 * updateTransaccion/deleteTransaccion y BLOQUEADO_POR_APROBACION. Para editarla hay que quitar la
	 * aprobación primero (ver desaprobarTransaccion, esa sí sigue siendo admin-only). */
	aprobado: boolean;
	aprobado_por: string | null;
	aprobado_en: string | null;
	/** 'interna' = movimiento entre dos centros de costo propios (Tipo se fuerza a 'transferencia' y
	 * queda bloqueado); 'externa' = con un tercero, el formulario funciona igual que siempre. Ver
	 * TransaccionModal.svelte y transaccion_tipo_alcance_migration.sql. */
	tipo_alcance: 'interna' | 'externa' | null;
	/** 'soles' por defecto — ver transaccion_moneda_migration.sql y buildInitialValues en
	 * TransaccionModal.svelte. monto_total SIEMPRE está en esta moneda (nunca en la otra). */
	tipo_moneda: 'soles' | 'dolares' | null;
	/** Solo aplica (no-null) si tipo_moneda='dolares' — S/ por US$ del día. */
	tipo_cambio: number | null;
	/** Solo aplica (no-null) si tipo_moneda='dolares' — monto_total × tipo_cambio, calculado y
	 * guardado por TransaccionModal.svelte al crear/editar (nunca a mano). */
	monto_convertido: number | null;
	/** 'no' por defecto — ver transaccion_documento_pendiente_migration.sql. Solo aplica (visible en el
	 * formulario) a Ingreso/Egreso; 'si' habilita responsable_documento_pendiente/
	 * fecha_vencimiento_documento. */
	documento_pendiente: 'si' | 'no' | null;
	/** Solo aplica (no-null) si documento_pendiente='si' — nombre del empleado responsable de conseguir
	 * el documento de respaldo (factura/boleta) pendiente. */
	responsable_documento_pendiente: string | null;
	/** Solo aplica (no-null) si documento_pendiente='si'. */
	fecha_vencimiento_documento: string | null;
}

export interface TransDetalle {
	id_trans_detalle: number;
	id_transaccion: number;
	id_partida: number | null;
	cantidad: number | null;
	precio_unitario: number | null;
	monto_igv: number | null;
	porc_detraccion: number | null;
	monto_detraccion: number | null;
	subtotal: number | null;
	usuario_registro: string | null;
	created_at: string;
}

export interface ListParams {
	page?: number;
	pageSize?: number;
	search?: string;
	sortBy?: string;
	sortDir?: 'asc' | 'desc';
	/** Filtro "Filtrar por" del listado (ver +page.svelte): un solo criterio a la vez, no combinados —
	 * true/false filtra por `aprobado`, independiente de `fecha`/`estado` (que solo aplican si el
	 * usuario eligió esos criterios en el dropdown). */
	aprobado?: boolean;
	/** Filtra por `fecha` exacta (YYYY-MM-DD). */
	fecha?: string;
	/** Filtra por `estado` exacto ('activo'|'anulado'|'consulta'). */
	estado?: string;
	/** Filtra por `tipo` exacto ('ingreso'|'egreso'|'financiamiento'|'transferencia'). */
	tipo?: string;
	/** Filtra por `tipo_alcance` exacto ('interna'|'externa') — usado por el filtro "Estado: Consulta"
	 * de la lista (ver +page.svelte): esa opción del dropdown siempre representó, en la práctica, "las
	 * Transacciones Internas" (antes eran la única fila con estado='consulta'; ahora que Interna cuenta
	 * como 'activo' igual que cualquier transacción, ver resolveEstadoTransaccion, se filtra por este
	 * campo directamente en vez de por estado). */
	tipoAlcance?: string;
	/** Ticket #33 (rechazo): filtra por `documento_pendiente = 'si'` — "Documento pendiente" del dropdown
	 * de la lista (ver +page.svelte). Solo soporta filtrar por "Sí" (no hace falta un "No" explícito, "Todos"
	 * ya lo cubre al no mandar este parámetro). */
	documentoPendiente?: boolean;
	/** Ticket #38: ids de los centros de costo cuyo nombre/código coincide con `search`. El buscador solo miraba
	 * columnas propias de la transacción (N° documento, descripción, usuario), pero lo que se lee en cada fila
	 * es el nombre de sus centros de costo (cliente, proyecto, proveedor…), que vive en otra tabla — por eso solo
	 * aparecían las coincidencias "de casualidad". Con estos ids la búsqueda también trae las transacciones cuyo
	 * origen o destino sea uno de esos centros, en TODAS las páginas. */
	idsCentroCostoBusqueda?: number[];
}

export interface ListResult<T> {
	items: T[];
	total: number;
	page: number;
	pageSize: number;
	totalPages: number;
}

export interface ServiceResult<T = undefined> {
	success: boolean;
	message: string;
	data?: T;
	errors?: Record<string, string>;
}

const SORTABLE_KEYS = new Set(FIELDS_CONFIG.filter((f) => f.sortable).map((f) => f.key));

// A pedido explícito del usuario: una vez aprobada, la transacción queda BLOQUEADA para TODOS, sin
// excepción de administrador (antes un admin sí podía seguir editándola/borrándola). Para volver a
// editarla hay que quitar la aprobación primero (ver desaprobarTransaccion, esa sí sigue siendo
// admin-only) — solo entonces vuelve a pasar este chequeo.
const BLOQUEADO_POR_APROBACION =
	'No se puede modificar/eliminar: el comprobante ya fue aprobado. Para editarla, un administrador debe quitar la aprobación primero.';

/** `estado` ya no es un <select> manual en el formulario (a pedido del usuario, ver TransaccionModal.svelte)
 * — se calcula solo acá: 'anulado' se preserva tal cual (solo anularTransaccion/reactivarTransaccion lo
 * cambian), y 'activo' en cualquier otro caso — incluida una Transacción Interna, que cuenta para los
 * saldos de inmediato al registrarse, igual que un Ingreso/Egreso Externo.
 *
 * Bug real reportado por el usuario, ya corregido (antes forzaba 'consulta' para tipo_alcance==='interna'
 * — mismo comportamiento que antes forzaba el <select> manual del formulario): más de 25 consultas de
 * saldo en todo el ERP filtran estrictamente estado='activo', así que una Interna nunca contaba en
 * ningún saldo (centro de costo, cuenta_banco.saldo_actual, dashboards, Control Financiero...) — no era
 * un problema de refresco, era exclusión total y permanente. El badge visual "Consulta" que distingue
 * una Interna en la lista sigue mostrándose igual (ver TransaccionModal.svelte/tranzacciones/
 * +page.svelte), ahora derivado de `tipo_alcance==='interna'` directamente en vez de leerse de `estado`
 * — ese campo pasa a significar únicamente "activo/anulado", sin volver a mezclarse con la etiqueta
 * visual. Backfill del histórico: transaccion_interna_estado_activo_migration.sql. */
function resolveEstadoTransaccion(estadoActual: string | null | undefined): string {
	if (estadoActual === 'anulado') return 'anulado';
	return 'activo';
}

// ─────────────────────────────────────────────────────────────────────────────
// Auditoría de saldo (a pedido explícito del usuario) — antes de guardar un Egreso o el lado que
// sale de una Transferencia interna, se audita que el recurso de origen (centro de costo propio y/o
// cuenta bancaria registrada) realmente tenga el dinero. La regla NO se basa en `tipo_alcance`
// ('interna'/'externa'): ese campo describe a la CONTRAPARTE, no de dónde sale nuestro propio dinero
// — un Egreso "Externa" (ej. pagarle a un proveedor) igual puede salir de una cuenta bancaria propia
// (`cuente_origen`), y esa sí hay que auditarla. La regla real es "¿este recurso es demostrablemente
// nuestro?": un centro de costo SIN id_cliente/id_proveedor/id_empleado (fondo propio: Obra,
// Consultoría, Bolsa General, o el centro de un proyecto), o un número de cuenta que matchea una fila
// real de `cuenta_banco`. Todo lo demás (centro vinculado a un tercero, o un número de cuenta que no
// es nuestro) es capital ajeno — no tenemos ni debemos tener visibilidad de si les alcanza o no.
// Ingreso/Financiamiento no se auditan: son entradas de dinero, nunca generan sobregiro.
// ─────────────────────────────────────────────────────────────────────────────

/** true si el centro de costo es un fondo propio (sin vínculo a cliente/proveedor/empleado) — solo
 * esos se auditan contra sobregiro. Si el centro no existe (dato corrupto/borrado), no se bloquea por
 * un problema de integridad ajeno a esta validación. */
async function esCentroCostoInterno(client: SupabaseClient, idCentroCosto: number): Promise<boolean> {
	const { data } = await client
		.from('centro_costo')
		.select('id_cliente, id_proveedor, id_empleado, id_personal')
		.eq('id_centro_costo', idCentroCosto)
		.maybeSingle();
	if (!data) return false;
	// id_personal: centro de un trabajador de Personal (27/11/2026), cuenta de un tercero igual que la de un empleado.
	return data.id_cliente === null && data.id_proveedor === null && data.id_empleado === null && data.id_personal === null;
}

/** Saldo disponible de un centro de costo, EN SOLES: su último punto de corte + lo que entró (Ingreso/Financiamiento/
 * Transferencia como destino) menos lo que salió (Egreso/Transferencia como origen) DESPUÉS de esa fecha. Lo calcula
 * la base (fn_saldo_centro_costo) — la misma función que usa el bloqueo de fn_crear_transaccion, Centros de Costo y
 * Control Financiero, para que nunca den cifras distintas. `excluirIdTransaccion`: al editar, no contar la fila que se
 * está por actualizar. `fecha`: si cae en o antes del corte del centro, devuelve null (esa transacción no afecta el
 * saldo vigente). */
async function saldoDisponibleCentroCosto(client: SupabaseClient, idCentroCosto: number, excluirIdTransaccion?: number, fecha?: string | null): Promise<number | null> {
	const { data, error } = await client.rpc('fn_saldo_centro_costo', {
		p_id_centro_costo: idCentroCosto,
		p_excluir: excluirIdTransaccion ?? null,
		p_fecha: fecha || null
	});
	if (error) throw error;
	return data === null || data === undefined ? null : Number(data);
}

/** Mapa id_centro_costo (texto) -> saldo vigente EN SOLES de TODOS los centros de costo de un tirón (fn_saldos_centros_costo:
 * último corte + movimientos posteriores) — "Saldo actual" junto al selector de Centro de Costo en TransaccionModal.svelte. */
export async function getSaldosCentroCosto(client: SupabaseClient): Promise<Record<string, number>> {
	const { data, error } = await client.rpc('fn_saldos_centros_costo');
	if (error) throw error;
	const saldos: Record<string, number> = {};
	for (const f of (data ?? []) as any[]) saldos[String(f.id_centro_costo)] = Number(f.saldo);
	return saldos;
}

/** Números de cuenta bancaria (cuente_destino) que recibieron algún Ingreso activo a favor de este
 * Centro de Costo — a pedido explícito del usuario: en Egreso, "Cuenta origen" debe ofrecer primero las
 * cuentas donde de verdad entró dinero de ESE centro de costo (para no pagar desde una cuenta ajena al
 * proyecto), y solo si ninguna cuenta recibió nunca un Ingreso de ese centro (lista vacía), el llamador
 * cae de vuelta a mostrar TODAS las cuentas registradas (ver optionsFor en TransaccionModal.svelte). Sin
 * duplicados (Set) — un mismo centro de costo puede haber recibido varios ingresos a la misma cuenta. */
export async function getCuentasBancoUsadasEnIngresos(client: SupabaseClient, idCentroCosto: number | null): Promise<string[]> {
	if (!idCentroCosto) return [];
	const { data, error } = await client
		.from(TABLE_NAME)
		.select('cuente_destino')
		.eq('estado', 'activo')
		// También la Transacción Interna recibida (tipo 'transferencia'), a pedido del usuario (23/11/2026): si un
		// proyecto recibió S/ 1,000 de otro en "MI CAJA EFECTIVO", al pagar debe ofrecer esa caja, no todas.
		.in('tipo', ['ingreso', 'transferencia'])
		.eq('id_centro_costo_destino', idCentroCosto)
		.not('cuente_destino', 'is', null);
	if (error) throw error;
	return [...new Set((data ?? []).map((t: any) => t.cuente_destino as string))];
}

/** Llamado desde updateTransaccion (createTransaccion confía en el mismo chequeo que ya hace
 * fn_crear_transaccion bajo lock, ver financial_integrity_rpc_migration.sql) y, exportada, también
 * desde TransaccionModal.svelte para el flujo "Préstamo Otorgado" (ver esPrestamoOtorgadoEgreso): ahí
 * se usa para avisar ANTES de redirigir a Cuentas por Cobrar — a pedido explícito del usuario, que
 * llenaba toda esa Cuenta por Cobrar (cuotas, fechas, etc.) para recién enterarse del saldo
 * insuficiente al guardar, muy tarde. Devuelve `ok:false` con un mensaje accionable (qué recurso
 * falla, cuánto hay vs. cuánto se pide, y el siguiente paso — registrar un Financiamiento/Ingreso)
 * apenas para no dejar al usuario con solo un "no se puede". */
export async function validarSaldoSuficiente(
	client: SupabaseClient,
	payload: Record<string, unknown>,
	excluirIdTransaccion?: number
): Promise<{ ok: true } | { ok: false; message: string }> {
	const tipo = String(payload.tipo ?? '');
	if (tipo !== 'egreso' && tipo !== 'transferencia') return { ok: true };

	if (!(Number(payload.monto_total) > 0)) return { ok: true }; // validatePayload ya exige > 0 — defensivo
	// El centro de costo se lleva en soles: una transacción en dólares consume monto × tipo de cambio.
	const monto = montoSoles(payload as unknown as ConMoneda);

	const idOrigen = Number(payload.id_centro_costo_origen);
	if (Number.isFinite(idOrigen) && (await esCentroCostoInterno(client, idOrigen))) {
		const saldo = await saldoDisponibleCentroCosto(client, idOrigen, excluirIdTransaccion, payload.fecha ? String(payload.fecha) : null);
		if (saldo !== null && saldo - monto < -0.01) {
			return {
				ok: false,
				message: `Saldo insuficiente en el centro de costo de origen: disponible ${formatCurrency(saldo)}, se requieren ${formatCurrency(monto)}. Registra un Financiamiento o Ingreso a ese centro de costo antes de continuar.`
			};
		}
	}

	// A pedido explícito del usuario: las cuentas bancarias SÍ pueden quedar en saldo negativo al hacer
	// una transacción (a diferencia del centro de costo, que sigue bloqueado arriba) — ya no se audita
	// acá ni en fn_crear_transaccion (ver transaccion_permitir_saldo_negativo_cuenta_banco_migration.sql).

	return { ok: true };
}

export async function getTransacciones(client: SupabaseClient, params: ListParams = {}): Promise<ListResult<Transaccion>> {
	const page = Math.max(1, Math.floor(params.page ?? 1));
	const pageSize = Math.max(1, Math.floor(params.pageSize ?? DEFAULT_PAGE_SIZE));
	const sortField = params.sortBy && SORTABLE_KEYS.has(params.sortBy) ? params.sortBy : DEFAULT_SORT_FIELD;
	const sortDir: 'asc' | 'desc' = params.sortDir === 'asc' || params.sortDir === 'desc' ? params.sortDir : DEFAULT_SORT_DIR;

	const from = (page - 1) * pageSize;
	const to = from + pageSize - 1;

	let query = client
		.from(TABLE_NAME)
		.select('*', { count: 'exact' })
		.order(sortField, { ascending: sortDir === 'asc' })
		.range(from, to);

	const search = params.search?.trim();
	if (search) {
		const escaped = search.replace(/[%_]/g, (m) => `\\${m}`);
		const filtros = SEARCHABLE_COLUMNS.map((col) => `${col}.ilike.%${escaped}%`);
		const ids = (params.idsCentroCostoBusqueda ?? []).filter((n) => Number.isFinite(n)).slice(0, 400);
		if (ids.length > 0) {
			filtros.push(`id_centro_costo_origen.in.(${ids.join(',')})`, `id_centro_costo_destino.in.(${ids.join(',')})`);
		}
		query = query.or(filtros.join(','));
	}
	if (params.aprobado !== undefined) query = query.eq('aprobado', params.aprobado);
	if (params.fecha) query = query.eq('fecha', params.fecha);
	if (params.estado) query = query.eq('estado', params.estado);
	if (params.tipo) query = query.eq('tipo', params.tipo);
	if (params.tipoAlcance) query = query.eq('tipo_alcance', params.tipoAlcance);
	if (params.documentoPendiente) query = query.eq('documento_pendiente', 'si');

	const { data, error, count } = await query;
	if (error) throw error;

	const total = count ?? 0;
	return {
		items: (data ?? []) as Transaccion[],
		total,
		page,
		pageSize,
		totalPages: Math.max(1, Math.ceil(total / pageSize))
	};
}

/** Trae TODAS las transacciones activas (sin paginar) — solo para la vista Calendario de
 * /finanzas/tranzacciones, que necesita ver el mes/semana completos de un vistazo, no una página a
 * la vez. Mismo criterio de volumen que movimientosCaja.service.ts: al tamaño actual del ERP esto es
 * instantáneo; si el histórico crece mucho, esto debería acotarse a un rango de fechas en el servidor. */
export async function getTransaccionesCalendario(client: SupabaseClient): Promise<Transaccion[]> {
	const { data, error } = await client.from(TABLE_NAME).select('*').eq('estado', 'activo').order('fecha', { ascending: true });
	if (error) throw error;
	return (data ?? []) as Transaccion[];
}

/** Reprograma la fecha de una o más transacciones (drag-and-drop en la vista Calendario de
 * /finanzas/tranzacciones) — 1 update por fila, mismo patrón que actualizarFechasVencimientoCobro/Pago
 * en panoramas.service.ts. Solo cambia `fecha`; no recalcula cobros/pagos vinculados. */
export async function actualizarFechasTransacciones(
	client: SupabaseClient,
	cambios: { id: number; fecha: string }[]
): Promise<{ success: boolean; message: string }> {
	const results = await Promise.all(cambios.map((c) => client.from(TABLE_NAME).update({ fecha: c.fecha }).eq(PK_COLUMN, c.id)));
	const failed = results.find((r) => r.error);
	if (failed?.error) return { success: false, message: `No se pudieron actualizar las fechas: ${failed.error.message}` };
	return { success: true, message: 'Fechas actualizadas' };
}

/** Payload listo para pasar como `p_payload` a fn_crear_transaccion (mismas columnas de `transaccion`
 * que antes se mandaban directo a `.insert()`) — extraído para que confirmarPagoPagado/
 * registrarPagoDesdeTransaccion (cuentasPagar.service.ts) y confirmarCobroCobrado/
 * registrarCobroDesdeTransaccion (cuentasCobrar.service.ts) puedan armarlo también, ya que esos ahora
 * llaman a fn_confirmar_pago/fn_confirmar_cobro (que a su vez invocan fn_crear_transaccion DENTRO de la
 * misma transacción de BD) en vez de a esta función. Devuelve `null` si la validación de campos falla.
 */
export function construirInsertDataTransaccion(
	payload: Record<string, unknown>,
	usuarioRegistro: string | null,
	usuarioNombre: string | null = null
): { insertData: Record<string, unknown> } | { errors: Record<string, string> } {
	const errors = validatePayload(FIELDS_CONFIG, payload);
	if (Object.keys(errors).length > 0) return { errors };

	const insertData = {
		...buildWritablePayload(FIELDS_CONFIG, payload),
		usuario_registro: usuarioRegistro,
		// id_nombre no es editable (showInForm:false): siempre es el nombre de quien inició sesión.
		id_nombre: usuarioNombre ? usuarioNombre.slice(0, 20) : null,
		comprobante_url: payload.comprobante_url as string,
		// factura_url tampoco vive en FIELDS_CONFIG (mismo criterio que comprobante_url) — a diferencia
		// de ese, es opcional, así que null es un valor válido, no solo string.
		factura_url: (payload.factura_url as string | null) ?? null,
		// N° del PDF "RECIBO - TRANSFERENCIA INTERNA" (ver comprobanteTransferenciaInterna.ts y el botón
		// "Autogenerar Boucher de Transferencia" en TransaccionModal.svelte) — tampoco vive en
		// FIELDS_CONFIG; null si el botón nunca se presionó para esta transacción.
		num_comprobante_interno: (payload.num_comprobante_interno as number | null) ?? null,
		// N° del PDF "RECIBO DE PAGO" (ver reciboPagoEfectivo.ts) — tampoco vive en FIELDS_CONFIG; null
		// si el popup "Autogenerar Boucher de Transferencia" nunca se completó para esta transacción.
		num_recibo_pago: (payload.num_recibo_pago as number | null) ?? null,
		// N° del PDF "RECIBO DE PAGO" NO Efectivo — correlativo independiente, ver comentario en la
		// interfaz Transaccion más arriba.
		num_recibo_pago_no_efectivo: (payload.num_recibo_pago_no_efectivo as number | null) ?? null,
		// N° del PDF "RECIBO DE PAGO A PROVEEDOR" (ver reciboPagoProveedor.ts) — correlativo independiente,
		// ver comentario en la interfaz Transaccion más arriba.
		num_recibo_pago_proveedor: (payload.num_recibo_pago_proveedor as number | null) ?? null,
		// URL del comprobante autogenerado por el ERP (ver comentario en la interfaz Transaccion más
		// arriba) — tampoco vive en FIELDS_CONFIG; null si nunca se generó ninguno para esta transacción.
		comprobante_autogenerado_url: (payload.comprobante_autogenerado_url as string | null) ?? null,
		// estado tampoco vive en FIELDS_CONFIG (showInForm:false) — ver resolveEstadoTransaccion.
		estado: resolveEstadoTransaccion(null)
	};

	return { insertData };
}

/** true si el payload trae el comprobante que toda transacción Externa debe tener adjunto — mismo
 * criterio que antes vivía inline en createTransaccion, extraído para que confirmarPagoPagado/
 * confirmarCobroCobrado (que arman su propio payload de transacción) también lo apliquen. Una
 * transacción Interna emite su propio comprobante oficial, y una Externa+Ingreso+Efectivo con su
 * "RECIBO DE PAGO" ya generado (num_recibo_pago asignado) tampoco requiere este adjunto. */
function tieneComprobanteRequerido(payload: Record<string, unknown>): boolean {
	// Mismo criterio que el modal (reciboAutogeneradoAplica): toda Externa+Ingreso/Egreso emite su propio
	// recibo (Recibo de Pago Efectivo / no Efectivo / Recibo a Proveedor). Antes solo se aceptaba el de
	// Ingreso Efectivo, y un Egreso en efectivo pedía boucher aunque el modal lo mostraba como opcional.
	return (
		payload.tipo_alcance === 'interna' ||
		!!payload.num_recibo_pago ||
		!!payload.num_recibo_pago_no_efectivo ||
		!!payload.num_recibo_pago_proveedor ||
		!!payload.comprobante_autogenerado_url ||
		!!payload.comprobante_url
	);
}

export async function createTransaccion(
	client: SupabaseClient,
	payload: Record<string, unknown>,
	usuarioRegistro: string | null,
	usuarioNombre: string | null = null,
	idempotencyKey: string | null = null
): Promise<ServiceResult<Transaccion>> {
	if (!tieneComprobanteRequerido(payload)) {
		return { success: false, message: 'Debes adjuntar el comprobante (imagen o PDF) de esta transacción.' };
	}

	const built = construirInsertDataTransaccion(payload, usuarioRegistro, usuarioNombre);
	if ('errors' in built) {
		return { success: false, message: 'Revisa los campos marcados', errors: built.errors };
	}

	// La atomicidad (bloqueo de filas, chequeo de saldo suficiente re-verificado bajo lock, inserción
	// y recálculo de saldo_actual de cuenta_banco) vive ahora en fn_crear_transaccion — ver
	// financial_integrity_rpc_migration.sql. `idempotencyKey` (crypto.randomUUID(), generado una vez al
	// abrir el modal, ver TransaccionModal.svelte) hace que un doble-click o un retry de red devuelva
	// la misma transacción ya creada en vez de duplicarla.
	const { data, error } = await client.rpc('fn_crear_transaccion', {
		p_payload: built.insertData,
		p_idempotency_key: idempotencyKey
	});
	if (error) {
		console.error('[transacciones.service] Error crudo de Postgres al crear la transacción:', error, built.insertData);
		return { success: false, message: `No se pudo crear la transacción: ${translateRpcError(error, FIELDS_CONFIG)}` };
	}

	return { success: true, message: 'Transacción creada correctamente', data: data as Transaccion };
}

/** Crea una transacción SIN exigir comprobante adjunto (a diferencia de createTransaccion, que
 * rechaza con "Debes adjuntar el comprobante..." si tieneComprobanteRequerido() da false) — para
 * transacciones generadas por el sistema como efecto secundario de OTRO guardado (ver
 * crearTransaccionPorPrestamoRecibido en cuentas-pagar/+page.svelte y
 * crearTransaccionPorPrestamoOtorgado en cuentas-cobrar/+page.svelte), donde no hay ningún archivo
 * que adjuntar en ese momento — mismo criterio ya usado por confirmarPagoPagado/
 * confirmarCobroCobrado, que arman su propio insertData con construirInsertDataTransaccion y llaman
 * directo al RPC, sin pasar por ese guard (pensado solo para el modal interactivo con carga de
 * archivo). */
export async function crearTransaccionSistema(
	client: SupabaseClient,
	payload: Record<string, unknown>,
	usuarioRegistro: string | null,
	usuarioNombre: string | null = null,
	idempotencyKey: string | null = null
): Promise<ServiceResult<Transaccion>> {
	const built = construirInsertDataTransaccion(payload, usuarioRegistro, usuarioNombre);
	if ('errors' in built) {
		return { success: false, message: 'Revisa los campos marcados', errors: built.errors };
	}

	const { data, error } = await client.rpc('fn_crear_transaccion', {
		p_payload: built.insertData,
		p_idempotency_key: idempotencyKey
	});
	if (error) {
		console.error('[transacciones.service] Error crudo de Postgres al crear la transacción (sistema):', error, built.insertData);
		return { success: false, message: `No se pudo crear la transacción: ${translateRpcError(error, FIELDS_CONFIG)}` };
	}

	return { success: true, message: 'Transacción creada correctamente', data: data as Transaccion };
}

export async function updateTransaccion(
	client: SupabaseClient,
	id: number,
	payload: Record<string, unknown>,
	esAdmin: boolean = false
): Promise<ServiceResult<Transaccion>> {
	const errors = validatePayload(FIELDS_CONFIG, payload);
	if (Object.keys(errors).length > 0) {
		return { success: false, message: 'Revisa los campos marcados', errors };
	}
	if (!tieneComprobanteRequerido(payload)) {
		return { success: false, message: 'Debes adjuntar el comprobante (imagen o PDF) de esta transacción.' };
	}

	const { data: actual } = await client.from(TABLE_NAME).select('aprobado, estado, cuente_origen, cuente_destino, monto_total').eq(PK_COLUMN, id).single();
	if (actual?.aprobado) {
		return { success: false, message: BLOQUEADO_POR_APROBACION };
	}

	// Tickets #134/#122: una transacción puede pagar varias cuotas a la vez (pago global de planilla). Su monto no
	// se puede cambiar (no se sabría a qué cuota restarlo): para corregirlo se anula y se vuelve a pagar.
	const { data: pagosVinculados } = await client.from('pagos').select('id_pago, id_cuenta_pagar').eq('id_transaccion', id);
	if ((pagosVinculados?.length ?? 0) > 1 && Math.abs(Number(payload.monto_total) - Number(actual?.monto_total ?? 0)) > 0.009) {
		return {
			success: false,
			message: `Esta transacción paga ${pagosVinculados!.length} cuotas a la vez: su monto no se puede cambiar. Si está mal, anúlala y vuelve a pagar las cuotas.`,
			errors: { monto_total: 'Paga varias cuotas' }
		};
	}

	const saldoCheck = await validarSaldoSuficiente(client, payload, id);
	if (!saldoCheck.ok) {
		return { success: false, message: saldoCheck.message, errors: { monto_total: 'Saldo insuficiente' } };
	}

	const updateData = buildWritablePayload(FIELDS_CONFIG, payload);
	updateData.comprobante_url = payload.comprobante_url as string;
	updateData.factura_url = (payload.factura_url as string | null) ?? null;
	updateData.num_comprobante_interno = (payload.num_comprobante_interno as number | null) ?? null;
	updateData.num_recibo_pago = (payload.num_recibo_pago as number | null) ?? null;
	updateData.num_recibo_pago_no_efectivo = (payload.num_recibo_pago_no_efectivo as number | null) ?? null;
	updateData.num_recibo_pago_proveedor = (payload.num_recibo_pago_proveedor as number | null) ?? null;
	updateData.comprobante_autogenerado_url = (payload.comprobante_autogenerado_url as string | null) ?? null;
	updateData.estado = resolveEstadoTransaccion(actual?.estado);

	const { data, error } = await client.from(TABLE_NAME).update(updateData).eq(PK_COLUMN, id).select('*').single();
	if (error) return { success: false, message: `No se pudo actualizar la transacción: ${translateSupabaseError(error, FIELDS_CONFIG)}` };

	// Si esta transacción es el respaldo de un pago/cobro ya confirmado (ver confirmarPagoPagado/
	// confirmarCobroCobrado/registrarPagoDesdeTransaccion), un cambio de monto/fecha/medio de pago acá
	// ANTES no se propagaba — la cuenta por pagar/cobrar vinculada se quedaba con el monto_pagado/
	// monto_cobrado viejo, descuadrando "Movimientos de Caja y Financiamiento" (y el resto de paneles
	// que suman sobre cuentas_pagar/cuentas_cobrar) frente a la transacción real ya editada. Se
	// sincroniza el pago/cobro vinculado y se recalcula su cuenta, mismo criterio que deleteTransaccion/
	// anularTransaccion más abajo.
	const montoNuevo = Number(payload.monto_total);
	const fechaNueva = payload.fecha as string;

	const vinculados = pagosVinculados ?? [];
	if (vinculados.length === 1) {
		const pagoVinculado = vinculados[0];
		await client
			.from('pagos')
			.update({ monto: montoNuevo, fecha_pago: fechaNueva, medio_pago: labelPorCodigoMedioPago(payload.medio_pago as string | null) })
			.eq('id_pago', pagoVinculado.id_pago);
		await recalcularCuentaPagar(client, pagoVinculado.id_cuenta_pagar);
	} else if (vinculados.length > 1) {
		// Pago global: el monto no cambió (ver arriba); se sincronizan fecha y medio de pago de todas sus cuotas.
		await client
			.from('pagos')
			.update({ fecha_pago: fechaNueva, medio_pago: labelPorCodigoMedioPago(payload.medio_pago as string | null) })
			.eq('id_transaccion', id);
		for (const idCuenta of new Set(vinculados.map((v) => v.id_cuenta_pagar))) await recalcularCuentaPagar(client, idCuenta);
	}

	const { data: cobroVinculado } = await client.from('cobros').select('id_cobro, id_cuenta_cobrar').eq('id_transaccion', id).maybeSingle();
	if (cobroVinculado) {
		await client.from('cobros').update({ monto: montoNuevo, fecha_cobro: fechaNueva }).eq('id_cobro', cobroVinculado.id_cobro);
		await recalcularCuentaCobrar(client, cobroVinculado.id_cuenta_cobrar);
	}

	// Recalcula el saldo de toda cuenta bancaria involucrada, antes O después de este cambio (ej. si
	// cambió de qué cuenta salía el dinero, la vieja también debe quedar sin ese egreso) — ver
	// recalcularSaldoCuentaBanco. Set para no recalcular dos veces la misma cuenta si no cambió.
	const cuentasBancoAfectadas = new Set(
		[actual?.cuente_origen, actual?.cuente_destino, updateData.cuente_origen, updateData.cuente_destino].filter((c): c is string => !!c)
	);
	await Promise.all([...cuentasBancoAfectadas].map((numeroCuenta) => recalcularSaldoCuentaBanco(client, numeroCuenta)));

	return { success: true, message: 'Transacción actualizada correctamente', data: data as Transaccion };
}

/** Texto legible de las cuentas por pagar/cobrar a las que apunta una transacción (para el mensaje de
 * "no se puede eliminar"). Ej.: 'la Cuenta por Cobrar de OBRA_X (cliente LA CASA..., N° doc F001-12),
 * cuota de S/ 3,000.00'. Mejor esfuerzo: si la consulta falla, cae a un texto genérico con el id. */
async function describirVinculosCuentas(
	client: SupabaseClient,
	pagos: { id_cuenta_pagar: number; monto: number | null }[],
	cobros: { id_cuenta_cobrar: number; monto: number | null }[]
): Promise<string> {
	const partes: string[] = [];
	const detalle = (nombre: string | null | undefined, contraparte: string | null | undefined, doc: string | null | undefined) => {
		const extra = [contraparte, doc ? `N° doc ${doc}` : null].filter(Boolean).join(', ');
		return `${nombre || 'sin proyecto'}${extra ? ` (${extra})` : ''}`;
	};
	if (cobros.length) {
		const { data } = await client
			.from('cuentas_cobrar')
			.select('id_cuenta_cobrar, num_documento, cliente(nombre), proyecto(nombre_proyecto)')
			.in('id_cuenta_cobrar', [...new Set(cobros.map((c) => c.id_cuenta_cobrar))]);
		for (const c of cobros) {
			const cuenta = (data ?? []).find((x: any) => x.id_cuenta_cobrar === c.id_cuenta_cobrar) as any;
			const base = cuenta
				? detalle(cuenta.proyecto?.nombre_proyecto, cuenta.cliente?.nombre ? `cliente ${cuenta.cliente.nombre}` : null, cuenta.num_documento)
				: `#${c.id_cuenta_cobrar}`;
			partes.push(`la Cuenta por Cobrar de ${base}, cuota de ${formatCurrency(Number(c.monto ?? 0))}`);
		}
	}
	if (pagos.length) {
		const { data } = await client
			.from('cuentas_pagar')
			.select('id_cuenta_pagar, num_documento, proveedor(razon_social), centro_costo:id_centro_costo(nombre)')
			.in('id_cuenta_pagar', [...new Set(pagos.map((p) => p.id_cuenta_pagar))]);
		for (const p of pagos) {
			const cuenta = (data ?? []).find((x: any) => x.id_cuenta_pagar === p.id_cuenta_pagar) as any;
			const base = cuenta
				? detalle(cuenta.centro_costo?.nombre, cuenta.proveedor?.razon_social ? `proveedor ${cuenta.proveedor.razon_social}` : null, cuenta.num_documento)
				: `#${p.id_cuenta_pagar}`;
			partes.push(`la Cuenta por Pagar de ${base}, cuota de ${formatCurrency(Number(p.monto ?? 0))}`);
		}
	}
	return partes.join('; ');
}

/**
 * Elimina la transacción. Bloqueada para TODOS (sin excepción de admin) si ya está aprobada — ver
 * BLOQUEADO_POR_APROBACION. Si es el respaldo de un
 * cobro/pago ya confirmado, ese cobro/pago pierde su prueba: se revierte a 'programado' (se
 * "desconfirma") y la cuenta por cobrar/pagar se recalcula — si estaba pagada del todo, vuelve a
 * pendiente, ya que ahora le falta esa transacción (ver recalcularCuentaCobrar/recalcularCuentaPagar).
 */
export async function deleteTransaccion(client: SupabaseClient, id: number, esAdmin: boolean = false): Promise<ServiceResult> {
	const { data: actual } = await client.from(TABLE_NAME).select('aprobado, cuente_origen, cuente_destino, categoria, tipo, id_centro_costo_destino').eq(PK_COLUMN, id).single();
	if (actual?.aprobado) {
		return { success: false, message: BLOQUEADO_POR_APROBACION };
	}
	// Una transacción ya facturada respalda una factura emitida (submódulo Facturación) — no se puede
	// borrar; primero hay que dar de baja esa factura (eso libera la transacción). Consulta APARTE a
	// propósito: si factura_migration.sql todavía no se corrió, la columna no existe y esta consulta
	// falla en silencio (data=null) sin tumbar la guarda de aprobación de arriba.
	const { data: facturada } = await client.from(TABLE_NAME).select('id_factura').eq(PK_COLUMN, id).maybeSingle();
	if (facturada?.id_factura != null) {
		return { success: false, message: 'No se puede eliminar: esta transacción ya fue facturada. Da de baja la factura primero.' };
	}

	// Guardia agregada en la auditoría de integridad financiera (confirmada con el usuario): el borrado
	// físico ya NO se permite si esta transacción respalda un pago/cobro ya confirmado, sin importar el
	// rol — antes desvinculaba pagos/cobros ANTES de borrar la fila, dejando una ventana de
	// inconsistencia si el DELETE fallaba justo después. Ahora ese caso se colapsa en "usa Anular", que
	// sí corre bajo bloqueo atómico (ver fn_anular_transaccion en financial_integrity_rpc_migration.sql).
	const [{ data: pagosVinc }, { data: cobrosVinc }] = await Promise.all([
		client.from('pagos').select('id_pago, id_cuenta_pagar, monto').eq('id_transaccion', id),
		client.from('cobros').select('id_cobro, id_cuenta_cobrar, monto').eq('id_transaccion', id)
	]);
	if ((pagosVinc?.length ?? 0) > 0 || (cobrosVinc?.length ?? 0) > 0) {
		// Se dice A QUÉ cuenta está vinculada (proyecto/cliente/proveedor y N° de documento, lo mismo que se ve
		// en las listas de Cuentas por Cobrar/Pagar) para que el usuario pueda rastrearla.
		const vinculos = await describirVinculosCuentas(client, pagosVinc ?? [], cobrosVinc ?? []);
		return {
			success: false,
			message: `No se puede eliminar la transacción N° ${id}: está vinculada a ${vinculos}, y la dejó como cobrada/pagada. Ábrela con el lápiz y usa "Anular esta transacción": la cuota vuelve a quedar pendiente y después ya puedes eliminarla.`
		};
	}

	// ON DELETE CASCADE en trans_detalle.id_transaccion se encarga de borrar su detalle asociado.
	// .select(PK_COLUMN) sirve para detectar borrados que "no fallan" pero tampoco afectan ninguna fila
	// (ej. RLS bloqueando en silencio, o un id que ya no existe) — sin esto, Postgrest devuelve
	// error=null incluso si 0 filas fueron realmente eliminadas.
	// Ticket #123: enlaces de sus archivos, leídos antes de borrar (después ya no existen).
	const enlaces = await enlacesDeTransacciones(client, [id]).catch(() => [] as string[]);
	const { data, error } = await client.from(TABLE_NAME).delete().eq(PK_COLUMN, id).select(PK_COLUMN);
	if (error) {
		console.error('[transacciones.service] deleteTransaccion error:', error);
		return { success: false, message: `No se pudo eliminar la transacción: ${translateSupabaseError(error, FIELDS_CONFIG)}` };
	}
	if (!data || data.length === 0) {
		console.error('[transacciones.service] deleteTransaccion: 0 filas afectadas para id', id);
		return { success: false, message: `No se pudo eliminar la transacción #${id}: no se afectó ninguna fila (verifica permisos o que aún exista).` };
	}

	await Promise.all([recalcularSaldoCuentaBanco(client, actual?.cuente_origen), recalcularSaldoCuentaBanco(client, actual?.cuente_destino)]);
	void borrarArchivosDriveHuerfanos(client, enlaces);

	// Si esta transacción era (o hacía de) el adelanto que cerró la venta de un proyecto, esa venta
	// vuelve a 'activo' — a pedido explícito del usuario, mismo criterio que anularTransaccion (ver
	// fn_revertir_venta_por_transaccion en proyecto_reversion_venta_fallback_migration.sql). Best-effort:
	// si falla, no debe tumbar un borrado que ya se aplicó correctamente (se loguea, nunca lanza).
	const { error: revertirError } = await client.rpc('fn_revertir_venta_por_transaccion', {
		p_id_transaccion: id,
		p_categoria: actual?.categoria ?? null,
		p_tipo: actual?.tipo ?? null,
		p_id_centro_costo_destino: actual?.id_centro_costo_destino ?? null
	});
	if (revertirError) console.error('[transacciones.service] No se pudo revertir el estado del proyecto tras eliminar la transacción:', revertirError);

	return { success: true, message: 'Transacción eliminada correctamente' };
}

/** Aprueba el comprobante de una transacción — a partir de ahí queda bloqueada para no-admins (ver
 * BLOQUEADO_POR_APROBACION). Solo un administrador puede llamar a esto (UI-gated, ver TransaccionModal.svelte). */
export async function aprobarTransaccion(
	client: SupabaseClient,
	id: number,
	usuarioNombre: string | null,
	esAdmin: boolean
): Promise<ServiceResult<Transaccion>> {
	if (!esAdmin) return { success: false, message: 'Solo un administrador puede aprobar el comprobante.' };

	const { data, error } = await client
		.from(TABLE_NAME)
		.update({ aprobado: true, aprobado_por: usuarioNombre ? usuarioNombre.slice(0, 100) : null, aprobado_en: new Date().toISOString() })
		.eq(PK_COLUMN, id)
		.select('*')
		.single();
	if (error) return { success: false, message: `No se pudo aprobar el comprobante: ${translateSupabaseError(error, FIELDS_CONFIG)}` };
	return { success: true, message: 'Comprobante aprobado', data: data as Transaccion };
}

/** Quita la aprobación (por si se aprobó por error) — igual que aprobar, solo un administrador. */
export async function desaprobarTransaccion(client: SupabaseClient, id: number, esAdmin: boolean): Promise<ServiceResult<Transaccion>> {
	if (!esAdmin) return { success: false, message: 'Solo un administrador puede quitar la aprobación.' };

	const { data, error } = await client
		.from(TABLE_NAME)
		.update({ aprobado: false, aprobado_por: null, aprobado_en: null })
		.eq(PK_COLUMN, id)
		.select('*')
		.single();
	if (error) return { success: false, message: `No se pudo quitar la aprobación: ${translateSupabaseError(error, FIELDS_CONFIG)}` };
	return { success: true, message: 'Aprobación retirada', data: data as Transaccion };
}

/**
 * Anula la transacción (estado='anulado') — a diferencia de deleteTransaccion, NO borra la fila,
 * queda visible con el badge "Anulada". Si es el respaldo de un cobro/pago ya confirmado, ese
 * cobro/pago ya no debe seguir contando como probado: se revierte a 'programado' y su cuenta se
 * recalcula. Solo un administrador puede llamar a esto (UI-gated, ver TransaccionModal.svelte —
 * este RPC no puede verificar roles server-side, mismo límite que el resto del ERP sin RLS real).
 *
 * Todo el trabajo (bloquear la fila de la transacción, desvincular pago/cobro, recalcular sus cuentas,
 * marcar 'anulado', recalcular saldo_actual de cuenta_banco) corre atómicamente dentro de
 * fn_anular_transaccion — ver financial_integrity_rpc_migration.sql. Naturalmente idempotente: llamar
 * dos veces sobre una transacción ya anulada es un no-op seguro.
 */
export async function anularTransaccion(client: SupabaseClient, id: number, esAdmin: boolean): Promise<ServiceResult<Transaccion>> {
	if (!esAdmin) return { success: false, message: 'Solo un administrador puede anular una transacción.' };

	const { data, error } = await client.rpc('fn_anular_transaccion', { p_id_transaccion: id });
	if (error) return { success: false, message: `No se pudo anular la transacción: ${translateRpcError(error, FIELDS_CONFIG)}` };

	return { success: true, message: 'Transacción anulada', data: data as Transaccion };
}

/** Reactiva una transacción anulada (por si se anuló por error) — deshace la anulación COMPLETA y atómica
 * (fn_reactivar_transaccion, migración 20261112130000): vuelve a 'activo' y, si respaldaba un cobro/pago, ese
 * cobro/pago vuelve a "cobrado"/"pagado" y su cuenta se recalcula. Antes solo cambiaba el estado: el dinero volvía a
 * contar en el centro de costo y la cuenta bancaria pero la Cuenta por Cobrar/Pagar seguía debiéndolo (contado dos
 * veces). Si ese cobro/pago ya se volvió a registrar o cambió, la base de datos no reactiva y explica qué hacer.
 * Solo un administrador puede llamar a esto. */
export async function reactivarTransaccion(client: SupabaseClient, id: number, esAdmin: boolean): Promise<ServiceResult<Transaccion>> {
	if (!esAdmin) return { success: false, message: 'Solo un administrador puede reactivar una transacción anulada.' };

	const { data, error } = await client.rpc('fn_reactivar_transaccion', { p_id_transaccion: id });
	if (error) {
		// Los motivos de negocio (REACTIVAR_COBRO_CAMBIADO / REACTIVAR_PAGO_CAMBIADO) ya vienen redactados para el usuario.
		const mensaje = error.hint?.startsWith('REACTIVAR_') ? error.message : translateRpcError(error, FIELDS_CONFIG);
		return { success: false, message: `No se pudo reactivar la transacción: ${mensaje}` };
	}

	return { success: true, message: 'Transacción reactivada', data: data as Transaccion };
}

export async function getTransDetalles(client: SupabaseClient, idTransaccion: number): Promise<TransDetalle[]> {
	const { data, error } = await client
		.from(DETALLE_TABLE)
		.select('*')
		.eq(PARENT_FK_COLUMN, idTransaccion)
		.order('created_at', { ascending: false });
	if (error) throw error;
	return (data ?? []) as TransDetalle[];
}


export async function createTransDetalle(
	client: SupabaseClient,
	idTransaccion: number,
	payload: Record<string, unknown>,
	usuarioRegistro: string | null
): Promise<ServiceResult<TransDetalle>> {
	const errors = validatePayload(DETALLE_FIELDS, payload);
	if (Object.keys(errors).length > 0) {
		return { success: false, message: 'Revisa los campos marcados', errors };
	}

	const insertData = {
		...buildWritablePayload(DETALLE_FIELDS, payload),
		[PARENT_FK_COLUMN]: idTransaccion,
		usuario_registro: usuarioRegistro
	};

	const { data, error } = await client.from(DETALLE_TABLE).insert(insertData).select('*').single();
	if (error) return { success: false, message: `No se pudo registrar el detalle: ${translateSupabaseError(error, DETALLE_FIELDS)}` };

	return { success: true, message: 'Detalle registrado correctamente', data: data as TransDetalle };
}

export async function updateTransDetalle(
	client: SupabaseClient,
	idTransDetalle: number,
	payload: Record<string, unknown>
): Promise<ServiceResult<TransDetalle>> {
	const errors = validatePayload(DETALLE_FIELDS, payload);
	if (Object.keys(errors).length > 0) {
		return { success: false, message: 'Revisa los campos marcados', errors };
	}

	const updateData = buildWritablePayload(DETALLE_FIELDS, payload);

	const { data, error } = await client.from(DETALLE_TABLE).update(updateData).eq(DETALLE_PK, idTransDetalle).select('*').single();
	if (error) return { success: false, message: `No se pudo actualizar el detalle: ${translateSupabaseError(error, DETALLE_FIELDS)}` };

	return { success: true, message: 'Detalle actualizado correctamente', data: data as TransDetalle };
}

export async function deleteTransDetalle(client: SupabaseClient, idTransDetalle: number): Promise<ServiceResult> {
	const { error } = await client.from(DETALLE_TABLE).delete().eq(DETALLE_PK, idTransDetalle);
	if (error) return { success: false, message: `No se pudo eliminar el detalle: ${translateSupabaseError(error, DETALLE_FIELDS)}` };
	return { success: true, message: 'Detalle eliminado correctamente' };
}

export async function getCentroCostoOptions(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, ${CENTRO_COSTO_PROYECTO_EMBED}, ${CENTRO_COSTO_CLIENTE_EMBED}, ${CENTRO_COSTO_PROVEEDOR_EMBED}, ${CENTRO_COSTO_EMPLEADO_EMBED}`)
		.order('nombre');
	if (error) throw error;
	return (data ?? []).map((c: any) => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) }));
}

/** Centros de costo vinculados a un proveedor cuyo tipo es 'proveedor' (excluye 'subcontratista', ver
 * getCentroCostoOptionsSubcontratistas) — para "Centro de Costo Destino" en Nueva/Editar Transacción
 * cuando Tipo=Egreso+Externa y "Clase"=Proveedores (ver TransaccionModal.svelte). */
export async function getCentroCostoOptionsProveedores(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, ${CENTRO_COSTO_PROVEEDOR_EMBED}`)
		.not('id_proveedor', 'is', null)
		.eq('tipo', 'proveedor')
		.order('nombre');
	if (error) throw error;
	return (data ?? []).map((c: any) => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) }));
}

/** Centros de costo vinculados a un proveedor cuyo tipo es 'subcontratista' — a pedido explícito del
 * usuario, se asigna solo (ver sincronizarTipoCentroCostoProveedor en centroCostos.service.ts) cuando
 * el proveedor tiene "Producto y Servicio" = 'SUBCONTRATISTA - OBRA'. Para "Centro de Costo Destino" en
 * Nueva/Editar Transacción cuando Tipo=Egreso+Externa y "Clase"=Subcontratista (ver
 * TransaccionModal.svelte). */
export async function getCentroCostoOptionsSubcontratistas(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, ${CENTRO_COSTO_PROVEEDOR_EMBED}`)
		.eq('tipo', 'subcontratista')
		.order('nombre');
	if (error) throw error;
	return (data ?? []).map((c: any) => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) }));
}

/** Centros de costo de empleados: usuarios del ERP (`id_empleado`) y, desde el 27/11/2026 (pedido de la clienta), los
 * trabajadores de Personal y Asistencia (`id_personal`, ver migración centro_costo_personal) — para "Centro de Costo
 * Destino" en Nueva/Editar Transacción cuando Tipo=Egreso+Externa y "Clase"=Empleados (ver TransaccionModal.svelte). */
export async function getCentroCostoOptionsEmpleados(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, ${CENTRO_COSTO_EMPLEADO_EMBED}`)
		.or('id_empleado.not.is.null,id_personal.not.is.null')
		.order('nombre');
	if (error) throw error;
	return (data ?? []).map((c: any) => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) }));
}

/** "Socio o Banca" (Centro de Costo Origen) y "CORPORATIVO" (Centro de Costo Destino) — a pedido
 * explícito del usuario: en Ingreso+Externa, el Cliente puede ser "Socio o Banca" (aporte de socio o
 * préstamo bancario, sin cliente real de por medio) en vez de un cliente de la lista, y en ese caso el
 * Proyecto pasa a ser fijo "CORPORATIVO" (ver optionsFor en TransaccionModal.svelte). Ambos son Centros
 * de Costo reales y ya existentes (ver centro_costo_socio_banca_migration.sql), no valores inventados.
 * Una sola consulta porque ambos son filas puntuales que rara vez cambian. */
export async function getCentroCostoSocioBancaYCorporativo(client: SupabaseClient): Promise<{ socioBanca: FieldOption | null; corporativo: FieldOption | null }> {
	const { data, error } = await client
		.from('centro_costo')
		.select('id_centro_costo, codigo, nombre, tipo')
		.eq('estado', 'activo')
		.or('nombre.eq.Socio o Banca,tipo.eq.bolsa general');
	if (error) throw error;
	const filas = data ?? [];
	const socio = filas.find((c: any) => c.nombre === 'Socio o Banca');
	const corporativo = filas.find((c: any) => c.tipo === 'bolsa general');
	return {
		socioBanca: socio ? { value: String(socio.id_centro_costo), label: socio.nombre } : null,
		corporativo: corporativo ? { value: String(corporativo.id_centro_costo), label: corporativo.nombre } : null
	};
}

/** Solo centros de costo vinculados DIRECTAMENTE a un cliente (`id_cliente` no nulo) — para "Centro
 * de Costo Origen" en Nueva/Editar Transacción cuando Tipo=Ingreso+Externa: a pedido explícito del
 * usuario, ese campo pasa a ofrecer la lista de clientes (antes ofrecía "solo proyectos", ver
 * optionsFor en TransaccionModal.svelte). */
export async function getCentroCostoOptionsClientes(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, ${CENTRO_COSTO_CLIENTE_EMBED}`)
		.not('id_cliente', 'is', null)
		.order('nombre');
	if (error) throw error;
	return (data ?? []).map((c: any) => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) }));
}

/** Clientes (`id_cliente` no nulo) + centros de costo de tipo 'otro', 'bolsa general' (Corporativo) o
 * 'prestamo' — para "Centro de Costo Origen" ("Persona/Empresa", ver TransaccionModal.svelte) en
 * Ingreso+Externa, a pedido explícito del usuario. Versiones anteriores de este mismo campo
 * mostraron: solo clientes; todos los centros de costo sin filtrar; solo tipo 'proyecto'/'otro'; el
 * mismo grupo "Centros de Costos" del módulo (obra/consultoría/bolsa general/otro + proyectos de venta
 * cerrada, ver getCentroCostoOptionsSoloCentros); clientes+otro+bolsa general (sin 'prestamo', que
 * todavía no existía como tipo) — esta es la definición vigente. */
export async function getCentroCostoOptionsClientesYCorporativoUOtro(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, ${CENTRO_COSTO_CLIENTE_EMBED}`)
		.or('id_cliente.not.is.null,tipo.eq.otro,tipo.eq.bolsa general,tipo.eq.prestamo')
		.order('nombre');
	if (error) throw error;
	return (data ?? []).map((c: any) => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) }));
}

/** id_centro_costo (como texto) -> id_cliente "efectivo" de ese centro: su propio `id_cliente` si es
 * un centro de cliente, o el `id_cliente` del proyecto vinculado si es un centro de proyecto — null si
 * no corresponde a ningún cliente (Bolsa General, Consultoría manual, proveedor, empleado). Para
 * TransaccionModal.svelte: una vez elegido el cliente en "Centro de Costo Origen" (Ingreso+Externa),
 * filtra "Centro de Costo Destino" a solo los proyectos DE ESE CLIENTE (cascada), a pedido explícito
 * del usuario. */
export async function getCentroCostoClienteIdMap(client: SupabaseClient): Promise<Record<string, string | null>> {
	const { data, error } = await client.from('centro_costo').select('id_centro_costo, id_cliente, proyecto:id_proyecto(id_cliente)');
	if (error) throw error;
	const mapa: Record<string, string | null> = {};
	for (const row of (data ?? []) as any[]) {
		const proyecto = Array.isArray(row.proyecto) ? row.proyecto[0] : row.proyecto;
		const idCliente = row.id_cliente ?? proyecto?.id_cliente ?? null;
		mapa[String(row.id_centro_costo)] = idCliente !== null && idCliente !== undefined ? String(idCliente) : null;
	}
	return mapa;
}

/** Mapa id_centro_costo (como string) -> "Producto y Servicio" del proveedor vinculado a ese centro
 * de costo (columna real `proveedor.vendedor`, ver ProveedorModal.svelte y getProveedorOptions en
 * cuentasPagar.service.ts) — solo incluye los centros de costo que SÍ están vinculados a un
 * proveedor. Usado en /finanzas/tranzacciones para mostrar, en cada fila, el producto del proveedor
 * elegido como origen/destino de esa transacción (a pedido del usuario, no el nombre de la Partida). */
export async function getCentroCostoProductoLookup(client: SupabaseClient): Promise<Record<string, string>> {
	const { data, error } = await client.from('centro_costo').select('id_centro_costo, proveedor(vendedor)').not('id_proveedor', 'is', null);
	if (error) throw error;
	const lookup: Record<string, string> = {};
	for (const row of (data ?? []) as any[]) {
		const producto = Array.isArray(row.proveedor) ? row.proveedor[0]?.vendedor : row.proveedor?.vendedor;
		if (producto) lookup[String(row.id_centro_costo)] = producto;
	}
	return lookup;
}

/** Para "Destino de Transacción" en Externa + Egreso (a pedido del usuario) — misma definición
 * EXACTA de "Centro de Costos" (a diferencia de "Cuentas Internas") que ya usa el submódulo
 * homónimo (ver getCentroCostos en centroCostos.service.ts, vinculado=false): los tipos creados a
 * mano (obra/consultoría/bolsa general/otro/prestamo, ver formOptions en centroCostos.config.ts) MÁS
 * TODOS los vinculados a un proyecto (tipo='proyecto'), sin importar su estado de venta — a pedido
 * explícito del usuario ya no se exige venta_cerrada. Excluye "Cuentas Internas" (cliente/
 * proveedor/empleado), y — a pedido explícito del usuario — cualquier centro dado de baja
 * (estado != 'activo', ver darDeBajaCentroCostoDeEntidad en centroCostos.service.ts). */
export async function getCentroCostoOptionsSoloCentros(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, ${CENTRO_COSTO_PROYECTO_EMBED}`)
		.eq('estado', 'activo')
		.or('tipo.eq.proyecto,tipo.eq.obra,tipo.eq.consultoria,tipo.eq.bolsa general,tipo.eq.otro,tipo.eq.prestamo')
		.order('nombre');
	if (error) throw error;
	return (data ?? []).map((c: any) => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) }));
}

/** Para "Centro de Costo" en Nueva/Editar Cuenta por Cobrar — a pedido del usuario, solo ofrece los
 * centros de costo vinculados a un proyecto que YA es una venta cerrada (estado_proyecto=
 * 'venta_cerrada'); excluye bolsa general/consultoría y proyectos aún en negociación. Etiqueta
 * "código - nombre del proyecto" (mismo formato que getCentroCostoOptions). */
export async function getCentroCostoOptionsVentasCerradas(client: SupabaseClient): Promise<FieldOption[]> {
	// Cada venta cerrada (Obra o Consultoría) tiene su propio centro de costo por id_proyecto (ver
	// getOrCrearCentroCostoParaEntidad/getOrCrearCentroCostoCompartido en centroCostos.service.ts). La
	// fila histórica compartida de Consultoría (tipo='consultoria', id_proyecto IS NULL, de antes de
	// que cada venta tuviera la suya propia) se incluye aparte por compatibilidad con datos ya
	// existentes que pudieran seguir apuntando a ella.
	const { data: cerrados, error: errorCerrados } = await client.from('proyecto').select('id_proyecto, tipo_venta').eq('estado_proyecto', 'venta_cerrada');
	if (errorCerrados) throw errorCerrados;
	const idsCerrados = (cerrados ?? []).map((p: any) => p.id_proyecto);
	const hayConsultoriaCerrada = (cerrados ?? []).some((p: any) => p.tipo_venta === 'consultoria');

	const filtros: string[] = [];
	if (idsCerrados.length > 0) filtros.push(`id_proyecto.in.(${idsCerrados.join(',')})`);
	if (hayConsultoriaCerrada) filtros.push('and(tipo.eq.consultoria,id_proyecto.is.null)');
	if (filtros.length === 0) return [];

	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, ${CENTRO_COSTO_PROYECTO_EMBED}`)
		.or(filtros.join(','))
		.eq('estado', 'activo')
		.order('nombre');
	if (error) throw error;
	return (data ?? []).map((c: any) => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) }));
}

/** id_centro_costo (como texto) -> precio_venta de la venta cerrada vinculada — para
 * CuentaCobrarModal.svelte: autocompletar "Monto" al elegir el Centro de Costo (ver
 * getCentroCostoOptionsVentasCerradas, misma fuente de centros de costo). Cada venta cerrada (Obra o
 * Consultoría) tiene su propio centro de costo por id_proyecto. Para la fila histórica compartida de
 * Consultoría (id_proyecto IS NULL, de antes de que cada venta tuviera la suya propia), el monto
 * sugerido sigue siendo la SUMA de precio_venta de todas las consultorías cerradas — se mantiene por
 * compatibilidad con datos ya existentes. */
export async function getCentroCostoMontoVentaCerrada(client: SupabaseClient): Promise<Record<string, number>> {
	const { data: cerrados, error: errorCerrados } = await client.from('proyecto').select('id_proyecto, precio_venta, tipo_venta').eq('estado_proyecto', 'venta_cerrada');
	if (errorCerrados) throw errorCerrados;
	const consultoriaCerrados = (cerrados ?? []).filter((p: any) => p.tipo_venta === 'consultoria');

	const mapa: Record<string, number> = {};

	const idsCerrados = (cerrados ?? []).map((p: any) => p.id_proyecto);
	if (idsCerrados.length > 0) {
		const { data, error } = await client
			.from('centro_costo')
			.select('id_centro_costo, proyecto:id_proyecto(precio_venta)')
			.in('id_proyecto', idsCerrados);
		if (error) throw error;
		for (const row of (data ?? []) as any[]) {
			mapa[String(row.id_centro_costo)] = Number(row.proyecto?.precio_venta) || 0;
		}
	}

	if (consultoriaCerrados.length > 0) {
		const { data: compartido, error: errorCompartido } = await client
			.from('centro_costo')
			.select('id_centro_costo')
			.eq('tipo', 'consultoria')
			.is('id_proyecto', null)
			.maybeSingle();
		if (errorCompartido) throw errorCompartido;
		if (compartido) {
			const totalConsultoria = consultoriaCerrados.reduce((sum: number, p: any) => sum + (Number(p.precio_venta) || 0), 0);
			mapa[String(compartido.id_centro_costo)] = totalConsultoria;
		}
	}

	return mapa;
}

/** id_centro_costo (como texto) -> id_proyecto de la venta cerrada vinculada — para
 * CuentaCobrarModal.svelte: autocompletar "Proyecto" con el código de ese proyecto al elegir el
 * Centro de Costo (mismo criterio/fuente que getCentroCostoMontoVentaCerrada), a pedido explícito del
 * usuario ("el campo proyecto debe ser llenado con el código del proyecto que tiene ese centro de
 * costo"). La fila histórica compartida de Consultoría (id_proyecto IS NULL) no se incluye: no
 * corresponde a un único proyecto. */
export async function getCentroCostoProyectoMap(client: SupabaseClient): Promise<Record<string, string>> {
	const { data: cerrados, error: errorCerrados } = await client.from('proyecto').select('id_proyecto').eq('estado_proyecto', 'venta_cerrada');
	if (errorCerrados) throw errorCerrados;
	const idsCerrados = (cerrados ?? []).map((p: any) => p.id_proyecto);
	if (idsCerrados.length === 0) return {};

	const { data, error } = await client.from('centro_costo').select('id_centro_costo, id_proyecto').in('id_proyecto', idsCerrados);
	if (error) throw error;

	const mapa: Record<string, string> = {};
	for (const row of (data ?? []) as any[]) {
		mapa[String(row.id_centro_costo)] = String(row.id_proyecto);
	}
	return mapa;
}

/** id_centro_costo (como texto) -> id_cliente del proyecto de esa venta cerrada — para
 * CuentaCobrarModal.svelte: si se elige primero el Centro de Costo, autocompletar "Cliente" con el
 * de ese proyecto; si se elige primero el Cliente, filtrar la lista de Centro de Costo a solo los
 * suyos (a pedido explícito del usuario). Mismo universo de centros que
 * getCentroCostoOptionsVentasCerradas (venta cerrada + estado='activo'); la fila histórica
 * compartida de Consultoría (id_proyecto IS NULL) no se incluye: no corresponde a un único cliente. */
export async function getCentroCostoClienteMap(client: SupabaseClient): Promise<Record<string, string>> {
	const { data: cerrados, error: errorCerrados } = await client.from('proyecto').select('id_proyecto, id_cliente').eq('estado_proyecto', 'venta_cerrada');
	if (errorCerrados) throw errorCerrados;
	const idsCerrados = (cerrados ?? []).map((p: any) => p.id_proyecto);
	if (idsCerrados.length === 0) return {};
	const clientePorProyecto: Record<string, string> = {};
	for (const p of (cerrados ?? []) as any[]) {
		if (p.id_cliente != null) clientePorProyecto[String(p.id_proyecto)] = String(p.id_cliente);
	}

	const { data, error } = await client
		.from('centro_costo')
		.select('id_centro_costo, id_proyecto')
		.in('id_proyecto', idsCerrados)
		.eq('estado', 'activo');
	if (error) throw error;

	const mapa: Record<string, string> = {};
	for (const row of (data ?? []) as any[]) {
		const idCliente = clientePorProyecto[String(row.id_proyecto)];
		if (idCliente) mapa[String(row.id_centro_costo)] = idCliente;
	}
	return mapa;
}

/** id_centro_costo (como texto) -> tipo — para CuentaPagarModal.svelte: cuando el centro de costo
 * elegido es 'bolsa general', el campo "ID Partida" se bloquea (un gasto de bolsa general no se
 * carga a una partida puntual de obra). */
export async function getCentroCostoTipoMap(client: SupabaseClient): Promise<Record<string, string>> {
	const { data, error } = await client.from('centro_costo').select('id_centro_costo, tipo');
	if (error) throw error;
	const mapa: Record<string, string> = {};
	for (const row of (data ?? []) as any[]) mapa[String(row.id_centro_costo)] = row.tipo;
	return mapa;
}

/** Resuelve la "Clase" del Centro de Costo Destino de UNA transacción puntual (Proveedor/
 * Subcontratista/Empleado/Cliente) — mismo criterio de detección que TransaccionModal.svelte usaba
 * internamente (ver claseDestino: 'proveedores' -> tipo='proveedor', 'subcontratista' -> tipo=
 * 'subcontratista', 'empleados' -> id_empleado no nulo, 'cliente' -> id_cliente no nulo), pero con UNA
 * sola consulta puntual en vez de cargar las 4 listas completas de centroCostoOptions* — para el botón
 * "Msje" (ver mensajeR2.ts) en la lista de finanzas/tranzacciones, que necesita esta etiqueta por fila
 * sin abrir el modal. Cae a 'Centro de costo destino' si no matchea ninguna clase conocida. */
export async function getClaseCentroCosto(client: SupabaseClient, idCentroCosto: number | null): Promise<string> {
	if (!idCentroCosto) return 'Centro de costo destino';
	const { data, error } = await client.from('centro_costo').select('tipo, id_empleado, id_personal, id_cliente').eq('id_centro_costo', idCentroCosto).maybeSingle();
	if (error || !data) return 'Centro de costo destino';
	if (data.tipo === 'proveedor') return 'Proveedor';
	if (data.tipo === 'subcontratista') return 'Subcontratista';
	if (data.id_empleado !== null || data.id_personal !== null) return 'Empleado';
	if (data.id_cliente !== null) return 'Cliente';
	return 'Centro de costo destino';
}

/** id_centro_costo (como texto) -> `tipo_venta` del proyecto vinculado ('obra'|'consultoria'), o null
 * si el centro no está vinculado a un proyecto (Bolsa General, Consultoría manual, proveedor/cliente/
 * empleado). Para TransaccionModal.svelte: a pedido del usuario, cuando el proyecto es de Obra (su
 * código generado lleva de prefijo "OBRA" o "SUP" — ver codigoProyecto.ts, ambos casos son
 * tipo_venta='obra', ya que tipo_obra solo distingue ejecución de supervisión DENTRO de Obra) el campo
 * "Categoría" ofrece un catálogo propio, distinto del genérico. */
export async function getCentroCostoTipoVentaMap(client: SupabaseClient): Promise<Record<string, string | null>> {
	const { data, error } = await client.from('centro_costo').select('id_centro_costo, proyecto:id_proyecto(tipo_venta)');
	if (error) throw error;
	const mapa: Record<string, string | null> = {};
	for (const row of (data ?? []) as any[]) {
		const proyecto = Array.isArray(row.proyecto) ? row.proyecto[0] : row.proyecto;
		mapa[String(row.id_centro_costo)] = proyecto?.tipo_venta ?? null;
	}
	return mapa;
}

/** Como getCentroCostoOptions, pero solo centros de costo vinculados a un PROYECTO (excluye los
 * vinculados a proveedor/cliente/empleado, ver centro_costo_vinculacion_migration.sql) — a pedido
 * del usuario, "Origen de Transacción"/"Destino de Transacción" en TransaccionModal.svelte solo
 * deben ofrecer proyectos, no proveedores ni empleados. */
export async function getCentroCostoOptionsProyectos(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, ${CENTRO_COSTO_PROYECTO_EMBED}`)
		.not('id_proyecto', 'is', null)
		.order('nombre');
	if (error) throw error;
	return (data ?? []).map((c: any) => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) }));
}

/** Para "Destino de Transacción" en "Transacción Externa" (TransaccionModal.svelte): TODOS los
 * centros de costo, agrupados en este orden — proveedores, clientes, empleados, proyectos — a
 * pedido del usuario. */
export async function getCentroCostoOptionsExternos(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, id_proveedor, id_cliente, id_empleado, id_personal, id_proyecto, ${CENTRO_COSTO_PROYECTO_EMBED}, ${CENTRO_COSTO_CLIENTE_EMBED}, ${CENTRO_COSTO_PROVEEDOR_EMBED}, ${CENTRO_COSTO_EMPLEADO_EMBED}`)
		.order('nombre');
	if (error) throw error;

	const rows = (data ?? []) as any[];
	const toOption = (c: any): FieldOption => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) });
	const proveedores = rows.filter((r) => r.id_proveedor !== null).map(toOption);
	const clientes = rows.filter((r) => r.id_cliente !== null).map(toOption);
	const empleados = rows.filter((r) => r.id_empleado !== null || r.id_personal !== null).map(toOption);
	const proyectos = rows.filter((r) => r.id_proyecto !== null).map(toOption);
	// Centros de costo creados a mano, sin vincular a ninguna entidad — van al final, para no
	// dejarlos fuera de "todos los centros de costo".
	const sinVincular = rows.filter((r) => r.id_proveedor === null && r.id_cliente === null && r.id_empleado === null && r.id_personal === null && r.id_proyecto === null).map(toOption);
	return [...proveedores, ...clientes, ...empleados, ...proyectos, ...sinVincular];
}

/** Variante de getCentroCostoOptionsExternos SOLO para "Origen de Transacción" en Externa — a
 * diferencia de Destino, Origen también incluye centros de costo de proyecto (el origen de una
 * transacción externa puede ser un cliente que paga, o un proyecto propio), y clientes/proyectos
 * van primero: clientes, proyectos, proveedores, empleados. */
export async function getCentroCostoOptionsExternosOrigen(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select(`id_centro_costo, codigo, nombre, id_proveedor, id_cliente, id_empleado, id_personal, id_proyecto, ${CENTRO_COSTO_PROYECTO_EMBED}, ${CENTRO_COSTO_CLIENTE_EMBED}, ${CENTRO_COSTO_PROVEEDOR_EMBED}, ${CENTRO_COSTO_EMPLEADO_EMBED}`)
		.or('id_proveedor.not.is.null,id_cliente.not.is.null,id_empleado.not.is.null,id_personal.not.is.null,id_proyecto.not.is.null')
		.order('nombre');
	if (error) throw error;

	const rows = (data ?? []) as any[];
	const toOption = (c: any): FieldOption => ({ value: String(c.id_centro_costo), label: centroCostoOptionLabel(c) });
	const clientes = rows.filter((r) => r.id_cliente !== null).map(toOption);
	const proyectos = rows.filter((r) => r.id_proyecto !== null).map(toOption);
	const proveedores = rows.filter((r) => r.id_proveedor !== null).map(toOption);
	const empleados = rows.filter((r) => r.id_empleado !== null || r.id_personal !== null).map(toOption);
	return [...clientes, ...proyectos, ...proveedores, ...empleados];
}

export async function getPartidaOptions(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client.from('partida').select('id_partida, codigo, descripcion').order('codigo');
	if (error) throw error;
	return (data ?? []).map((p: any) => ({ value: String(p.id_partida), label: `${p.codigo} - ${p.descripcion}` }));
}

/** "Detalle de la categoría" — a pedido explícito del usuario, botón "+ Más detalle de la categoría"
 * en Nueva/Editar Transacción (visible en cuanto se elige una Categoría): una tabla de subcategorías
 * (Subcategoría/Descripción/Cantidad/Unidad/Precio Unitario/Total), tabla NUEVA y separada de
 * trans_detalle/Partidas. Ver transaccion_detalle_categoria_migration.sql. */
export interface DetalleCategoria {
	id_detalle_categoria?: number;
	id_transaccion?: number;
	subcategoria: string;
	descripcion: string | null;
	cantidad: number;
	unidad: string | null;
	precio_unitario: number;
	total: number;
}

export async function getDetalleCategoria(client: SupabaseClient, idTransaccion: number): Promise<DetalleCategoria[]> {
	const { data, error } = await client
		.from('transaccion_detalle_categoria')
		.select('*')
		.eq('id_transaccion', idTransaccion)
		.order('id_detalle_categoria');
	if (error) throw error;
	return (data ?? []) as DetalleCategoria[];
}

/** Sustituye TODO el detalle de una transacción por las filas actuales (borra + reinserta) — mismo
 * criterio que sincronizarCuotasProgramadas en cuentasPagar.service.ts: más simple que diffear altas/
 * ediciones/bajas fila por fila, y el detalle siempre se edita completo desde la tabla del modal, no
 * fila por fila contra el servidor. */
export async function sincronizarDetalleCategoria(client: SupabaseClient, idTransaccion: number, filas: DetalleCategoria[]): Promise<void> {
	const { error: deleteError } = await client.from('transaccion_detalle_categoria').delete().eq('id_transaccion', idTransaccion);
	if (deleteError) {
		console.error('[transacciones.service] No se pudo limpiar el detalle de categoría anterior:', deleteError);
		return;
	}
	if (filas.length === 0) return;

	const rows = filas.map((f) => ({
		id_transaccion: idTransaccion,
		subcategoria: f.subcategoria,
		descripcion: f.descripcion || null,
		cantidad: f.cantidad,
		unidad: f.unidad || null,
		precio_unitario: f.precio_unitario,
		total: f.total
	}));
	const { error: insertError } = await client.from('transaccion_detalle_categoria').insert(rows);
	if (insertError) {
		console.error('[transacciones.service] No se pudo guardar el detalle de categoría:', insertError);
	}
}

/** Siguiente correlativo para el PDF "RECIBO - TRANSFERENCIA INTERNA" (ver
 * comprobanteTransferenciaInterna.ts) — MAX(num_comprobante_interno ya guardado) + 1, sobre la columna
 * que ya existe en `transaccion` (confirmada funcionando toda la sesión), sin depender de ninguna tabla
 * ni función nueva.
 *
 * OJO — limitación conocida y ACEPTADA: el botón "Autogenerar Boucher..." genera y descarga el PDF EN EL
 * MOMENTO que se presiona, esté o no guardada todavía la transacción. Si el usuario genera un recibo y
 * después cierra el modal SIN guardar, ese número nunca queda en la BD, y la próxima vez este cálculo
 * puede volver a devolver el mismo número (dos PDF distintos con el mismo N° impreso). La alternativa
 * correcta (un contador atómico en su propia tabla/secuencia) se intentó dos veces en esta sesión y
 * ninguna migración nueva llegó a aplicarse en la base de datos real por una razón que no se pudo
 * diagnosticar a distancia — se revierte a este criterio simple, que solo usa columnas ya existentes,
 * para no seguir bloqueando la función completa. Si se resuelve esa causa raíz más adelante, vale la
 * pena retomar el contador atómico. */
export async function getSiguienteNumeroComprobanteInterno(client: SupabaseClient): Promise<number> {
	const { data, error } = await client
		.from('transaccion')
		.select('num_comprobante_interno')
		.not('num_comprobante_interno', 'is', null)
		.order('num_comprobante_interno', { ascending: false })
		.limit(1)
		.maybeSingle();
	if (error) throw error;
	return (data?.num_comprobante_interno ?? 0) + 1;
}

/** Siguiente correlativo para el PDF "RECIBO DE PAGO" (ver reciboPagoEfectivo.ts) — mismo criterio y
 * misma limitación aceptada que getSiguienteNumeroComprobanteInterno (ver comentario ahí). */
export async function getSiguienteNumeroReciboPago(client: SupabaseClient): Promise<number> {
	const { data, error } = await client
		.from('transaccion')
		.select('num_recibo_pago')
		.not('num_recibo_pago', 'is', null)
		.order('num_recibo_pago', { ascending: false })
		.limit(1)
		.maybeSingle();
	if (error) throw error;
	return (data?.num_recibo_pago ?? 0) + 1;
}

/** Siguiente correlativo para el PDF "RECIBO DE PAGO" NO Efectivo (ver reciboPagoEfectivo.ts) — a
 * pedido explícito del usuario, es un recibo DIFERENTE del de Efectivo (otro color de fondo) con su
 * propia numeración serial independiente sobre num_recibo_pago_no_efectivo (ver
 * transaccion_num_recibo_pago_no_efectivo_migration.sql), no comparte el correlativo con
 * getSiguienteNumeroReciboPago. Misma limitación aceptada — ver comentario en
 * getSiguienteNumeroComprobanteInterno. */
export async function getSiguienteNumeroReciboPagoNoEfectivo(client: SupabaseClient): Promise<number> {
	const { data, error } = await client
		.from('transaccion')
		.select('num_recibo_pago_no_efectivo')
		.not('num_recibo_pago_no_efectivo', 'is', null)
		.order('num_recibo_pago_no_efectivo', { ascending: false })
		.limit(1)
		.maybeSingle();
	if (error) throw error;
	return (data?.num_recibo_pago_no_efectivo ?? 0) + 1;
}

/** Siguiente correlativo para el PDF "RECIBO DE PAGO A PROVEEDOR" (ver reciboPagoProveedor.ts) — a
 * pedido explícito del usuario, para Externa+Egreso+Efectivo (la empresa entrega el dinero, no lo
 * recibe), con su propia numeración serial independiente sobre num_recibo_pago_proveedor (ver
 * transaccion_num_recibo_pago_proveedor_migration.sql). Misma limitación aceptada — ver comentario en
 * getSiguienteNumeroComprobanteInterno. */
export async function getSiguienteNumeroReciboPagoProveedor(client: SupabaseClient): Promise<number> {
	const { data, error } = await client
		.from('transaccion')
		.select('num_recibo_pago_proveedor')
		.not('num_recibo_pago_proveedor', 'is', null)
		.order('num_recibo_pago_proveedor', { ascending: false })
		.limit(1)
		.maybeSingle();
	if (error) throw error;
	return (data?.num_recibo_pago_proveedor ?? 0) + 1;
}

export interface ComprobantePago {
	id_comprobante_pago?: number;
	id_transaccion?: number;
	tipo_documento: string | null;
	num_documento: string | null;
	monto: number | null;
	url: string;
	nombre_archivo: string | null;
}

export async function getComprobantesPago(client: SupabaseClient, idTransaccion: number): Promise<ComprobantePago[]> {
	const { data, error } = await client
		.from('transaccion_comprobante_pago')
		.select('*')
		.eq('id_transaccion', idTransaccion)
		.order('id_comprobante_pago');
	if (error) throw error;
	return (data ?? []) as ComprobantePago[];
}

/** Sustituye TODOS los comprobantes de pago de una transacción por los actuales (borra + reinserta) —
 * mismo criterio que sincronizarDetalleCategoria: se editan siempre completos desde la tabla del modal
 * (agregar/quitar archivos), no fila por fila contra el servidor. Los archivos en Google Drive de los
 * comprobantes quitados se borran aparte, ANTES de llamar a esto (ver handleSubmit en
 * TransaccionModal.svelte) — acá solo se sincroniza la tabla de metadatos. */
export async function sincronizarComprobantesPago(client: SupabaseClient, idTransaccion: number, filas: ComprobantePago[]): Promise<void> {
	const { error: deleteError } = await client.from('transaccion_comprobante_pago').delete().eq('id_transaccion', idTransaccion);
	if (deleteError) {
		console.error('[transacciones.service] No se pudo limpiar los comprobantes de pago anteriores:', deleteError);
		return;
	}
	if (filas.length === 0) return;

	const rows = filas.map((f) => ({
		id_transaccion: idTransaccion,
		tipo_documento: f.tipo_documento || null,
		num_documento: f.num_documento || null,
		monto: f.monto ?? null,
		url: f.url,
		nombre_archivo: f.nombre_archivo || null
	}));
	const { error: insertError } = await client.from('transaccion_comprobante_pago').insert(rows);
	if (insertError) {
		console.error('[transacciones.service] No se pudo guardar los comprobantes de pago:', insertError);
	}
}

/** Lo que el modal acaba de mandar a guardar, para comprobar que quedó en la base (ver verificarGuardadoTransaccion). */
export interface EsperadoTransaccion {
	/** Filas del "Detalle de la categoría" enviadas. */
	detalle: number;
	/** Comprobantes de pago enviados; null = no se llegó a sincronizarlos (falló la subida a Drive). */
	comprobantes: number | null;
	/** id_transaccion_origen esperado (detracción); undefined = no aplica. */
	idOrigen?: number | null;
}

/** Refuerzo post-guardado (a pedido del usuario, 12/11/2026): vuelve a leer la transacción y devuelve qué partes
 * NO quedaron guardadas (el detalle y los comprobantes se graban en pasos aparte que, si se corta la conexión,
 * fallan en silencio). No cambia nada. null = no se pudo leer (sin conexión): no se sabe si quedó completo. */
export type ParteTransaccion = 'detalle' | 'comprobantes' | 'origen';
export const PARTES_TRANSACCION: Record<ParteTransaccion, string> = {
	detalle: 'el detalle de la categoría',
	comprobantes: 'los comprobantes de la sección «Comprobantes»',
	origen: 'la relación de la detracción con su transacción'
};

export async function verificarGuardadoTransaccion(client: SupabaseClient, idTransaccion: number, esperado: EsperadoTransaccion): Promise<ParteTransaccion[] | null> {
	const [detalle, comprobantes, trans] = await Promise.all([
		client.from('transaccion_detalle_categoria').select('id_transaccion', { count: 'exact', head: true }).eq('id_transaccion', idTransaccion),
		client.from('transaccion_comprobante_pago').select('id_transaccion', { count: 'exact', head: true }).eq('id_transaccion', idTransaccion),
		esperado.idOrigen !== undefined
			? client.from(TABLE_NAME).select('id_transaccion_origen').eq(PK_COLUMN, idTransaccion).maybeSingle()
			: Promise.resolve({ data: null, error: null })
	]);
	if (detalle.error || comprobantes.error || trans.error) return null;
	const faltantes: ParteTransaccion[] = [];
	if ((detalle.count ?? 0) !== esperado.detalle) faltantes.push('detalle');
	if (esperado.comprobantes === null || (comprobantes.count ?? 0) !== esperado.comprobantes) faltantes.push('comprobantes');
	if (esperado.idOrigen !== undefined && ((trans.data as { id_transaccion_origen?: number | null } | null)?.id_transaccion_origen ?? null) !== esperado.idOrigen)
		faltantes.push('origen');
	return faltantes;
}

/** Opciones para el campo "Responsable" (texto libre, no FK) de Cuentas por Pagar/Cobrar — el
 * valor guardado es el NOMBRE del empleado elegido (value === label), no su id, para no cambiar
 * el formato de la columna existente (VARCHAR de texto libre). */
export async function getEmpleadoOptions(client: SupabaseClient): Promise<FieldOption[]> {
	const { data, error } = await client.from('empleados').select('nombre').order('nombre');
	if (error) throw error;
	return (data ?? []).map((e: any) => ({ value: e.nombre, label: e.nombre }));
}

const MEDIO_PAGO_OPTIONS = FIELDS_CONFIG.find((f) => f.key === 'medio_pago')!.options!;

/** Busca el `value` (código) de una opción a partir de su `label` exacto. Usado para traducir el
 * medio_pago en texto libre de `pagos` (ej. "Efectivo") al código VARCHAR(2) que espera `transaccion`. */
function codigoPorLabel(label: string | null | undefined): string | null {
	if (!label) return null;
	return MEDIO_PAGO_OPTIONS.find((o) => o.label === label)?.value ?? null;
}

/** Inverso de codigoPorLabel: traduce el código VARCHAR(2) de transaccion.medio_pago a su label en
 * texto libre. Usado por registrarPagoDesdeTransaccion (cuentasPagar.service.ts) al insertar el pago
 * generado desde una transacción vinculada a mano a una Cuenta por Pagar existente. */
export function labelPorCodigoMedioPago(codigo: string | null | undefined): string | null {
	if (!codigo) return null;
	return MEDIO_PAGO_OPTIONS.find((o) => o.value === codigo)?.label ?? null;
}

/**
 * Calcula la posición (1-based) de una fila entre todas las de su cuenta, ordenadas por fecha — esa
 * posición es lo que se guarda como "Número de Cuota" en la transacción autogenerada. Se calcula al
 * vuelo (ninguna de las dos tablas guarda el número de cuota como columna aparte) contando TODAS las
 * filas de la cuenta (programado/pagado/cobrado/cancelado), en el mismo orden en que se generaron.
 * Ordena por fecha Y por PK como desempate: varias cuotas suelen compartir la misma fecha (todas las
 * que quedan topadas a fecha_vencimiento), y sin un desempate estable el orden de PostgREST entre
 * filas con la misma fecha no está garantizado — se probó y da resultados distintos entre llamadas.
 */
async function calcularNumeroCuota(
	client: SupabaseClient,
	tabla: 'pagos' | 'cobros',
	columnaFk: 'id_cuenta_pagar' | 'id_cuenta_cobrar',
	columnaPk: 'id_pago' | 'id_cobro',
	columnaFecha: 'fecha_pago' | 'fecha_cobro',
	idCuenta: number,
	idFila: number
): Promise<number | null> {
	const { data: crudo } = await client
		.from(tabla)
		.select('*')
		.eq(columnaFk, idCuenta)
		.order(columnaFecha, { ascending: true })
		.order(columnaPk, { ascending: true });
	if (!crudo) return null;
	// Detracción (ver detraccion.service.ts): las cuotas de detracción no son una cuota más; la de una detracción es
	// el número de su cuota de origen.
	const fila = (crudo as any[]).find((row) => row[columnaPk] === idFila);
	if (fila?.es_detraccion && fila.id_cobro_origen) idFila = fila.id_cobro_origen;
	const data = (crudo as any[]).filter((row) => !row.es_detraccion);
	const index = (data as any[]).findIndex((row) => row[columnaPk] === idFila);
	if (index === -1) return null;
	// Ticket #102: si el adelanto se cobró en varias armadas, todas cuentan como la cuota 1 ("Adelanto") y la
	// siguiente sigue siendo el "1er abono" / "Valorización 1" (ver contarArmadasAdelanto).
	const armadas = tabla === 'cobros' ? contarArmadasAdelanto((data as any[]).map((row) => row.referencia)) : 1;
	return index < armadas ? 1 : index - armadas + 2;
}

/**
 * Arma (sin insertar) el payload de la transacción 'egreso' correspondiente a un pago (centro de
 * costo origen = el de la cuenta, destino = el del proveedor específico — ver
 * getOrCrearCentroCostoParaEntidad —, códigos traducidos, "Número de Cuota" = posición del pago en
 * el calendario de la cuenta, etc.). Devuelve `null` si la cuenta todavía no tiene `id_centro_costo`
 * asignado, o si no se pudo asegurar el centro de costo del proveedor. Se usa tanto al registrar un
 * pago nuevo como al pasar una cuota programada a 'pagado' (ver createPago/updatePago en
 * cuentasPagar.service.ts) para prellenar el modal de "Nueva Transacción" que el usuario debe
 * completar y confirmar — ningún pago queda 'pagado' sin que esto se confirme (ver
 * confirmarPagoPagado).
 */
/** "Forma de Pago" de una Cuenta por Pagar/Cobrar ('1' Contado, '2' Crédito, '3' Por Porcentaje) en el
 * catálogo de la transacción, que solo tiene Contado ('1') y Crédito ('2'): pagar por porcentaje es pagar en
 * cuotas, o sea Crédito. Antes '3' pasaba tal cual y daba "Forma de Pago tiene un valor no permitido". */
function formaPagoParaTransaccion(codigo: number | string | null | undefined): string | null {
	if (codigo === null || codigo === undefined || codigo === '') return null;
	const c = String(codigo);
	return c === '1' ? '1' : c === '2' || c === '3' ? '2' : null;
}

export async function construirPayloadTransaccionPorPago(
	client: SupabaseClient,
	cuentaPagar: {
		id_cuenta_pagar: number;
		id_centro_costo: number | null;
		id_proveedor: number;
		proveedorNombre?: string | null;
		tipo_documento: number | null;
		num_documento: string | null;
		fotma_pago: number | null;
		/** Transacción de Ingreso que originó la cuenta (préstamo recibido), si la hay. */
		id_transaccion?: number | null;
	},
	pago: { id_pago?: number; monto: number; fecha_pago: string; medio_pago: string | null; referencia: string | null }
): Promise<Record<string, unknown> | null> {
	if (!cuentaPagar.id_centro_costo) return null;

	// A pedido del usuario: el pago de una cuota de un PRÉSTAMO RECIBIDO toma los datos de la transacción
	// que originó el préstamo, invertidos — el dinero vuelve de quien lo recibió (Destino original) a quien
	// lo prestó (Origen original, el prestamista); misma moneda; Categoría "Préstamo" (pago de cuota).
	// Antes el Destino era el centro del proveedor genérico "PRÉSTAMOS / FINANCIERA", que no figura entre
	// los centros de la Clase Préstamo: el campo quedaba en blanco y la Categoría vacía.
	if (cuentaPagar.id_transaccion) {
		const { data: original } = await client
			.from(TABLE_NAME)
			.select('id_transaccion, categoria, id_centro_costo_origen, id_centro_costo_destino, tipo_moneda, tipo_cambio, cuente_origen, cuente_destino')
			.eq(PK_COLUMN, cuentaPagar.id_transaccion)
			.maybeSingle();
		if (original && original.categoria === 'Préstamo' && original.id_centro_costo_origen) {
			const numeroCuota = pago.id_pago
				? await calcularNumeroCuota(client, 'pagos', 'id_cuenta_pagar', 'id_pago', 'fecha_pago', cuentaPagar.id_cuenta_pagar, pago.id_pago)
				: null;
			return {
				id_centro_costo_origen: cuentaPagar.id_centro_costo ?? original.id_centro_costo_destino,
				id_centro_costo_destino: original.id_centro_costo_origen,
				fecha: pago.fecha_pago,
				tipo_documento: cuentaPagar.tipo_documento !== null ? String(cuentaPagar.tipo_documento) : null,
				num_documento: cuentaPagar.num_documento,
forma_pago: formaPagoParaTransaccion(cuentaPagar.fotma_pago),
				tipo_transaccion: numeroCuota !== null ? String(numeroCuota).slice(0, 2) : null, // "Número de Cuota"
				tipo: 'egreso',
				categoria: 'Préstamo',
				tipo_moneda: original.tipo_moneda ?? 'soles',
				tipo_cambio: original.tipo_cambio ?? null,
				// La cuenta donde entró el préstamo es de donde sale la cuota, y vuelve a la del prestamista.
				cuente_origen: original.cuente_destino ?? null,
				cuente_destino: original.cuente_origen ?? null,
				monto_total: pago.monto,
				medio_pago: codigoPorLabel(pago.medio_pago),
descripcion: `Pago${numeroCuota !== null ? ` del ${nombreCuota(numeroCuota)}` : ' de cuota'} del préstamo recibido (transacción #${original.id_transaccion}) - cuenta por pagar #${cuentaPagar.id_cuenta_pagar}${pago.referencia ? ' - ' + pago.referencia : ''}`,
				estado: 'activo'
			};
		}
	}

	const idCentroDestino = await getOrCrearCentroCostoParaEntidad(
		client,
		'proveedor',
		cuentaPagar.id_proveedor,
		cuentaPagar.proveedorNombre || `Proveedor #${cuentaPagar.id_proveedor}`
	);
	if (!idCentroDestino) return null;

	const numeroCuota = pago.id_pago
		? await calcularNumeroCuota(client, 'pagos', 'id_cuenta_pagar', 'id_pago', 'fecha_pago', cuentaPagar.id_cuenta_pagar, pago.id_pago)
		: null;

	return {
		id_centro_costo_origen: cuentaPagar.id_centro_costo,
		id_centro_costo_destino: idCentroDestino,
		fecha: pago.fecha_pago,
		tipo_documento: cuentaPagar.tipo_documento !== null ? String(cuentaPagar.tipo_documento) : null,
		num_documento: cuentaPagar.num_documento,
forma_pago: formaPagoParaTransaccion(cuentaPagar.fotma_pago),
		tipo_transaccion: numeroCuota !== null ? String(numeroCuota).slice(0, 2) : null, // "Número de Cuota"
		tipo: 'egreso',
		monto_total: pago.monto,
		medio_pago: codigoPorLabel(pago.medio_pago),
		descripcion: `Pago de cuenta por pagar #${cuentaPagar.id_cuenta_pagar}${pago.referencia ? ' - ' + pago.referencia : ''}`,
		estado: 'activo'
	};
}

/**
 * Arma (sin insertar) el payload de la transacción 'ingreso' correspondiente a un cobro (centro de
 * costo origen = el del cliente específico — ver getOrCrearCentroCostoParaEntidad —, destino = el de
 * la cuenta). Devuelve `null` si la cuenta todavía no tiene `id_centro_costo` asignado, o si no se
 * pudo asegurar el centro de costo del cliente. Se usa tanto al registrar un cobro nuevo como al
 * pasar una cuota programada a 'cobrado' (ver createCobro/updateCobro en cuentasCobrar.service.ts)
 * para prellenar el modal de "Nueva Transacción" que el usuario debe completar y confirmar — ningún
 * cobro queda 'cobrado' sin que esto se confirme (ver confirmarCobroCobrado).
 */
export async function construirPayloadTransaccionPorCobro(
	client: SupabaseClient,
	cuentaCobrar: {
		id_cuenta_cobrar: number;
		id_centro_costo: number | null;
		id_cliente: number;
		clienteNombre?: string | null;
		tipo_documento: number | null;
		num_documento: string | null;
		forma_pago: number | null;
		/** Código generado del proyecto vinculado al centro de costo (ver generarCodigoProyecto) — a
		 * pedido explícito del usuario, se agrega a la descripción de la transacción junto con el número
		 * de cuota. null/undefined si la cuenta no tiene proyecto vinculado. */
		proyectoCodigo?: string | null;
	},
	cobro: { id_cobro?: number; monto: number; fecha_cobro: string; medio_cobro: number | null; cuenta_banco: string | null; referencia: string | null }
): Promise<Record<string, unknown> | null> {
	if (!cuentaCobrar.id_centro_costo) return null;

	const idCentroOrigen = await getOrCrearCentroCostoParaEntidad(
		client,
		'cliente',
		cuentaCobrar.id_cliente,
		cuentaCobrar.clienteNombre || `Cliente #${cuentaCobrar.id_cliente}`
	);
	if (!idCentroOrigen) return null;

	const numeroCuota = cobro.id_cobro
		? await calcularNumeroCuota(client, 'cobros', 'id_cuenta_cobrar', 'id_cobro', 'fecha_cobro', cuentaCobrar.id_cuenta_cobrar, cobro.id_cobro)
		: null;
	// Finanzas de Obras: si la cuota es una armada o un pago de valorización, la descripción (= concepto del recibo) y
	// la categoría salen de su grupo.
	const obra = cobro.id_cobro ? await etiquetaCobroObra(client, cobro.id_cobro) : null;

	return {
		id_centro_costo_origen: idCentroOrigen,
		id_centro_costo_destino: cuentaCobrar.id_centro_costo,
		fecha: cobro.fecha_cobro,
		tipo_documento: cuentaCobrar.tipo_documento !== null ? String(cuentaCobrar.tipo_documento) : null,
		num_documento: cuentaCobrar.num_documento,
forma_pago: formaPagoParaTransaccion(cuentaCobrar.forma_pago),
		tipo_transaccion: numeroCuota !== null ? String(numeroCuota).slice(0, 2) : null, // "Número de Cuota"
		tipo: 'ingreso',
		monto_total: cobro.monto,
		medio_pago: cobro.medio_cobro !== null ? String(cobro.medio_cobro) : null,
		cuente_destino: cobro.cuenta_banco,
		descripcion: obra
			? `${obra.concepto}${cobro.referencia ? ' - ' + cobro.referencia : ''}`
			: `Cobro de cuenta por cobrar #${cuentaCobrar.id_cuenta_cobrar}${numeroCuota !== null ? ` - ${nombreCuota(numeroCuota)}` : ''}${cuentaCobrar.proyectoCodigo ? ` - ${cuentaCobrar.proyectoCodigo}` : ''}${cobro.referencia ? ' - ' + cobro.referencia : ''}`,
		...(obra ? { categoria: obra.categoria } : {}),
		estado: 'activo'
	};
}

/** Finanzas de Obras (ver cobranzaObra.service.ts): concepto y categoría de una cuota agrupada — "Adelanto 2" o
 * "Valorización 2 - Pago 5 (partida)", con Pago N correlativo en toda la obra. null si la cuota no tiene grupo. */
async function etiquetaCobroObra(client: SupabaseClient, idCobro: number): Promise<{ categoria: string; concepto: string } | null> {
	// Una detracción lleva el concepto de su cuota ("Detracción – Valorización 2 - Pago 5") y la categoría Detracción.
	const { data: propia } = await client.from('cobros').select('*').eq('id_cobro', idCobro).maybeSingle();
	if ((propia as any)?.es_detraccion && (propia as any).id_cobro_origen) {
		const origen = await etiquetaCobroObra(client, (propia as any).id_cobro_origen);
		return origen ? { categoria: 'Detracción', concepto: nombreDetraccion(origen.concepto) } : null;
	}
	const { data: c } = await client.from('cobros').select('id_grupo, partida, id_cuenta_cobrar, cobro_grupo(tipo, numero)').eq('id_cobro', idCobro).maybeSingle();
	const grupo = (c as any)?.cobro_grupo;
	if (!c?.id_grupo || !grupo) return null;
	if (grupo.tipo === 'adelanto') return { categoria: 'Adelanto', concepto: grupo.numero > 1 ? `Adelanto ${grupo.numero}` : 'Adelanto' };
	const { data: pagos } = await client
		.from('cobros')
		.select('*, cobro_grupo!inner(tipo, numero)')
		.eq('id_cuenta_cobrar', c.id_cuenta_cobrar)
		.eq('cobro_grupo.tipo', 'valorizacion')
		.neq('estado_cobro', 'cancelado');
	const orden = [...(pagos ?? [])].filter((x: any) => !x.es_detraccion).sort(
		(a: any, b: any) => a.cobro_grupo.numero - b.cobro_grupo.numero || (a.fecha_cobro < b.fecha_cobro ? -1 : a.fecha_cobro > b.fecha_cobro ? 1 : 0) || a.id_cobro - b.id_cobro
	);
	const numeroPago = orden.findIndex((x: any) => x.id_cobro === idCobro) + 1;
	return {
		categoria: 'Valorización',
		concepto: `Valorización ${grupo.numero} - Pago ${numeroPago}${(c as any).partida?.trim() ? ` (${(c as any).partida.trim()})` : ''}`
	};
}

