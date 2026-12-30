/**
 * Planificación Financiera → Proyecciones e Inversiones (Fase 6, migración 20261231150000_fin_proyecciones.sql). Lee
 * el plan anual y los escenarios, los movimientos de Transacciones y las inversiones programadas (F3), y guarda lo
 * ingresado a mano. Los cálculos están en proyeccionCalculo.ts; el Excel, en exportarProyeccionesXLSX.
 */
import ExcelJS from 'exceljs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { COLUMNAS_MONEDA, montoSoles } from '$lib/shared/moneda';
import { arrayBufferToBase64 } from '$lib/shared/base64';
import { guardarArchivoBinario } from '$lib/shared/saveFile';
import { getInversiones, type DatosInversiones } from './inversiones.service';
import { leerTodo } from './metas.service';
import type { ColumnaEscenario, ConceptoEscenario, Escenario, Movimiento, PlanAnual, TipoPlan } from './proyeccionCalculo';

export interface DatosProyecciones {
	planes: PlanAnual[];
	escenarios: Escenario[];
	movimientos: Movimiento[];
	inversiones: DatosInversiones;
	/** Falta la migración de Proyecciones en esta base (no hay plan a mano ni escenarios). */
	sinMigracion: boolean;
}

const faltaTabla = (e: { code?: string; message?: string } | null) =>
	!!e && (e.code === '42P01' || e.code === 'PGRST205' || /fin_plan_anual|fin_escenario/.test(e.message ?? ''));

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));

export async function getDatosProyecciones(client: SupabaseClient): Promise<DatosProyecciones> {
	const [planesR, escR, txs, inversiones] = await Promise.all([
		client.from('fin_plan_anual').select('*').order('anio'),
		client.from('fin_escenario').select('*').order('anio'),
		leerTodo<any>((a, b) =>
			client
				.from('transaccion')
				.select(`id_transaccion, fecha, tipo, monto_total, ${COLUMNAS_MONEDA}`)
				.eq('estado', 'activo')
				.in('tipo', ['ingreso', 'egreso'])
				.order('id_transaccion')
				.range(a, b)
		),
		getInversiones(client)
	]);
	for (const r of [planesR, escR]) if (r.error && !faltaTabla(r.error)) throw r.error;
	const sinMigracion = !!(planesR.error || escR.error);

	const planes: PlanAnual[] = ((planesR.data ?? []) as any[]).map((p) => ({
		anio: p.anio,
		tipo: p.tipo,
		facturacion: num(p.facturacion),
		utilidad_neta: num(p.utilidad_neta),
		inversion_total: num(p.inversion_total),
		recursos_propios: num(p.recursos_propios),
		financiamiento_externo: num(p.financiamiento_externo),
		impacto_ventas_pct: num(p.impacto_ventas_pct),
		inversion_areas: p.inversion_areas ?? null,
		observacion: p.observacion ?? null
	}));
	const escenarios: Escenario[] = ((escR.data ?? []) as any[]).map((e) => ({
		anio: e.anio,
		concepto: e.concepto,
		conservador: num(e.conservador),
		base: num(e.base),
		agresivo: num(e.agresivo)
	}));
	const movimientos: Movimiento[] = txs.filter((t) => t.fecha).map((t) => ({ fecha: t.fecha, tipo: t.tipo, monto: montoSoles(t) }));
	return { planes, escenarios, movimientos, inversiones, sinMigracion };
}

export interface PlanPayload {
	facturacion: number | null;
	utilidad_neta: number | null;
	inversion_total: number | null;
	recursos_propios: number | null;
	financiamiento_externo: number | null;
	impacto_ventas_pct: number | null;
	inversion_areas: Record<string, number> | null;
	observacion: string | null;
}

/** Guarda el plan a mano del año. Si todo queda vacío, borra la fila (el plan vuelve a calcularse con el ERP). */
export async function guardarPlan(client: SupabaseClient, anio: number, tipo: TipoPlan, p: PlanPayload, usuario: string | null): Promise<void> {
	const areas = p.inversion_areas && Object.keys(p.inversion_areas).length ? p.inversion_areas : null;
	const fila = { ...p, inversion_areas: areas, observacion: p.observacion?.trim() || null };
	const vacio = Object.entries(fila).every(([, v]) => v === null);
	if (vacio) {
		const { error } = await client.from('fin_plan_anual').delete().eq('anio', anio).eq('tipo', tipo);
		if (error) throw error;
		return;
	}
	const { data, error } = await client
		.from('fin_plan_anual')
		.upsert({ anio, tipo, ...fila, usuario_registro: usuario }, { onConflict: 'anio,tipo' })
		.select('anio');
	if (error) throw error;
	if (!data?.length) throw new Error('No se guardó: puede que no tengas permiso.');
}

export type FilaEscenario = { concepto: ConceptoEscenario } & Record<ColumnaEscenario, number | null>;

/** Guarda los escenarios del año; un concepto sin ningún valor se borra. */
export async function guardarEscenarios(client: SupabaseClient, anio: number, filas: FilaEscenario[], usuario: string | null): Promise<void> {
	const llenas = filas.filter((f) => f.conservador !== null || f.base !== null || f.agresivo !== null);
	const vacias = filas.filter((f) => !llenas.includes(f)).map((f) => f.concepto);
	if (vacias.length) {
		const { error } = await client.from('fin_escenario').delete().eq('anio', anio).in('concepto', vacias);
		if (error) throw error;
	}
	if (llenas.length) {
		const { data, error } = await client
			.from('fin_escenario')
			.upsert(llenas.map((f) => ({ anio, ...f, usuario_registro: usuario })), { onConflict: 'anio,concepto' })
			.select('concepto');
		if (error) throw error;
		if ((data?.length ?? 0) < llenas.length) throw new Error('No se guardó: puede que no tengas permiso.');
	}
}

// ── Exportar ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface HojaExport {
	nombre: string;
	columnas: { titulo: string; ancho: number; formato?: 'soles' | 'pct' | 'texto' }[];
	filas: (string | number | null)[][];
}

/** Arma el .xlsx con las hojas ya calculadas en pantalla y lo guarda (diálogo en la app, descarga en el navegador). */
export async function exportarProyeccionesXLSX(hojas: HojaExport[], nombre: string): Promise<void> {
	const wb = new ExcelJS.Workbook();
	for (const h of hojas) {
		const ws = wb.addWorksheet(h.nombre);
		ws.columns = h.columnas.map((c) => ({ header: c.titulo, width: c.ancho }));
		ws.getRow(1).font = { bold: true, name: 'Arial' };
		ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
		for (const f of h.filas) ws.addRow(f);
		h.columnas.forEach((c, i) => {
			const col = ws.getColumn(i + 1);
			if (c.formato === 'soles') col.numFmt = '"S/" #,##0.00;-"S/" #,##0.00;"-"';
			if (c.formato === 'pct') col.numFmt = '0.0%';
		});
		ws.eachRow((row) => row.eachCell((cell) => (cell.font = { ...(cell.font ?? {}), name: 'Arial' })));
	}
	const buffer = await wb.xlsx.writeBuffer();
	await guardarArchivoBinario(arrayBufferToBase64(buffer as ArrayBuffer), nombre, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
