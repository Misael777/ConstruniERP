/**
 * Ticket #170 (12/12/2026): jefes inmediatos (varios por trabajador, editan su ficha) y responsables por obra
 * (quién solo ve la ficha y el tareo del personal obrero de la obra, y quién revisa y aprueba el tareo de esa obra).
 * Migración 20261212110000_jefes_y_responsables_obra.sql. Si la base aún no la tiene, todo devuelve vacío.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { CARGOS_POR_AREA, usaCategoria, type Personal } from '$lib/modules/personal/services/personal.service';

export type RolResponsable = 'ver' | 'aprobar';
export interface ResponsableObra {
	id_empleado: number;
	rol: RolResponsable;
}

const faltaTabla = (e: { code?: string; message?: string } | null) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message ?? ''));

/** Responsables de una obra. */
export async function getResponsablesObra(client: SupabaseClient, idCentroCosto: number): Promise<ResponsableObra[]> {
	const { data, error } = await client.from('obra_responsable').select('id_empleado, rol').eq('id_centro_costo', idCentroCosto);
	if (faltaTabla(error)) return [];
	if (error) throw error;
	return (data ?? []) as ResponsableObra[];
}

/** Reemplaza la lista de responsables de la obra (solo administrador, lo valida la base). */
export async function guardarResponsablesObra(client: SupabaseClient, idCentroCosto: number, lista: ResponsableObra[]): Promise<void> {
	const { error: eDel } = await client.from('obra_responsable').delete().eq('id_centro_costo', idCentroCosto);
	if (faltaTabla(eDel)) throw new Error('Falta correr la migración de responsables por obra en la base.');
	if (eDel) throw eDel;
	if (!lista.length) return;
	const { error } = await client.from('obra_responsable').insert(lista.map((r) => ({ id_centro_costo: idCentroCosto, id_empleado: r.id_empleado, rol: r.rol })));
	if (error) throw error;
}

/** Obras donde el usuario está asignado: id_centro_costo → 'ver' | 'aprobar'. */
export async function getMisObrasAsignadas(client: SupabaseClient, idEmpleado: number | null): Promise<Record<number, RolResponsable>> {
	if (idEmpleado == null) return {};
	const { data, error } = await client.from('obra_responsable').select('id_centro_costo, rol').eq('id_empleado', idEmpleado);
	if (faltaTabla(error)) return {};
	if (error) throw error;
	return Object.fromEntries(((data ?? []) as { id_centro_costo: number; rol: RolResponsable }[]).map((r) => [r.id_centro_costo, r.rol]));
}

/** Jefes inmediatos de todos los trabajadores: id_personal → ids de empleados (usuarios del ERP). */
export async function getJefesTodos(client: SupabaseClient): Promise<Record<number, number[]>> {
	const { data, error } = await client.from('personal_jefe').select('id_personal, id_empleado');
	if (faltaTabla(error)) return {};
	if (error) throw error;
	const m: Record<number, number[]> = {};
	for (const r of (data ?? []) as { id_personal: number; id_empleado: number }[]) (m[r.id_personal] ??= []).push(r.id_empleado);
	return m;
}

/** Jefes inmediatos de un trabajador (la lista nueva, o el campo de siempre si la base aún no la tiene). */
export async function getJefes(client: SupabaseClient, p: Pick<Personal, 'id_personal' | 'id_jefe_inmediato'>): Promise<number[]> {
	const { data, error } = await client.from('personal_jefe').select('id_empleado').eq('id_personal', p.id_personal);
	if (faltaTabla(error)) return p.id_jefe_inmediato ? [p.id_jefe_inmediato] : [];
	if (error) throw error;
	const ids = ((data ?? []) as { id_empleado: number }[]).map((r) => r.id_empleado);
	return ids.length || !p.id_jefe_inmediato ? ids : [p.id_jefe_inmediato];
}

/** Guarda los jefes inmediatos (el primero queda también en personal.id_jefe_inmediato, por compatibilidad). */
export async function guardarJefes(client: SupabaseClient, idPersonal: number, ids: number[]): Promise<void> {
	const unicos = [...new Set(ids)];
	const { error: eDel } = await client.from('personal_jefe').delete().eq('id_personal', idPersonal);
	if (faltaTabla(eDel)) {
		// Base sin la migración: solo existe el campo de siempre (un jefe). Con varios, avisar en vez de perderlos.
		if (unicos.length > 1) throw new Error('Solo se guardó el primer jefe inmediato: falta correr la migración de jefes inmediatos en la base.');
		return;
	}
	if (eDel) throw eDel;
	if (unicos.length) {
		const { error } = await client.from('personal_jefe').insert(unicos.map((id) => ({ id_personal: idPersonal, id_empleado: id })));
		if (error) throw error;
	}
}

/** ¿El usuario es uno de los jefes inmediatos del trabajador? */
export function esJefeDe(jefes: Record<number, number[]>, p: Pick<Personal, 'id_personal' | 'id_jefe_inmediato'>, idEmpleado: number | null): boolean {
	if (idEmpleado == null) return false;
	return (jefes[p.id_personal] ?? []).includes(idEmpleado) || p.id_jefe_inmediato === idEmpleado;
}

const CARGOS_ADMINISTRATIVOS_OBRA = new Set(
	CARGOS_POR_AREA.find((a) => a.area === 'Obra')?.grupos.find((g) => g.grupo === 'Personal técnico y administrativo')?.cargos ?? []
);
const CARGOS_OBREROS = new Set(
	CARGOS_POR_AREA.find((a) => a.area === 'Obra')?.grupos.filter((g) => g.grupo.startsWith('Personal obrero')).flatMap((g) => g.cargos) ?? []
);
/** Personal obrero (no administrativo de la obra como residente, asistente de campo, etc.). Ticket #170: quien solo
 * está asignado a la obra ve únicamente al personal obrero. Sin régimen ni cargo se considera obrero. */
export function esPersonalObrero(p: Pick<Personal, 'regimen' | 'cargo'>, cargoPrincipal?: string | null): boolean {
	const cargo = (cargoPrincipal ?? p.cargo ?? '').trim();
	if (cargo && CARGOS_OBREROS.has(cargo)) return true;
	if (cargo && CARGOS_ADMINISTRATIVOS_OBRA.has(cargo)) return false;
	if (usaCategoria(p.regimen)) return true;
	return !p.regimen;
}
