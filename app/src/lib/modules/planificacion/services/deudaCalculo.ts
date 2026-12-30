/**
 * Planificación Financiera → Deudas: cálculos puros (sin base de datos), probados en deudaCalculo.test.ts.
 *
 * Regla del saldo (hoja «Cálculos» C-01 del plan; pregunta P-01 aún abierta con la clienta): saldo actual =
 * saldo a la fecha de registro − lo pagado en sus cuotas (Cuentas por Pagar con id_deuda). Todo se suma en soles:
 * una deuda en dólares se convierte con su tipo de cambio, y lo pagado ya está en soles en la Cuenta por Pagar.
 *
 * Plan de cuotas: desde el primer vencimiento, cada `frecuencia`, `numero_cuotas` veces (si no se indicó, las que
 * hagan falta para cubrir el saldo, y la última por el resto). Una cuota del plan está «generada» si ya existe una
 * Cuenta por Pagar activa de la deuda con esa fecha de vencimiento.
 */
import type { Ambito } from './ambito';

export type FrecuenciaDeuda = 'semanal' | 'quincenal' | 'mensual' | 'trimestral' | 'unica';
export type PrioridadDeuda = 'alta' | 'media' | 'baja';
export type EstadoDeuda = 'activa' | 'cancelada' | 'refinanciada';
/** Lo que se muestra: el estado guardado más lo calculado. */
export type EstadoVisible = 'activa' | 'vencida' | 'pagada' | 'cancelada' | 'refinanciada' | 'baja';

export interface DeudaBase {
	id_deuda: number;
	moneda: string;
	tipo_cambio: number | null;
	monto_original: number;
	saldo_inicial: number;
	cuota: number;
	frecuencia: FrecuenciaDeuda;
	numero_cuotas: number | null;
	fecha_primer_vencimiento: string;
	estado: EstadoDeuda;
	activo: boolean;
	ambito: Ambito | null;
}

/** Cuenta por Pagar de una deuda (montos en soles, como los guarda Cuentas por Pagar). */
export interface CuotaGenerada {
	id_cuenta_pagar: number;
	id_deuda: number;
	monto_comprometido: number;
	monto_pagado: number;
	saldo_pendiente: number;
	fecha_vencimiento: string | null;
	activo: boolean;
}

export interface CuotaPlan {
	numero: number;
	fecha: string;
	/** En soles. */
	monto: number;
	generada: boolean;
}

/** Tope de seguridad: ninguna deuda real tiene más cuotas (30 años mensuales). */
export const MAX_CUOTAS = 360;

const redondear = (n: number) => Math.round(n * 100) / 100;

/** Factor a soles de la deuda (1 en soles). */
export const factorSoles = (d: Pick<DeudaBase, 'moneda' | 'tipo_cambio'>) => (d.moneda === 'USD' ? Number(d.tipo_cambio) || 0 : 1);
export const enSoles = (d: Pick<DeudaBase, 'moneda' | 'tipo_cambio'>, monto: number) => redondear(Number(monto) * factorSoles(d));

