/**
 * Ticket #150 (rechazo 05/12/2026: "falta lo mismo para Transacciones y Panoramas de pago"): ícono e imagen de un
 * centro de costo, con el mismo criterio que IconoCuenta en Cuentas por Pagar/Cobrar — foto del trabajador, logo del
 * proveedor o imagen del proyecto si existen; si no, un ícono por tipo (casco obra, plano consultoría, persona,
 * tienda proveedor, banco préstamo).
 *
 * Consultas separadas a propósito (no embeds): si alguna columna (logo_url/imagen_url/foto_url) todavía no existe en
 * una base, solo se pierde la imagen, nunca la lista.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TipoIconoCuenta } from '$lib/components/ui/IconoCuenta.svelte';

export interface IconoCentro {
	tipo: TipoIconoCuenta;
	imagen: string | null;
}

const ICONO_OTRO: IconoCentro = { tipo: 'otro', imagen: null };

/** Íconos de varios centros de costo a la vez (una consulta por tabla). Los ids desconocidos quedan fuera del Map. */
export async function getIconosCentrosCosto(client: SupabaseClient, ids: (number | null | undefined)[]): Promise<Map<number, IconoCentro>> {
	const unicos = [...new Set(ids.filter((x): x is number => typeof x === 'number' && x > 0))];
	const res = new Map<number, IconoCentro>();
	if (!unicos.length) return res;

	const { data: centros } = await client.from('centro_costo').select('id_centro_costo, tipo, id_proyecto, id_proveedor, id_personal, id_cliente').in('id_centro_costo', unicos);
	const filas = (centros ?? []) as { id_centro_costo: number; tipo: string | null; id_proyecto: number | null; id_proveedor: number | null; id_personal: number | null; id_cliente: number | null }[];

	const idsDe = (k: 'id_proyecto' | 'id_proveedor' | 'id_personal') => [...new Set(filas.map((f) => f[k]).filter((x): x is number => !!x))];
	const [proyectos, proveedores, personal] = await Promise.all([
		idsDe('id_proyecto').length
			? client.from('proyecto').select('id_proyecto, imagen_url, tipo_venta').in('id_proyecto', idsDe('id_proyecto')).then((r) => r.data ?? [])
			: Promise.resolve([]),
		idsDe('id_proveedor').length
			? client.from('proveedor').select('id_proveedor, logo_url').in('id_proveedor', idsDe('id_proveedor')).then((r) => r.data ?? [])
			: Promise.resolve([]),
		idsDe('id_personal').length
			? client.from('personal').select('id_personal, foto_url').in('id_personal', idsDe('id_personal')).then((r) => r.data ?? [])
			: Promise.resolve([])
	]);
	const proyectoPorId = new Map((proyectos as any[]).map((p) => [p.id_proyecto, p]));
	const proveedorPorId = new Map((proveedores as any[]).map((p) => [p.id_proveedor, p]));
	const personalPorId = new Map((personal as any[]).map((p) => [p.id_personal, p]));

	for (const f of filas) {
		let icono: IconoCentro = ICONO_OTRO;
		if (f.id_personal || f.tipo === 'empleado') {
			icono = { tipo: 'persona', imagen: personalPorId.get(f.id_personal)?.foto_url || null };
		} else if (f.id_proveedor || f.tipo === 'proveedor' || f.tipo === 'subcontratista') {
			icono = { tipo: 'proveedor', imagen: proveedorPorId.get(f.id_proveedor)?.logo_url || null };
		} else if (f.id_proyecto) {
			const p = proyectoPorId.get(f.id_proyecto);
			icono = { tipo: p?.tipo_venta === 'consultoria' || f.tipo === 'consultoria' ? 'consultoria' : 'obra', imagen: p?.imagen_url || null };
		} else if (f.tipo === 'obra' || f.tipo === 'consultoria') {
			icono = { tipo: f.tipo, imagen: null };
		} else if (f.tipo === 'prestamo') {
			icono = { tipo: 'prestamo', imagen: null };
		} else if (f.id_cliente || f.tipo === 'cliente') {
			icono = { tipo: 'persona', imagen: null };
		}
		res.set(f.id_centro_costo, icono);
	}
	return res;
}
