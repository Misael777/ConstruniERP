/**
 * Planificación Financiera → Deudas (Fase 1, migración 20261231110000_fin_deuda.sql). Lee y guarda fin_deuda y
 * genera sus cuotas como Cuentas por Pagar normales (cuentas_pagar.id_deuda), que se pagan en Transacciones como
 * siempre. Dar de baja / restaurar / borrado definitivo según el patrón dar-de-baja del ERP.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { describeError } from '$lib/shared/describeError';
import { createCuentasPagarRecurrentes, type FechaCuentaRecurrente } from '$lib/modules/cuentas-pagar/services/cuentasPagar.service';
import { getOrCrearCentroCostoParaEntidad, sincronizarTipoCentroCostoProveedor } from '$lib/modules/centro-costos/services/centroCostos.service';
import { crearSolicitud } from '$lib/modules/aprobaciones/services/aprobaciones.service';
import { ambitoDeCentro, type Ambito } from './ambito';
import { cuotasPorPagar, planCuotas, type CuotaGenerada, type DeudaBase, type EstadoDeuda, type FrecuenciaDeuda, type PrioridadDeuda } from './deudaCalculo';

export type TipoDeuda = 'tarjeta_credito' | 'prestamo_efectivo' | 'prestamo_bancario' | 'leasing' | 'prestamo_socio' | 'linea_credito' | 'otro';

export const TIPOS_DEUDA: { valor: TipoDeuda; nombre: string; icono: string }[] = [
	{ valor: 'tarjeta_credito', nombre: 'Tarjeta de crédito', icono: 'fa-credit-card' },
	{ valor: 'prestamo_efectivo', nombre: 'Préstamo en efectivo', icono: 'fa-money-bill-wave' },
	{ valor: 'prestamo_bancario', nombre: 'Préstamo bancario', icono: 'fa-building-columns' },
	{ valor: 'leasing', nombre: 'Leasing', icono: 'fa-car' },
	{ valor: 'prestamo_socio', nombre: 'Préstamo de socio', icono: 'fa-user-group' },
	{ valor: 'linea_credito', nombre: 'Línea de crédito', icono: 'fa-chart-line' },
	{ valor: 'otro', nombre: 'Otro', icono: 'fa-file-invoice-dollar' }
];
export const FRECUENCIAS_DEUDA: { valor: FrecuenciaDeuda; nombre: string }[] = [
	{ valor: 'mensual', nombre: 'Mensual' },
	{ valor: 'quincenal', nombre: 'Quincenal' },
	{ valor: 'semanal', nombre: 'Semanal' },
	{ valor: 'trimestral', nombre: 'Trimestral' },
	{ valor: 'unica', nombre: 'Pago único' }
];
export const PRIORIDADES_DEUDA: { valor: PrioridadDeuda; nombre: string; clase: string }[] = [
	{ valor: 'alta', nombre: 'Alta', clase: 'bg-red-50 text-red-600' },
	{ valor: 'media', nombre: 'Media', clase: 'bg-amber-50 text-amber-700' },
	{ valor: 'baja', nombre: 'Baja', clase: 'bg-blue-50 text-blue-600' }
];
export const ESTADOS_DEUDA: { valor: EstadoDeuda; nombre: string }[] = [
	{ valor: 'activa', nombre: 'Activa' },
	{ valor: 'cancelada', nombre: 'Cancelada' },
	{ valor: 'refinanciada', nombre: 'Refinanciada' }
];
export const nombreTipoDeuda = (t: string) => TIPOS_DEUDA.find((x) => x.valor === t)?.nombre ?? t;
export const iconoTipoDeuda = (t: string) => TIPOS_DEUDA.find((x) => x.valor === t)?.icono ?? 'fa-file-invoice-dollar';
export const nombreFrecuencia = (f: string) => FRECUENCIAS_DEUDA.find((x) => x.valor === f)?.nombre ?? f;

export interface Deuda extends DeudaBase {
	codigo: string;
	tipo: TipoDeuda;
	id_proveedor: number;
	id_centro_costo: number;
	destino: string | null;
	fecha_primer_vencimiento: string;
	tasa_anual: number | null;
	prioridad: PrioridadDeuda;
	id_cuenta_banco: number | null;
	observacion: string | null;
	usuario_registro: string | null;
	created_at: string;
	proveedor: { razon_social: string; ruc: string | null; logo_url: string | null } | null;
	centro_costo: { codigo: string; nombre: string; tipo: string } | null;
}

/** Cuota = Cuenta por Pagar de la deuda (con lo que muestra el detalle). */
export interface CuotaDeuda extends CuotaGenerada {
	num_documento: string | null;
	fecha_emision: string | null;
	estado: string | null;
}

