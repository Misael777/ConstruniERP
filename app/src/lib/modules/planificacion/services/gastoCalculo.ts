/**
 * Planificación Financiera → Gastos (Fase 2): cálculos puros, sin base de datos.
 *  - Sueldos: salen de Personal (remuneración vigente llevada a mes con montoMensual de RRHH). Cuenta solo el personal
 *    de planilla propia que trabaja en el mes; el de subcontratistas se paga por valorizaciones. Los obreros de
 *    construcción civil son costo directo de cada obra (tareo/planilla), así que por defecto no entran como gasto fijo.
 *  - Reparto del personal compartido: si la persona tiene fila en fin_personal_distribucion, su sueldo se reparte por
 *    esos %; si no, va entero al área de su centro de costo.
 *  - Gastos fijos a mano: llevados a mes según su frecuencia y a soles con su tipo de cambio.
 *  - Real del mes (regla C-07): egresos activos del mes por área del centro que paga, sin planillas, préstamos ni cuotas
 *    de deuda ni pagos de inversiones (categoría o Cuenta por Pagar de un paso), ni reparto de utilidades, y sin los pagos a proveedores que ya están como gasto fijo
 *    (así ningún gasto se cuenta dos veces).
 */
import { montoMensual } from '$lib/modules/rrhh/services/dashboardRrhh.service';
import type { Ambito } from './ambito';

export type AreaGasto = Ambito | 'sin';
export const AREAS_GASTO: Ambito[] = ['corporativo', 'consultoria', 'obra'];

export type CategoriaFijo = 'software' | 'servicios' | 'alquiler' | 'gestion_obra' | 'otros';
export type FrecuenciaFijo = 'semanal' | 'quincenal' | 'mensual' | 'trimestral' | 'anual';

export const redondear = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** 'YYYY-MM' → primer y último día del mes. */
export function limitesMes(mes: string): { inicio: string; fin: string } {
	const [a, m] = mes.split('-').map(Number);
	return { inicio: `${mes}-01`, fin: new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10) };
}

/** Monto llevado a mes: semanal × 52/12, quincenal × 2, trimestral ÷ 3, anual ÷ 12. */
export function aMensual(monto: number, frecuencia: string): number {
	const m = Number(monto) || 0;
	switch (frecuencia) {
		case 'semanal':
			return (m * 52) / 12;
		case 'quincenal':
			return m * 2;
		case 'trimestral':
			return m / 3;
		case 'anual':
			return m / 12;
		default:
			return m;
	}
}

// ── Personal ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface PersonaSueldo {
	id_personal: number;
	nombre: string;
	cargo: string | null;
	regimen: string | null;
	vinculo: 'planilla_propia' | 'subcontratista' | null;
	estado: string | null;
	fecha_ingreso: string | null;
	fecha_cese: string | null;
	monto_pago: number | null;
	periodicidad_pago: string | null;
	dias_laborables: number | null;
	/** Área del centro de costo principal (null = centro sin área o sin centro). */
	ambito: Ambito | null;
	centro: string | null;
}

export interface Distribucion {
	id_personal: number;
	pct_corporativo: number;
	pct_consultoria: number;
	pct_obra: number;
}

export const esObrero = (p: Pick<PersonaSueldo, 'regimen'>) => p.regimen === 'construccion_civil';
const esSubcontratista = (p: Pick<PersonaSueldo, 'vinculo' | 'regimen'>) => (p.vinculo ?? (p.regimen === 'subcontrata' ? 'subcontratista' : 'planilla_propia')) === 'subcontratista';

/** ¿Entra su sueldo en los gastos fijos del mes? */
export function cuentaEnMes(p: PersonaSueldo, mes: string, incluirObreros = false): boolean {
	const { inicio, fin } = limitesMes(mes);
	if (p.estado === 'baja' || esSubcontratista(p) || (!incluirObreros && esObrero(p))) return false;
	if (!(Number(p.monto_pago) > 0)) return false;
	return (!p.fecha_ingreso || p.fecha_ingreso <= fin) && (!p.fecha_cese || p.fecha_cese >= inicio);
}

export const sueldoMensual = (p: PersonaSueldo) => redondear(montoMensual(p as any));

