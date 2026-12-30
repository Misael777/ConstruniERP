/**
 * Planificación Financiera → Inversiones programadas (Fase 3, migración 20261231130000_fin_inversion.sql). Lee y
 * guarda fin_inversion con sus pasos y genera los pagos de cada paso como Cuentas por Pagar normales
 * (cuentas_pagar.id_inversion_paso), que se pagan en Transacciones. Cálculos en inversionCalculo.ts.
 * Dar de baja / restaurar / borrado definitivo según el patrón dar-de-baja del ERP.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { createCuentasPagarRecurrentes, type FechaCuentaRecurrente } from '$lib/modules/cuentas-pagar/services/cuentasPagar.service';
import { ambitoDeCentro, type Ambito } from './ambito';
import { pagosPorGenerar, type EstadoInversion, type FrecuenciaPaso, type PagoPaso, type PasoBase } from './inversionCalculo';

export type AreaInversion = 'tecnologia' | 'marketing_ventas' | 'equipos_computo' | 'capacitacion' | 'topografia' | 'vehiculos' | 'infraestructura' | 'calidad' | 'otros';

/** Área de inversión, con la categoría de gasto (PCGE) de sus Cuentas por Pagar: compras de bienes (60) o servicios (63). */
export const AREAS_INVERSION: { valor: AreaInversion; nombre: string; icono: string; categoria: string }[] = [
	{ valor: 'tecnologia', nombre: 'Tecnología', icono: 'fa-microchip', categoria: '63' },
	{ valor: 'marketing_ventas', nombre: 'Marketing y ventas', icono: 'fa-bullhorn', categoria: '63' },
	{ valor: 'equipos_computo', nombre: 'Equipos de cómputo', icono: 'fa-laptop', categoria: '60' },
	{ valor: 'capacitacion', nombre: 'Capacitación', icono: 'fa-graduation-cap', categoria: '63' },
	{ valor: 'topografia', nombre: 'Topografía', icono: 'fa-ruler-combined', categoria: '60' },
	{ valor: 'vehiculos', nombre: 'Vehículos', icono: 'fa-truck', categoria: '60' },
	{ valor: 'infraestructura', nombre: 'Infraestructura', icono: 'fa-building', categoria: '60' },
	{ valor: 'calidad', nombre: 'Calidad', icono: 'fa-award', categoria: '63' },
	{ valor: 'otros', nombre: 'Otros', icono: 'fa-box', categoria: '63' }
];
export const areaInversion = (a: string) => AREAS_INVERSION.find((x) => x.valor === a) ?? AREAS_INVERSION[8];

export const FRECUENCIAS_PASO: { valor: FrecuenciaPaso; nombre: string }[] = [
	{ valor: 'unica', nombre: 'Pago único' },
	{ valor: 'por_hito', nombre: 'Por hitos' },
	{ valor: 'mensual', nombre: 'Mensual' }
];
export const nombreFrecuenciaPaso = (f: string) => FRECUENCIAS_PASO.find((x) => x.valor === f)?.nombre ?? f;

export const ESTADOS_INVERSION: { valor: EstadoInversion; nombre: string; clase: string }[] = [
	{ valor: 'pendiente', nombre: 'Pendiente', clase: 'bg-slate-100 text-slate-600' },
	{ valor: 'en_proceso', nombre: 'En proceso', clase: 'bg-blue-50 text-blue-700' },
	{ valor: 'completado', nombre: 'Completado', clase: 'bg-green-50 text-green-700' },
	{ valor: 'cancelado', nombre: 'Cancelado', clase: 'bg-red-50 text-red-600' }
];
export const estadoInfo = (e: string) => ESTADOS_INVERSION.find((x) => x.valor === e) ?? ESTADOS_INVERSION[0];

export interface Paso extends PasoBase {
	id_inversion: number;
	descripcion: string;
	id_proveedor: number | null;
	contrato_ref: string | null;
	proveedor: { razon_social: string } | null;
}

export interface Inversion {
	id_inversion: number;
	codigo: string;
	anio_plan: number;
	objetivo: string;
	area_inversion: AreaInversion;
	id_centro_costo: number;
	financiamiento: 'propio' | 'externo';
	id_deuda: number | null;
	fecha_limite: string | null;
	estado: EstadoInversion;
	observacion: string | null;
	activo: boolean;
	centro_costo: { codigo: string; nombre: string } | null;
	ambito: Ambito | null;
	deuda: { codigo: string } | null;
	pasos: Paso[];
}

export interface PagoRealizado {
	id_inversion_paso: number;
	monto: number;
	fecha_pago: string;
}

