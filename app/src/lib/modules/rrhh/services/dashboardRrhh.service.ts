/**
 * Recursos Humanos → Dashboard (diseño de la clienta, 17/12/2026). Todo con datos que ya existen en el ERP:
 *  - Colaboradores y planilla: fichas de Personal (personal) y su remuneración vigente (monto_pago / periodicidad).
 *  - Subcontratistas: empresas empleadoras del personal con vínculo "subcontratista" (Personal → Vínculo laboral).
 *  - Contratos: contratos de cada ficha (personal_contrato, con su vencimiento).
 *  - Evaluaciones, Profesional del mes y Desempeño en obra: rrhh_evaluacion.
 *  - Anuncios: los del Dashboard general (anuncios).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { CARGOS_POR_AREA, diasLaborables, vinculoDe, type Personal } from '$lib/modules/personal/services/personal.service';
import { tieneReemplazo } from './contratos.service';

export interface ContratoPersonal {
	id_contrato: number;
	id_personal: number;
	numero: string | null;
	fecha_inicio: string | null;
	fecha_fin: string | null;
	/** Sin la migración 20261219120000: undefined. */
	tipo?: string | null;
}

/** Contratos firmados y sin dar de baja de todas las fichas (paginado por el tope de 1000 filas). */
export async function getContratosPersonal(client: SupabaseClient): Promise<ContratoPersonal[]> {
	const lista: ContratoPersonal[] = [];
	const BASE = 'id_contrato, id_personal, numero, fecha_inicio, fecha_fin';
	let conEstado = true;
	for (let desde = 0; ; desde += 1000) {
		const pedir = () => {
			const q = client.from('personal_contrato').select(conEstado ? `${BASE}, tipo` : BASE);
			return (conEstado ? q.eq('estado', 'activo').eq('firmado', true) : q).order('id_contrato').range(desde, desde + 999);
		};
		let { data, error } = await pedir();
		// Base sin la migración 20261219120000: todos cuentan como firmados y activos.
		if (conEstado && error?.code === '42703') {
			conEstado = false;
			({ data, error } = await pedir());
		}
		if (error) {
			// Base sin la migración 20261125120000 (sin la tabla): el tablero se muestra sin contratos.
			if (error.code === '42P01' || error.code === 'PGRST205') return [];
			throw error;
		}
		lista.push(...((data ?? []) as unknown as ContratoPersonal[]));
		if ((data ?? []).length < 1000) break;
	}
	return lista;
}

/** Último día del mes anterior a `hoy`. */
export function finMesAnterior(hoy: string): string {
	const [a, m] = hoy.split('-').map(Number);
	return new Date(Date.UTC(a, m - 1, 0)).toISOString().slice(0, 10);
}
export const sumarDiasF = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

/** ¿Trabajaba en la fecha? (ingresó antes o ese día y no había cesado). */
export const activoEn = (p: Pick<Personal, 'fecha_ingreso' | 'fecha_cese'>, fecha: string) => (!p.fecha_ingreso || p.fecha_ingreso <= fecha) && (!p.fecha_cese || p.fecha_cese >= fecha);

/** Lo que cuesta al mes la remuneración vigente: diaria × días laborables × 52/12; semanal × 52/12; quincenal × 2. */
export function montoMensual(p: Pick<Personal, 'monto_pago' | 'periodicidad_pago' | 'dias_laborables'>): number {
	const m = Number(p.monto_pago ?? 0);
	if (!m) return 0;
	switch (p.periodicidad_pago) {
		case 'diaria':
			return (m * (p.dias_laborables ?? 6) * 52) / 12;
		case 'semanal':
			return (m * 52) / 12;
		case 'quincenal':
			return m * 2;
		default:
			return m;
	}
}
export const r2 = (n: number) => Math.round(n * 100) / 100;

