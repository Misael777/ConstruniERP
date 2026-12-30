/**
 * Planificación Financiera → Metas de ingresos (Fase 5): lee metas, proyectos, ingresos de Transacciones y cuotas de
 * Cuentas por Cobrar, y guarda las metas y la fecha de entrega de un proyecto. Los cálculos están en metaCalculo.ts.
 * Migración: 20261231140000_fin_metas.sql (fin_meta_ingreso y proyecto.fecha_entrega).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { COLUMNAS_MONEDA, montoSoles } from '$lib/shared/moneda';
import { ambitoDeCentro } from './ambito';
import type { CuotaCobro, IngresoMeta, Linea, MetaIngreso, Montos, Periodicidad, ProyectoMeta } from './metaCalculo';

export interface DatosMetas {
	metas: MetaIngreso[];
	proyectos: ProyectoMeta[];
	ingresos: IngresoMeta[];
	cuotas: CuotaCobro[];
	/** Falta la migración de Metas en esta base (no hay metas ni fecha de entrega). */
	sinMigracion: boolean;
}

const faltaTabla = (e: { code?: string; message?: string } | null) =>
	!!e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === '42703' || /fin_meta_ingreso|fecha_entrega/.test(e.message ?? ''));

export async function leerTodo<T>(consulta: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: any }>): Promise<T[]> {
	const filas: T[] = [];
	for (let desde = 0; ; desde += 1000) {
		const { data, error } = await consulta(desde, desde + 999);
		if (error) throw error;
		const lote = (data ?? []) as T[];
		filas.push(...lote);
		if (lote.length < 1000) return filas;
	}
}

const uno = <T>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? (x[0] ?? null) : (x ?? null));
const aLinea = (a: string | null | undefined): Linea | null => (a === 'obra' || a === 'consultoria' ? a : null);

const COLUMNAS_PROYECTO = 'id_proyecto, nombre_proyecto, tipo_venta, estado_proyecto, precio_venta, fecha_inicio_plan, created_at, cliente(nombre)';

