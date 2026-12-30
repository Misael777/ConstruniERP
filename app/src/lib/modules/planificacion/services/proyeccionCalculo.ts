/**
 * Planificación Financiera → Proyecciones e Inversiones (Fase 6): cálculos puros, sin base de datos.
 *  - C-18 Facturación del año: ingresos (Transacciones tipo ingreso) del año.
 *  - C-19 Utilidad neta = ingresos − egresos del año; margen = utilidad / facturación.
 *  - C-20 Inversión: real = pagos hechos en el año de las inversiones programadas (F3); proyectada = costo total de las
 *    inversiones del año (sin canceladas).
 *  - C-21 Variación vs el año comparado = (año − comparado) / comparado; el margen, en puntos porcentuales.
 * Lo ingresado a mano en fin_plan_anual manda sobre lo calculado, monto por monto (vacío = se calcula; sin inversión
 * total a mano pero con inversión por área a mano, el total es la suma de las áreas). Un año pasado
 * se muestra como ejecutado (real); el actual y los siguientes, como proyectados.
 */
import { costoTotal, estadoInversion, type InversionBase, type PagoPaso } from './inversionCalculo';

export type TipoPlan = 'real' | 'proyectado';
export type Origen = 'manual' | 'erp' | 'escenario' | null;
export type ConceptoEscenario = 'facturacion' | 'utilidad' | 'margen' | 'inversion' | 'roi' | 'punto_equilibrio';
export type ColumnaEscenario = 'conservador' | 'base' | 'agresivo';

export const CONCEPTOS_ESCENARIO: { clave: ConceptoEscenario; nombre: string; unidad: 'soles' | 'pct' }[] = [
	{ clave: 'facturacion', nombre: 'Facturación', unidad: 'soles' },
	{ clave: 'utilidad', nombre: 'Utilidad neta', unidad: 'soles' },
	{ clave: 'margen', nombre: 'Margen neto', unidad: 'pct' },
	{ clave: 'inversion', nombre: 'Inversión total', unidad: 'soles' },
	{ clave: 'roi', nombre: 'ROI esperado', unidad: 'pct' },
	{ clave: 'punto_equilibrio', nombre: 'Punto de equilibrio', unidad: 'soles' }
];
export const COLUMNAS_ESCENARIO: { clave: ColumnaEscenario; nombre: string }[] = [
	{ clave: 'conservador', nombre: 'Conservador' },
	{ clave: 'base', nombre: 'Esperado (base)' },
	{ clave: 'agresivo', nombre: 'Agresivo' }
];

/** Movimiento de Transacciones (en soles). */
export interface Movimiento {
	fecha: string;
	tipo: 'ingreso' | 'egreso';
	monto: number;
}

export interface InversionProy extends InversionBase {
	id_inversion: number;
	anio_plan: number;
	area_inversion: string;
	financiamiento: 'propio' | 'externo';
}

/** Pago hecho (estado pagado) de una Cuenta por Pagar de un paso. */
export interface PagoHecho {
	id_inversion_paso: number;
	monto: number;
	fecha_pago: string;
}

/** Fila de fin_plan_anual (null = se calcula). */
export interface PlanAnual {
	anio: number;
	tipo: TipoPlan;
	facturacion: number | null;
	utilidad_neta: number | null;
	inversion_total: number | null;
	recursos_propios: number | null;
	financiamiento_externo: number | null;
	impacto_ventas_pct: number | null;
	inversion_areas: Record<string, number> | null;
	observacion: string | null;
}

export type Escenario = { anio: number; concepto: ConceptoEscenario } & Record<ColumnaEscenario, number | null>;

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const enAnio = (f: string | null | undefined, anio: number) => !!f && f.slice(0, 4) === String(anio);
const sumar = (destino: Record<string, number>, clave: string, monto: number) => {
	destino[clave] = r2((destino[clave] ?? 0) + monto);
};

export const tipoDelAnio = (anio: number, anioActual: number): TipoPlan => (anio < anioActual ? 'real' : 'proyectado');

export interface CalculoERP {
	ingresos: number;
	egresos: number;
	/** Hay movimientos del año en Transacciones. */
	conMovimientos: boolean;
	inversion: number;
	areas: Record<string, number>;
	propios: number;
	externo: number;
	/** Inversiones (objetivos) del año y áreas distintas. */
	proyectos: number;
	numAreas: number;
}

