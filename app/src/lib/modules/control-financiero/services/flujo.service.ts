/** Ticket #172 — lee transacciones, centros y configuración de Flujo y financiamiento, y guarda solo cómo se ordenan las filas. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { COLUMNAS_MONEDA, montoSoles } from '$lib/shared/moneda';
import { normalizar, type Configuracion, type TransaccionFlujo } from './flujoCalculo';
import type { Ambito, Concepto } from './flujoCatalogo';
import { ambitoDeCentro } from '$lib/modules/planificacion/services/ambito';

export interface CentroFlujo {
	id: number;
	nombre: string;
	ambito: Ambito | null;
	activo: boolean;
	/** Inicio de la obra (proyecto.fecha_inicio_plan). */
	inicio: string | null;
	corte: { fecha: string; monto: number } | null;
}
export interface DatosFlujo {
	txs: TransaccionFlujo[];
	centros: CentroFlujo[];
}
/** Base sin la migración 20261219150000: la vista funciona con las filas de la app, sin poder editarlas. */
const sinTabla = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205';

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

export async function getDatosFlujo(client: SupabaseClient): Promise<DatosFlujo> {
	const [txs, centros, cortes] = await Promise.all([
		leerTodo<any>((a, b) =>
			client
				.from('transaccion')
				.select(`id_transaccion, fecha, tipo, categoria, descripcion, monto_total, id_centro_costo_origen, id_centro_costo_destino, ${COLUMNAS_MONEDA}`)
				.eq('estado', 'activo')
				.order('id_transaccion')
				.range(a, b)
		),
		leerTodo<any>((a, b) => client.from('centro_costo').select('id_centro_costo, nombre, tipo, estado, proyecto(tipo_venta, fecha_inicio_plan)').order('id_centro_costo').range(a, b)),
		leerTodo<any>((a, b) =>
			client
				.from('apertura_financiera')
				.select('id_centro_costo, fecha_corte, monto')
				.not('id_centro_costo', 'is', null)
				.order('fecha_corte', { ascending: false })
				.order('created_at', { ascending: false })
				.range(a, b)
		)
	]);
	// Planificación Financiera → Deudas: el pago de una cuota de deuda va a «Pagos de préstamos y tarjetas» aunque se
	// haya registrado con otra categoría (se clasifica como Préstamo). Sin la migración 20261231110000 no hay cuotas.
	const pagosDeuda = new Set<number>();
	const { data: pd, error: ePd } = await client.from('pagos').select('id_transaccion, cuentas_pagar!inner(id_deuda)').not('cuentas_pagar.id_deuda', 'is', null).not('id_transaccion', 'is', null);
	if (!ePd) for (const p of (pd ?? []) as { id_transaccion: number }[]) pagosDeuda.add(p.id_transaccion);
	const corte = new Map<number, { fecha: string; monto: number }>();
	for (const x of cortes) if (!corte.has(x.id_centro_costo)) corte.set(x.id_centro_costo, { fecha: x.fecha_corte, monto: Number(x.monto) || 0 });
	return {
		txs: txs.map((t) => ({
			id_transaccion: t.id_transaccion,
			fecha: t.fecha,
			tipo: t.tipo ?? '',
			categoria: pagosDeuda.has(t.id_transaccion) && t.tipo === 'egreso' ? 'Préstamo' : t.categoria,
			descripcion: t.descripcion,
			monto: montoSoles(t),
			origen: t.id_centro_costo_origen,
			destino: t.id_centro_costo_destino
		})),
		centros: centros.map((x) => {
			return {
				id: x.id_centro_costo,
				nombre: x.nombre,
				ambito: ambitoDeCentro(x.tipo, x.proyecto?.tipo_venta),
				activo: x.estado === 'activo',
				inicio: x.proyecto?.fecha_inicio_plan ?? null,
				corte: corte.get(x.id_centro_costo) ?? null
			};
		})
	};
}

/** Dónde se guarda la configuración: por obra; una sola para consultoría y otra para corporativo. */
export interface Alcance {
	ambito: Ambito;
	idCentro: number | null;
}
const delAlcance = (q: any, a: Alcance): any => {
	const x = q.eq('ambito', a.ambito);
	return a.idCentro === null ? x.is('id_centro_costo', null) : x.eq('id_centro_costo', a.idCentro);
};