export interface DatosDeudas {
	deudas: Deuda[];
	cuotas: CuotaDeuda[];
	/** La base aún no tiene la migración 20261231110000. */
	sinMigracion: boolean;
}

const SELECT_DEUDA =
	'*, proveedor(razon_social, ruc, logo_url), centro_costo(codigo, nombre, tipo, proyecto(tipo_venta))';
const SELECT_CUOTA = 'id_cuenta_pagar, id_deuda, monto_comprometido, monto_pagado, saldo_pendiente, fecha_vencimiento, fecha_emision, estado, activo, num_documento';

const faltaTabla = (e: { code?: string; message?: string } | null) =>
	!!e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === '42703' || /fin_deuda|id_deuda/.test(e.message ?? ''));

function normalizar(r: any): Deuda {
	const centro = r.centro_costo ?? null;
	const proyecto = Array.isArray(centro?.proyecto) ? centro.proyecto[0] : centro?.proyecto;
	return {
		...r,
		monto_original: Number(r.monto_original),
		saldo_inicial: Number(r.saldo_inicial),
		cuota: Number(r.cuota),
		tipo_cambio: r.tipo_cambio == null ? null : Number(r.tipo_cambio),
		tasa_anual: r.tasa_anual == null ? null : Number(r.tasa_anual),
		ambito: ambitoDeCentro(centro?.tipo, proyecto?.tipo_venta) as Ambito | null,
		centro_costo: centro ? { codigo: centro.codigo, nombre: centro.nombre, tipo: centro.tipo } : null
	};
}
const normalizarCuota = (c: any): CuotaDeuda => ({
	...c,
	monto_comprometido: Number(c.monto_comprometido) || 0,
	monto_pagado: Number(c.monto_pagado) || 0,
	saldo_pendiente: Number(c.saldo_pendiente) || 0,
	activo: c.activo !== false
});

/** Deudas (activas o, con soloEliminados, las dadas de baja) y todas sus cuotas. */
export async function getDeudas(client: SupabaseClient, soloEliminados = false): Promise<DatosDeudas> {
	const { data, error } = await client.from('fin_deuda').select(SELECT_DEUDA).eq('activo', !soloEliminados).order('codigo');
	if (error) {
		if (faltaTabla(error)) return { deudas: [], cuotas: [], sinMigracion: true };
		throw error;
	}
	const deudas = (data ?? []).map(normalizar);
	const ids = deudas.map((d) => d.id_deuda);
	let cuotas: CuotaDeuda[] = [];
	if (ids.length) {
		const { data: c, error: e2 } = await client.from('cuentas_pagar').select(SELECT_CUOTA).in('id_deuda', ids).order('fecha_vencimiento');
		if (e2) throw e2;
		cuotas = (c ?? []).map(normalizarCuota);
	}
	return { deudas, cuotas, sinMigracion: false };
}

export interface DeudaPayload {
	tipo: TipoDeuda;
	id_proveedor: number;
	id_centro_costo: number;
	destino: string | null;
	moneda: 'PEN' | 'USD';
	tipo_cambio: number | null;
	monto_original: number;
	saldo_inicial: number;
	cuota: number;
	frecuencia: FrecuenciaDeuda;
	numero_cuotas: number | null;
	fecha_primer_vencimiento: string;
	tasa_anual: number | null;
	prioridad: PrioridadDeuda;
	estado: EstadoDeuda;
	id_cuenta_banco: number | null;
	observacion: string | null;
}