export type GrupoPlanilla = 'administrativo' | 'ingenieros' | 'arquitectos' | 'obreros' | 'otros';
export const GRUPOS_PLANILLA: { id: GrupoPlanilla; texto: string; color: string }[] = [
	{ id: 'administrativo', texto: 'Personal Administrativo', color: '#3b82f6' },
	{ id: 'ingenieros', texto: 'Ingenieros', color: '#22c55e' },
	{ id: 'arquitectos', texto: 'Arquitectos', color: '#f59e0b' },
	{ id: 'obreros', texto: 'Obreros', color: '#f97316' },
	{ id: 'otros', texto: 'Otros', color: '#8b5cf6' }
];
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const CARGOS_ADMIN = new Set(CARGOS_POR_AREA.find((a) => a.area === 'Administración y corporativo')!.grupos.flatMap((g) => g.cargos.map(sinTildes)));
const CARGOS_OBREROS = new Set(
	CARGOS_POR_AREA.find((a) => a.area === 'Obra')!
		.grupos.filter((g) => g.grupo.startsWith('Personal obrero'))
		.flatMap((g) => g.cargos.map(sinTildes))
);

/** Grupo de la planilla según el cargo (y el régimen de construcción civil para los obreros sin cargo). */
export function grupoPlanilla(p: Pick<Personal, 'cargo' | 'regimen'>): GrupoPlanilla {
	const c = sinTildes(p.cargo ?? '');
	if (c.includes('ingenier')) return 'ingenieros';
	if (c.includes('arquitect')) return 'arquitectos';
	if (CARGOS_OBREROS.has(c) || /^(operario|oficial|ayudante|peon|maestro de obra|capataz)/.test(c) || (!c && p.regimen === 'construccion_civil')) return 'obreros';
	if (CARGOS_ADMIN.has(c) || /(administra|contab|asistente|gerente|recursos humanos|logistic|secretari)/.test(c)) return 'administrativo';
	return 'otros';
}

/** Planilla mensual estimada por grupo (S/ y %). */
export function distribucionPlanilla(personal: Personal[]): { id: GrupoPlanilla; texto: string; color: string; monto: number; pct: number }[] {
	const montos = new Map<GrupoPlanilla, number>();
	for (const p of personal) montos.set(grupoPlanilla(p), (montos.get(grupoPlanilla(p)) ?? 0) + montoMensual(p));
	const total = [...montos.values()].reduce((t, m) => t + m, 0);
	return GRUPOS_PLANILLA.map((g) => {
		const monto = r2(montos.get(g.id) ?? 0);
		return { ...g, monto, pct: total ? Math.round((monto / total) * 100) : 0 };
	});
}

/** Empresas subcontratistas con personal activo en la fecha (nombre o RUC del empleador). */
export function subcontratistasEn(personal: Personal[], fecha: string): Map<string, { nombre: string; trabajadores: Personal[] }> {
	const m = new Map<string, { nombre: string; trabajadores: Personal[] }>();
	for (const p of personal) {
		if (vinculoDe(p) !== 'subcontratista' || !activoEn(p, fecha)) continue;
		const nombre = p.empleador_nombre?.trim() || p.referente_nombre?.trim() || 'Subcontratista sin nombre';
		const clave = p.empleador_ruc?.trim() || sinTildes(nombre);
		const e = m.get(clave) ?? { nombre, trabajadores: [] };
		e.trabajadores.push(p);
		m.set(clave, e);
	}
	return m;
}

/** Contratos vigentes en la fecha (de fichas activas en esa fecha). */
export function contratosVigentesEn(contratos: ContratoPersonal[], personal: Personal[], fecha: string): ContratoPersonal[] {
	const activos = new Set(personal.filter((p) => activoEn(p, fecha)).map((p) => p.id_personal));
	return contratos.filter((c) => activos.has(c.id_personal) && (!c.fecha_inicio || c.fecha_inicio <= fecha) && (!c.fecha_fin || c.fecha_fin >= fecha));
}

/** Contratos que vencen en los próximos `dias` días desde la fecha (incluida) y que aún no tienen otro que los reemplace. */
export function contratosPorVencer(contratos: ContratoPersonal[], personal: Personal[], fecha: string, dias = 30): ContratoPersonal[] {
	const limite = sumarDiasF(fecha, dias);
	return contratosVigentesEn(contratos, personal, fecha)
		.filter((c) => c.fecha_fin && c.fecha_fin <= limite && !tieneReemplazo(c, contratos))
		.sort((a, b) => a.fecha_fin!.localeCompare(b.fecha_fin!));
}

/** Variación porcentual (null si no hay base). */
export const variacion = (actual: number, anterior: number) => (anterior ? ((actual - anterior) / anterior) * 100 : null);