/** Lo que el ERP sabe del año: movimientos y, según el tipo, pagos hechos (real) o costo planificado (proyectado). */
export function calculoERP(anio: number, tipo: TipoPlan, movs: Movimiento[], inversiones: InversionProy[], pagos: PagoPaso[], hechos: PagoHecho[]): CalculoERP {
	let ingresos = 0;
	let egresos = 0;
	let conMovimientos = false;
	for (const m of movs) {
		if (!enAnio(m.fecha, anio)) continue;
		conMovimientos = true;
		if (m.tipo === 'ingreso') ingresos += m.monto;
		else egresos += m.monto;
	}
	const areas: Record<string, number> = {};
	let propios = 0;
	let externo = 0;
	const vigentes = inversiones.filter((i) => estadoInversion(i, pagos) !== 'cancelado');
	if (tipo === 'real') {
		const invDePaso = new Map<number, InversionProy>();
		for (const i of inversiones) for (const p of i.pasos) invDePaso.set(p.id_paso, i);
		for (const h of hechos) {
			const inv = invDePaso.get(h.id_inversion_paso);
			if (!inv || !enAnio(h.fecha_pago, anio)) continue;
			sumar(areas, inv.area_inversion, h.monto);
			if (inv.financiamiento === 'externo') externo += h.monto;
			else propios += h.monto;
		}
	} else {
		for (const i of vigentes) {
			if (i.anio_plan !== anio) continue;
			const c = costoTotal(i);
			sumar(areas, i.area_inversion, c);
			if (i.financiamiento === 'externo') externo += c;
			else propios += c;
		}
	}
	const delAnio = vigentes.filter((i) => i.anio_plan === anio);
	return {
		ingresos: r2(ingresos),
		egresos: r2(egresos),
		conMovimientos,
		inversion: r2(propios + externo),
		areas,
		propios: r2(propios),
		externo: r2(externo),
		proyectos: delAnio.length,
		numAreas: new Set(delAnio.map((i) => i.area_inversion)).size
	};
}

export interface Valor {
	valor: number | null;
	origen: Origen;
}

export interface PlanCalculado {
	anio: number;
	tipo: TipoPlan;
	facturacion: Valor;
	utilidad: Valor;
	/** Fracción (0.228 = 22.8 %); null si no hay facturación o utilidad. */
	margen: number | null;
	inversion: Valor;
	propios: Valor;
	externo: Valor;
	areas: { valores: Record<string, number>; origen: Origen };
	impactoVentasPct: number | null;
	proyectos: number;
	numAreas: number;
	/** Solo en proyectado: facturación real del año hasta hoy (ERP). */
	realALaFecha: number | null;
}

const manual = (v: number | null | undefined): Valor | null => (v === null || v === undefined ? null : { valor: Number(v), origen: 'manual' });
const erp = (v: number | null): Valor => (v === null ? { valor: null, origen: null } : { valor: v, origen: 'erp' });

/** Valores del plan del año: a mano si se ingresaron; si no, ERP (y, en proyectado, el escenario base). */
export function planDelAnio(anio: number, tipo: TipoPlan, plan: PlanAnual | undefined, calc: CalculoERP, escenarios: Escenario[]): PlanCalculado {
	const base = (c: ConceptoEscenario): Valor | null => {
		const v = escenarios.find((e) => e.anio === anio && e.concepto === c)?.base;
		return v === null || v === undefined ? null : { valor: Number(v), origen: 'escenario' };
	};
	let facturacion: Valor;
	let utilidad: Valor;
	if (tipo === 'real') {
		facturacion = manual(plan?.facturacion) ?? erp(calc.conMovimientos ? calc.ingresos : null);
		utilidad = manual(plan?.utilidad_neta) ?? erp(calc.conMovimientos ? r2(calc.ingresos - calc.egresos) : null);
	} else {
		facturacion = manual(plan?.facturacion) ?? base('facturacion') ?? { valor: null, origen: null };
		utilidad = manual(plan?.utilidad_neta) ?? base('utilidad') ?? { valor: null, origen: null };
	}
	const areasManual = plan?.inversion_areas && Object.keys(plan.inversion_areas).length ? plan.inversion_areas : null;
	// Sin total a mano pero con áreas a mano: el total es la suma de esas áreas.
	const sumaAreas = areasManual ? r2(Object.values(areasManual).reduce((s, v) => s + (Number(v) || 0), 0)) : null;
	const inversion = manual(plan?.inversion_total) ?? manual(sumaAreas) ?? erp(calc.inversion);
	const propios = manual(plan?.recursos_propios) ?? erp(calc.propios);
	const externo = manual(plan?.financiamiento_externo) ?? erp(calc.externo);
	return {
		anio,
		tipo,
		facturacion,
		utilidad,
		margen: facturacion.valor && utilidad.valor !== null ? utilidad.valor / facturacion.valor : null,
		inversion,
		propios,
		externo,
		areas: areasManual ? { valores: Object.fromEntries(Object.entries(areasManual).map(([k, v]) => [k, Number(v) || 0])), origen: 'manual' } : { valores: calc.areas, origen: 'erp' },
		impactoVentasPct: plan?.impacto_ventas_pct ?? null,
		proyectos: calc.proyectos,
		numAreas: areasManual ? Object.values(areasManual).filter((v) => Number(v) > 0).length : calc.numAreas,
		realALaFecha: tipo === 'proyectado' && calc.conMovimientos ? calc.ingresos : null
	};
}

