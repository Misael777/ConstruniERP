/**
 * Recursos Humanos → Contratos (diseño de la clienta, 18/12/2026). Trabaja sobre personal_contrato, la misma tabla que
 * la ficha de Personal: lo que se registra en un lado se ve en el otro. Columnas tipo / firmado / estado /
 * id_contrato_origen: migración 20261219120000.
 *
 * Estado de un contrato (se calcula, salvo borrador):
 *  - borrador:   guardado a medias desde Nuevo contrato; no cuenta en ningún otro sitio.
 *  - terminado:  la persona ya cesó.
 *  - por_firmar: registrado, sin firma.
 *  - por_iniciar: firmado, empieza más adelante.
 *  - vigente / por_vencer (30 días o menos) / vencido, por su fecha de fin.
 *  - renovado:   ya venció, pero la persona tiene otro contrato firmado que termina después. No pide acción.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Personal } from '$lib/modules/personal/services/personal.service';
import { areaDeCentro, cargoDe, type AreaPersonal, type CentroInfo } from './resumenPersonal.service';

export const DIAS_POR_VENCER = 30;

export type TipoContrato = 'indefinido' | 'plazo_fijo' | 'practicante';
export const TIPOS_CONTRATO: { value: TipoContrato; label: string }[] = [
	{ value: 'indefinido', label: 'Indefinido' },
	{ value: 'plazo_fijo', label: 'Plazo fijo' },
	{ value: 'practicante', label: 'Practicante' }
];
export const etiquetaTipo = (t: TipoContrato | null) => TIPOS_CONTRATO.find((x) => x.value === t)?.label ?? 'Sin definir';

export interface Contrato {
	id_contrato: number;
	id_personal: number;
	numero: string | null;
	tipo: TipoContrato | null;
	fecha_inicio: string | null;
	fecha_fin: string | null;
	firmado: boolean;
	fecha_firma: string | null;
	archivo_url: string | null;
	observacion: string | null;
	estado: 'activo' | 'baja' | 'borrador';
	id_contrato_origen: number | null;
	usuario: string | null;
	created_at: string;
}

export type EstadoContrato = 'borrador' | 'vigente' | 'por_vencer' | 'vencido' | 'por_firmar' | 'por_iniciar' | 'renovado' | 'terminado';
export const ESTADOS_CONTRATO: Record<EstadoContrato, { texto: string; clase: string }> = {
	borrador: { texto: 'Borrador', clase: 'bg-slate-50 text-slate-600 border-slate-300 border-dashed' },
	vigente: { texto: 'Vigente', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
	por_vencer: { texto: 'Vencen en 30 días', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
	vencido: { texto: 'Vencido', clase: 'bg-rose-50 text-rose-700 border-rose-200' },
	por_firmar: { texto: 'Por firmar', clase: 'bg-blue-50 text-blue-700 border-blue-200' },
	por_iniciar: { texto: 'Por iniciar', clase: 'bg-violet-50 text-violet-700 border-violet-200' },
	renovado: { texto: 'Renovado', clase: 'bg-slate-100 text-slate-600 border-slate-200' },
	terminado: { texto: 'Terminado (cesado)', clase: 'bg-slate-100 text-slate-600 border-slate-200' }
};

const dias = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
export const sumarDias = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Tipo a mostrar: el guardado; si se registró desde la ficha (sin tipo), se deduce del régimen y de si tiene fin. */
export function tipoDe(c: Pick<Contrato, 'tipo' | 'fecha_fin'>, p?: Pick<Personal, 'regimen'> | null): TipoContrato | null {
	if (c.tipo) return c.tipo;
	if (p?.regimen?.startsWith('practicas_')) return 'practicante';
	return c.fecha_fin ? 'plazo_fijo' : null;
}

