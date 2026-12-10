import type { SupabaseClient } from '@supabase/supabase-js';

/** Ticket #161: colores sugeridos para el puntito de cada obra / área (centro de costo). */
export const COLORES_CENTRO = ['#1E293B', '#3B82F6', '#14B8A6', '#22C55E', '#F59E0B', '#F97316', '#BE123C', '#8B5CF6', '#94A3B8'];

export const esColorHex = (c: string) => /^#[0-9A-Fa-f]{6}$/.test(c.trim());

/** Color de cada centro de costo que tenga uno. Sin la migración 20261207120000 devuelve un mapa vacío. */
export async function getColoresCentrosCosto(client: SupabaseClient): Promise<Map<number, string>> {
	const { data, error } = await client.from('centro_costo').select('id_centro_costo, color').not('color', 'is', null);
	const mapa = new Map<number, string>();
	if (error) return mapa;
	for (const r of (data ?? []) as { id_centro_costo: number; color: string | null }[]) if (r.color) mapa.set(r.id_centro_costo, r.color);
	return mapa;
}

export async function guardarColorCentroCosto(client: SupabaseClient, idCentroCosto: number, color: string | null): Promise<void> {
	const { error } = await client.from('centro_costo').update({ color: color ? color.trim().toUpperCase() : null }).eq('id_centro_costo', idCentroCosto);
	if (error) throw error;
}
