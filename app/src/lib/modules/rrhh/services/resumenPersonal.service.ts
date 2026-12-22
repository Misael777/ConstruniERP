/**
 * Recursos Humanos → Personal → Resumen (diseño de la clienta, 17/12/2026). Cálculos sobre las fichas de Personal:
 *  - Tipo de personal: Obra, Consultoría o Corporativo según su obra o área principal (sin centro = Corporativo).
 *  - Área del centro: Obra / Consultoría / Corporativo (como en Empleados y Evaluaciones).
 *  - Profesión: por el cargo (palabras clave), para el gráfico "Distribución por Profesión".
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { esCentroObra } from '$lib/modules/asistencia/services/tareo.service';
import { CARGOS_POR_AREA, etiquetaCategoria, usaCategoria, type Personal } from '$lib/modules/personal/services/personal.service';
import type { ContratoPersonal } from './dashboardRrhh.service';

export interface CentroInfo {
	id_centro_costo: number;
	codigo: string;
	nombre: string;
	tipo: string | null;
	proyecto: { nombre_proyecto: string | null; tipo_venta: string | null } | null;
}

/** Centros de costo (con su proyecto y tipo de venta) de los ids indicados, en lotes. */
export async function getCentrosInfo(client: SupabaseClient, ids: number[]): Promise<Map<number, CentroInfo>> {
	const m = new Map<number, CentroInfo>();
	const unicos = [...new Set(ids)];
	for (let i = 0; i < unicos.length; i += 300) {
		const { data, error } = await client
			.from('centro_costo')
			.select('id_centro_costo, codigo, nombre, tipo, proyecto(nombre_proyecto, tipo_venta)')
			.in('id_centro_costo', unicos.slice(i, i + 300));
		if (error) throw error;
		for (const c of data ?? []) {
			const pr = Array.isArray((c as any).proyecto) ? (c as any).proyecto[0] : (c as any).proyecto;
			m.set(c.id_centro_costo as number, { ...(c as any), proyecto: pr ?? null });
		}
	}
	return m;
}

export const nombreDeCentro = (c: CentroInfo | null | undefined) => (c ? c.proyecto?.nombre_proyecto?.trim() || c.nombre : '');

export type AreaPersonal = 'Obra' | 'Consultoría' | 'Corporativo';
export function areaDeCentro(c: CentroInfo | null | undefined): AreaPersonal {
	if (!c) return 'Corporativo';
	if (esCentroObra(c)) return 'Obra';
	if (c.tipo === 'consultoria' || (c.tipo === 'proyecto' && c.proyecto?.tipo_venta === 'consultoria')) return 'Consultoría';
	return 'Corporativo';
}

/** Ticket #177: Obra, Consultoría o Corporativo, con la misma regla que el área de su centro principal. */
export type TipoPersonal = 'obra' | 'consultoria' | 'corporativo';
const TIPO_DE_AREA: Record<AreaPersonal, TipoPersonal> = { Obra: 'obra', Consultoría: 'consultoria', Corporativo: 'corporativo' };
export const tipoPersonal = (p: Pick<Personal, 'id_centro_costo'>, centros: Map<number, CentroInfo>): TipoPersonal =>
	TIPO_DE_AREA[areaDeCentro(p.id_centro_costo ? centros.get(p.id_centro_costo) : null)];

export type EstadoFicha = 'activo' | 'cesado' | 'por_ingresar';
export const ESTADOS_FICHA: Record<EstadoFicha, { texto: string; clase: string }> = {
	activo: { texto: 'Activo', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
	por_ingresar: { texto: 'Por ingresar', clase: 'bg-blue-50 text-blue-700 border-blue-200' },
	cesado: { texto: 'Cesado', clase: 'bg-slate-100 text-slate-600 border-slate-200' }
};
export function estadoFicha(p: Pick<Personal, 'fecha_ingreso' | 'fecha_cese'>, hoy: string): EstadoFicha {
	if (p.fecha_cese && p.fecha_cese < hoy) return 'cesado';
	if (p.fecha_ingreso && p.fecha_ingreso > hoy) return 'por_ingresar';
	return 'activo';
}

/** Cargo a mostrar: el de la ficha; si no tiene, la especialidad (obreros). */
export const cargoDe = (p: Pick<Personal, 'cargo' | 'categoria' | 'regimen'>) =>
	p.cargo?.trim() || (usaCategoria(p.regimen) ? etiquetaCategoria(p.categoria) : '') || '';

export type Profesion = 'civiles' | 'arquitectos' | 'estructurales' | 'sanitarios' | 'electricos' | 'topografos' | 'administrativos' | 'obreros' | 'otros';
export const PROFESIONES: { id: Profesion; texto: string; color: string }[] = [
	{ id: 'civiles', texto: 'Ingenieros Civiles', color: '#3b82f6' },
	{ id: 'arquitectos', texto: 'Arquitectos', color: '#22c55e' },
	{ id: 'estructurales', texto: 'Ing. Estructurales', color: '#f59e0b' },
	{ id: 'sanitarios', texto: 'Ing. Sanitarios', color: '#06b6d4' },
	{ id: 'electricos', texto: 'Ing. Eléctricos', color: '#a855f7' },
	{ id: 'topografos', texto: 'Topógrafos', color: '#ec4899' },
	{ id: 'administrativos', texto: 'Administrativos', color: '#64748b' },
	{ id: 'obreros', texto: 'Personal Obrero', color: '#f97316' },
	{ id: 'otros', texto: 'Otros', color: '#cbd5e1' }
];
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const CARGOS_ADMIN = new Set(CARGOS_POR_AREA.find((a) => a.area === 'Administración y corporativo')!.grupos.flatMap((g) => g.cargos.map(sinTildes)));

/** Profesión según el cargo. Los ingenieros sin especialidad de diseño (residente, de campo, de calidad…) cuentan como civiles. */
export function profesionDe(p: Pick<Personal, 'cargo' | 'regimen' | 'categoria'>): Profesion {
	const c = sinTildes(p.cargo ?? '');
	if (/estructur/.test(c) && /ingenier/.test(c)) return 'estructurales';
	if (/sanitari/.test(c) && /ingenier/.test(c)) return 'sanitarios';
	if (/electric/.test(c) && /ingenier/.test(c)) return 'electricos';
	if (/ingenier/.test(c) && !/(asistente|practicante)/.test(c)) return 'civiles';
	if (/arquitect/.test(c) && !/(asistente|practicante|modelador)/.test(c)) return 'arquitectos';
	if (/topograf/.test(c)) return 'topografos';
	if (/^(operario|oficial|ayudante|peon|maestro de obra|capataz|operador)/.test(c) || (!c && usaCategoria(p.regimen))) return 'obreros';
	if (CARGOS_ADMIN.has(c) || /(administra|contab|asistente administ|recursos humanos|logistic|secretari|tesorer)/.test(c)) return 'administrativos';
	return 'otros';
}

/** Contrato a mostrar: el vigente que vence más tarde; si no hay vigente, el último que tuvo. */
export function contratoActual(contratos: ContratoPersonal[], hoy: string): ContratoPersonal | null {
	const vigentes = contratos.filter((c) => (!c.fecha_inicio || c.fecha_inicio <= hoy) && (!c.fecha_fin || c.fecha_fin >= hoy));
	const orden = (a: ContratoPersonal, b: ContratoPersonal) => (b.fecha_fin ?? '9999').localeCompare(a.fecha_fin ?? '9999') || (b.fecha_inicio ?? '').localeCompare(a.fecha_inicio ?? '');
	return [...vigentes].sort(orden)[0] ?? [...contratos].sort(orden)[0] ?? null;
}
