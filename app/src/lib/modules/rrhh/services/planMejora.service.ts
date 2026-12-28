/**
 * Recursos Humanos → Personal → Ficha del trabajador → Plan de mejora (diseño de la clienta, 22/12/2026).
 * Un plan por trabajador y mes con objetivos medibles (indicador, resultado inicial → meta), responsable del
 * seguimiento, frecuencia de revisión y plazo. El avance sale de las mediciones registradas.
 * Flujo: borrador → en revisión → aprobado / observado → cerrado (reabrir vuelve a borrador).
 * Se conecta con Evaluaciones (acciones de mejora y KPIs bajo meta) y Desempeño (parámetros bajos) como sugerencias.
 * Tablas y reglas: migración 20261222100000_rrhh_plan_mejora.sql (todo se escribe por funciones).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { PARAMETROS } from './desempeno.service';

export type EstadoPlan = 'borrador' | 'en_revision' | 'observado' | 'aprobado' | 'cerrado' | 'baja';
export type Prioridad = 'baja' | 'media' | 'alta';
export type Frecuencia = 'semanal' | 'quincenal' | 'mensual';
export type OrigenObjetivo = 'manual' | 'evaluacion' | 'desempeno' | 'anterior';
export type EstadoObjetivo = 'por_iniciar' | 'sin_medicion' | 'en_progreso' | 'en_riesgo' | 'cumplido' | 'vencido';
export type AccionPlan = 'enviar' | 'aprobar' | 'observar' | 'reabrir' | 'cerrar' | 'baja' | 'restaurar';

export interface Medicion {
	id_medicion: number;
	id_objetivo: number;
	fecha: string;
	valor: number;
	comentario: string | null;
	evidencia_url: string | null;
	usuario: string | null;
}
export interface Objetivo {
	id_objetivo?: number;
	objetivo: string;
	prioridad: Prioridad;
	accion: string;
	indicador: string;
	unidad: string;
	valor_inicial: number;
	meta: number;
	id_responsable: number | null;
	frecuencia: Frecuencia;
	fecha_inicio: string;
	fecha_limite: string;
	origen: OrigenObjetivo;
	origen_clave: string | null;
	mediciones: Medicion[];
}
export interface EventoPlan {
	id_evento: number;
	tipo: 'creado' | 'enviado' | 'aprobado' | 'observado' | 'reabierto' | 'cerrado' | 'baja' | 'restaurado' | 'comentario';
	comentario: string | null;
	usuario: string | null;
	created_at: string;
}
export interface Plan {
	id_plan: number;
	id_personal: number;
	periodo: string;
	estado: EstadoPlan;
	estado_previo: EstadoPlan | null;
	creado_por: string | null;
	enviado_por: string | null;
	enviado_en: string | null;
	aprobado_por: string | null;
	aprobado_en: string | null;
	updated_at: string;
	objetivos: Objetivo[];
	eventos: EventoPlan[];
}
export interface PersonaPlan {
	id_personal: number;
	nombre: string;
	cargo: string | null;
	foto_url: string | null;
}

// ─────────────────────────── Presentación ───────────────────────────

export const ESTADOS_PLAN: Record<EstadoPlan, { texto: string; clase: string }> = {
	borrador: { texto: 'Borrador', clase: 'bg-orange-50 text-orange-700 border-orange-200' },
	en_revision: { texto: 'En revisión', clase: 'bg-blue-50 text-blue-700 border-blue-200' },
	observado: { texto: 'Observado', clase: 'bg-rose-50 text-rose-700 border-rose-200' },
	aprobado: { texto: 'Aprobado', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
	cerrado: { texto: 'Cerrado', clase: 'bg-slate-100 text-slate-600 border-slate-200' },
	baja: { texto: 'Dado de baja', clase: 'bg-slate-100 text-slate-500 border-slate-200' }
};
export const PRIORIDADES: Record<Prioridad, { texto: string; clase: string; punto: string }> = {
	baja: { texto: 'Baja', clase: 'bg-slate-50 text-slate-600 border-slate-200', punto: 'bg-slate-400' },
	media: { texto: 'Media', clase: 'bg-amber-50 text-amber-700 border-amber-200', punto: 'bg-amber-500' },
	alta: { texto: 'Alta', clase: 'bg-rose-50 text-rose-700 border-rose-200', punto: 'bg-rose-500' }
};
export const FRECUENCIAS: { value: Frecuencia; label: string; dias: number }[] = [
	{ value: 'semanal', label: 'Semanal', dias: 7 },
	{ value: 'quincenal', label: 'Quincenal', dias: 14 },
	{ value: 'mensual', label: 'Mensual', dias: 30 }
];
export const ESTADOS_OBJETIVO: Record<EstadoObjetivo, { texto: string; clase: string; barra: string }> = {
	por_iniciar: { texto: 'Por iniciar', clase: 'bg-slate-50 text-slate-600 border-slate-200', barra: 'bg-slate-300' },
	sin_medicion: { texto: 'Sin avances', clase: 'bg-slate-50 text-slate-600 border-slate-200', barra: 'bg-slate-300' },
	en_progreso: { texto: 'En progreso', clase: 'bg-blue-50 text-blue-700 border-blue-200', barra: 'bg-blue-600' },
	en_riesgo: { texto: 'En riesgo', clase: 'bg-amber-50 text-amber-700 border-amber-200', barra: 'bg-amber-500' },
	cumplido: { texto: 'Cumplido', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200', barra: 'bg-emerald-500' },
	vencido: { texto: 'Vencido', clase: 'bg-rose-50 text-rose-700 border-rose-200', barra: 'bg-rose-500' }
};
export const ORIGENES: Record<OrigenObjetivo, string> = {
	manual: 'Agregado a mano',
	evaluacion: 'De una evaluación',
	desempeno: 'De Desempeño',
	anterior: 'Del plan anterior'
};
/** Indicadores frecuentes (además de los KPIs de Evaluaciones). La unidad es la que acompaña al número. */
export const INDICADORES_BASE: { nombre: string; unidad: string }[] = [
	{ nombre: 'Entregas a tiempo (%)', unidad: '%' },
	{ nombre: 'Observaciones por plano', unidad: 'observaciones por plano' },
	{ nombre: 'Tiempo de entrega', unidad: 'días por entrega' },
	{ nombre: 'Puntaje de dominio (sobre 100)', unidad: 'puntos' },
	{ nombre: 'Asistencia y puntualidad (%)', unidad: '%' },
	{ nombre: 'Productividad (%)', unidad: '%' },
	{ nombre: 'Retrabajos por mes', unidad: 'retrabajos' },
	{ nombre: 'Incidentes de seguridad', unidad: 'incidentes' },
	{ nombre: 'Tareas completadas (%)', unidad: '%' }
];
export const TOPE_OBJETIVOS = 15;

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const nombrePeriodo = (p: string) => `${MESES[Number(p.slice(5, 7)) - 1] ?? ''} ${p.slice(0, 4)}`;
export const periodoDe = (fecha: string) => fecha.slice(0, 7);
export const inicioPeriodo = (p: string) => `${p}-01`;
export function finPeriodo(p: string): string {
	const [a, m] = p.split('-').map(Number);
	return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}