/** Errores por campo (vacío = válido). Mismas reglas que los CHECK de la migración. */
export function validarDeuda(p: Partial<DeudaPayload>): Record<string, string> {
	const e: Record<string, string> = {};
	if (!p.tipo) e.tipo = 'Elige el tipo de deuda';
	if (!p.id_proveedor) e.id_proveedor = 'Elige el acreedor';
	if (!p.id_centro_costo) e.id_centro_costo = 'Elige el centro de costo';
	if (!(Number(p.monto_original) > 0)) e.monto_original = 'Debe ser mayor que 0';
	if (p.saldo_inicial == null || Number.isNaN(Number(p.saldo_inicial)) || Number(p.saldo_inicial) < 0) e.saldo_inicial = 'No puede ser negativo';
	else if (Number(p.saldo_inicial) > Number(p.monto_original) && Number(p.monto_original) > 0) e.saldo_inicial = 'No puede ser mayor que el monto original';
	if (!(Number(p.cuota) > 0)) e.cuota = 'Debe ser mayor que 0';
	if (!p.frecuencia) e.frecuencia = 'Elige la frecuencia';
	if (p.numero_cuotas != null && !(Number.isInteger(Number(p.numero_cuotas)) && Number(p.numero_cuotas) > 0)) e.numero_cuotas = 'Debe ser un número entero mayor que 0';
	if (!p.fecha_primer_vencimiento) e.fecha_primer_vencimiento = 'Indica el vencimiento';
	if (p.moneda === 'USD' && !(Number(p.tipo_cambio) > 0)) e.tipo_cambio = 'Indica el tipo de cambio';
	if (p.tasa_anual != null && Number(p.tasa_anual) < 0) e.tasa_anual = 'No puede ser negativa';
	return e;
}

const limpiar = (p: DeudaPayload) => ({
	...p,
	destino: p.destino?.trim() || null,
	observacion: p.observacion?.trim() || null,
	tipo_cambio: p.moneda === 'USD' ? Number(p.tipo_cambio) : null
});

export async function crearDeuda(client: SupabaseClient, p: DeudaPayload, usuario: string | null): Promise<Deuda> {
	const { data, error } = await client.from('fin_deuda').insert({ ...limpiar(p), usuario_registro: usuario }).select(SELECT_DEUDA).single();
	if (error) throw error;
	return normalizar(data);
}

export async function editarDeuda(client: SupabaseClient, id: number, p: DeudaPayload): Promise<Deuda> {
	const { data, error } = await client.from('fin_deuda').update(limpiar(p)).eq('id_deuda', id).select(SELECT_DEUDA).single();
	if (error) throw error;
	return normalizar(data);
}

export async function darDeBajaDeuda(client: SupabaseClient, id: number): Promise<void> {
	const { error } = await client.from('fin_deuda').update({ activo: false }).eq('id_deuda', id);
	if (error) throw error;
}

export async function restaurarDeuda(client: SupabaseClient, id: number): Promise<void> {
	const { error } = await client.from('fin_deuda').update({ activo: true }).eq('id_deuda', id);
	if (error) throw error;
}

/** Borrado definitivo (solo administrador, ya dada de baja). Si tiene cuotas en Cuentas por Pagar no se borra:
 * primero hay que darlas de baja o desvincularlas allá, para no dejar pagos sin su deuda. */
export async function eliminarDeudaPermanente(client: SupabaseClient, id: number): Promise<void> {
	const { count, error: e1 } = await client.from('cuentas_pagar').select('id_cuenta_pagar', { count: 'exact', head: true }).eq('id_deuda', id).neq('activo', false);
	if (e1) throw e1;
	if ((count ?? 0) > 0) throw new Error(`Tiene ${count} cuota(s) activas en Cuentas por Pagar. Dalas de baja allá antes de eliminar la deuda.`);
	const { error } = await client.from('fin_deuda').delete().eq('id_deuda', id);
	if (error) throw error;
}

/** Prioridad de la Cuenta por Pagar (usa alto/media/bajo). */
const PRIORIDAD_CXP: Record<PrioridadDeuda, string> = { alta: 'alto', media: 'media', baja: 'bajo' };
/** Gastos financieros (PCGE 67), como las demás cuotas de préstamos. */
export const CATEGORIA_GASTO_DEUDA = '67';

