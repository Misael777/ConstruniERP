/**
 * Ticket #170: obras donde el usuario está asignado como responsable (Tareo → Obra → "Responsables de la obra").
 * Se carga una vez por sesión y la comparten la página de Asistencia y el Tareo de Obra.
 */
import { supabase } from '$lib/supabaseClient';
import { permisosState } from '$lib/stores/permisos.svelte';
import { getMisObrasAsignadas, type RolResponsable } from './services/responsables.service';

export const misObras = $state<{ cargado: boolean; mapa: Record<number, RolResponsable> }>({ cargado: false, mapa: {} });

let enCurso: Promise<void> | null = null;
let deEmpleado: number | null | undefined;

/** Carga (o recarga con `forzar`) las obras asignadas al usuario actual. */
export function cargarMisObras(forzar = false): Promise<void> {
	if (!forzar && enCurso && deEmpleado === permisosState.empleadoId) return enCurso;
	deEmpleado = permisosState.empleadoId;
	enCurso = getMisObrasAsignadas(supabase, permisosState.empleadoId)
		.then((m) => {
			misObras.mapa = m;
		})
		.catch((err) => {
			console.warn('[misObras] No se pudieron cargar las obras asignadas:', err);
			misObras.mapa = {};
		})
		.finally(() => {
			misObras.cargado = true;
		});
	return enCurso;
}

export const tieneObrasAsignadas = () => Object.keys(misObras.mapa).length > 0;
export const rolEnObra = (idCentroCosto: number | null | undefined): RolResponsable | null =>
	idCentroCosto == null ? null : (misObras.mapa[idCentroCosto] ?? null);