export function sumarMeses(p: string, n: number): string {
	const [a, m] = p.split('-').map(Number);
	const d = new Date(Date.UTC(a, m - 1 + n, 1));
	return d.toISOString().slice(0, 7);
}
export const sumarDias = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** "1 al 30 jun 2026" / "15 may al 30 jun 2026". */
export function textoPlazo(ini: string, fin: string): string {
	const d = (f: string) => Number(f.slice(8, 10));
	const m = (f: string) => MESES_CORTOS[Number(f.slice(5, 7)) - 1];
	if (ini.slice(0, 7) === fin.slice(0, 7)) return `${d(ini)} al ${d(fin)} ${m(fin)} ${fin.slice(0, 4)}`;
	if (ini.slice(0, 4) === fin.slice(0, 4)) return `${d(ini)} ${m(ini)} al ${d(fin)} ${m(fin)} ${fin.slice(0, 4)}`;
	return `${d(ini)} ${m(ini)} ${ini.slice(0, 4)} al ${d(fin)} ${m(fin)} ${fin.slice(0, 4)}`;
}
export const fechaCorta = (f: string) => `${Number(f.slice(8, 10))} ${MESES_CORTOS[Number(f.slice(5, 7)) - 1]}`;
export const fechaLarga = (f: string) => `${fechaCorta(f)} ${f.slice(0, 4)}`;

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString('es-PE', { maximumFractionDigits: 2 }));
/** "10 observaciones por plano", "70 %", "50 puntos". */
export const conUnidad = (valor: number, unidad: string) => (unidad === '%' ? `${num(valor)} %` : `${num(valor)}${unidad ? ` ${unidad}` : ''}`);
/** "+25 puntos porcentuales", "−8 observaciones por plano". */
export function mejoraEsperada(o: Pick<Objetivo, 'valor_inicial' | 'meta' | 'unidad'>): string {
	const d = Number(o.meta) - Number(o.valor_inicial);
	const signo = d > 0 ? '+' : '−';
	return `${signo}${num(Math.abs(d))} ${o.unidad === '%' ? 'puntos porcentuales' : o.unidad}`.trim();
}