export interface DatosInversiones {
	inversiones: Inversion[];
	/** Cuentas por Pagar de los pasos. */
	pagos: PagoPaso[];
	/** Pagos ya hechos (estado pagado) de esas Cuentas por Pagar, con su fecha. */
	realizados: PagoRealizado[];
	sinMigracion: boolean;
}

const faltaTabla = (e: { code?: string; message?: string } | null) =>
	!!e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === '42703' || /fin_inversion|id_inversion_paso/.test(e.message ?? ''));

const SELECT_INV = '*, centro_costo(codigo, nombre, tipo, proyecto(tipo_venta)), deuda:fin_deuda(codigo), pasos:fin_inversion_paso(*, proveedor(razon_social))';
const SELECT_PAGO = 'id_cuenta_pagar, id_inversion_paso, monto_comprometido, monto_pagado, fecha_vencimiento, activo, num_documento';

function normalizar(r: any): Inversion {
	const centro = r.centro_costo ?? null;
	const proyecto = Array.isArray(centro?.proyecto) ? centro.proyecto[0] : centro?.proyecto;
	return {
		...r,
		centro_costo: centro ? { codigo: centro.codigo, nombre: centro.nombre } : null,
		ambito: ambitoDeCentro(centro?.tipo, proyecto?.tipo_venta),
		pasos: (r.pasos ?? [])
			.map((p: any) => ({ ...p, costo: Number(p.costo) || 0, numero_pagos: Number(p.numero_pagos) || 1 }))
			.sort((a: Paso, b: Paso) => a.orden - b.orden || a.id_paso - b.id_paso)
	};
}

export async function getInversiones(client: SupabaseClient, soloEliminados = false): Promise<DatosInversiones> {
	const { data, error } = await client.from('fin_inversion').select(SELECT_INV).eq('activo', !soloEliminados).order('anio_plan', { ascending: false }).order('codigo');
	if (error) {
		if (faltaTabla(error)) return { inversiones: [], pagos: [], realizados: [], sinMigracion: true };
		throw error;
	}
	const inversiones = (data ?? []).map(normalizar);
	const idsPasos = inversiones.flatMap((i) => i.pasos.map((p) => p.id_paso));
	let pagos: PagoPaso[] = [];
	let realizados: PagoRealizado[] = [];
	if (idsPasos.length) {
		const { data: c, error: e2 } = await client.from('cuentas_pagar').select(SELECT_PAGO).in('id_inversion_paso', idsPasos).order('fecha_vencimiento');
		if (e2) throw e2;
		pagos = (c ?? []).map((x: any) => ({
			...x,
			monto_comprometido: Number(x.monto_comprometido) || 0,
			monto_pagado: Number(x.monto_pagado) || 0,
			activo: x.activo !== false
		}));
		const activos = pagos.filter((x) => x.activo);
		if (activos.length) {
			const { data: pr, error: e3 } = await client.from('pagos').select('id_cuenta_pagar, monto, fecha_pago').in('id_cuenta_pagar', activos.map((x) => x.id_cuenta_pagar)).eq('estado_pago', 'pagado');
			if (e3) throw e3;
			const pasoDe = new Map(activos.map((x) => [x.id_cuenta_pagar, x.id_inversion_paso]));
			realizados = (pr ?? []).map((x: any) => ({ id_inversion_paso: pasoDe.get(x.id_cuenta_pagar)!, monto: Number(x.monto) || 0, fecha_pago: x.fecha_pago }));
		}
	}
	return { inversiones, pagos, realizados, sinMigracion: false };
}

// ── Guardar ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface PasoPayload {
	id_paso?: number;
	descripcion: string;
	costo: number;
	id_proveedor: number | null;
	contrato_ref: string | null;
	frecuencia: FrecuenciaPaso;
	numero_pagos: number;
	fecha_pago: string | null;
	completado: boolean;
}

export interface InversionPayload {
	anio_plan: number;
	objetivo: string;
	area_inversion: AreaInversion;
	id_centro_costo: number;
	financiamiento: 'propio' | 'externo';
	id_deuda: number | null;
	fecha_limite: string | null;
	estado: 'pendiente' | 'cancelado';
	observacion: string | null;
}

/** Errores por campo (vacío = válido); los de pasos como `paso.N.campo`. Mismas reglas que los CHECK. */
export function validarInversion(p: Partial<InversionPayload>, pasos: Partial<PasoPayload>[]): Record<string, string> {
	const e: Record<string, string> = {};
	if (!p.objetivo?.trim()) e.objetivo = 'Escribe el objetivo';
	if (!p.area_inversion) e.area_inversion = 'Elige el área de inversión';
	if (!p.id_centro_costo) e.id_centro_costo = 'Elige el centro de costo';
	if (!(Number(p.anio_plan) >= 2000 && Number(p.anio_plan) <= 2100)) e.anio_plan = 'Año no válido';
	pasos.forEach((s, i) => {
		if (!s.descripcion?.trim()) e[`paso.${i}.descripcion`] = 'Describe el paso';
		if (!(Number(s.costo) >= 0)) e[`paso.${i}.costo`] = 'Costo no válido';
		const n = Number(s.numero_pagos);
		if (s.frecuencia !== 'unica' && !(Number.isInteger(n) && n >= 1 && n <= 120)) e[`paso.${i}.numero_pagos`] = 'De 1 a 120 pagos';
	});
	return e;
}

