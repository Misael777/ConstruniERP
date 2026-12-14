/**
 * Pedido de la clienta (12/12/2026): el tareo tiene Ver y Editar por tipo (Obra, Consultoría, Corporativo), en
 * Roles y Permisos. Enviar a Cuentas por Pagar sigue siendo 'aprobar_tareo'. El administrador puede todo.
 * Migración: 20261212100000_tareo_permisos_ver_editar.sql (la base valida lo mismo en fn_tareo_puede_editar).
 */
import { hasPermiso, isAdmin } from '$lib/stores/permisos.svelte';

export type TipoTareo = 'obra' | 'consultoria' | 'corporativo';

/** Editar el tareo de ese tipo: corregir días, feriados, horas extra, cargo del día, bonos y aprobar filas. */
export function puedeEditarTareo(tipo: TipoTareo): boolean {
	return isAdmin() || hasPermiso(`editar_tareo_${tipo}`);
}

/** Ver la pestaña de ese tipo (Editar incluye Ver). */
export function puedeVerTareo(tipo: TipoTareo): boolean {
	return puedeEditarTareo(tipo) || hasPermiso(`ver_tareo_${tipo}`);
}