// ─────────────────────────── Cálculos (puros) ───────────────────────────

const ordenarMediciones = (m: Medicion[]) => [...m].sort((a, b) => a.fecha.localeCompare(b.fecha));
export const ultimaMedicion = (o: Pick<Objetivo, 'mediciones'>) => ordenarMediciones(o.mediciones).at(-1) ?? null;
/** Valor actual: la última medición, o el resultado inicial si aún no hay. */
export const valorActual = (o: Pick<Objetivo, 'mediciones' | 'valor_inicial'>) => ultimaMedicion(o)?.valor ?? Number(o.valor_inicial);

/** Avance 0–100 de un valor: cuánto del camino entre el inicial y la meta se recorrió (sirve si la meta sube o baja). */
export function avanceDe(valor: number, inicial: number, meta: number): number {
	const total = Number(meta) - Number(inicial);
	if (!total) return 0;
	return Math.round(Math.min(1, Math.max(0, (Number(valor) - Number(inicial)) / total)) * 100);
}
export const avanceObjetivo = (o: Pick<Objetivo, 'mediciones' | 'valor_inicial' | 'meta'>) => avanceDe(valorActual(o), o.valor_inicial, o.meta);
/** Avance general del plan: promedio simple de sus objetivos. */
export const avanceGeneral = (objetivos: Pick<Objetivo, 'mediciones' | 'valor_inicial' | 'meta'>[]) =>
	objetivos.length ? Math.round(objetivos.reduce((t, o) => t + avanceObjetivo(o), 0) / objetivos.length) : 0;
/** % del plazo transcurrido a la fecha (0–100). */
export function tiempoTranscurrido(o: Pick<Objetivo, 'fecha_inicio' | 'fecha_limite'>, hoy: string): number {
	const total = diasEntre(o.fecha_inicio, o.fecha_limite) + 1;
	const pasados = diasEntre(o.fecha_inicio, hoy < o.fecha_limite ? hoy : o.fecha_limite) + 1;
	return Math.round(Math.min(1, Math.max(0, pasados / total)) * 100);
}
/**
 * Estado de un objetivo: cumplido si llegó a la meta; vencido si pasó el plazo sin llegar; en riesgo si su avance va
 * por debajo de la mitad de lo esperado para la fecha (avance < 50 % del tiempo transcurrido).
 */
