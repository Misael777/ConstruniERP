import type { SupabaseClient } from '@supabase/supabase-js';
import { COLORES_CENTRO } from '$lib/shared/colorCentroCosto';

/**
 * Ticket #160: color de cada cargo (lo elige el usuario) y cargo del día en el tareo (el principal por defecto; un día
 * puede ser el secundario). Los colores se repiten en Tareo Real, Proyección y Personal.
 */

export const claveCargo = (cargo: string) => cargo.trim().toLowerCase().replace(/\s+/g, ' ');

const PALABRAS_MENORES = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'en', 'a']);
/** "Operario carpintero" → OC, "Oficial de albañilería" → OA. */
export function abreviaturaCargo(cargo: string | null | undefined): string {
	const palabras = (cargo ?? '').trim().split(/\s+/).filter((p) => p && !PALABRAS_MENORES.has(p.toLowerCase()));
	if (!palabras.length) return '—';
	if (palabras.length === 1) return palabras[0].slice(0, 2).toUpperCase();
	return palabras
		.slice(0, 2)
		.map((p) => p[0])
		.join('')
		.toUpperCase();
}

/** Color de respaldo (fijo para cada nombre) mientras el usuario no elija uno. */
const PALETA_RESPALDO = ['#1E3A8A', '#F97316', '#2563EB', '#14B8A6', '#8B5CF6', '#BE123C', '#22C55E', '#F59E0B', '#0EA5E9', '#64748B'];
export const COLOR_SIN_CARGO = '#94A3B8';
export function colorDeCargo(colores: Map<string, string>, cargo: string | null | undefined): string {
	if (!cargo?.trim()) return COLOR_SIN_CARGO;
	const clave = claveCargo(cargo);
	const elegido = colores.get(clave);
	if (elegido) return elegido;
	let h = 0;
	for (const ch of clave) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
	return PALETA_RESPALDO[h % PALETA_RESPALDO.length];
}

/** Texto blanco u oscuro según qué se lea mejor sobre ese color. */
export function textoSobre(color: string): string {
	const n = parseInt(color.slice(1), 16);
	const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
	return 0.299 * r + 0.587 * g + 0.114 * b > 165 ? '#1E293B' : '#FFFFFF';
}

export { COLORES_CENTRO as COLORES_CARGO };

/** Colores elegidos (clave del cargo → #RRGGBB). Sin la migración 20261207130000 devuelve un mapa vacío. */
export async function getColoresCargo(client: SupabaseClient): Promise<Map<string, string>> {
	const { data, error } = await client.from('cargo_color').select('cargo_clave, color');
	const mapa = new Map<string, string>();
	if (error) return mapa;
	for (const r of (data ?? []) as { cargo_clave: string; color: string }[]) mapa.set(r.cargo_clave, r.color);
	return mapa;
}

export async function guardarColorCargo(client: SupabaseClient, cargo: string, color: string | null): Promise<void> {
	const clave = claveCargo(cargo);
	const { error } = color
		? await client.from('cargo_color').upsert({ cargo_clave: clave, cargo: cargo.trim(), color: color.trim().toUpperCase(), updated_at: new Date().toISOString() })
		: await client.from('cargo_color').delete().eq('cargo_clave', clave);
	if (error) throw error;
}

export const claveCargoDia = (idPersonal: number, fecha: string) => `${idPersonal}|${fecha}`;

/** Cargos del día distintos del principal en una obra/área y rango de fechas: `${id_personal}|${fecha}` → cargo. */
export async function getCargosDia(client: SupabaseClient, idCentroCosto: number, desde: string, hasta: string): Promise<Map<string, string>> {
	const { data, error } = await client
		.from('tareo_cargo_dia')
		.select('id_personal, fecha, cargo')
		.eq('id_centro_costo', idCentroCosto)
		.gte('fecha', desde)
		.lte('fecha', hasta);
	const mapa = new Map<string, string>();
	if (error) return mapa;
	for (const r of (data ?? []) as { id_personal: number; fecha: string; cargo: string }[]) mapa.set(claveCargoDia(r.id_personal, r.fecha), r.cargo);
	return mapa;
}

/** cargo null = vuelve al principal. */
export async function guardarCargoDia(client: SupabaseClient, idPersonal: number, idCentroCosto: number, fecha: string, cargo: string | null): Promise<void> {
	const { error } = await client.rpc('fn_tareo_cargo_dia', { p_id_personal: idPersonal, p_id_centro_costo: idCentroCosto, p_fecha: fecha, p_cargo: cargo ?? '' });
	if (error) throw error;
}