/**
 * Crea como Cuentas por Pagar las cuotas aún sin generar: solo la próxima (bandeja) o todas las pendientes.
 * Nunca duplica una cuota que ya tiene Cuenta por Pagar activa con la misma fecha de vencimiento. En dólares
 * la Cuenta por Pagar queda en USD con el tipo de cambio de la deuda (Cuentas por Pagar calcula los soles).
 */
export async function generarCuotas(
	client: SupabaseClient,
	d: Deuda,
	cuotas: CuotaGenerada[],
	cuales: 'proxima' | 'todas',
	usuario: string | null
): Promise<number> {
	const pendientes = cuotasPorPagar(d, cuotas).filter((c) => !c.generada);
	const elegidas = cuales === 'proxima' ? pendientes.slice(0, 1) : pendientes;
	if (!elegidas.length) return 0;

	// Número de la cuota según el plan (DEU-001 C3).
	const numeroDe = new Map(planCuotas(d, cuotas).map((p) => [p.fecha, p.numero]));

	// Cada cuota puede tener otro monto (la última); se crean en grupos del mismo monto.
	const grupos = new Map<number, typeof elegidas>();
	for (const c of elegidas) grupos.set(c.monto, [...(grupos.get(c.monto) ?? []), c]);

	const creadas: number[] = [];
	try {
		for (const [montoSoles, grupo] of grupos) {
			const fechas: FechaCuentaRecurrente[] = grupo.map((c, i) => ({ numero: i + 1, fecha_emision: c.fecha, fecha_vencimiento: c.fecha, fecha_pago_programada: c.fecha }));
			const usd = d.moneda === 'USD';
			const tc = Number(d.tipo_cambio) || 0;
			const payload: Record<string, unknown> = {
				id_proveedor: d.id_proveedor,
				id_centro_costo: d.id_centro_costo,
				monto_comprometido: montoSoles,
				moneda: usd ? 'USD' : 'PEN',
				...(usd ? { monto_dolares: Math.round((montoSoles / tc) * 100) / 100, tipo_cambio: tc } : {}),
				frecuencia_pago: 'sin_periodicidad',
				categoria_gasto: CATEGORIA_GASTO_DEUDA,
				prioridad: PRIORIDAD_CXP[d.prioridad],
				num_documento: d.codigo,
				fecha_emision: grupo[0].fecha,
				observacion: `Cuota de ${d.codigo} · ${nombreTipoDeuda(d.tipo)} · ${d.proveedor?.razon_social ?? ''}`.trim()
			};
			const r = await createCuentasPagarRecurrentes(client, payload, usuario, fechas);
			if (!r.success || !r.data) throw new Error(r.message ?? 'No se pudieron crear las cuotas');
			const ids = r.data.map((x) => x.id_cuenta_pagar);
			creadas.push(...ids);
			const { error } = await client.from('cuentas_pagar').update({ id_deuda: d.id_deuda }).in('id_cuenta_pagar', ids);
			if (error) throw error;
			// Número de cuota en el documento (DEU-001 C3) para reconocerla en Cuentas por Pagar.
			await Promise.all(
				r.data.map((x) => {
					const n = numeroDe.get(String(x.fecha_vencimiento));
					return n ? client.from('cuentas_pagar').update({ num_documento: `${d.codigo} C${n}` }).eq('id_cuenta_pagar', x.id_cuenta_pagar) : null;
				})
			);
		}
	} catch (err) {
		// Sin vínculo la cuota no se vería en la deuda: se deshace lo creado en este intento.
		if (creadas.length) await client.from('cuentas_pagar').delete().in('id_cuenta_pagar', creadas);
		throw err;
	}
	return creadas.length;
}

/** Cuentas por Pagar activas del mismo acreedor sin deuda, para vincularlas (préstamos ya registrados). */
export async function getCuentasVinculables(client: SupabaseClient, d: Deuda): Promise<CuotaDeuda[]> {
	const { data, error } = await client
		.from('cuentas_pagar')
		.select(SELECT_CUOTA)
		.eq('id_proveedor', d.id_proveedor)
		.is('id_deuda', null)
		.neq('activo', false)
		.order('fecha_vencimiento');
	if (error) throw error;
	return (data ?? []).map(normalizarCuota);
}