const limpiarInv = (p: InversionPayload) => ({
	...p,
	objetivo: p.objetivo.trim(),
	id_deuda: p.financiamiento === 'externo' ? p.id_deuda : null,
	fecha_limite: p.fecha_limite || null,
	observacion: p.observacion?.trim() || null
});
const limpiarPaso = (s: PasoPayload, orden: number, idInversion: number) => ({
	id_inversion: idInversion,
	orden,
	descripcion: s.descripcion.trim(),
	costo: Number(s.costo) || 0,
	id_proveedor: s.id_proveedor || null,
	contrato_ref: s.contrato_ref?.trim() || null,
	frecuencia: s.frecuencia,
	numero_pagos: s.frecuencia === 'unica' ? 1 : Number(s.numero_pagos),
	fecha_pago: s.fecha_pago || null,
	completado: !!s.completado
});

/**
 * Crea o edita la inversión con sus pasos en el orden dado. Un paso quitado se borra, salvo que tenga Cuentas por
 * Pagar activas (entonces no se guarda nada y se avisa).
 */
export async function guardarInversion(
	client: SupabaseClient,
	id: number | null,
	p: InversionPayload,
	pasos: PasoPayload[],
	pagos: PagoPaso[],
	usuario: string | null
): Promise<number> {
	let idInv = id;
	if (id) {
		const quedan = new Set(pasos.map((s) => s.id_paso).filter(Boolean));
		const { data: actuales, error: e0 } = await client.from('fin_inversion_paso').select('id_paso, descripcion').eq('id_inversion', id);
		if (e0) throw e0;
		const quitados = (actuales ?? []).filter((s: any) => !quedan.has(s.id_paso));
		const conPagos = quitados.filter((s: any) => pagos.some((x) => x.id_inversion_paso === s.id_paso && x.activo));
		if (conPagos.length) throw new Error(`No se puede quitar «${conPagos[0].descripcion}»: tiene pagos en Cuentas por Pagar. Dalos de baja allí primero.`);
		const { data, error } = await client.from('fin_inversion').update(limpiarInv(p)).eq('id_inversion', id).select('id_inversion');
		if (error) throw error;
		if (!data?.length) throw new Error('No se guardó: puede que no tengas permiso o que otra persona la haya eliminado.');
		if (quitados.length) {
			const { error: e1 } = await client.from('fin_inversion_paso').delete().in('id_paso', quitados.map((s: any) => s.id_paso));
			if (e1) throw e1;
		}
	} else {
		const { data, error } = await client.from('fin_inversion').insert({ ...limpiarInv(p), usuario_registro: usuario }).select('id_inversion').single();
		if (error) throw error;
		idInv = data.id_inversion;
	}
	for (const [i, s] of pasos.entries()) {
		const fila = limpiarPaso(s, i + 1, idInv!);
		const { error } = s.id_paso
			? await client.from('fin_inversion_paso').update(fila).eq('id_paso', s.id_paso)
			: await client.from('fin_inversion_paso').insert(fila);
		if (error) throw error;
	}
	return idInv!;
}

export async function marcarPaso(client: SupabaseClient, idPaso: number, completado: boolean): Promise<void> {
	const { data, error } = await client.from('fin_inversion_paso').update({ completado }).eq('id_paso', idPaso).select('id_paso');
	if (error) throw error;
	if (!data?.length) throw new Error('No se guardó: puede que no tengas permiso.');
}

export async function darDeBajaInversion(client: SupabaseClient, id: number): Promise<void> {
	const { error } = await client.from('fin_inversion').update({ activo: false }).eq('id_inversion', id);
	if (error) throw error;
}
export async function restaurarInversion(client: SupabaseClient, id: number): Promise<void> {
	const { error } = await client.from('fin_inversion').update({ activo: true }).eq('id_inversion', id);
	if (error) throw error;
}
/** Borrado definitivo (solo administrador, ya dada de baja). No si sus pasos tienen Cuentas por Pagar activas. */
export async function eliminarInversionPermanente(client: SupabaseClient, inv: Inversion, pagos: PagoPaso[]): Promise<void> {
	const ids = new Set(inv.pasos.map((p) => p.id_paso));
	if (pagos.some((x) => ids.has(x.id_inversion_paso) && x.activo))
		throw new Error(`${inv.codigo} tiene pagos en Cuentas por Pagar. Dalos de baja allí antes de eliminarla definitivamente.`);
	const { data, error } = await client.from('fin_inversion').delete().eq('id_inversion', inv.id_inversion).select('id_inversion');
	if (error) throw error;
	if (!data?.length) throw new Error('No se eliminó: solo un administrador puede hacerlo.');
}