export function estadoObjetivo(o: Pick<Objetivo, 'mediciones' | 'valor_inicial' | 'meta' | 'fecha_inicio' | 'fecha_limite'>, hoy: string): EstadoObjetivo {
	const avance = avanceObjetivo(o);
	if (avance >= 100) return 'cumplido';
	if (hoy > o.fecha_limite) return 'vencido';
	if (hoy < o.fecha_inicio) return 'por_iniciar';
	if (!o.mediciones.length) return 'sin_medicion';
	return avance < tiempoTranscurrido(o, hoy) / 2 ? 'en_riesgo' : 'en_progreso';
}
/** Próxima revisión: última medición (o el inicio) + la frecuencia, sin pasar la fecha límite. */
export function proximaRevision(o: Pick<Objetivo, 'mediciones' | 'fecha_inicio' | 'fecha_limite' | 'frecuencia'>): string {
	const dias = FRECUENCIAS.find((f) => f.value === o.frecuencia)?.dias ?? 7;
	const base = ultimaMedicion(o)?.fecha ?? o.fecha_inicio;
	const prox = sumarDias(base, dias);
	return prox > o.fecha_limite ? o.fecha_limite : prox;
}
/** Puntos del historial de un objetivo: el resultado inicial y cada medición, con su avance. */
export function historialObjetivo(o: Objetivo): { fecha: string; valor: number; avance: number; medicion: Medicion | null }[] {
	return [
		{ fecha: o.fecha_inicio, valor: Number(o.valor_inicial), avance: 0, medicion: null },
		...ordenarMediciones(o.mediciones).map((m) => ({ fecha: m.fecha, valor: Number(m.valor), avance: avanceDe(m.valor, o.valor_inicial, o.meta), medicion: m }))
	];
}
/** Lo que falta para enviar el plan a revisión. */
export function faltantesEnvio(objetivos: Objetivo[]): string[] {
	const f: string[] = [];
	if (!objetivos.length) f.push('al menos un objetivo');
	objetivos.forEach((o, i) => {
		const n = o.objetivo.trim() || `objetivo ${i + 1}`;
		const err = validarObjetivo(o);
		if (err) f.push(`${n}: ${err}`);
		else if (!o.id_responsable) f.push(`${n}: responsable del seguimiento`);
	});
	return f;
}
export function validarObjetivo(o: Objetivo): string | null {
	if (!o.objetivo.trim()) return 'escribe el objetivo';
	if (!o.indicador.trim()) return 'elige el indicador';
	if (!(Number.isFinite(Number(o.valor_inicial)) && Number(o.valor_inicial) >= 0)) return 'el resultado inicial no es válido';
	if (!(Number.isFinite(Number(o.meta)) && Number(o.meta) >= 0)) return 'la meta no es válida';
	if (Number(o.meta) === Number(o.valor_inicial)) return 'la meta debe ser distinta del resultado inicial';
	if (!o.fecha_inicio || !o.fecha_limite) return 'indica la fecha de inicio y la fecha límite';
	if (o.fecha_limite < o.fecha_inicio) return 'la fecha límite es anterior al inicio';
	return null;
}
export const objetivoVacio = (periodo: string): Objetivo => ({
	objetivo: '',
	prioridad: 'media',
	accion: '',
	indicador: '',
	unidad: '',
	valor_inicial: 0,
	meta: 0,
	id_responsable: null,
	frecuencia: 'semanal',
	fecha_inicio: inicioPeriodo(periodo),
	fecha_limite: finPeriodo(periodo),
	origen: 'manual',
	origen_clave: null,
	mediciones: []
});
/** Ícono según el indicador (solo de presentación). */
export function iconoObjetivo(o: Pick<Objetivo, 'indicador' | 'unidad'>): string {
	const t = `${o.indicador} ${o.unidad}`.toLowerCase();
	if (/observ|plano|calidad|retrabajo/.test(t)) return 'fa-clipboard-check';
	if (/tiempo|día|dia|entrega/.test(t)) return 'fa-clock';
	if (/dominio|puntaje|curso|revit|bim|conocim/.test(t)) return 'fa-cube';
	if (/seguridad|incidente/.test(t)) return 'fa-helmet-safety';
	if (/asistencia|puntual/.test(t)) return 'fa-calendar-check';
	return 'fa-bullseye';
}

