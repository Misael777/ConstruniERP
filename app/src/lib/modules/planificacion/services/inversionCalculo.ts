/**
 * Planificación Financiera → Inversiones programadas (Fase 3): cálculos puros, sin base de datos.
 *  - Costo total = suma del costo de sus pasos.
 *  - Plan de pagos de un paso: único (todo en fecha_pago) o en n pagos iguales (mensual o por hito) mes a mes desde
 *    fecha_pago; el último absorbe los centavos.
 *  - Avance (regla C-10, propuesta de P-03): monto pagado de sus Cuentas por Pagar / costo total.
 *  - Estado (C-11): cancelado si así se guardó; completado si todos los pasos están completados; en proceso si algo
 *    se pagó, se generó o se completó; si no, pendiente.
 */
import { sumarMeses } from './deudaCalculo';

export type FrecuenciaPaso = 'unica' | 'por_hito' | 'mensual';
export type EstadoInversion = 'pendiente' | 'en_proceso' | 'completado' | 'cancelado';

export interface PasoBase {
	id_paso: number;
	orden: number;
	costo: number;
	frecuencia: FrecuenciaPaso;
	numero_pagos: number;
	fecha_pago: string | null;
	completado: boolean;
}

export interface InversionBase {
	estado: EstadoInversion;
	pasos: PasoBase[];
}

/** Cuenta por Pagar de un paso. */
export interface PagoPaso {
	id_cuenta_pagar: number;
	id_inversion_paso: number;
	monto_comprometido: number;
	monto_pagado: number;
	fecha_vencimiento: string;
	activo: boolean;
}

export interface PagoPlan {
	numero: number;
	fecha: string;
	monto: number;
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export const costoTotal = (inv: InversionBase) => r2(inv.pasos.reduce((t, p) => t + (Number(p.costo) || 0), 0));

/** Pagos previstos del paso (sin fecha o sin costo no hay plan). */
export function planPagos(p: PasoBase): PagoPlan[] {
	const costo = r2(p.costo);
	if (!p.fecha_pago || costo <= 0) return [];
	const n = p.frecuencia === 'unica' ? 1 : Math.max(1, Math.floor(Number(p.numero_pagos) || 1));
	const cuota = r2(Math.floor((costo / n) * 100) / 100);
	return Array.from({ length: n }, (_, i) => ({
		numero: i + 1,
		fecha: sumarMeses(p.fecha_pago!, i),
		monto: i === n - 1 ? r2(costo - cuota * (n - 1)) : cuota
	}));
}

export const pagosDelPaso = (p: Pick<PasoBase, 'id_paso'>, pagos: PagoPaso[]) => pagos.filter((x) => x.id_inversion_paso === p.id_paso && x.activo);

/** Pagos del plan que aún no tienen Cuenta por Pagar activa con la misma fecha. */
export function pagosPorGenerar(p: PasoBase, pagos: PagoPaso[]): PagoPlan[] {
	const generadas = new Set(pagosDelPaso(p, pagos).map((x) => x.fecha_vencimiento));
	return planPagos(p).filter((x) => !generadas.has(x.fecha));
}

export const pagadoPaso = (p: Pick<PasoBase, 'id_paso'>, pagos: PagoPaso[]) => r2(pagosDelPaso(p, pagos).reduce((t, x) => t + (Number(x.monto_pagado) || 0), 0));
export const pagadoInversion = (inv: InversionBase, pagos: PagoPaso[]) => r2(inv.pasos.reduce((t, p) => t + pagadoPaso(p, pagos), 0));

/** Fracción 0–1 del costo total ya pagado. */
export function avance(inv: InversionBase, pagos: PagoPaso[]): number {
	const c = costoTotal(inv);
	return c > 0 ? Math.min(1, pagadoInversion(inv, pagos) / c) : 0;
}

export function estadoInversion(inv: InversionBase, pagos: PagoPaso[]): EstadoInversion {
	if (inv.estado === 'cancelado') return 'cancelado';
	if (inv.pasos.length && inv.pasos.every((p) => p.completado)) return 'completado';
	if (inv.pasos.some((p) => p.completado || pagosDelPaso(p, pagos).length)) return 'en_proceso';
	return 'pendiente';
}

export const finalizada = (e: EstadoInversion) => e === 'completado' || e === 'cancelado';

export interface ProximoPago {
	fecha: string;
	monto: number;
	id_paso: number;
	generado: boolean;
}

/** Lo que falta pagar del paso: saldo de sus Cuentas por Pagar + pagos del plan aún sin generar. */
export function pendientesPaso(p: PasoBase, pagos: PagoPaso[]): ProximoPago[] {
	if (p.completado) return [];
	const generados = pagosDelPaso(p, pagos)
		.filter((x) => r2(x.monto_comprometido - x.monto_pagado) > 0)
		.map((x) => ({ fecha: x.fecha_vencimiento, monto: r2(x.monto_comprometido - x.monto_pagado), id_paso: p.id_paso, generado: true }));
	const plan = pagosPorGenerar(p, pagos).map((x) => ({ fecha: x.fecha, monto: x.monto, id_paso: p.id_paso, generado: false }));
	return [...generados, ...plan].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** El pago pendiente más cercano (incluye vencidos) de la inversión o del paso. */
export function proximoPago(inv: InversionBase, pagos: PagoPaso[]): ProximoPago | null {
	if (finalizada(estadoInversion(inv, pagos))) return null;
	return inv.pasos.flatMap((p) => pendientesPaso(p, pagos)).sort((a, b) => a.fecha.localeCompare(b.fecha))[0] ?? null;
}

/** Pagos de inversión previstos en el mes 'YYYY-MM' (pendientes, generados o no). */
export function pagosPrevistosMes(inversiones: InversionBase[], pagos: PagoPaso[], mes: string): number {
	let t = 0;
	for (const inv of inversiones) {
		if (estadoInversion(inv, pagos) === 'cancelado') continue;
		for (const p of inv.pasos) for (const x of pendientesPaso(p, pagos)) if (x.fecha.startsWith(mes)) t += x.monto;
	}
	return r2(t);
}