/** (actual − anterior) / anterior; null si no se puede comparar. */
export function variacion(actual: number | null, anterior: number | null): number | null {
	if (actual === null || anterior === null || anterior === 0) return null;
	return (actual - anterior) / Math.abs(anterior);
}

/** Diferencia de márgenes en puntos porcentuales (0.243 vs 0.228 → 1.5). */
export function puntos(actual: number | null, anterior: number | null): number | null {
	if (actual === null || anterior === null) return null;
	return Math.round((actual - anterior) * 1000) / 10;
}

export interface FilaArea {
	area: string;
	monto: number;
	/** Fracción del total (0–1). */
	pct: number;
}

/** Distribución de la inversión por área, en el orden dado (las áreas sin monto se incluyen con 0). */
export function distribucion(areas: Record<string, number>, orden: string[]): { filas: FilaArea[]; total: number } {
	const claves = [...orden, ...Object.keys(areas).filter((k) => !orden.includes(k))];
	const total = r2(claves.reduce((s, k) => s + (Number(areas[k]) || 0), 0));
	return { filas: claves.map((k) => ({ area: k, monto: r2(areas[k] ?? 0), pct: total > 0 ? (Number(areas[k]) || 0) / total : 0 })), total };
}

/** Comparativo por área de dos años: solo las áreas con monto en alguno. */
export function comparativoAreas(a: Record<string, number>, b: Record<string, number>, orden: string[]): { area: string; a: number; b: number }[] {
	const claves = [...orden, ...[...Object.keys(a), ...Object.keys(b)].filter((k) => !orden.includes(k))];
	return [...new Set(claves)].map((k) => ({ area: k, a: r2(a[k] ?? 0), b: r2(b[k] ?? 0) })).filter((x) => x.a > 0 || x.b > 0);
}

/** Tabla de escenarios del año. El margen vacío se calcula con utilidad / facturación de la misma columna (en %). */
export function tablaEscenarios(escenarios: Escenario[], anio: number): Record<ConceptoEscenario, Record<ColumnaEscenario, number | null>> {
	const t = {} as Record<ConceptoEscenario, Record<ColumnaEscenario, number | null>>;
	for (const c of CONCEPTOS_ESCENARIO) {
		const fila = escenarios.find((e) => e.anio === anio && e.concepto === c.clave);
		t[c.clave] = { conservador: fila?.conservador ?? null, base: fila?.base ?? null, agresivo: fila?.agresivo ?? null };
	}
	for (const col of COLUMNAS_ESCENARIO) {
		const f = t.facturacion[col.clave];
		const u = t.utilidad[col.clave];
		if (t.margen[col.clave] === null && f && u !== null) t.margen[col.clave] = Math.round((u / f) * 1000) / 10;
	}
	return t;
}

export const hayEscenarios = (escenarios: Escenario[], anio: number) =>
	escenarios.some((e) => e.anio === anio && COLUMNAS_ESCENARIO.some((c) => e[c.clave] !== null));

/** Recursos propios y financiamiento externo con su parte del total. */
export function financiamiento(plan: PlanCalculado): { propios: number; externo: number; total: number; pctPropios: number; pctExterno: number } {
	const propios = plan.propios.valor ?? 0;
	const externo = plan.externo.valor ?? 0;
	const total = r2(propios + externo);
	return { propios, externo, total, pctPropios: total > 0 ? propios / total : 0, pctExterno: total > 0 ? externo / total : 0 };
}

/** Errores por campo de un plan a mano (mismas reglas que los CHECK). */
export function validarPlan(p: Partial<Record<'facturacion' | 'inversion_total' | 'recursos_propios' | 'financiamiento_externo', number | null>>, areas: Record<string, number | null>): Record<string, string> {
	const e: Record<string, string> = {};
	for (const k of ['facturacion', 'inversion_total', 'recursos_propios', 'financiamiento_externo'] as const) {
		const v = p[k];
		if (v !== null && v !== undefined && !(Number(v) >= 0)) e[k] = 'Debe ser 0 o más';
	}
	for (const [k, v] of Object.entries(areas)) if (v !== null && v !== undefined && !(Number(v) >= 0)) e[`area.${k}`] = 'Debe ser 0 o más';
	return e;
}
