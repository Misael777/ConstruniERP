/**
 * Nuevo Subcontrato → paso 4 → "Costos de Personal y Equipos" (ticket #180): importar cargos y alquileres desde
 * Proyectos → Catálogo o desde otro contrato de la misma obra.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { EquipoSub, Periodicidad, PlanillaSub, UnidadEquipo } from './subcontratistas.service';

const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// ── Costos de personal y equipos ──

export interface RecursoCatalogo {
	tipo: 'mano_obra' | 'equipo';
	codigo: string;
	nombre: string;
	unidad: string;
	precio: number;
}

/** Recursos de mano de obra y equipos de Proyectos → Catálogo. */
export async function getRecursosCostos(client: SupabaseClient): Promise<RecursoCatalogo[]> {
	const { data, error } = await client
		.from('recurso_precio')
		.select('tipo, codigo, nombre, unidad, precio_unitario')
		.in('tipo', ['mano_obra', 'equipo'])
		.eq('activo', true)
		.order('nombre');
	if (error) return [];
	return (data ?? []).map((r: any) => ({ tipo: r.tipo, codigo: r.codigo ?? '', nombre: r.nombre ?? '', unidad: r.unidad ?? '', precio: Number(r.precio_unitario) || 0 }));
}

const HORAS_JORNADA = 8;
/** Mano de obra del catálogo → cargo. Precio por hora (hh) = jornal de 8 horas. */
export function cargoDesdeRecurso(r: Pick<RecursoCatalogo, 'nombre' | 'unidad' | 'precio'>): PlanillaSub {
	const u = norm(r.unidad);
	let periodicidad: Periodicidad = 'diaria';
	let sueldo = r.precio;
	if (u.startsWith('mes')) periodicidad = 'mensual';
	else if (u.startsWith('quin')) periodicidad = 'quincenal';
	else if (u.startsWith('sem')) periodicidad = 'semanal';
	else if (u === 'hh' || u.startsWith('h')) sueldo = r.precio * HORAS_JORNADA;
	return { cargo: r.nombre.trim(), periodicidad, sueldo: r2(sueldo), beneficios: 0 };
}
/** Equipo del catálogo → alquiler. hm/hora → hora; día; semana; mes. */
export function equipoDesdeRecurso(r: Pick<RecursoCatalogo, 'nombre' | 'unidad' | 'precio'>): EquipoSub {
	const u = norm(r.unidad);
	const unidad: UnidadEquipo = u.startsWith('mes') ? 'mes' : u.startsWith('sem') ? 'semana' : u.startsWith('dia') || u === 'd' ? 'dia' : 'hora';
	return { nombre: r.nombre.trim(), unidad, tarifa: r2(r.precio) };
}

export interface CostosDeContrato {
	id_subcontrato: number;
	etiqueta: string;
	planilla: PlanillaSub[];
	equipos: EquipoSub[];
}

/** Otros contratos de la misma obra que ya tienen costos de personal o equipos (para "Importar de Obra"). */
export async function getCostosDeObra(client: SupabaseClient, idCentro: number, excluir: number | null): Promise<CostosDeContrato[]> {
	const { data, error } = await client
		.from('rrhh_subcontrato')
		.select('id_subcontrato, numero, planilla, equipos, created_at, sub:id_subcontratista(proveedor:id_proveedor(razon_social))')
		.eq('id_centro_costo', idCentro)
		.order('created_at', { ascending: false });
	if (error) throw error;
	return (data ?? [])
		.filter((c: any) => c.id_subcontrato !== excluir)
		.map((c: any) => {
			const sub = Array.isArray(c.sub) ? c.sub[0] : c.sub;
			const prov = Array.isArray(sub?.proveedor) ? sub.proveedor[0] : sub?.proveedor;
			return {
				id_subcontrato: Number(c.id_subcontrato),
				etiqueta: [c.numero, prov?.razon_social].filter(Boolean).join(' · ') || `Contrato ${c.id_subcontrato}`,
				planilla: (Array.isArray(c.planilla) ? c.planilla : []).filter((f: PlanillaSub) => f.cargo?.trim()),
				equipos: (Array.isArray(c.equipos) ? c.equipos : []).filter((e: EquipoSub) => e.nombre?.trim())
			};
		})
		.filter((c) => c.planilla.length || c.equipos.length);
}

/** Agrega sin repetir: un cargo o equipo que ya está (mismo nombre) se reemplaza por el importado. */
export function combinarPorNombre<T>(actual: T[], nuevos: T[], nombre: (x: T) => string): T[] {
	const k = (x: T) => norm(nombre(x));
	const llaves = new Set(nuevos.map(k));
	return [...actual.filter((x) => k(x) && !llaves.has(k(x))), ...nuevos];
}