type Fechas = { id_contrato: number; id_personal: number; fecha_fin: string | null; tipo?: string | null };
/** ¿La persona tiene otro contrato (firmado y sin dar de baja) que termina después o que es indefinido? */
export function tieneReemplazo<T extends Fechas>(c: T, firmados: T[]): boolean {
	if (!c.fecha_fin) return false;
	return firmados.some(
		(o) => o.id_personal === c.id_personal && o.id_contrato !== c.id_contrato && (o.fecha_fin ? o.fecha_fin > c.fecha_fin! : o.tipo === 'indefinido')
	);
}

export interface FilaContrato {
	c: Contrato;
	p: Personal;
	tipo: TipoContrato | null;
	area: AreaPersonal;
	cargo: string;
	estado: EstadoContrato;
	/** Días hasta el fin (negativo = venció). null = sin fecha de fin. */
	dias: number | null;
	/** Renovación registrada que aún no se firma. */
	renovacionPendiente: Contrato | null;
}

export function estadoContrato(c: Contrato, p: Pick<Personal, 'fecha_cese'>, firmados: Contrato[], hoy: string): EstadoContrato {
	if (c.estado === 'borrador') return 'borrador';
	if (p.fecha_cese && p.fecha_cese < hoy) return 'terminado';
	if (!c.firmado) return 'por_firmar';
	if (c.fecha_inicio && c.fecha_inicio > hoy) return 'por_iniciar';
	if (!c.fecha_fin) return 'vigente';
	const reemplazo = tieneReemplazo(c, firmados);
	if (c.fecha_fin < hoy) return reemplazo ? 'renovado' : 'vencido';
	return dias(hoy, c.fecha_fin) <= DIAS_POR_VENCER && !reemplazo ? 'por_vencer' : 'vigente';
}

export const textoEstado = (f: Pick<FilaContrato, 'estado' | 'dias'>) =>
	f.estado === 'por_vencer' ? (f.dias === 0 ? 'Vence hoy' : `Vence en ${f.dias} ${f.dias === 1 ? 'día' : 'días'}`) : ESTADOS_CONTRATO[f.estado].texto;

const ORDEN: EstadoContrato[] = ['vencido', 'por_vencer', 'por_firmar', 'borrador', 'por_iniciar', 'vigente', 'renovado', 'terminado'];
const nombreDe = (p: Pick<Personal, 'nombres' | 'apellidos' | 'nombre' | 'pin'>) => [p.nombres, p.apellidos].filter(Boolean).join(' ').trim() || p.nombre || `Código ${p.pin}`;
export { nombreDe as nombreEmpleado };

/** Une contratos con sus fichas. Los contratos de fichas dadas de baja no se muestran. Primero lo que pide acción. */
export function armarFilas(contratos: Contrato[], personal: Personal[], centros: Map<number, CentroInfo>, hoy: string): FilaContrato[] {
	const fichas = new Map(personal.map((p) => [p.id_personal, p]));
	const activos = contratos.filter((c) => c.estado === 'activo');
	const firmados = activos.filter((c) => c.firmado);
	const filas: FilaContrato[] = [];
	for (const c of contratos) {
		const p = fichas.get(c.id_personal);
		if (!p) continue;
		filas.push({
			c,
			p,
			tipo: tipoDe(c, p),
			area: areaDeCentro(p.id_centro_costo ? centros.get(p.id_centro_costo) : null),
			cargo: cargoDe(p),
			estado: estadoContrato(c, p, firmados, hoy),
			dias: c.fecha_fin ? dias(hoy, c.fecha_fin) : null,
			renovacionPendiente: activos.find((o) => o.id_contrato_origen === c.id_contrato && !o.firmado) ?? null
		});
	}
	return filas.sort(
		(a, b) => ORDEN.indexOf(a.estado) - ORDEN.indexOf(b.estado) || (a.c.fecha_fin ?? '9999').localeCompare(b.c.fecha_fin ?? '9999') || nombreDe(a.p).localeCompare(nombreDe(b.p), 'es')
	);
}