export async function getConfiguracion(client: SupabaseClient, a: Alcance): Promise<Configuracion & { editable: boolean }> {
	const [c, r] = await Promise.all([
		delAlcance(client.from('flujo_concepto').select('id_concepto, clave, grupo, nombre, oculto'), a).order('id_concepto'),
		delAlcance(client.from('flujo_regla').select('entrada, categoria, concepto'), a)
	]);
	if (sinTabla(c.error) || sinTabla(r.error)) return { conceptos: [], reglas: [], asignaciones: new Map(), editable: false };
	if (c.error || r.error) throw c.error ?? r.error;
	const asignaciones = await leerTodo<{ id_transaccion: number; concepto: string }>((x, y) => client.from('flujo_asignacion').select('id_transaccion, concepto').order('id_transaccion').range(x, y));
	return { conceptos: c.data ?? [], reglas: r.data ?? [], asignaciones: new Map(asignaciones.map((x) => [x.id_transaccion, x.concepto])), editable: true };
}

async function exigir(q: PromiseLike<{ data: unknown; error: any }>): Promise<void> {
	const { data, error } = await q;
	if (error) throw error;
	// Sin permiso, la base no da error: simplemente no cambia ninguna fila.
	if (!(data as unknown[] | null)?.length) throw new Error('No se guardó ningún cambio. Puede que no tengas permiso o que otra persona lo haya modificado: actualiza la página.');
}

/** Guarda las filas cambiadas. `antes`: como estaban al abrir; las nuevas llegan con `clave` vacía. */
export async function guardarConceptos(client: SupabaseClient, a: Alcance, cfg: Configuracion, antes: Concepto[], ahora: Concepto[], usuario: string | null): Promise<void> {
	const alcance = { ambito: a.ambito, id_centro_costo: a.idCentro, usuario };
	const previos = new Map(antes.map((x) => [x.clave, x]));
	const guardados = new Map(cfg.conceptos.map((x) => [x.clave ?? `c${x.id_concepto}`, x.id_concepto]));
	const quedan = new Set(ahora.map((x) => x.clave));
	for (const x of ahora) {
		const nombre = x.nombre.trim().slice(0, 80);
		if (!nombre) throw new Error('Cada fila necesita un nombre.');
		const previo = x.clave ? previos.get(x.clave) : undefined;
		if (previo && previo.nombre === nombre && !!previo.oculto === !!x.oculto) continue;
		const datos = { ...alcance, grupo: x.grupo, nombre, oculto: !!x.oculto, updated_at: new Date().toISOString() };
		const id = guardados.get(x.clave);
		if (id) await exigir(client.from('flujo_concepto').update(datos).eq('id_concepto', id).select('id_concepto'));
		else await exigir(client.from('flujo_concepto').insert({ ...datos, clave: x.clave || null }).select('id_concepto'));
	}
	const quitadas = antes.filter((x) => x.propio && !quedan.has(x.clave)).map((x) => guardados.get(x.clave)!);
	if (quitadas.length) await exigir(client.from('flujo_concepto').delete().in('id_concepto', quitadas).select('id_concepto'));
}

/** Mueve un pago a otra fila, o todos los de su categoría (los movidos uno por uno conservan su lugar). */
export async function moverPago(client: SupabaseClient, a: Alcance, tx: TransaccionFlujo, entrada: boolean, concepto: string, todaLaCategoria: boolean, usuario: string | null): Promise<void> {
	const marca = { concepto, usuario, updated_at: new Date().toISOString() };
	if (!todaLaCategoria) {
		await exigir(client.from('flujo_asignacion').upsert({ id_transaccion: tx.id_transaccion, ...marca }).select('id_transaccion'));
		return;
	}
	const categoria = normalizar(tx.categoria);
	const { data, error } = await delAlcance(client.from('flujo_regla').select('id_regla'), a).eq('entrada', entrada).eq('categoria', categoria).maybeSingle();
	if (error) throw error;
	if (data) await exigir(client.from('flujo_regla').update(marca).eq('id_regla', data.id_regla).select('id_regla'));
	else await exigir(client.from('flujo_regla').insert({ ambito: a.ambito, id_centro_costo: a.idCentro, entrada, categoria, ...marca }).select('id_regla'));
	const { error: e2 } = await client.from('flujo_asignacion').delete().eq('id_transaccion', tx.id_transaccion);
	if (e2) throw e2;
}
