/**
 * Recursos Humanos → Formación → «Mis cursos» y «Mis actividades» (diseño de la clienta, 22/12/2026; migración
 * 20261225100000). Cada trabajador ve los cursos que CONSTRUNI le asignó (fn_formacion_mis_cursos, solo su ficha) y
 * los organiza: horarios por día y actividades pendientes (una por lección del curso, más las que agregue) con fecha
 * programada y fecha límite. Las lecciones hechas mueven el avance del curso; aprobar sigue siendo de RR. HH.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { llamar, type Insignia, type MaterialCurso, type Resultado, type TipoLeccion } from './formacion.service';

export interface LeccionMia {
	id_leccion: number;
	nivel: number;
	nivel_titulo: string;
	orden: number;
	tipo: TipoLeccion;
	titulo: string;
	xp: number;
	enlace: string | null;
}
export type Frecuencia = 'semanal' | 'quincenal' | 'mensual';
export interface Horario {
	dia: number; // 1 = lunes … 7 = domingo
	frecuencia: Frecuencia;
	desde: string; // HH:MM
	hasta: string;
}
export interface ActividadGuardada {
	id_leccion: number | null;
	titulo: string | null;
	orden: number;
	fecha_programada: string | null;
	fecha_limite: string | null;
	hecha_at: string | null;
}
export interface CursoMio {
	id_avance: number;
	id_asignacion: number;
	asignacion: string;
	orden: number;
	fecha_inicio: string;
	fecha_limite: string;
	resultado: Resultado;
	avance_pct: number;
	nota: number | null;
	fecha_fin: string | null;
	certificado_url: string | null;
	bloqueada: boolean;
	curso: {
		id_curso: number;
		codigo: string;
		nombre: string;
		categoria: string;
		modalidad: string;
		horas: number;
		imagen: string | null;
		materiales: MaterialCurso[];
		enlace: string | null;
		lugar: string | null;
		descripcion: string | null;
		requiere_evaluacion: boolean;
		nota_minima: number | null;
	};
	lecciones: LeccionMia[];
	horarios: Horario[];
	actividades: ActividadGuardada[];
}
/** Fila editable de «Actividades pendientes». */
export interface Actividad {
	id_leccion: number | null;
	titulo: string; // de la lección o escrito por el trabajador
	etiqueta: string; // «Módulo 7 - Last Planner»
	fecha_programada: string | null;
	fecha_limite: string | null;
	hecha: boolean;
	/** Ya estaba hecha al abrir el curso: «Actividades pendientes» la oculta (no se envía a la base). */
	hecha_antes?: boolean;
}

export const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map((label, i) => ({ value: String(i + 1), label }));
export const FRECUENCIAS: { value: Frecuencia; label: string }[] = [
	{ value: 'semanal', label: 'Semanal' },
	{ value: 'quincenal', label: 'Cada 2 semanas' },
	{ value: 'mensual', label: 'Mensual' }
];
export const MAX_HORARIOS = 14;
export const MAX_ACTIVIDADES = 80;
export const horarioNuevo = (dia = 1): Horario => ({ dia, frecuencia: 'semanal', desde: '19:00', hasta: '20:00' });

export const EVALUACION_FINAL = 'Evaluación final';
type ParaArmar = Pick<CursoMio, 'lecciones' | 'actividades'> & { fecha_limite?: string; curso?: { requiere_evaluacion: boolean } };
/**
 * Una actividad por lección del curso (con lo que el trabajador ya guardó), luego las que agregó él y, si el curso
 * pide evaluación, «Evaluación final» (con la fecha límite del curso) mientras no la tenga ya.
 */