export function kpisContratos(filas: FilaContrato[]) {
	const n = (e: EstadoContrato) => filas.filter((f) => f.estado === e).length;
	return { borradores: n('borrador'), vigentes: n('vigente'), porVencer: n('por_vencer'), vencidos: n('vencido'), porFirmar: n('por_firmar') };
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export interface FiltrosContrato {
	q: string;
	tipo: string;
	estado: string;
	area: string;
}
/** Búsqueda por nombre, documento, cargo o número de contrato (por palabras, sin tildes) + filtros. */
export function filtrarContratos(filas: FilaContrato[], f: FiltrosContrato): FilaContrato[] {
	const palabras = sinTildes(f.q).split(/\s+/).filter(Boolean);
	return filas.filter((x) => {
		if (f.tipo && (x.tipo ?? 'sin') !== f.tipo) return false;
		if (f.estado && x.estado !== f.estado) return false;
		if (f.area && x.area !== f.area) return false;
		const texto = sinTildes(`${nombreDe(x.p)} ${x.p.numero_documento ?? ''} ${x.cargo} ${x.c.numero ?? ''}`);
		return palabras.every((w) => texto.includes(w));
	});
}

// ── Formulario ──
export interface DatosContrato {
	id_personal: number | null;
	numero: string;
	tipo: TipoContrato;
	fecha_inicio: string;
	fecha_fin: string | null;
	firmado: boolean;
	fecha_firma: string | null;
	archivo_url: string | null;
	observacion: string;
	id_contrato_origen: number | null;
}

/** Siguiente número del año con el formato 015-2026 (solo cuenta los que ya usan ese formato). */
export function siguienteNumero(contratos: Pick<Contrato, 'numero'>[], anio: string): string {
	let max = 0;
	for (const c of contratos) {
		const m = /^(\d{1,6})-(\d{4})$/.exec(c.numero?.trim() ?? '');
		if (m && m[2] === anio) max = Math.max(max, Number(m[1]));
	}
	return `${String(max + 1).padStart(3, '0')}-${anio}`;
}

export function validarContrato(d: DatosContrato, contratos: Contrato[], id: number | null = null): string | null {
	if (!d.id_personal) return 'Elige al empleado.';
	const numero = d.numero.trim();
	if (!numero) return 'Ingresa el número de contrato.';
	if (contratos.some((c) => c.id_contrato !== id && c.numero?.trim().toLowerCase() === numero.toLowerCase())) return `Ya existe un contrato con el número ${numero}.`;
	if (!d.fecha_inicio) return 'Ingresa la fecha de inicio.';
	if (d.tipo !== 'indefinido') {
		if (!d.fecha_fin) return 'Ingresa la fecha de fin (solo el contrato indefinido va sin ella).';
		if (d.fecha_fin < d.fecha_inicio) return 'La fecha de fin no puede ser anterior al inicio.';
	}
	// Los registrados desde la ficha no guardan la fecha de firma: al editarlos no se exige.
	if (d.firmado && !d.fecha_firma && !id) return 'Ingresa la fecha de firma o déjalo "Por firmar".';
	return null;
}

/** Renovación: empieza el día siguiente al fin (o hoy, si venció) y dura lo mismo que el anterior. Queda por firmar. */
export function datosRenovacion(f: Pick<FilaContrato, 'c' | 'tipo'>, contratos: Contrato[], hoy: string): DatosContrato {
	const { c } = f;
	const tras = c.fecha_fin ? sumarDias(c.fecha_fin, 1) : hoy;
	const inicio = tras < hoy ? hoy : tras;
	const duracion = c.fecha_inicio && c.fecha_fin && c.fecha_fin >= c.fecha_inicio ? dias(c.fecha_inicio, c.fecha_fin) : null;
	return {
		id_personal: c.id_personal,
		numero: siguienteNumero(contratos, inicio.slice(0, 4)),
		tipo: f.tipo ?? 'plazo_fijo',
		fecha_inicio: inicio,
		fecha_fin: f.tipo !== 'indefinido' && duracion != null ? sumarDias(inicio, duracion) : null,
		firmado: false,
		fecha_firma: null,
		archivo_url: null,
		observacion: '',
		id_contrato_origen: c.id_contrato
	};
}

// ── Base de datos ──
/** Todos los contratos, también los dados de baja (la pantalla los separa). Paginado por el tope de 1000 filas. */
export async function getContratos(client: SupabaseClient): Promise<Contrato[]> {
	const lista: Contrato[] = [];
	for (let desde = 0; ; desde += 1000) {
		const { data, error } = await client
			.from('personal_contrato')
			.select('id_contrato, id_personal, numero, tipo, fecha_inicio, fecha_fin, firmado, fecha_firma, archivo_url, observacion, estado, id_contrato_origen, usuario, created_at')
			.order('id_contrato')
			.range(desde, desde + 999);
		if (error) {
			if (['42703', '42P01', 'PGRST205'].includes(error.code)) throw new Error('Falta actualizar la base de datos (migración 20261219120000_rrhh_contratos_personal).');
			throw error;
		}
		lista.push(...((data ?? []) as Contrato[]));
		if ((data ?? []).length < 1000) return lista;
	}
}

const t = (v: string, max: number) => v.trim().slice(0, max) || null;
export async function guardarContrato(client: SupabaseClient, d: DatosContrato, id: number | null, usuario: string | null, estado: 'activo' | 'borrador' = 'activo'): Promise<number> {
	const fila = {
		id_personal: d.id_personal,
		numero: t(d.numero, 60),
		tipo: d.tipo,
		fecha_inicio: d.fecha_inicio || null,
		fecha_fin: d.tipo === 'indefinido' ? null : d.fecha_fin || null,
		firmado: d.firmado,
		fecha_firma: d.firmado ? d.fecha_firma || null : null,
		archivo_url: d.archivo_url,
		observacion: t(d.observacion, 200),
		id_contrato_origen: d.id_contrato_origen,
		estado,
		usuario
	};
	const consulta = id ? client.from('personal_contrato').update(fila).eq('id_contrato', id) : client.from('personal_contrato').insert(fila);
	const { data, error } = await consulta.select('id_contrato').single();
	if (error) throw error;
	return data.id_contrato as number;
}

async function actualizar(client: SupabaseClient, id: number, cambios: Partial<Contrato>): Promise<void> {
	const { error } = await client.from('personal_contrato').update(cambios).eq('id_contrato', id).select('id_contrato').single();
	if (error) throw error;
}
export const firmarContrato = (client: SupabaseClient, id: number, fecha: string, archivo: string | null) => actualizar(client, id, { firmado: true, fecha_firma: fecha, archivo_url: archivo });
/** Da de baja recordando si era borrador o activo, para restaurarlo igual. */
export async function darDeBajaContrato(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('personal_contrato').select('estado').eq('id_contrato', id).single();
	if (error) throw error;
	if (data.estado === 'baja') return;
	const { error: e2 } = await client.from('personal_contrato').update({ estado: 'baja', estado_previo: data.estado }).eq('id_contrato', id);
	if (e2) throw e2;
}
export async function restaurarContrato(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('personal_contrato').select('estado_previo').eq('id_contrato', id).single();
	if (error) throw error;
	const { error: e2 } = await client.from('personal_contrato').update({ estado: data.estado_previo === 'borrador' ? 'borrador' : 'activo', estado_previo: null }).eq('id_contrato', id);
	if (e2) throw e2;
}
export async function eliminarContratoPermanente(client: SupabaseClient, id: number): Promise<void> {
	const { error } = await client.from('personal_contrato').delete().eq('id_contrato', id).eq('estado', 'baja');
	if (error) throw error;
}