export async function vincularCuentas(client: SupabaseClient, idDeuda: number, ids: number[]): Promise<void> {
	if (!ids.length) return;
	const { error } = await client.from('cuentas_pagar').update({ id_deuda: idDeuda }).in('id_cuenta_pagar', ids).is('id_deuda', null);
	if (error) throw error;
}

export async function desvincularCuenta(client: SupabaseClient, idCuenta: number): Promise<void> {
	const { error } = await client.from('cuentas_pagar').update({ id_deuda: null }).eq('id_cuenta_pagar', idCuenta);
	if (error) throw error;
}

// ── Listas para el formulario ──
export interface OpcionProveedor {
	id: number;
	nombre: string;
	ruc: string | null;
	logo: string | null;
}
export async function getProveedoresDeuda(client: SupabaseClient): Promise<OpcionProveedor[]> {
	const { data, error } = await client.from('proveedor').select('id_proveedor, razon_social, ruc, logo_url').neq('estado', 'baja').order('razon_social');
	if (error) throw error;
	return (data ?? []).map((p: any) => ({ id: p.id_proveedor, nombre: p.razon_social, ruc: p.ruc, logo: p.logo_url }));
}

export interface OpcionCuentaBanco {
	id: number;
	nombre: string;
}
export async function getCuentasBancoDeuda(client: SupabaseClient): Promise<OpcionCuentaBanco[]> {
	const { data, error } = await client.from('cuenta_banco').select('id_cuenta_banco, nombre_banco, numero_cuenta, tipo_cuenta, activo').order('nombre_banco');
	if (error) throw error;
	return (data ?? [])
		.filter((c: any) => c.activo !== false)
		.map((c: any) => ({ id: c.id_cuenta_banco, nombre: `${c.nombre_banco ?? 'Cuenta'}${c.numero_cuenta ? ` · ${c.numero_cuenta}` : ''}` }));
}

/**
 * Registra un acreedor nuevo como proveedor (razón social + RUC), con las MISMAS reglas que el alta rápida de
 * Transacciones (TransaccionModal): si el RUC ya existe se reutiliza; dado de baja no se reactiva aquí; crea su
 * centro de costo; y si no lo hizo un administrador avisa a los administradores para revisarlo.
 */
export async function registrarAcreedor(client: SupabaseClient, nombre: string, ruc: string, esAdmin: boolean): Promise<OpcionProveedor> {
	const razon = nombre.trim();
	const r = ruc.trim();
	if (!razon) throw new Error('Escribe la razón social');
	if (!/^\d{11}$/.test(r)) throw new Error('El RUC debe tener 11 dígitos');
	const { data: existente, error: e0 } = await client.from('proveedor').select('id_proveedor, razon_social, ruc, logo_url, estado').eq('ruc', r).limit(1).maybeSingle();
	if (e0) throw e0;
	if (existente && existente.estado === 'baja') throw new Error('Ese RUC ya está registrado pero dado de baja. Restáuralo en Proveedores.');
	if (existente) return { id: existente.id_proveedor, nombre: existente.razon_social, ruc: existente.ruc, logo: existente.logo_url };
	const { data, error } = await client.from('proveedor').insert({ razon_social: razon, ruc: r }).select('id_proveedor').single();
	if (error) throw error;
	const idCentro = await getOrCrearCentroCostoParaEntidad(client, 'proveedor', data.id_proveedor, razon);
	if (!idCentro) throw new Error('Se registró, pero no se pudo crear su centro de costo. Vuelve a intentarlo.');
	await sincronizarTipoCentroCostoProveedor(client, data.id_proveedor, null);
	if (!esAdmin) {
		const aviso = await crearSolicitud(client, { tipoEntidad: 'proveedor', idEntidad: data.id_proveedor, tipoAccion: 'crear', descripcionEntidad: razon, payloadCambios: { ruc: r } });
		if (!aviso.success) console.warn('[deudas.service] No se pudo avisar a los administradores del alta:', aviso.message);
	}
	return { id: data.id_proveedor, nombre: razon, ruc: r, logo: null };
}

export const mensajeError = (err: unknown) => describeError(err);