/** Objetivos sin cumplir de un plan, listos para continuar en el plan del mes siguiente (inicial = último valor). */
export function continuarObjetivos(anterior: Plan, periodo: string): Objetivo[] {
	return anterior.objetivos
		.filter((o) => avanceObjetivo(o) < 100)
		.map((o) => ({
			...objetivoVacio(periodo),
			objetivo: o.objetivo,
			prioridad: o.prioridad,
			accion: o.accion,
			indicador: o.indicador,
			unidad: o.unidad,
			valor_inicial: valorActual(o),
			meta: o.meta,
			id_responsable: o.id_responsable,
			frecuencia: o.frecuencia,
			origen: 'anterior' as const,
			origen_clave: o.id_objetivo ? `obj:${o.id_objetivo}` : null
		}))
		.filter((o) => o.valor_inicial !== Number(o.meta));
}

// ─────────────────────────── Lectura ───────────────────────────

const SELECT_PLAN = '*, objetivos:rrhh_plan_mejora_objetivo(*, mediciones:rrhh_plan_mejora_medicion(*)), eventos:rrhh_plan_mejora_evento(*)';
function aPlan(r: any): Plan {
	return {
		...r,
		objetivos: (r.objetivos ?? [])
			.sort((a: any, b: any) => a.orden - b.orden)
			.map((o: any) => ({
				...o,
				accion: o.accion ?? '',
				valor_inicial: Number(o.valor_inicial),
				meta: Number(o.meta),
				mediciones: (o.mediciones ?? []).map((m: any) => ({ ...m, valor: Number(m.valor) })).sort((a: Medicion, b: Medicion) => a.fecha.localeCompare(b.fecha))
			})),
		eventos: (r.eventos ?? []).sort((a: EventoPlan, b: EventoPlan) => a.id_evento - b.id_evento)
	};
}
/** Planes de un trabajador (los vigentes, o solo los dados de baja). */
export async function getPlanesTrabajador(client: SupabaseClient, idPersonal: number, soloEliminados = false): Promise<Plan[]> {
	let q = client.from('rrhh_plan_mejora').select(SELECT_PLAN).eq('id_personal', idPersonal).order('periodo', { ascending: false });
	q = soloEliminados ? q.eq('estado', 'baja') : q.neq('estado', 'baja');
	const { data, error } = await q;
	if (error) throw error;
	return (data ?? []).map(aPlan);
}
export interface PlanLista extends Plan {
	personal: { id_personal: number; nombres: string | null; apellidos: string | null; nombre: string | null; cargo: string | null; foto_url: string | null; id_centro_costo?: number | null } | null;
}
/** Todos los planes vigentes que el usuario puede ver (para Evaluaciones → Planes de mejora y el tablero). */
export async function getPlanesLista(client: SupabaseClient): Promise<PlanLista[]> {
	const { data, error } = await client
		.from('rrhh_plan_mejora')
		.select(`${SELECT_PLAN}, personal:id_personal(id_personal, nombres, apellidos, nombre, cargo, foto_url, id_centro_costo)`)
		.neq('estado', 'baja')
		.order('periodo', { ascending: false });
	if (error) throw error;
	return (data ?? []).map((r: any) => ({ ...aPlan(r), personal: Array.isArray(r.personal) ? r.personal[0] ?? null : r.personal }));
}
export const nombrePersona = (p: { nombres?: string | null; apellidos?: string | null; nombre?: string | null } | null | undefined) =>
	p ? [p.nombres, p.apellidos].filter(Boolean).join(' ').trim() || p.nombre || 'Sin nombre' : 'Sin nombre';

/** Personas que pueden ser responsables del seguimiento (personal vigente). */
export async function getResponsables(client: SupabaseClient): Promise<PersonaPlan[]> {
	const { data, error } = await client.from('personal').select('id_personal, nombres, apellidos, nombre, cargo, foto_url').neq('estado', 'baja').is('fecha_cese', null).order('apellidos');
	if (error) throw error;
	return (data ?? []).map((p: any) => ({ id_personal: p.id_personal, nombre: nombrePersona(p), cargo: p.cargo, foto_url: p.foto_url }));
}
/** Indicadores para elegir: los frecuentes más los KPIs activos de Evaluaciones (en %). */
export async function getIndicadores(client: SupabaseClient): Promise<{ nombre: string; unidad: string; detalle: string }[]> {
	const base = INDICADORES_BASE.map((x) => ({ ...x, detalle: x.unidad }));
	const { data } = await client.from('rrhh_kpi').select('nombre').eq('activo', true).order('orden');
	const kpis = (data ?? []).map((k: any) => ({ nombre: `${k.nombre} (%)`, unidad: '%', detalle: 'KPI de Evaluaciones' }));
	return [...base, ...kpis.filter((k) => !base.some((b) => b.nombre.toLowerCase() === k.nombre.toLowerCase()))];
}