/** Lo que pone cada área del sueldo mensual de la persona. */
export function repartoPersona(p: PersonaSueldo, d: Distribucion | null | undefined): Record<AreaGasto, number> {
	const s = sueldoMensual(p);
	const r: Record<AreaGasto, number> = { corporativo: 0, consultoria: 0, obra: 0, sin: 0 };
	if (d) {
		r.corporativo = redondear((s * Number(d.pct_corporativo)) / 100);
		r.consultoria = redondear((s * Number(d.pct_consultoria)) / 100);
		r.obra = redondear(s - r.corporativo - r.consultoria);
	} else r[p.ambito ?? 'sin'] = s;
	return r;
}

/** Errores del reparto (vacío = válido). Mismas reglas que los CHECK de la migración. */
export function validarDistribucion(d: Pick<Distribucion, 'pct_corporativo' | 'pct_consultoria' | 'pct_obra'>): string | null {
	const v = [d.pct_corporativo, d.pct_consultoria, d.pct_obra].map(Number);
	if (v.some((x) => !Number.isFinite(x) || x < 0 || x > 100)) return 'Cada porcentaje va de 0 a 100';
	if (Math.abs(v[0] + v[1] + v[2] - 100) > 0.001) return `Los porcentajes deben sumar 100 (suman ${redondear(v[0] + v[1] + v[2])})`;
	return null;
}

// ── Gastos fijos a mano ───────────────────────────────────────────────────────────────────────────────────────────

export interface GastoFijoBase {
	ambito: Ambito | null;
	categoria: CategoriaFijo;
	frecuencia: FrecuenciaFijo;
	moneda: 'PEN' | 'USD';
	tipo_cambio: number | null;
	monto: number;
	vigente_desde: string;
	vigente_hasta: string | null;
}

export function vigenteEnMes(g: Pick<GastoFijoBase, 'vigente_desde' | 'vigente_hasta'>, mes: string): boolean {
	const { inicio, fin } = limitesMes(mes);
	return g.vigente_desde <= fin && (!g.vigente_hasta || g.vigente_hasta >= inicio);
}

export const fijoMensual = (g: GastoFijoBase) => redondear(aMensual(Number(g.monto) * (g.moneda === 'USD' ? Number(g.tipo_cambio) || 0 : 1), g.frecuencia));

// ── Variables ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface GastoVariableBase {
	ambito: Ambito;
	monto_estimado: number;
}

/** Egreso ya en soles, con el área del centro que paga. */
export interface EgresoMes {
	fecha: string;
	tipo: string;
	categoria: string | null;
	monto: number;
	ambito: Ambito | null;
	/** Centro de costo que recibe el pago (el del proveedor). */
	destino: number | null;
	/** ¿Pagó una cuota de deuda o un pago de inversión (Cuenta por Pagar con id_deuda o id_inversion_paso)? */
	pagoDeuda: boolean;
}

/** Categorías que no son gasto variable: personal, financiamiento, inversiones y reparto de utilidades. */
export const CATEGORIAS_FUERA_DE_VARIABLES = ['Planilla', 'Préstamo', 'Préstamo Otorgado', 'Préstamos otorgado', 'Fraccionamiento', 'Inversión', 'Utilidad', 'Inyecciones', 'Inyección'];

export function realVariables(egresos: EgresoMes[], mes: string, centrosDeFijos: Set<number>): Record<AreaGasto, number> {
	const r: Record<AreaGasto, number> = { corporativo: 0, consultoria: 0, obra: 0, sin: 0 };
	for (const e of egresos) {
		if (e.tipo !== 'egreso' || !e.fecha?.startsWith(mes) || e.pagoDeuda) continue;
		if (CATEGORIAS_FUERA_DE_VARIABLES.includes(e.categoria ?? '')) continue;
		if (e.destino !== null && centrosDeFijos.has(e.destino)) continue;
		r[e.ambito ?? 'sin'] += Number(e.monto) || 0;
	}
	for (const k of Object.keys(r) as AreaGasto[]) r[k] = redondear(r[k]);
	return r;
}

// ── Resumen ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ResumenArea {
	personal: number;
	fijosManual: number;
	totalFijos: number;
	variablesEstimado: number;
	variablesReal: number;
	/** Real − estimado (positivo = se gastó más de lo previsto). */
	diferencia: number;
	total: number;
}

export interface ResumenGastos {
	porArea: Record<AreaGasto, ResumenArea>;
	personal: number;
	fijosManual: number;
	totalFijos: number;
	variablesEstimado: number;
	variablesReal: number;
	total: number;
	/** Personas sin área ni reparto: su sueldo no cae en ningún área. */
	personasSinArea: number;
}