// ── Fechas 'YYYY-MM-DD' sin zona horaria ──
const partes = (f: string) => f.split('-').map(Number) as [number, number, number];
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const diasDelMes = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Suma meses conservando el día; si el mes destino es más corto, queda en su último día (31/01 + 1 = 28 o 29/02). */
export function sumarMeses(fecha: string, n: number): string {
	const [y, m, d] = partes(fecha);
	const total = y * 12 + (m - 1) + n;
	const yy = Math.floor(total / 12);
	const mm = (total % 12) + 1;
	return iso(yy, mm, Math.min(d, diasDelMes(yy, mm)));
}
export function sumarDias(fecha: string, n: number): string {
	const [y, m, d] = partes(fecha);
	const t = new Date(Date.UTC(y, m - 1, d + n));
	return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
export function diasEntre(desde: string, hasta: string): number {
	const [a, b, c] = partes(desde);
	const [x, y, z] = partes(hasta);
	return Math.round((Date.UTC(x, y - 1, z) - Date.UTC(a, b - 1, c)) / 86400000);
}

/** Fecha de la cuota n (0 = primer vencimiento). Quincenal = cada 15 días, igual que Cuentas por Pagar. */
export function fechaCuota(frecuencia: FrecuenciaDeuda, primera: string, n: number): string {
	switch (frecuencia) {
		case 'semanal':
			return sumarDias(primera, 7 * n);
		case 'quincenal':
			return sumarDias(primera, 15 * n);
		case 'trimestral':
			return sumarMeses(primera, 3 * n);
		case 'mensual':
			return sumarMeses(primera, n);
		default:
			return primera;
	}
}

/** Cuántas cuotas tiene el plan. */
export function numeroCuotasPlan(d: Pick<DeudaBase, 'frecuencia' | 'numero_cuotas' | 'saldo_inicial' | 'cuota'>): number {
	if (d.frecuencia === 'unica') return 1;
	if (d.numero_cuotas && d.numero_cuotas > 0) return Math.min(d.numero_cuotas, MAX_CUOTAS);
	const cuota = Number(d.cuota);
	if (!(cuota > 0) || !(Number(d.saldo_inicial) > 0)) return 0;
	return Math.min(Math.ceil(redondear(Number(d.saldo_inicial) / cuota - 1e-9)), MAX_CUOTAS);
}

const fechasGeneradas = (d: Pick<DeudaBase, 'id_deuda'>, cuotas: CuotaGenerada[]) =>
	new Set(cuotas.filter((c) => c.id_deuda === d.id_deuda && c.activo && c.fecha_vencimiento).map((c) => c.fecha_vencimiento as string));

/** Plan completo de cuotas, en soles, marcando las ya generadas. */
export function planCuotas(d: DeudaBase, cuotas: CuotaGenerada[]): CuotaPlan[] {
	const n = numeroCuotasPlan(d);
	const generadas = fechasGeneradas(d, cuotas);
	const cuota = Number(d.cuota);
	const sinNumero = d.frecuencia !== 'unica' && !(d.numero_cuotas && d.numero_cuotas > 0);
	const plan: CuotaPlan[] = [];
	for (let i = 0; i < n; i++) {
		let monto = d.frecuencia === 'unica' && !(d.numero_cuotas && d.numero_cuotas > 0) ? Number(d.saldo_inicial) : cuota;
		// Sin número de cuotas, la última es por lo que falta del saldo.
		if (sinNumero && i === n - 1) monto = redondear(Number(d.saldo_inicial) - cuota * (n - 1));
		const fecha = fechaCuota(d.frecuencia, d.fecha_primer_vencimiento, i);
		plan.push({ numero: i + 1, fecha, monto: enSoles(d, monto), generada: generadas.has(fecha) });
	}
	return plan;
}

const cuotasDe = (d: Pick<DeudaBase, 'id_deuda'>, cuotas: CuotaGenerada[]) => cuotas.filter((c) => c.id_deuda === d.id_deuda && c.activo);

/** Lo pagado (en soles) en las cuotas generadas activas. */
export const pagado = (d: DeudaBase, cuotas: CuotaGenerada[]) => redondear(cuotasDe(d, cuotas).reduce((t, c) => t + Number(c.monto_pagado || 0), 0));

/** Saldo actual en soles (nunca negativo). */
export function saldoActual(d: DeudaBase, cuotas: CuotaGenerada[]): number {
	return Math.max(0, redondear(enSoles(d, d.saldo_inicial) - pagado(d, cuotas)));
}

/** Saldo actual / monto original (0 a 1). */
export function fraccionPendiente(d: DeudaBase, cuotas: CuotaGenerada[]): number {
	const original = enSoles(d, d.monto_original);
	return original > 0 ? saldoActual(d, cuotas) / original : 0;
}

/** Cuotas por pagar: las generadas con saldo y las del plan aún sin generar, ordenadas por fecha. */
export function cuotasPorPagar(d: DeudaBase, cuotas: CuotaGenerada[]): { fecha: string; monto: number; generada: boolean; id_cuenta_pagar?: number }[] {
	if (!d.activo || d.estado !== 'activa') return [];
	const generadas = cuotasDe(d, cuotas)
		.filter((c) => c.fecha_vencimiento && Number(c.saldo_pendiente) > 0.005)
		.map((c) => ({ fecha: c.fecha_vencimiento as string, monto: redondear(Number(c.saldo_pendiente)), generada: true, id_cuenta_pagar: c.id_cuenta_pagar }));
	const delPlan = planCuotas(d, cuotas)
		.filter((p) => !p.generada)
		.map((p) => ({ fecha: p.fecha, monto: p.monto, generada: false }));
	// Lo que falta del plan no puede pasar del saldo: con pagos fuera del plan se recorta desde el final.
	let disponible = redondear(saldoActual(d, cuotas) - generadas.reduce((t, c) => t + c.monto, 0));
	const recortado: typeof delPlan = [];
	for (const p of delPlan) {
		if (disponible <= 0.005) break;
		const monto = redondear(Math.min(p.monto, disponible));
		recortado.push({ ...p, monto });
		disponible = redondear(disponible - monto);
	}
	return [...generadas, ...recortado].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Próxima cuota por pagar (la más antigua pendiente, aunque esté vencida). */
export const proximaCuota = (d: DeudaBase, cuotas: CuotaGenerada[]) => cuotasPorPagar(d, cuotas)[0] ?? null;

/** Próxima cuota que aún no tiene Cuenta por Pagar (la que genera la bandeja). */
export const proximaSinGenerar = (d: DeudaBase, cuotas: CuotaGenerada[]) => cuotasPorPagar(d, cuotas).find((c) => !c.generada) ?? null;

/** ¿Tiene alguna cuota vencida sin pagar? */
export function estaVencida(d: DeudaBase, cuotas: CuotaGenerada[], hoy: string): boolean {
	return cuotasPorPagar(d, cuotas).some((c) => c.fecha < hoy);
}

export function estadoVisible(d: DeudaBase, cuotas: CuotaGenerada[], hoy: string): EstadoVisible {
	if (!d.activo) return 'baja';
	if (d.estado !== 'activa') return d.estado;
	if (saldoActual(d, cuotas) <= 0.005) return 'pagada';
	return estaVencida(d, cuotas, hoy) ? 'vencida' : 'activa';
}

/** Suma de cuotas que vencen en el mes 'YYYY-MM' (generadas o del plan), en soles. */
export function cuotaDelMes(d: DeudaBase, cuotas: CuotaGenerada[], mes: string): number {
	if (!d.activo || d.estado !== 'activa') return 0;
	const generadas = cuotasDe(d, cuotas).filter((c) => (c.fecha_vencimiento ?? '').startsWith(mes));
	const delPlan = cuotasPorPagar(d, cuotas).filter((c) => !c.generada && c.fecha.startsWith(mes));
	return redondear(generadas.reduce((t, c) => t + Number(c.monto_comprometido), 0) + delPlan.reduce((t, c) => t + c.monto, 0));
}

/** Cuotas por pagar entre hoy y hoy + dias (inclusive), de todas las deudas, por fecha. */
export function proximosVencimientos<T extends DeudaBase>(deudas: T[], cuotas: CuotaGenerada[], hoy: string, dias = 30) {
	const limite = sumarDias(hoy, dias);
	return deudas
		.flatMap((d) => cuotasPorPagar(d, cuotas).filter((c) => c.fecha >= hoy && c.fecha <= limite).map((c) => ({ deuda: d, ...c, dias: diasEntre(hoy, c.fecha) })))
		.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export interface ResumenDeudas {
	total: number;
	activas: number;
	cuotasMes: number;
	saldo: number;
	/** saldo / monto original de las deudas activas. */
	fraccionSaldo: number;
	proximos30: number;
	vencido: number;
	vencidas: number;
	porAmbito: Record<Ambito | 'sin', { saldo: number; cantidad: number }>;
}

/** Resumen de la franja: solo deudas activas (no dadas de baja ni canceladas). */
export function resumenDeudas(deudas: DeudaBase[], cuotas: CuotaGenerada[], hoy: string): ResumenDeudas {
	const activas = deudas.filter((d) => d.activo && d.estado === 'activa');
	const mes = hoy.slice(0, 7);
	const porAmbito: ResumenDeudas['porAmbito'] = { corporativo: { saldo: 0, cantidad: 0 }, obra: { saldo: 0, cantidad: 0 }, consultoria: { saldo: 0, cantidad: 0 }, sin: { saldo: 0, cantidad: 0 } };
	let total = 0;
	let saldo = 0;
	let cuotasMes = 0;
	let vencido = 0;
	let vencidas = 0;
	for (const d of activas) {
		const s = saldoActual(d, cuotas);
		total += enSoles(d, d.monto_original);
		saldo += s;
		cuotasMes += cuotaDelMes(d, cuotas, mes);
		const atrasadas = cuotasPorPagar(d, cuotas).filter((c) => c.fecha < hoy);
		if (atrasadas.length) {
			vencidas++;
			vencido += atrasadas.reduce((t, c) => t + c.monto, 0);
		}
		const a = porAmbito[d.ambito ?? 'sin'];
		a.saldo += s;
		a.cantidad++;
	}
	const proximos30 = proximosVencimientos(activas, cuotas, hoy, 30).reduce((t, c) => t + c.monto, 0);
	for (const k of Object.keys(porAmbito) as (keyof typeof porAmbito)[]) porAmbito[k].saldo = redondear(porAmbito[k].saldo);
	return {
		total: redondear(total),
		activas: activas.length,
		cuotasMes: redondear(cuotasMes),
		saldo: redondear(saldo),
		fraccionSaldo: total > 0 ? saldo / total : 0,
		proximos30: redondear(proximos30),
		vencido: redondear(vencido),
		vencidas,
		porAmbito
	};
}
