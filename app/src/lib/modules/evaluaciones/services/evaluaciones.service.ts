/**
 * Recursos Humanos → Evaluaciones de desempeño (17/12/2026, diseño de la clienta con imágenes).
 * Una evaluación (mensual o semestral) de un trabajador de Personal tiene 6 pasos: Datos generales, Competencias
 * (1–5 estrellas), KPIs (resultado vs. meta, con peso), Evaluación final (Competencias 40 % + KPIs 60 %), Plan de mejora
 * y Revisión y envío. Se guarda una copia de competencias/KPIs evaluados (jsonb) en rrhh_evaluacion.
 * Tablas: rrhh_competencia, rrhh_kpi, rrhh_evaluacion (migración 20261217120000_rrhh_evaluaciones.sql).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { calcularAsistencia, getMarcas, type DiaAsistencia } from '$lib/modules/asistencia/services/asistencia.service';
import type { Horario } from '$lib/modules/personal/services/horarios.service';
import type { Personal } from '$lib/modules/personal/services/personal.service';

// ─────────────────────────── Tipos ───────────────────────────

export type TipoEvaluacion = 'mensual' | 'semestral';
export type EstadoEvaluacion = 'borrador' | 'en_revision' | 'aprobada' | 'observada';
export type TipoCompetencia = 'tecnica' | 'blanda';

export interface Competencia {
	id_competencia: number;
	tipo: TipoCompetencia;
	nombre: string;
	descripcion: string | null;
	icono: string | null;
	orden: number;
	activo: boolean;
}

export interface Kpi {
	id_kpi: number;
	nombre: string;
	descripcion: string | null;
	meta: number;
	peso: number;
	orden: number;
	activo: boolean;
}

/** Competencia tal como se evaluó (copia en la evaluación). calificacion 0 = sin calificar. */
export interface CompetenciaEvaluada {
	id_competencia: number;
	tipo: TipoCompetencia;
	nombre: string;
	descripcion: string | null;
	icono: string | null;
	calificacion: number;
	comentario: string;
}

/** KPI tal como se evaluó. resultado null = sin registrar. puntaje: 0–100 (por defecto min(100, cumplimiento)). */
export interface KpiEvaluado {
	id_kpi: number;
	nombre: string;
	descripcion: string | null;
	meta: number;
	peso: number;
	resultado: number | null;
	puntaje: number | null;
}

export type PrioridadMejora = 'alta' | 'media' | 'baja';
export type EstadoMejora = 'pendiente' | 'en_curso' | 'completado';
export interface AccionMejora {
	area: string;
	prioridad: PrioridadMejora;
	objetivo: string;
	acciones: string;
	responsable: string;
	fecha_inicio: string | null;
	fecha_limite: string | null;
	recurso: string;
	estado: EstadoMejora;
}

export interface EventoHistorial {
	evento: string;
	usuario: string;
	fecha: string;
}

export interface Evaluacion {
	id_evaluacion?: number;
	id_personal: number | null;
	id_centro_costo: number | null;
	area: string | null;
	puesto: string | null;
	tipo: TipoEvaluacion;
	periodo: string;
	periodo_inicio: string;
	periodo_fin: string;
	fecha_evaluacion: string;
	siguiente_evaluacion: string | null;
	id_evaluador: number | null;
	objetivos: string[];
	competencias: CompetenciaEvaluada[];
	comentarios_competencias: string | null;
	kpis: KpiEvaluado[];
	notas_evaluador: string | null;
	fortalezas: string | null;
	aspectos_mejora: string | null;
	plan_mejora: AccionMejora[];
	comentario_evaluador: string | null;
	comentario_colaborador: string | null;
	comentario_revision: string | null;
	historial: EventoHistorial[];
	puntaje_competencias: number | null;
	puntaje_kpis: number | null;
	puntaje_final: number | null;
	estado: EstadoEvaluacion;
	paso: number;
	enviado_en?: string | null;
	revisado_en?: string | null;
	revisado_por?: string | null;
	usuario?: string | null;
	created_at?: string;
	updated_at?: string;
}

/** Evaluación con los nombres que se muestran en listas y tableros. */
export interface EvaluacionLista extends Evaluacion {
	id_evaluacion: number;
	personal: { id_personal: number; nombres: string | null; apellidos: string | null; nombre: string | null; cargo: string | null; foto_url: string | null; numero_documento?: string | null } | null;
	centro_costo: { codigo: string | null; nombre: string | null; tipo: string | null; proyecto?: { nombre_proyecto: string | null; tipo_venta: string | null } | { nombre_proyecto: string | null; tipo_venta: string | null }[] | null } | null;
	evaluador: { nombre: string } | null;
}