export interface Sugerencia {
	clave: string;
	origen: 'evaluacion' | 'desempeno';
	titulo: string;
	detalle: string;
	objetivo: Partial<Objetivo>;
}
const prioridadPorBrecha = (brecha: number): Prioridad => (brecha >= 20 ? 'alta' : brecha >= 10 ? 'media' : 'baja');
/**
 * Sugerencias para el plan, de las evaluaciones más recientes del trabajador: acciones de mejora y KPIs bajo su meta
 * (Evaluaciones) y parámetros con nota menor a 75 (Desempeño). Si el usuario no puede leer esas tablas, no hay sugerencias.
 */
export async function getSugerencias(client: SupabaseClient, idPersonal: number, responsables: PersonaPlan[]): Promise<Sugerencia[]> {
	const [ev, de] = await Promise.all([
		client.from('rrhh_evaluacion').select('id_evaluacion, tipo, periodo, kpis, plan_mejora, estado').eq('id_personal', idPersonal).order('periodo_fin', { ascending: false }).limit(2),
		client.from('desempeno_evaluacion').select('id_desempeno, periodo, parametros, estado').eq('id_personal', idPersonal).neq('estado', 'baja').order('periodo', { ascending: false }).limit(1)
	]);
	const s: Sugerencia[] = [];
	const porNombre = (n: string) => responsables.find((r) => r.nombre.toLowerCase() === (n ?? '').trim().toLowerCase())?.id_personal ?? null;
	for (const e of (ev.data ?? []) as any[]) {
		const per = `${e.tipo === 'semestral' ? 'Semestral' : 'Mensual'} ${e.periodo}`;
		(e.plan_mejora ?? []).forEach((a: any, i: number) => {
			if (a.estado === 'completado' || !(a.objetivo || a.area)) return;
			s.push({
				clave: `ev:${e.id_evaluacion}:accion:${i}`,
				origen: 'evaluacion',
				titulo: a.objetivo || a.area,
				detalle: `Acción de mejora · Evaluación ${per}`,
				objetivo: {
					objetivo: String(a.objetivo || a.area).slice(0, 200),
					prioridad: (['alta', 'media', 'baja'].includes(a.prioridad) ? a.prioridad : 'media') as Prioridad,
					accion: String(a.acciones ?? '').slice(0, 1000),
					id_responsable: porNombre(a.responsable),
					...(a.fecha_inicio ? { fecha_inicio: a.fecha_inicio } : {}),
					...(a.fecha_limite ? { fecha_limite: a.fecha_limite } : {})
				}
			});
		});
		for (const k of (e.kpis ?? []) as any[]) {
			if (k.resultado == null || !(Number(k.resultado) < Number(k.meta))) continue;
			s.push({
				clave: `ev:${e.id_evaluacion}:kpi:${k.nombre}`,
				origen: 'evaluacion',
				titulo: `Mejorar ${k.nombre.toLowerCase()}`,
				detalle: `KPI ${k.resultado} % de ${k.meta} % · Evaluación ${per}`,
				objetivo: {
					objetivo: `Mejorar ${k.nombre.toLowerCase()}`.slice(0, 200),
					prioridad: prioridadPorBrecha(Number(k.meta) - Number(k.resultado)),
					indicador: `${k.nombre} (%)`,
					unidad: '%',
					valor_inicial: Number(k.resultado),
					meta: Number(k.meta)
				}
			});
		}
	}
	for (const e of (de.data ?? []) as any[]) {
		for (const p of (e.parametros ?? []) as any[]) {
			if (p.puntaje == null || !(Number(p.puntaje) < 75)) continue;
			const nombre = PARAMETROS.find((x) => x.clave === p.clave)?.nombre ?? String(p.clave);
			s.push({
				clave: `de:${e.id_desempeno}:${p.clave}`,
				origen: 'desempeno',
				titulo: `Mejorar ${nombre.toLowerCase()}`,
				detalle: `Desempeño ${e.periodo}: ${Math.round(Number(p.puntaje))} de 100`,
				objetivo: {
					objetivo: `Mejorar ${nombre.toLowerCase()}`.slice(0, 200),
					prioridad: prioridadPorBrecha(75 - Number(p.puntaje)),
					indicador: `${nombre} (puntaje de Desempeño)`.slice(0, 120),
					unidad: 'puntos',
					valor_inicial: Math.round(Number(p.puntaje)),
					meta: 80
				}
			});
		}
	}
	return s;
}