// ── Pagos como Cuentas por Pagar ──────────────────────────────────────────────────────────────────────────────────

/**
 * Crea como Cuentas por Pagar los pagos del paso aún sin generar: solo el próximo o todos. Nunca duplica un pago con
 * Cuenta por Pagar activa en la misma fecha. Documento: INV-001 P2-1 (paso 2, pago 1).
 */
export async function generarPagosPaso(
	client: SupabaseClient,
	inv: Inversion,
	paso: Paso,
	pagos: PagoPaso[],
	cuales: 'proximo' | 'todos',
	usuario: string | null
): Promise<number> {
	if (!paso.id_proveedor) throw new Error('El paso no tiene proveedor: edítalo y elige uno para generar sus pagos.');
	if (!paso.fecha_pago) throw new Error('El paso no tiene fecha de pago: edítalo e indica la del primer pago.');
	const pendientes = pagosPorGenerar(paso, pagos);
	const elegidos = cuales === 'proximo' ? pendientes.slice(0, 1) : pendientes;
	if (!elegidos.length) return 0;

	const grupos = new Map<number, typeof elegidos>();
	for (const c of elegidos) grupos.set(c.monto, [...(grupos.get(c.monto) ?? []), c]);
	const numeroDe = new Map(elegidos.map((c) => [c.fecha, c.numero]));
	const doc = (n: number) => (paso.frecuencia === 'unica' ? `${inv.codigo} P${paso.orden}` : `${inv.codigo} P${paso.orden}-${n}`);

	const creadas: number[] = [];
	try {
		for (const [monto, grupo] of grupos) {
			const fechas: FechaCuentaRecurrente[] = grupo.map((c, i) => ({ numero: i + 1, fecha_emision: c.fecha, fecha_vencimiento: c.fecha, fecha_pago_programada: c.fecha }));
			const payload: Record<string, unknown> = {
				id_proveedor: paso.id_proveedor,
				id_centro_costo: inv.id_centro_costo,
				monto_comprometido: monto,
				moneda: 'PEN',
				frecuencia_pago: 'sin_periodicidad',
				categoria_gasto: areaInversion(inv.area_inversion).categoria,
				prioridad: 'media',
				num_documento: inv.codigo,
				fecha_emision: grupo[0].fecha,
				observacion: `Inversión ${inv.codigo} · ${inv.objetivo} · ${paso.descripcion}${paso.contrato_ref ? ` · Contrato: ${paso.contrato_ref}` : ''}`.slice(0, 500)
			};
			const r = await createCuentasPagarRecurrentes(client, payload, usuario, fechas);
			if (!r.success || !r.data) throw new Error(r.message ?? 'No se pudieron crear los pagos');
			const ids = r.data.map((x) => x.id_cuenta_pagar);
			creadas.push(...ids);
			const { error } = await client.from('cuentas_pagar').update({ id_inversion_paso: paso.id_paso }).in('id_cuenta_pagar', ids);
			if (error) throw error;
			await Promise.all(
				r.data.map((x) => client.from('cuentas_pagar').update({ num_documento: doc(numeroDe.get(String(x.fecha_vencimiento)) ?? 1) }).eq('id_cuenta_pagar', x.id_cuenta_pagar))
			);
		}
	} catch (err) {
		// Sin vínculo el pago no se vería en la inversión: se deshace lo creado en este intento.
		if (creadas.length) await client.from('cuentas_pagar').delete().in('id_cuenta_pagar', creadas);
		throw err;
	}
	return creadas.length;
}

// ── Listas para el formulario ─────────────────────────────────────────────────────────────────────────────────────

export async function getDeudasParaFinanciar(client: SupabaseClient): Promise<{ id: number; nombre: string }[]> {
	const { data, error } = await client.from('fin_deuda').select('id_deuda, codigo, destino, proveedor(razon_social)').eq('activo', true).eq('estado', 'activa').order('codigo');
	if (error) return [];
	return (data ?? []).map((d: any) => ({ id: d.id_deuda, nombre: `${d.codigo} · ${d.proveedor?.razon_social ?? ''}${d.destino ? ` · ${d.destino}` : ''}` }));
}