// ─────────────────────────── Constantes de presentación ───────────────────────────

export const AREAS_EVALUACION = ['Obra', 'Consultoría', 'Corporativo'];

export const TIPOS_EVALUACION: { value: TipoEvaluacion; label: string; corto: string; descripcion: string }[] = [
	{ value: 'mensual', label: 'Evaluación Mensual', corto: 'Mensual', descripcion: 'Medición del desempeño y cumplimiento de objetivos mensuales.' },
	{ value: 'semestral', label: 'Evaluación Semestral', corto: '6 Meses', descripcion: 'Evaluación integral de competencias y desarrollo profesional.' }
];

export const ESTADOS_EVALUACION: Record<EstadoEvaluacion, { texto: string; clase: string; punto: string }> = {
	borrador: { texto: 'Borrador', clase: 'bg-slate-50 text-slate-600 border-slate-200', punto: 'bg-slate-400' },
	en_revision: { texto: 'En revisión', clase: 'bg-violet-50 text-violet-700 border-violet-200', punto: 'bg-violet-500' },
	aprobada: { texto: 'Aprobada', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200', punto: 'bg-emerald-500' },
	observada: { texto: 'Observada', clase: 'bg-amber-50 text-amber-700 border-amber-200', punto: 'bg-amber-500' }
};

export type Nivel = 'excelente' | 'bueno' | 'regular' | 'deficiente';
/** Escala de la nota final (0–100). */
export const ESCALA: { nivel: Nivel; texto: string; rango: string; min: number; estrellas: number; descripcion: string; color: string; clase: string }[] = [
	{ nivel: 'excelente', texto: 'Excelente', rango: '90 - 100', min: 90, estrellas: 5, descripcion: 'Desempeño excepcional, supera lo esperado.', color: '#16a34a', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
	{ nivel: 'bueno', texto: 'Bueno', rango: '75 - 89', min: 75, estrellas: 4, descripcion: 'Desempeño sólido, cumple con lo esperado.', color: '#2563eb', clase: 'bg-blue-50 text-blue-700 border-blue-200' },
	{ nivel: 'regular', texto: 'Regular', rango: '60 - 74', min: 60, estrellas: 3, descripcion: 'Desempeño aceptable, necesita mejoras.', color: '#f59e0b', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
	{ nivel: 'deficiente', texto: 'Deficiente', rango: '< 60', min: 0, estrellas: 2, descripcion: 'Desempeño por debajo de lo esperado.', color: '#ef4444', clase: 'bg-rose-50 text-rose-700 border-rose-200' }
];

/** Guía de calificación de competencias (1–5 estrellas). */
export const GUIA_ESTRELLAS = [
	{ estrellas: 5, texto: '5 - Excelente', descripcion: 'Desempeño excepcional, supera lo esperado.' },
	{ estrellas: 4, texto: '4 - Bueno', descripcion: 'Desempeño sólido, cumple lo esperado.' },
	{ estrellas: 3, texto: '3 - Regular', descripcion: 'Desempeño aceptable, necesita mejoras.' },
	{ estrellas: 2, texto: '2 - Deficiente', descripcion: 'Desempeño por debajo de lo esperado.' },
	{ estrellas: 1, texto: '1 - Muy Deficiente', descripcion: 'Desempeño muy bajo, requiere acción inmediata.' }
];

export const PRIORIDADES: Record<PrioridadMejora, { texto: string; clase: string; color: string }> = {
	alta: { texto: 'Alta', clase: 'bg-rose-50 text-rose-700 border-rose-200', color: '#ef4444' },
	media: { texto: 'Media', clase: 'bg-amber-50 text-amber-700 border-amber-200', color: '#f59e0b' },
	baja: { texto: 'Baja', clase: 'bg-blue-50 text-blue-700 border-blue-200', color: '#3b82f6' }
};
export const ESTADOS_MEJORA: Record<EstadoMejora, { texto: string; clase: string }> = {
	pendiente: { texto: 'Pendiente', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
	en_curso: { texto: 'En curso', clase: 'bg-blue-50 text-blue-700 border-blue-200' },
	completado: { texto: 'Completado', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
};
export const RECURSOS_MEJORA = ['Capacitación', 'Software', 'Mentoría', 'Curso externo', 'Práctica en proyecto', 'Otro'];

/** Peso de cada parte en la nota final. */
export const PESO_COMPETENCIAS = 0.4;
export const PESO_KPIS = 0.6;

// ─────────────────────────── Cálculos (puros) ───────────────────────────

const r1 = (n: number) => Math.round(n * 10) / 10;

export function nivelDe(puntaje: number | null | undefined): (typeof ESCALA)[number] | null {
	if (puntaje == null || Number.isNaN(puntaje)) return null;
	return ESCALA.find((e) => puntaje >= e.min) ?? ESCALA[ESCALA.length - 1];
}

/** Promedio (1–5) de las competencias calificadas de un tipo (o de todas). null si ninguna está calificada. */
export function promedioCompetencias(lista: CompetenciaEvaluada[], tipo?: TipoCompetencia): number | null {
	const cal = lista.filter((c) => (!tipo || c.tipo === tipo) && c.calificacion > 0);
	if (!cal.length) return null;
	return r1(cal.reduce((t, c) => t + c.calificacion, 0) / cal.length);
}

/** Suma de estrellas y máximo posible de un tipo (p. ej. "24 / 30"). */
export function sumaCompetencias(lista: CompetenciaEvaluada[], tipo: TipoCompetencia): { suma: number; maximo: number } {
	const delTipo = lista.filter((c) => c.tipo === tipo);
	return { suma: delTipo.reduce((t, c) => t + (c.calificacion || 0), 0), maximo: delTipo.length * 5 };
}

/** Puntaje de competencias sobre 100: promedio de estrellas ÷ 5 × 100. */
export function puntajeCompetencias(lista: CompetenciaEvaluada[]): number | null {
	const p = promedioCompetencias(lista);
	return p == null ? null : r1((p / 5) * 100);
}

/** Cumplimiento del KPI en % (resultado ÷ meta). */
export function cumplimientoKpi(k: Pick<KpiEvaluado, 'meta' | 'resultado'>): number | null {
	if (k.resultado == null || !k.meta) return null;
	return Math.round((k.resultado / k.meta) * 100);
}

/** Puntaje sugerido (0–100) a partir del cumplimiento. */
export function puntajeSugeridoKpi(k: Pick<KpiEvaluado, 'meta' | 'resultado'>): number | null {
	const c = cumplimientoKpi(k);
	return c == null ? null : Math.min(100, Math.max(0, c));
}

export type EstadoKpi = 'cumplido' | 'parcial' | 'no_cumplido';
/** Cumplido: ≥ 100 % de la meta; parcialmente: ≥ 90 %; si no, no cumplido. */
export function estadoKpi(k: Pick<KpiEvaluado, 'meta' | 'resultado'>): EstadoKpi | null {
	const c = cumplimientoKpi(k);
	if (c == null) return null;
	return c >= 100 ? 'cumplido' : c >= 90 ? 'parcial' : 'no_cumplido';
}
export const ESTADOS_KPI: Record<EstadoKpi, { texto: string; color: string; barra: string }> = {
	cumplido: { texto: 'Cumplidos', color: '#16a34a', barra: 'bg-emerald-500' },
	parcial: { texto: 'Parcialmente cumplidos', color: '#f59e0b', barra: 'bg-amber-400' },
	no_cumplido: { texto: 'No cumplidos', color: '#ef4444', barra: 'bg-rose-500' }
};

/** El indicador de asistencia se reconoce por su nombre (los KPIs son configurables). */
export const esKpiAsistencia = (k: Pick<KpiEvaluado, 'nombre'>) => /asistencia/i.test(k.nombre);

export interface AsistenciaPeriodo {
	laborables: number;
	asistidos: number;
	tardanzas: number;
	/** % de días laborables con asistencia. */
	pct: number;
}
/** Corrección del residente en el Tareo para un día (o feriado registrado). */
export type AjusteDia = 'asistio' | 'feriado' | 'sin_trabajo' | 'falta';
/**
 * Asistencia del periodo para sugerir el KPI, sobre los días del horario ya transcurridos. Manda la corrección del Tareo;
 * si no hay, cuentan las marcas. Un feriado trabajado cuenta como asistido y uno sin marcas no cuenta.
 * null = no se puede calcular (sin horario fijo o sin días laborables).
 */
export function asistenciaPeriodo(
	dias: Pick<DiaAsistencia, 'fecha' | 'programado' | 'estado' | 'marcas' | 'tardanza'>[],
	ajustes: ReadonlyMap<string, AjusteDia>
): AsistenciaPeriodo | null {
	let laborables = 0;
	let asistidos = 0;
	let tardanzas = 0;
	for (const d of dias) {
		if (!d.programado || d.estado === 'fuera_contrato') continue;
		const ajuste = ajustes.get(d.fecha);
		const asistio = ajuste === 'asistio' || (ajuste !== 'falta' && d.marcas.length > 0);
		if (!asistio && (ajuste === 'feriado' || ajuste === 'sin_trabajo' || (!ajuste && d.estado === 'en_curso'))) continue;
		laborables++;
		if (!asistio) continue;
		asistidos++;
		if (d.tardanza > 0) tardanzas++;
	}
	return laborables ? { laborables, asistidos, tardanzas, pct: Math.round((asistidos / laborables) * 100) } : null;
}

/** Puntaje ponderado de un KPI (puntaje × peso ÷ 100). */
export function ponderadoKpi(k: KpiEvaluado): number {
	return k.puntaje == null ? 0 : r1((k.puntaje * k.peso) / 100);
}

/** Puntaje de KPIs sobre 100: suma de ponderados ÷ suma de pesos (de los KPIs con puntaje) × 100. */
export function puntajeKpis(lista: KpiEvaluado[]): number | null {
	const con = lista.filter((k) => k.puntaje != null);
	const pesos = con.reduce((t, k) => t + k.peso, 0);
	if (!con.length || !pesos) return null;
	return r1((con.reduce((t, k) => t + (k.puntaje! * k.peso) / 100, 0) / pesos) * 100);
}

/** Nota final: Competencias 40 % + KPIs 60 %. Si falta una de las dos, la otra cuenta al 100 %. */
export function puntajeFinal(comp: number | null, kpis: number | null): number | null {
	if (comp == null && kpis == null) return null;
	if (comp == null) return kpis;
	if (kpis == null) return comp;
	return r1(comp * PESO_COMPETENCIAS + kpis * PESO_KPIS);
}

/** Recalcula los tres puntajes de la evaluación. */
export function recalcular(e: Evaluacion): Pick<Evaluacion, 'puntaje_competencias' | 'puntaje_kpis' | 'puntaje_final'> {
	const c = puntajeCompetencias(e.competencias);
	const k = puntajeKpis(e.kpis);
	return { puntaje_competencias: c, puntaje_kpis: k, puntaje_final: puntajeFinal(c, k) };
}

// ─────────────────────────── Periodos ───────────────────────────

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const finDeMes = (ym: string) => {
	const [a, m] = ym.split('-').map(Number);
	return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
};
export const sumarMeses = (fecha: string, n: number) => {
	const [a, m, d] = fecha.split('-').map(Number);
	const base = new Date(Date.UTC(a, m - 1 + n, 1));
	const ultimo = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
	return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), Math.min(d, ultimo))).toISOString().slice(0, 10);
};

/** Periodo que contiene la fecha: 'AAAA-MM' (mensual) o 'AAAA-S1'/'AAAA-S2' (semestral). */
export function periodoDe(tipo: TipoEvaluacion, fecha: string): string {
	return tipo === 'mensual' ? fecha.slice(0, 7) : `${fecha.slice(0, 4)}-S${Number(fecha.slice(5, 7)) <= 6 ? 1 : 2}`;
}

/** Inicio y fin del periodo. */
export function rangoPeriodo(tipo: TipoEvaluacion, periodo: string): { inicio: string; fin: string } {
	if (tipo === 'mensual') return { inicio: `${periodo}-01`, fin: finDeMes(periodo) };
	const anio = periodo.slice(0, 4);
	return periodo.endsWith('S1') ? { inicio: `${anio}-01-01`, fin: `${anio}-06-30` } : { inicio: `${anio}-07-01`, fin: `${anio}-12-31` };
}

/** "Mayo 2026" o "1er Semestre 2026". */
export function nombrePeriodo(tipo: TipoEvaluacion, periodo: string): string {
	if (tipo === 'mensual') return `${MESES[Number(periodo.slice(5, 7)) - 1]} ${periodo.slice(0, 4)}`;
	return `${periodo.endsWith('S1') ? '1er' : '2do'} Semestre ${periodo.slice(0, 4)}`;
}

/** Periodo anterior ('2026-05' → '2026-04'; '2026-S1' → '2025-S2'). */
export function periodoAnterior(tipo: TipoEvaluacion, periodo: string): string {
	if (tipo === 'mensual') return sumarMeses(`${periodo}-01`, -1).slice(0, 7);
	const anio = Number(periodo.slice(0, 4));
	return periodo.endsWith('S2') ? `${anio}-S1` : `${anio - 1}-S2`;
}

/** Opciones de periodo para un selector (los últimos n, el más reciente primero). */
export function opcionesPeriodo(tipo: TipoEvaluacion, hoy: string, n = tipo === 'mensual' ? 18 : 6): { value: string; label: string }[] {
	const lista: { value: string; label: string }[] = [];
	let p = periodoDe(tipo, hoy);
	for (let i = 0; i < n; i++) {
		lista.push({ value: p, label: nombrePeriodo(tipo, p) });
		p = periodoAnterior(tipo, p);
	}
	return lista;
}

/** Siguiente evaluación sugerida: la fecha de evaluación + 1 mes (mensual) o + 6 meses (semestral). */
export const siguienteSugerida = (tipo: TipoEvaluacion, fecha: string) => sumarMeses(fecha, tipo === 'mensual' ? 1 : 6);

/** Antigüedad legible desde la fecha de ingreso: "3 años, 3 meses". */
export function antiguedad(ingreso: string | null, hoy: string): string {
	if (!ingreso || ingreso > hoy) return '—';
	const [a1, m1, d1] = ingreso.split('-').map(Number);
	const [a2, m2, d2] = hoy.split('-').map(Number);
	let meses = (a2 - a1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
	if (meses < 0) meses = 0;
	const anios = Math.floor(meses / 12);
	const resto = meses % 12;
	const partes = [anios ? `${anios} año${anios === 1 ? '' : 's'}` : '', resto ? `${resto} mes${resto === 1 ? '' : 'es'}` : ''].filter(Boolean);
	return partes.join(', ') || 'Menos de un mes';
}

/** Evaluación nueva, vacía, con el catálogo activo copiado. */
export function evaluacionNueva(tipo: TipoEvaluacion, hoy: string, competencias: Competencia[], kpis: Kpi[]): Evaluacion {
	const periodo = periodoDe(tipo, hoy);
	const { inicio, fin } = rangoPeriodo(tipo, periodo);
	return {
		id_personal: null,
		id_centro_costo: null,
		area: null,
		puesto: null,
		tipo,
		periodo,
		periodo_inicio: inicio,
		periodo_fin: fin,
		fecha_evaluacion: hoy,
		siguiente_evaluacion: siguienteSugerida(tipo, hoy),
		id_evaluador: null,
		objetivos: [],
		competencias: competencias
			.filter((c) => c.activo)
			.sort((a, b) => (a.tipo === b.tipo ? a.orden - b.orden : a.tipo === 'tecnica' ? -1 : 1))
			.map((c) => ({ id_competencia: c.id_competencia, tipo: c.tipo, nombre: c.nombre, descripcion: c.descripcion, icono: c.icono, calificacion: 0, comentario: '' })),
		comentarios_competencias: null,
		kpis: kpis
			.filter((k) => k.activo)
			.sort((a, b) => a.orden - b.orden)
			.map((k) => ({ id_kpi: k.id_kpi, nombre: k.nombre, descripcion: k.descripcion, meta: Number(k.meta), peso: Number(k.peso), resultado: null, puntaje: null })),
		notas_evaluador: null,
		fortalezas: null,
		aspectos_mejora: null,
		plan_mejora: [],
		comentario_evaluador: null,
		comentario_colaborador: null,
		comentario_revision: null,
		historial: [],
		puntaje_competencias: null,
		puntaje_kpis: null,
		puntaje_final: null,
		estado: 'borrador',
		paso: 1
	};
}

/** Qué falta para poder pasar del paso indicado (vacío = listo). */
export function validarPaso(e: Evaluacion, paso: number): string[] {
	const faltan: string[] = [];
	if (paso === 1) {
		if (!e.id_personal) faltan.push('Elige al colaborador.');
		if (!e.id_evaluador) faltan.push('Elige al evaluador.');
		if (!e.fecha_evaluacion) faltan.push('Indica la fecha de evaluación.');
		if (e.periodo_fin < e.periodo_inicio) faltan.push('El periodo evaluado termina antes de empezar.');
	}
	if (paso === 2 && e.competencias.some((c) => !c.calificacion)) faltan.push('Califica todas las competencias (de 1 a 5 estrellas).');
	if (paso === 3 && e.kpis.some((k) => k.resultado == null || k.puntaje == null)) faltan.push('Registra el resultado de todos los KPIs.');
	if (paso === 5 && e.plan_mejora.some((a) => !a.area.trim() || !a.objetivo.trim())) faltan.push('Cada objetivo del plan de mejora necesita su área y su objetivo.');
	return faltan;
}

// ─────────────────────────── Datos ───────────────────────────

const SELECT_LISTA =
	'*, personal:id_personal(id_personal, nombres, apellidos, nombre, cargo, foto_url, numero_documento), centro_costo:id_centro_costo(codigo, nombre, tipo, proyecto(nombre_proyecto, tipo_venta)), evaluador:id_evaluador(nombre)';

const aLista = (r: any): EvaluacionLista => ({
	...r,
	puntaje_competencias: r.puntaje_competencias == null ? null : Number(r.puntaje_competencias),
	puntaje_kpis: r.puntaje_kpis == null ? null : Number(r.puntaje_kpis),
	puntaje_final: r.puntaje_final == null ? null : Number(r.puntaje_final),
	personal: Array.isArray(r.personal) ? r.personal[0] : r.personal,
	centro_costo: Array.isArray(r.centro_costo) ? r.centro_costo[0] : r.centro_costo,
	evaluador: Array.isArray(r.evaluador) ? r.evaluador[0] : r.evaluador
});

/** Días del periodo (marcas contra su horario) y correcciones del Tareo. null = sin horario o sin código de huellero. */
export async function getDiasPeriodo(
	client: SupabaseClient,
	p: Pick<Personal, 'id_personal' | 'pin' | 'id_horario' | 'fecha_ingreso' | 'fecha_cese'>,
	desde: string,
	hasta: string,
	hoy: string
): Promise<{ dias: DiaAsistencia[]; ajustes: Map<string, AjusteDia>; horario: Horario } | null> {
	if (!p.id_horario || !p.pin) return null;
	const [marcas, resHorario, corregidos] = await Promise.all([
		getMarcas(client, p.pin, desde, hasta),
		client.from('horario').select('*, horario_dia(*)').eq('id_horario', p.id_horario).single(),
		client.rpc('fn_rrhh_dias_corregidos', { p_id_personal: p.id_personal, p_desde: desde, p_hasta: hasta })
	]);
	const error = resHorario.error ?? corregidos.error;
	if (error) throw error;
	const horario = resHorario.data as Horario;
	const ajustes = new Map<string, AjusteDia>(((corregidos.data ?? []) as { fecha: string; estado: AjusteDia }[]).map((x) => [x.fecha, x.estado]));
	return { dias: calcularAsistencia(marcas, horario, desde, hasta, hoy, { ingreso: p.fecha_ingreso, cese: p.fecha_cese }), ajustes, horario };
}

/** Asistencia real del trabajador en el periodo (marcas, horario, feriados y correcciones del Tareo). */
export async function getAsistenciaPeriodo(...args: Parameters<typeof getDiasPeriodo>): Promise<AsistenciaPeriodo | null> {
	const d = await getDiasPeriodo(...args);
	return d && asistenciaPeriodo(d.dias, d.ajustes);
}

export async function getCompetencias(client: SupabaseClient, soloActivas = false): Promise<Competencia[]> {
	let q = client.from('rrhh_competencia').select('*').order('tipo', { ascending: false }).order('orden').order('nombre');
	if (soloActivas) q = q.eq('activo', true);
	const { data, error } = await q;
	if (error) throw error;
	return (data ?? []) as Competencia[];
}

export async function guardarCompetencia(client: SupabaseClient, c: Partial<Competencia> & Pick<Competencia, 'tipo' | 'nombre'>): Promise<void> {
	const fila = { tipo: c.tipo, nombre: c.nombre.trim(), descripcion: c.descripcion?.trim() || null, icono: c.icono || null, orden: c.orden ?? 0, activo: c.activo ?? true };
	const { error } = c.id_competencia
		? await client.from('rrhh_competencia').update(fila).eq('id_competencia', c.id_competencia)
		: await client.from('rrhh_competencia').insert(fila);
	if (error) throw error;
}

export async function getKpis(client: SupabaseClient, soloActivos = false): Promise<Kpi[]> {
	let q = client.from('rrhh_kpi').select('*').order('orden').order('nombre');
	if (soloActivos) q = q.eq('activo', true);
	const { data, error } = await q;
	if (error) throw error;
	return ((data ?? []) as any[]).map((k) => ({ ...k, meta: Number(k.meta), peso: Number(k.peso) })) as Kpi[];
}

export async function guardarKpi(client: SupabaseClient, k: Partial<Kpi> & Pick<Kpi, 'nombre' | 'meta' | 'peso'>): Promise<void> {
	const fila = { nombre: k.nombre.trim(), descripcion: k.descripcion?.trim() || null, meta: k.meta, peso: k.peso, orden: k.orden ?? 0, activo: k.activo ?? true };
	const { error } = k.id_kpi ? await client.from('rrhh_kpi').update(fila).eq('id_kpi', k.id_kpi) : await client.from('rrhh_kpi').insert(fila);
	if (error) throw error;
}

/** Evaluaciones con nombres, filtradas. Ordenadas de la más reciente a la más antigua. */
export async function getEvaluaciones(
	client: SupabaseClient,
	filtros: { tipo?: TipoEvaluacion; periodos?: string[]; estados?: EstadoEvaluacion[]; idPersonal?: number; desdePeriodo?: string } = {}
): Promise<EvaluacionLista[]> {
	const lista: EvaluacionLista[] = [];
	for (let desde = 0; ; desde += 1000) {
		let q = client.from('rrhh_evaluacion').select(SELECT_LISTA).order('fecha_evaluacion', { ascending: false }).order('id_evaluacion', { ascending: false });
		if (filtros.tipo) q = q.eq('tipo', filtros.tipo);
		if (filtros.periodos?.length) q = q.in('periodo', filtros.periodos);
		if (filtros.estados?.length) q = q.in('estado', filtros.estados);
		if (filtros.idPersonal) q = q.eq('id_personal', filtros.idPersonal);
		if (filtros.desdePeriodo) q = q.gte('periodo', filtros.desdePeriodo);
		const { data, error } = await q.range(desde, desde + 999);
		if (error) throw error;
		lista.push(...(data ?? []).map(aLista));
		if ((data ?? []).length < 1000) break;
	}
	return lista;
}

export async function getEvaluacion(client: SupabaseClient, id: number): Promise<EvaluacionLista> {
	const { data, error } = await client.from('rrhh_evaluacion').select(SELECT_LISTA).eq('id_evaluacion', id).single();
	if (error) throw error;
	return aLista(data);
}

/** Última evaluación del trabajador anterior al periodo indicado (del mismo tipo). */
export async function getEvaluacionAnterior(client: SupabaseClient, idPersonal: number, tipo: TipoEvaluacion, periodo: string): Promise<EvaluacionLista | null> {
	const { data, error } = await client
		.from('rrhh_evaluacion')
		.select(SELECT_LISTA)
		.eq('id_personal', idPersonal)
		.eq('tipo', tipo)
		.lt('periodo', periodo)
		.order('periodo', { ascending: false })
		.limit(1);
	if (error) throw error;
	return data?.[0] ? aLista(data[0]) : null;
}

/** Columnas que se guardan (sin lo embebido ni lo que pone la base). */
function aFila(e: Evaluacion) {
	return {
		id_personal: e.id_personal,
		id_centro_costo: e.id_centro_costo,
		area: e.area || null,
		puesto: e.puesto || null,
		tipo: e.tipo,
		periodo: e.periodo,
		periodo_inicio: e.periodo_inicio,
		periodo_fin: e.periodo_fin,
		fecha_evaluacion: e.fecha_evaluacion,
		siguiente_evaluacion: e.siguiente_evaluacion || null,
		id_evaluador: e.id_evaluador,
		objetivos: e.objetivos.map((o) => o.trim()).filter(Boolean),
		competencias: e.competencias,
		comentarios_competencias: e.comentarios_competencias || null,
		kpis: e.kpis,
		notas_evaluador: e.notas_evaluador || null,
		fortalezas: e.fortalezas || null,
		aspectos_mejora: e.aspectos_mejora || null,
		plan_mejora: e.plan_mejora,
		comentario_evaluador: e.comentario_evaluador || null,
		comentario_colaborador: e.comentario_colaborador || null,
		comentario_revision: e.comentario_revision || null,
		historial: e.historial,
		...recalcular(e),
		estado: e.estado,
		paso: e.paso,
		enviado_en: e.enviado_en ?? null
	};
}

/** RLS no da error cuando no deja tocar la fila: simplemente no cambia nada. Esto lo convierte en un aviso claro. */
function exigirCambio(filas: unknown[] | null) {
	if (!filas?.length) throw new Error('No se guardó el cambio: el registro ya cambió de estado o no tienes permiso. Recarga la página.');
}

/** Inserta o actualiza. Devuelve el id. Un trabajador tiene una sola evaluación por tipo y periodo. */
export async function guardarEvaluacion(client: SupabaseClient, e: Evaluacion, usuario: string | null): Promise<number> {
	const fila = aFila(e);
	if (e.id_evaluacion) {
		const { data, error } = await client.from('rrhh_evaluacion').update(fila).eq('id_evaluacion', e.id_evaluacion).select('id_evaluacion');
		if (error) throw traducirError(error);
		exigirCambio(data);
		return e.id_evaluacion;
	}
	const { data, error } = await client.from('rrhh_evaluacion').insert({ ...fila, usuario }).select('id_evaluacion').single();
	if (error) throw traducirError(error);
	return data.id_evaluacion as number;
}

function traducirError(error: { code?: string; message: string }) {
	if (error.code === '23505') return new Error('Este colaborador ya tiene una evaluación de ese tipo en ese periodo. Búscala en Historial o en Pendientes.');
	return error;
}

const evento = (texto: string, usuario: string | null): EventoHistorial => ({ evento: texto, usuario: usuario || 'Usuario', fecha: new Date().toISOString() });

/** Envía a revisión de RR. HH. */
export async function enviarARevision(client: SupabaseClient, e: Evaluacion, usuario: string | null): Promise<number> {
	return guardarEvaluacion(
		client,
		{ ...e, estado: 'en_revision', paso: 6, enviado_en: new Date().toISOString(), historial: [...e.historial, evento('Enviada a revisión de RR. HH.', usuario)] },
		usuario
	);
}

/** RR. HH. aprueba u observa (con comentario) una evaluación enviada a revisión. */
export async function revisarEvaluacion(client: SupabaseClient, ev: Evaluacion, decision: 'aprobada' | 'observada', comentario: string, usuario: string | null): Promise<void> {
	if (!ev.id_evaluacion) throw new Error('La evaluación no está guardada.');
	const { data, error } = await client
		.from('rrhh_evaluacion')
		.update({
			estado: decision,
			comentario_revision: comentario.trim() || null,
			revisado_en: new Date().toISOString(),
			revisado_por: usuario,
			historial: [...ev.historial, evento(decision === 'aprobada' ? 'Aprobada por RR. HH.' : `Observada por RR. HH.${comentario.trim() ? `: ${comentario.trim()}` : ''}`, usuario)]
		})
		.eq('id_evaluacion', ev.id_evaluacion)
		.eq('estado', 'en_revision')
		.select('id_evaluacion');
	if (error) throw error;
	exigirCambio(data);
}

export async function eliminarEvaluacion(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('rrhh_evaluacion').delete().eq('id_evaluacion', id).select('id_evaluacion');
	if (error) throw error;
	exigirCambio(data);
}

export interface CentroEvaluacion {
	id_centro_costo: number;
	codigo: string;
	nombre: string;
	/** Obra, Consultoría o Corporativo (misma regla que el tareo: un proyecto de consultoría no es obra). */
	area: string;
}

/** Área según el centro de costo: proyecto (salvo de consultoría) = Obra; consultoría = Consultoría; el resto = Corporativo. */
export function areaDeCentro(c: { tipo?: string | null; proyecto?: { tipo_venta?: string | null } | { tipo_venta?: string | null }[] | null } | null | undefined): string {
	if (!c) return 'Corporativo';
	const pr = Array.isArray(c.proyecto) ? c.proyecto[0] : c.proyecto;
	if (c.tipo === 'proyecto') return pr?.tipo_venta === 'consultoria' ? 'Consultoría' : 'Obra';
	if (c.tipo === 'consultoria') return 'Consultoría';
	return 'Corporativo';
}

/** Obras, consultorías y áreas activas para el selector "Proyecto / Obra" (el centro de un proyecto lleva su nombre). */
export async function getCentrosEvaluacion(client: SupabaseClient): Promise<CentroEvaluacion[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select('id_centro_costo, codigo, nombre, tipo, proyecto(nombre_proyecto, tipo_venta)')
		.in('tipo', ['proyecto', 'consultoria', 'bolsa general', 'area', 'otro', 'obra'])
		.eq('estado', 'activo')
		.order('codigo');
	if (error) throw error;
	return ((data ?? []) as any[]).map((c) => {
		const pr = Array.isArray(c.proyecto) ? c.proyecto[0] : c.proyecto;
		return { id_centro_costo: c.id_centro_costo, codigo: c.codigo ?? '', nombre: pr?.nombre_proyecto?.trim() || c.nombre, area: areaDeCentro(c) };
	});
}

/** Nombre del proyecto u obra de una evaluación. */
export function nombreProyecto(c: EvaluacionLista['centro_costo']): string {
	if (!c) return '—';
	const pr = Array.isArray(c.proyecto) ? c.proyecto[0] : c.proyecto;
	return pr?.nombre_proyecto?.trim() || c.nombre || c.codigo || '—';
}

/** Nombre del colaborador: "Carlos Rodríguez Pérez". */
export const nombreColaborador = (p: EvaluacionLista['personal']) =>
	p ? [p.nombres, p.apellidos].filter(Boolean).join(' ').trim() || p.nombre || 'Sin nombre' : 'Sin nombre';