export function resumenGastos(
	personas: PersonaSueldo[],
	distribuciones: Distribucion[],
	fijos: GastoFijoBase[],
	variables: GastoVariableBase[],
	real: Record<AreaGasto, number>,
	mes: string,
	incluirObreros = false
): ResumenGastos {
	const vacio = (): ResumenArea => ({ personal: 0, fijosManual: 0, totalFijos: 0, variablesEstimado: 0, variablesReal: 0, diferencia: 0, total: 0 });
	const porArea: Record<AreaGasto, ResumenArea> = { corporativo: vacio(), consultoria: vacio(), obra: vacio(), sin: vacio() };
	const dist = new Map(distribuciones.map((d) => [d.id_personal, d]));
	let personasSinArea = 0;
	for (const p of personas) {
		if (!cuentaEnMes(p, mes, incluirObreros)) continue;
		const d = dist.get(p.id_personal);
		if (!d && !p.ambito) personasSinArea++;
		const r = repartoPersona(p, d);
		for (const k of Object.keys(r) as AreaGasto[]) porArea[k].personal += r[k];
	}
	for (const g of fijos) if (vigenteEnMes(g, mes)) porArea[g.ambito ?? 'sin'].fijosManual += fijoMensual(g);
	for (const v of variables) porArea[v.ambito].variablesEstimado += Number(v.monto_estimado) || 0;
	for (const k of Object.keys(porArea) as AreaGasto[]) {
		const a = porArea[k];
		a.personal = redondear(a.personal);
		a.fijosManual = redondear(a.fijosManual);
		a.totalFijos = redondear(a.personal + a.fijosManual);
		a.variablesEstimado = redondear(a.variablesEstimado);
		a.variablesReal = redondear(real[k] ?? 0);
		a.diferencia = redondear(a.variablesReal - a.variablesEstimado);
		a.total = redondear(a.totalFijos + a.variablesEstimado);
	}
	const suma = (c: keyof ResumenArea) => redondear((Object.values(porArea) as ResumenArea[]).reduce((t, a) => t + a[c], 0));
	return {
		porArea,
		personal: suma('personal'),
		fijosManual: suma('fijosManual'),
		totalFijos: suma('totalFijos'),
		variablesEstimado: suma('variablesEstimado'),
		variablesReal: suma('variablesReal'),
		total: suma('total'),
		personasSinArea
	};
}

/** Conceptos de la dona «Distribución de gastos fijos + variables». */
export const CONCEPTOS_DISTRIBUCION = [
	{ clave: 'personal', nombre: 'Personal', color: '#1e3a8a' },
	{ clave: 'servicios', nombre: 'Servicios / Operación', color: '#f97316' },
	{ clave: 'gestion_obra', nombre: 'Gestión de obra', color: '#16a34a' },
	{ clave: 'software', nombre: 'Software y otros', color: '#8b5cf6' },
	{ clave: 'variables', nombre: 'Variables estimados', color: '#f59e0b' }
] as const;
export type ConceptoDistribucion = (typeof CONCEPTOS_DISTRIBUCION)[number]['clave'];

export const conceptoDeCategoria = (c: CategoriaFijo): ConceptoDistribucion =>
	c === 'servicios' || c === 'alquiler' ? 'servicios' : c === 'gestion_obra' ? 'gestion_obra' : 'software';

/** Montos por concepto del mes; `area` null = todas. */
export function distribucionConceptos(
	resumen: ResumenGastos,
	fijos: GastoFijoBase[],
	mes: string,
	area: Ambito | null
): Record<ConceptoDistribucion, number> {
	const r: Record<ConceptoDistribucion, number> = { personal: 0, servicios: 0, gestion_obra: 0, software: 0, variables: 0 };
	const areas: AreaGasto[] = area ? [area] : ['corporativo', 'consultoria', 'obra', 'sin'];
	for (const a of areas) {
		r.personal += resumen.porArea[a].personal;
		r.variables += resumen.porArea[a].variablesEstimado;
	}
	for (const g of fijos) if (vigenteEnMes(g, mes) && areas.includes(g.ambito ?? 'sin')) r[conceptoDeCategoria(g.categoria)] += fijoMensual(g);
	for (const k of Object.keys(r) as ConceptoDistribucion[]) r[k] = redondear(r[k]);
	return r;
}
