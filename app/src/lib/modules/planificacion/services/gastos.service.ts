/**
 * Planificación Financiera → Gastos (Fase 2, migración 20261231120000_fin_gastos.sql). Lee Personal (sueldos), los
 * gastos fijos a mano, el reparto del personal compartido, los variables estimados del mes y los egresos reales del
 * mes; los cálculos están en gastoCalculo.ts.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { COLUMNAS_MONEDA, montoSoles } from '$lib/shared/moneda';
import { nombreCompleto } from '$lib/modules/personal/services/personal.service';
import { ambitoDeCentro, type Ambito } from './ambito';
import { limitesMes, type CategoriaFijo, type Distribucion, type EgresoMes, type FrecuenciaFijo, type GastoFijoBase, type PersonaSueldo } from './gastoCalculo';

export const CATEGORIAS_FIJO: { valor: CategoriaFijo; nombre: string; clase: string }[] = [
	{ valor: 'software', nombre: 'Software', clase: 'bg-violet-50 text-violet-700 border-violet-200' },
	{ valor: 'servicios', nombre: 'Servicios', clase: 'bg-orange-50 text-orange-700 border-orange-200' },
	{ valor: 'alquiler', nombre: 'Alquiler', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
	{ valor: 'gestion_obra', nombre: 'Gestión de obra', clase: 'bg-green-50 text-green-700 border-green-200' },
	{ valor: 'otros', nombre: 'Otros', clase: 'bg-slate-50 text-slate-600 border-slate-200' }
];
export const FRECUENCIAS_FIJO: { valor: FrecuenciaFijo; nombre: string }[] = [
	{ valor: 'mensual', nombre: 'Mensual' },
	{ valor: 'quincenal', nombre: 'Quincenal' },
	{ valor: 'semanal', nombre: 'Semanal' },
	{ valor: 'trimestral', nombre: 'Trimestral' },
	{ valor: 'anual', nombre: 'Anual' }
];
export const categoriaFijo = (c: string) => CATEGORIAS_FIJO.find((x) => x.valor === c) ?? CATEGORIAS_FIJO[4];
export const nombreFrecuenciaFijo = (f: string) => FRECUENCIAS_FIJO.find((x) => x.valor === f)?.nombre ?? f;

export interface GastoFijo extends GastoFijoBase {
	id_gasto_fijo: number;
	id_centro_costo: number;
	concepto: string;
	id_proveedor: number | null;
	observacion: string | null;
	centro_costo: { codigo: string; nombre: string } | null;
	proveedor: { razon_social: string } | null;
}

export interface GastoVariable {
	id_gasto_variable: number;
	periodo: string;
	ambito: Ambito;
	concepto: string;
	criterio: string | null;
	monto_estimado: number;
}

export interface DatosGastos {
	personas: PersonaSueldo[];
	distribuciones: Distribucion[];
	fijos: GastoFijo[];
	variables: GastoVariable[];
	egresos: EgresoMes[];
	/** Centros de costo de los proveedores con gasto fijo: sus pagos no se cuentan como variables. */
	centrosDeFijos: Set<number>;
	/** La base aún no tiene la migración 20261231120000. */
	sinMigracion: boolean;
}

const faltaTabla = (e: { code?: string; message?: string } | null) =>
	!!e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === '42703' || /fin_gasto|fin_personal/.test(e.message ?? ''));

const ambitoDe = (centro: any): Ambito | null => {
	const proyecto = Array.isArray(centro?.proyecto) ? centro.proyecto[0] : centro?.proyecto;
	return ambitoDeCentro(centro?.tipo, proyecto?.tipo_venta);
};
const CENTRO = 'centro_costo(codigo, nombre, tipo, proyecto(tipo_venta))';

async function leerTodo<T>(consulta: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: any }>): Promise<T[]> {
	const filas: T[] = [];
	for (let desde = 0; ; desde += 1000) {
		const { data, error } = await consulta(desde, desde + 999);
		if (error) throw error;
		const lote = (data ?? []) as T[];
		filas.push(...lote);
		if (lote.length < 1000) return filas;
	}
}