export function armarActividades(c: ParaArmar): Actividad[] {
	const guardada = new Map(c.actividades.filter((a) => a.id_leccion != null).map((a) => [a.id_leccion!, a]));
	const deLecciones = c.lecciones.map((l, i): Actividad => {
		const g = guardada.get(l.id_leccion);
		return { id_leccion: l.id_leccion, titulo: l.titulo, etiqueta: `Módulo ${i + 1} - ${l.titulo}`, fecha_programada: g?.fecha_programada ?? null, fecha_limite: g?.fecha_limite ?? null, hecha: !!g?.hecha_at, hecha_antes: !!g?.hecha_at };
	});
	const propias = c.actividades
		.filter((a) => a.id_leccion == null)
		.map((a): Actividad => ({ id_leccion: null, titulo: a.titulo ?? '', etiqueta: a.titulo ?? '', fecha_programada: a.fecha_programada, fecha_limite: a.fecha_limite, hecha: !!a.hecha_at, hecha_antes: !!a.hecha_at }));
	if (c.curso?.requiere_evaluacion && !propias.some((a) => a.titulo.trim().toLowerCase() === EVALUACION_FINAL.toLowerCase())) {
		propias.push({ id_leccion: null, titulo: EVALUACION_FINAL, etiqueta: EVALUACION_FINAL, fecha_programada: null, fecha_limite: c.fecha_limite ?? null, hecha: false });
	}
	return [...deLecciones, ...propias];
}
export const actividadPropia = (): Actividad => ({ id_leccion: null, titulo: '', etiqueta: '', fecha_programada: null, fecha_limite: null, hecha: false });

/** «6 de 8 módulos · 75 %». Sin lecciones, el avance que registra RR. HH. */
export function progreso(c: Pick<CursoMio, 'lecciones' | 'avance_pct' | 'resultado'>, actividades: Actividad[]): { hechos: number; total: number; pct: number } {
	const total = c.lecciones.length;
	const hechos = actividades.filter((a) => a.id_leccion != null && a.hecha).length;
	if (c.resultado === 'aprobado') return { hechos: total, total, pct: 100 };
	return { hechos, total, pct: total ? Math.round((hechos / total) * 100) : c.avance_pct };
}