// ─────────────────────────── Escritura (funciones de la base) ───────────────────────────

const aJson = (o: Objetivo) => ({
	id_objetivo: o.id_objetivo ?? null,
	objetivo: o.objetivo.trim(),
	prioridad: o.prioridad,
	accion: o.accion.trim(),
	indicador: o.indicador.trim(),
	unidad: o.unidad.trim(),
	valor_inicial: Number(o.valor_inicial),
	meta: Number(o.meta),
	id_responsable: o.id_responsable,
	frecuencia: o.frecuencia,
	fecha_inicio: o.fecha_inicio,
	fecha_limite: o.fecha_limite,
	origen: o.origen,
	origen_clave: o.origen_clave
});
export async function guardarPlan(client: SupabaseClient, idPlan: number | null, idPersonal: number, periodo: string, objetivos: Objetivo[]): Promise<number> {
	for (const o of objetivos) {
		const err = validarObjetivo(o);
		if (err) throw new Error(`${o.objetivo.trim() || 'Objetivo'}: ${err}.`);
	}
	if (objetivos.length > TOPE_OBJETIVOS) throw new Error(`Un plan admite como máximo ${TOPE_OBJETIVOS} objetivos.`);
	const { data, error } = await client.rpc('fn_plan_mejora_guardar', { p_id: idPlan, p_personal: idPersonal, p_periodo: periodo, p_objetivos: objetivos.map(aJson) });
	if (error) throw error;
	return data as number;
}
export async function cambiarEstadoPlan(client: SupabaseClient, idPlan: number, accion: AccionPlan, comentario?: string): Promise<void> {
	const { error } = await client.rpc('fn_plan_mejora_estado', { p_id: idPlan, p_accion: accion, p_comentario: comentario?.trim() || null });
	if (error) throw error;
}
export async function comentarPlan(client: SupabaseClient, idPlan: number, texto: string): Promise<void> {
	const { error } = await client.rpc('fn_plan_mejora_comentar', { p_id: idPlan, p_texto: texto });
	if (error) throw error;
}
export async function registrarMedicion(client: SupabaseClient, d: { id_objetivo: number; fecha: string; valor: number; comentario: string; evidencia_url: string | null }): Promise<void> {
	const { error } = await client.rpc('fn_plan_mejora_medir', { p_objetivo: d.id_objetivo, p_fecha: d.fecha, p_valor: d.valor, p_comentario: d.comentario.trim() || null, p_evidencia: d.evidencia_url });
	if (error) throw error;
}
export async function quitarMedicion(client: SupabaseClient, idMedicion: number): Promise<void> {
	const { error } = await client.rpc('fn_plan_mejora_quitar_medicion', { p_id: idMedicion });
	if (error) throw error;
}
/** Borrado permanente (solo administrador, plan dado de baja; la base lo exige). */
export async function eliminarPlanPermanente(client: SupabaseClient, idPlan: number): Promise<void> {
	const { data, error } = await client.from('rrhh_plan_mejora').delete().eq('id_plan', idPlan).eq('estado', 'baja').select('id_plan');
	if (error) throw error;
	if (!data?.length) throw new Error('No se pudo eliminar: solo un administrador borra planes dados de baja.');
}