/** Todo lo que necesita la pantalla Gastos para el mes 'YYYY-MM'. */
export async function getDatosGastos(client: SupabaseClient, mes: string): Promise<DatosGastos> {
	const { inicio, fin } = limitesMes(mes);
	const [fijosR, distR, varR] = await Promise.all([
		client.from('fin_gasto_fijo').select(`*, ${CENTRO}, proveedor(razon_social)`).order('concepto'),
		client.from('fin_personal_distribucion').select('id_personal, pct_corporativo, pct_consultoria, pct_obra'),
		client.from('fin_gasto_variable').select('id_gasto_variable, periodo, ambito, concepto, criterio, monto_estimado').eq('periodo', inicio).order('concepto')
	]);
	const err = fijosR.error ?? distR.error ?? varR.error;
	if (err) {
		if (faltaTabla(err)) return { personas: [], distribuciones: [], fijos: [], variables: [], egresos: [], centrosDeFijos: new Set(), sinMigracion: true };
		throw err;
	}
	const fijos: GastoFijo[] = (fijosR.data ?? []).map((r: any) => ({
		...r,
		monto: Number(r.monto),
		tipo_cambio: r.tipo_cambio == null ? null : Number(r.tipo_cambio),
		ambito: ambitoDe(r.centro_costo),
		centro_costo: r.centro_costo ? { codigo: r.centro_costo.codigo, nombre: r.centro_costo.nombre } : null
	}));
	const idsProv = [...new Set(fijos.map((g) => g.id_proveedor).filter((x): x is number => !!x))];

	const [personal, txs, pagos, pagosInv, centrosProv, centros] = await Promise.all([
		leerTodo<any>((a, b) =>
			client
				.from('personal')
				.select(`id_personal, nombre, nombres, apellidos, pin, cargo, regimen, vinculo, estado, fecha_ingreso, fecha_cese, monto_pago, periodicidad_pago, dias_laborables, ${CENTRO.replace('centro_costo(', 'centro_costo!personal_id_centro_costo_fkey(')}`)
				.neq('estado', 'baja')
				.order('id_personal')
				.range(a, b)
		),
		leerTodo<any>((a, b) =>
			client
				.from('transaccion')
				.select(`id_transaccion, fecha, tipo, categoria, monto_total, id_centro_costo_destino, id_centro_costo_origen, ${COLUMNAS_MONEDA}`)
				.eq('estado', 'activo')
				.eq('tipo', 'egreso')
				.gte('fecha', inicio)
				.lte('fecha', fin)
				.order('id_transaccion')
				.range(a, b)
		),
		client.from('pagos').select('id_transaccion, cuentas_pagar!inner(id_deuda)').not('cuentas_pagar.id_deuda', 'is', null).not('id_transaccion', 'is', null),
		// Sin la migración de inversiones (20261231130000) esta consulta falla y simplemente no excluye nada.
		client.from('pagos').select('id_transaccion, cuentas_pagar!inner(id_inversion_paso)').not('cuentas_pagar.id_inversion_paso', 'is', null).not('id_transaccion', 'is', null),
		idsProv.length ? client.from('centro_costo').select('id_centro_costo').in('id_proveedor', idsProv) : Promise.resolve({ data: [], error: null }),
		leerTodo<any>((a, b) => client.from('centro_costo').select('id_centro_costo, tipo, proyecto(tipo_venta)').order('id_centro_costo').range(a, b))
	]);
	const ambitoCentro = new Map(centros.map((c) => [c.id_centro_costo, ambitoDe(c)]));
	if (centrosProv.error) throw centrosProv.error;
	// Pagos de cuotas de deuda y de inversiones: no son gasto variable (regla C-07).
	const pagosDeuda = new Set<number>([pagos, pagosInv].flatMap((r) => (r.error ? [] : (r.data ?? []).map((p: any) => p.id_transaccion))));

	return {
		personas: personal.map((p) => ({
			id_personal: p.id_personal,
			nombre: nombreCompleto(p),
			cargo: p.cargo,
			regimen: p.regimen,
			vinculo: p.vinculo,
			estado: p.estado,
			fecha_ingreso: p.fecha_ingreso,
			fecha_cese: p.fecha_cese,
			monto_pago: p.monto_pago == null ? null : Number(p.monto_pago),
			periodicidad_pago: p.periodicidad_pago,
			dias_laborables: p.dias_laborables,
			ambito: ambitoDe(p.centro_costo),
			centro: p.centro_costo ? `${p.centro_costo.codigo} ${p.centro_costo.nombre}` : null
		})),
		distribuciones: (distR.data ?? []).map((d: any) => ({
			id_personal: d.id_personal,
			pct_corporativo: Number(d.pct_corporativo),
			pct_consultoria: Number(d.pct_consultoria),
			pct_obra: Number(d.pct_obra)
		})),
		fijos,
		variables: (varR.data ?? []).map((v: any) => ({ ...v, monto_estimado: Number(v.monto_estimado) })),
		egresos: txs.map((t) => ({
			fecha: t.fecha,
			tipo: t.tipo,
			categoria: t.categoria,
			monto: montoSoles(t),
			ambito: ambitoCentro.get(t.id_centro_costo_origen) ?? null,
			destino: t.id_centro_costo_destino,
			pagoDeuda: pagosDeuda.has(t.id_transaccion)
		})),
		centrosDeFijos: new Set((centrosProv.data ?? []).map((c: any) => c.id_centro_costo)),
		sinMigracion: false
	};
}