export async function getDatosMetas(client: SupabaseClient): Promise<DatosMetas> {
	let sinMigracion = false;
	const leerProyectos = (columnas: string) => leerTodo<any>((a, b) => client.from('proyecto').select(columnas).order('id_proyecto').range(a, b));

	const [metasR, proyectosR, centros, txs, cobros] = await Promise.all([
		client.from('fin_meta_ingreso').select('*').order('periodo_inicio', { ascending: false }),
		leerProyectos(`${COLUMNAS_PROYECTO}, fecha_entrega`).catch(async (e) => {
			if (!faltaTabla(e)) throw e;
			sinMigracion = true;
			return leerProyectos(COLUMNAS_PROYECTO);
		}),
		leerTodo<any>((a, b) => client.from('centro_costo').select('id_centro_costo, tipo, id_proyecto, proyecto(tipo_venta)').order('id_centro_costo').range(a, b)),
		leerTodo<any>((a, b) =>
			client
				.from('transaccion')
				.select(`id_transaccion, fecha, categoria, monto_total, id_centro_costo_destino, ${COLUMNAS_MONEDA}`)
				.eq('estado', 'activo')
				.eq('tipo', 'ingreso')
				.order('id_transaccion')
				.range(a, b)
		),
		leerTodo<any>((a, b) =>
			client
				.from('cobros')
				.select('id_cobro, monto, fecha_cobro, estado_cobro, cuentas_cobrar!inner(num_documento, moneda, tipo_cambio, activo, id_proyecto, id_centro_costo, cliente(nombre), proyecto(nombre_proyecto, tipo_venta))')
				.neq('cuentas_cobrar.activo', false)
				.order('id_cobro')
				.range(a, b)
		)
	]);
	if (metasR.error && !faltaTabla(metasR.error)) throw metasR.error;
	if (metasR.error) sinMigracion = true;

	const centroPorId = new Map(
		centros.map((c) => [c.id_centro_costo as number, { linea: aLinea(ambitoDeCentro(c.tipo, uno<any>(c.proyecto)?.tipo_venta)), id_proyecto: (c.id_proyecto as number | null) ?? null }])
	);

	const proyectos: ProyectoMeta[] = proyectosR.map((p) => ({
		id_proyecto: p.id_proyecto,
		nombre: p.nombre_proyecto ?? `Proyecto ${p.id_proyecto}`,
		cliente: uno<any>(p.cliente)?.nombre ?? null,
		linea: aLinea(p.tipo_venta),
		estado: p.estado_proyecto,
		precio_venta: Number(p.precio_venta) || 0,
		fecha_venta: (p.fecha_inicio_plan ?? p.created_at ?? null)?.slice(0, 10) ?? null,
		fecha_entrega: p.fecha_entrega ?? null
	}));

	const ingresos: IngresoMeta[] = txs
		.filter((t) => t.fecha)
		.map((t) => {
			const c = t.id_centro_costo_destino ? centroPorId.get(t.id_centro_costo_destino) : undefined;
			return { id_transaccion: t.id_transaccion, fecha: t.fecha, categoria: t.categoria, monto: montoSoles(t), linea: c?.linea ?? null, id_proyecto: c?.id_proyecto ?? null };
		});

	const cuotas: CuotaCobro[] = cobros
		.filter((c) => c.fecha_cobro)
		.map((c) => {
			const cxc = uno<any>(c.cuentas_cobrar);
			const proyecto = uno<any>(cxc?.proyecto);
			const centro = cxc?.id_centro_costo ? centroPorId.get(cxc.id_centro_costo) : undefined;
			const usd = ['USD', 'dolares'].includes(cxc?.moneda ?? '') && Number(cxc?.tipo_cambio) > 0;
			const monto = (Number(c.monto) || 0) * (usd ? Number(cxc.tipo_cambio) : 1);
			return {
				id_cobro: c.id_cobro,
				fecha: c.fecha_cobro,
				monto: Math.round(monto * 100) / 100,
				cobrado: c.estado_cobro === 'cobrado',
				linea: centro?.linea ?? aLinea(proyecto?.tipo_venta),
				id_proyecto: cxc?.id_proyecto ?? centro?.id_proyecto ?? null,
				proyecto: proyecto?.nombre_proyecto ?? null,
				cliente: uno<any>(cxc?.cliente)?.nombre ?? null,
				documento: cxc?.num_documento ?? null
			};
		});

	const metas: MetaIngreso[] = ((metasR.data ?? []) as any[]).map((m) => ({
		id_meta: m.id_meta,
		linea: m.linea,
		periodicidad: m.periodicidad,
		periodo_inicio: m.periodo_inicio,
		ventas: Number(m.meta_ventas) || 0,
		adelantos: Number(m.meta_adelantos) || 0,
		avance: Number(m.meta_avance) || 0,
		entregados: Number(m.meta_entregados) || 0,
		observacion: m.observacion,
		usuario_registro: m.usuario_registro,
		updated_at: m.updated_at
	}));

	return { metas, proyectos, ingresos, cuotas, sinMigracion };
}

export interface MetaPayload extends Montos {
	linea: Linea;
	periodicidad: Periodicidad;
	periodo_inicio: string;
	observacion: string | null;
}

const columnas = (p: MetaPayload) => ({
	linea: p.linea,
	periodicidad: p.periodicidad,
	periodo_inicio: p.periodo_inicio,
	meta_ventas: Number(p.ventas) || 0,
	meta_adelantos: Number(p.adelantos) || 0,
	meta_avance: Number(p.avance) || 0,
	meta_entregados: Number(p.entregados) || 0,
	observacion: p.observacion?.trim() || null
});

/** Crea o reemplaza la meta de (línea, periodicidad, periodo). */
export async function guardarMeta(client: SupabaseClient, p: MetaPayload, usuario: string | null): Promise<void> {
	const { error } = await client.from('fin_meta_ingreso').upsert({ ...columnas(p), usuario_registro: usuario }, { onConflict: 'linea,periodicidad,periodo_inicio' });
	if (error) throw error;
}

export async function eliminarMeta(client: SupabaseClient, id: number): Promise<void> {
	const { error } = await client.from('fin_meta_ingreso').delete().eq('id_meta', id);
	if (error) throw error;
}

/** Marca (fecha) o desmarca (null) la entrega de un proyecto. */
export async function marcarEntrega(client: SupabaseClient, idProyecto: number, fecha: string | null): Promise<void> {
	const { error } = await client.from('proyecto').update({ fecha_entrega: fecha }).eq('id_proyecto', idProyecto);
	if (error) {
		if (faltaTabla(error)) throw new Error('Falta la migración 20261231140000_fin_metas.sql en esta base (columna proyecto.fecha_entrega).');
		throw error;
	}
}