export type EstadoMio = 'en_curso' | 'por_iniciar' | 'completado' | 'desaprobado' | 'vencido' | 'bloqueado';
export const ESTADOS_MIO: Record<EstadoMio, Insignia & { icono: string }> = {
	en_curso: { texto: 'En curso', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200', icono: 'fa-circle text-[0.5rem] align-middle' },
	por_iniciar: { texto: 'Por iniciar', clase: 'bg-slate-100 text-slate-600 border-slate-200', icono: 'fa-circle text-[0.5rem] align-middle' },
	completado: { texto: 'Completado', clase: 'bg-blue-50 text-blue-700 border-blue-200', icono: 'fa-circle-check' },
	desaprobado: { texto: 'Desaprobado', clase: 'bg-rose-50 text-rose-700 border-rose-200', icono: 'fa-circle-xmark' },
	vencido: { texto: 'Vencido', clase: 'bg-rose-50 text-rose-700 border-rose-200', icono: 'fa-triangle-exclamation' },
	bloqueado: { texto: 'Bloqueado', clase: 'bg-slate-100 text-slate-500 border-slate-200', icono: 'fa-lock' }
};
export function estadoMio(c: Pick<CursoMio, 'resultado' | 'bloqueada' | 'fecha_limite' | 'avance_pct'>, pct: number, hoy: string): EstadoMio {
	if (c.resultado === 'aprobado') return 'completado';
	if (c.resultado === 'desaprobado') return 'desaprobado';
	if (c.bloqueada) return 'bloqueado';
	if (c.fecha_limite < hoy) return 'vencido';
	return pct > 0 || c.resultado === 'en_curso' ? 'en_curso' : 'por_iniciar';
}

const MESES_LARGOS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
/** Opciones del selector de mes («Septiembre 2026», valor «2026-09»): 6 meses atrás y 12 adelante, más «Todos los meses». */
export function opcionesMes(hoy: string): { value: string; label: string }[] {
	const [a, m] = hoy.split('-').map(Number);
	const l = [{ value: '', label: 'Todos los meses' }];
	for (let i = -6; i <= 12; i++) {
		const d = new Date(Date.UTC(a, m - 1 + i, 1));
		l.push({ value: d.toISOString().slice(0, 7), label: `${MESES_LARGOS[d.getUTCMonth()]} ${d.getUTCFullYear()}` });
	}
	return l;
}
/** La actividad cae en el mes («2026-09») por su fecha programada o límite; sin fechas, se muestra siempre. */
export const enMes = (a: Pick<Actividad, 'fecha_programada' | 'fecha_limite'>, mes: string) =>
	!mes || (!a.fecha_programada && !a.fecha_limite) || !!a.fecha_programada?.startsWith(mes) || !!a.fecha_limite?.startsWith(mes);

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** «22 sep» o, con año, «30 sep 2026». */
export function fechaMes(f: string | null | undefined, conAnio = false): string {
	if (!f) return '—';
	const [a, m, d] = f.slice(0, 10).split('-');
	return `${Number(d)} ${MESES[Number(m) - 1]}${conAnio ? ` ${a}` : ''}`;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export function validarPlanificacion(horarios: Horario[], actividades: Actividad[]): string | null {
	if (horarios.length > MAX_HORARIOS) return `Puedes registrar hasta ${MAX_HORARIOS} horarios por curso.`;
	for (const [i, h] of horarios.entries()) {
		if (!HORA.test(h.desde) || !HORA.test(h.hasta)) return `Completa la hora de inicio y fin del horario ${i + 1}.`;
		if (h.hasta <= h.desde) return `En el horario ${i + 1}, la hora «Hasta» debe ser posterior a «Desde».`;
	}
	const clave = (h: Horario) => `${h.dia}|${h.desde}`;
	if (new Set(horarios.map(clave)).size < horarios.length) return 'Hay dos horarios el mismo día a la misma hora.';
	if (actividades.length > MAX_ACTIVIDADES) return `Puedes registrar hasta ${MAX_ACTIVIDADES} actividades por curso.`;
	for (const [i, a] of actividades.entries()) {
		if (a.id_leccion == null && !a.titulo.trim()) return `Escribe el nombre de la actividad ${i + 1}.`;
		if (a.fecha_programada && a.fecha_limite && a.fecha_limite < a.fecha_programada) return `En «${a.etiqueta || a.titulo}», la fecha límite es anterior a la programada.`;
	}
	return null;
}

/** El usuario no tiene ficha de Personal enlazada: no es un error de carga, la pantalla explica qué hacer. */
export class SinFichaError extends Error {
	constructor() {
		super('Tu usuario no está enlazado a una ficha de Personal.');
		this.name = 'SinFichaError';
	}
}
export async function getMisCursos(client: SupabaseClient, idPersonal: number | null = null): Promise<CursoMio[]> {
	try {
		return await llamar<CursoMio[]>(client, 'fn_formacion_mis_cursos', { p_personal: idPersonal });
	} catch (err) {
		// PGRST202: la base aún no tiene la función (falta aplicar la migración 20261225100000).
		if (err instanceof Error && /no está enlazado a una ficha de Personal/.test(err.message)) throw new SinFichaError();
		if ((err as { code?: string })?.code === 'PGRST202') throw new Error('Falta actualizar la base de datos de Formación (migración «Mis cursos»). Pide al administrador del sistema que la aplique.');
		throw err;
	}
}
/** Devuelve el avance del curso (%) después de guardar. */
export function guardarPlanificacion(client: SupabaseClient, idAvance: number, horarios: Horario[], actividades: Actividad[]): Promise<number> {
	const e = validarPlanificacion(horarios, actividades);
	if (e) return Promise.reject(new Error(e));
	return llamar<number>(client, 'fn_formacion_guardar_planificacion', {
		p_avance: idAvance,
		p_horarios: horarios.map((h) => ({ dia: h.dia, frecuencia: h.frecuencia, desde: h.desde, hasta: h.hasta })),
		p_actividades: actividades.map((a) => ({ id_leccion: a.id_leccion, titulo: a.id_leccion == null ? a.titulo.trim() : null, fecha_programada: a.fecha_programada || null, fecha_limite: a.fecha_limite || null, hecha: a.hecha }))
	});
}