// ── Gastos fijos ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface GastoFijoPayload {
	id_centro_costo: number;
	concepto: string;
	categoria: CategoriaFijo;
	frecuencia: FrecuenciaFijo;
	moneda: 'PEN' | 'USD';
	tipo_cambio: number | null;
	monto: number;
	id_proveedor: number | null;
	vigente_desde: string;
	vigente_hasta: string | null;
	observacion: string | null;
}

/** Errores por campo (vacío = válido). Mismas reglas que los CHECK de la migración. */
export function validarGastoFijo(p: Partial<GastoFijoPayload>): Record<string, string> {
	const e: Record<string, string> = {};
	if (!p.concepto?.trim()) e.concepto = 'Escribe el concepto';
	if (!p.id_centro_costo) e.id_centro_costo = 'Elige el centro de costo';
	if (!p.categoria) e.categoria = 'Elige la categoría';
	if (!(Number(p.monto) > 0)) e.monto = 'El monto debe ser mayor que 0';
	if (p.moneda === 'USD' && !(Number(p.tipo_cambio) > 0)) e.tipo_cambio = 'Indica el tipo de cambio';
	if (!p.vigente_desde) e.vigente_desde = 'Indica desde cuándo';
	if (p.vigente_hasta && p.vigente_desde && p.vigente_hasta < p.vigente_desde) e.vigente_hasta = 'Debe ser igual o posterior a «desde»';
	return e;
}

const limpiarFijo = (p: GastoFijoPayload) => ({
	...p,
	concepto: p.concepto.trim(),
	tipo_cambio: p.moneda === 'USD' ? Number(p.tipo_cambio) : null,
	monto: Number(p.monto),
	vigente_hasta: p.vigente_hasta || null,
	observacion: p.observacion?.trim() || null
});

export async function crearGastoFijo(client: SupabaseClient, p: GastoFijoPayload, usuario: string | null): Promise<void> {
	const { error } = await client.from('fin_gasto_fijo').insert({ ...limpiarFijo(p), usuario_registro: usuario });
	if (error) throw error;
}
export async function editarGastoFijo(client: SupabaseClient, id: number, p: GastoFijoPayload): Promise<void> {
	const { data, error } = await client.from('fin_gasto_fijo').update(limpiarFijo(p)).eq('id_gasto_fijo', id).select('id_gasto_fijo');
	if (error) throw error;
	if (!data?.length) throw new Error('No se guardó: puede que no tengas permiso o que otra persona lo haya eliminado.');
}
export async function eliminarGastoFijo(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('fin_gasto_fijo').delete().eq('id_gasto_fijo', id).select('id_gasto_fijo');
	if (error) throw error;
	if (!data?.length) throw new Error('No se eliminó: puede que no tengas permiso.');
}

// ── Reparto del personal compartido ───────────────────────────────────────────────────────────────────────────────

export async function guardarDistribucion(client: SupabaseClient, d: Distribucion, usuario: string | null): Promise<void> {
	const { error } = await client
		.from('fin_personal_distribucion')
		.upsert({ ...d, usuario_registro: usuario }, { onConflict: 'id_personal' });
	if (error) throw error;
}
/** Quita el reparto: el sueldo vuelve entero al área de su centro de costo. */
export async function quitarDistribucion(client: SupabaseClient, idPersonal: number): Promise<void> {
	const { error } = await client.from('fin_personal_distribucion').delete().eq('id_personal', idPersonal);
	if (error) throw error;
}

// ── Variables estimados ───────────────────────────────────────────────────────────────────────────────────────────

export interface GastoVariablePayload {
	ambito: Ambito;
	concepto: string;
	criterio: string | null;
	monto_estimado: number;
}

export function validarGastoVariable(p: Partial<GastoVariablePayload>): Record<string, string> {
	const e: Record<string, string> = {};
	if (!p.ambito) e.ambito = 'Elige el área';
	if (!p.concepto?.trim()) e.concepto = 'Escribe el concepto';
	if (!(Number(p.monto_estimado) >= 0) || p.monto_estimado === null || (p.monto_estimado as unknown) === '') e.monto_estimado = 'Indica el monto (0 o más)';
	return e;
}

const duplicado = (e: { code?: string } | null) => e?.code === '23505';
const MSG_DUP = 'Ya hay un gasto variable con ese concepto en esa área para este mes.';

export async function crearGastoVariable(client: SupabaseClient, mes: string, p: GastoVariablePayload, usuario: string | null): Promise<void> {
	const { error } = await client.from('fin_gasto_variable').insert({
		periodo: `${mes}-01`,
		ambito: p.ambito,
		concepto: p.concepto.trim(),
		criterio: p.criterio?.trim() || null,
		monto_estimado: Number(p.monto_estimado),
		usuario_registro: usuario
	});
	if (duplicado(error)) throw new Error(MSG_DUP);
	if (error) throw error;
}
export async function editarGastoVariable(client: SupabaseClient, id: number, p: GastoVariablePayload): Promise<void> {
	const { data, error } = await client
		.from('fin_gasto_variable')
		.update({ ambito: p.ambito, concepto: p.concepto.trim(), criterio: p.criterio?.trim() || null, monto_estimado: Number(p.monto_estimado) })
		.eq('id_gasto_variable', id)
		.select('id_gasto_variable');
	if (duplicado(error)) throw new Error(MSG_DUP);
	if (error) throw error;
	if (!data?.length) throw new Error('No se guardó: puede que no tengas permiso o que otra persona lo haya eliminado.');
}
export async function eliminarGastoVariable(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('fin_gasto_variable').delete().eq('id_gasto_variable', id).select('id_gasto_variable');
	if (error) throw error;
	if (!data?.length) throw new Error('No se eliminó: puede que no tengas permiso.');
}

/** Copia al mes los variables del mes anterior que aún no estén (mismo área y concepto). Devuelve cuántos copió. */
export async function copiarVariablesMesAnterior(client: SupabaseClient, mes: string, usuario: string | null): Promise<number> {
	const [a, m] = mes.split('-').map(Number);
	const anterior = new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 10);
	const [{ data: previos, error: e1 }, { data: actuales, error: e2 }] = await Promise.all([
		client.from('fin_gasto_variable').select('ambito, concepto, criterio, monto_estimado').eq('periodo', anterior),
		client.from('fin_gasto_variable').select('ambito, concepto').eq('periodo', `${mes}-01`)
	]);
	if (e1 || e2) throw e1 ?? e2;
	const ya = new Set((actuales ?? []).map((v: any) => `${v.ambito}|${v.concepto}`));
	const nuevos = (previos ?? []).filter((v: any) => !ya.has(`${v.ambito}|${v.concepto}`)).map((v: any) => ({ ...v, periodo: `${mes}-01`, usuario_registro: usuario }));
	if (!nuevos.length) return 0;
	const { error } = await client.from('fin_gasto_variable').insert(nuevos);
	if (error) throw error;
	return nuevos.length;
}
