/**
 * Recursos Humanos → Desempeño (migración 20261220100000): una nota por trabajador y periodo con 6 parámetros y pesos
 * por grupo (obreros, oficina, jefaturas).
 *  - Asistencia: se calcula aquí con las marcas, el horario y las correcciones del tareo (asistenciaDesempeno).
 *  - Competencias, formación, pesos, cobertura y nota final los calcula la base al guardar; calcularNota da la vista previa.
 *  - Productividad, calidad y seguridad aún no tienen registro en el ERP: «sin información».
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DiaAsistencia } from '$lib/modules/asistencia/services/asistencia.service';
import { getDiasPeriodo, type AjusteDia } from '$lib/modules/evaluaciones/services/evaluaciones.service';
import type { Personal } from '$lib/modules/personal/services/personal.service';
import { cargoDe, profesionDe } from './resumenPersonal.service';

export type Grupo = 'obrero' | 'oficina' | 'jefatura';
export type Frecuencia = 'mensual' | 'trimestral';
export type Clave = 'asistencia' | 'productividad' | 'calidad' | 'seguridad' | 'competencias' | 'formacion';
export type EstadoDesempeno = 'borrador' | 'cerrada' | 'baja';

export const GRUPOS: Record<Grupo, string> = { obrero: 'Obreros', oficina: 'Oficina y consultoría', jefatura: 'Jefaturas' };
export const ORDEN_GRUPOS: Grupo[] = ['obrero', 'oficina', 'jefatura'];
export const FRECUENCIAS: { value: Frecuencia; label: string }[] = [
	{ value: 'mensual', label: 'Mensual' },
	{ value: 'trimestral', label: 'Trimestral' }
];
export const PARAMETROS: { clave: Clave; nombre: string; icono: string; fuente: string }[] = [
	{ clave: 'asistencia', nombre: 'Asistencia y puntualidad', icono: 'fa-calendar-check', fuente: 'Huellero, horario y correcciones del tareo' },
	{ clave: 'productividad', nombre: 'Productividad', icono: 'fa-gauge-high', fuente: 'El ERP todavía no tiene este registro' },
	{ clave: 'calidad', nombre: 'Calidad del trabajo', icono: 'fa-award', fuente: 'El ERP todavía no tiene este registro' },
	{ clave: 'seguridad', nombre: 'Seguridad y normas', icono: 'fa-helmet-safety', fuente: 'El ERP todavía no tiene este registro' },
	{ clave: 'competencias', nombre: 'Competencias', icono: 'fa-people-group', fuente: 'Calificación del evaluador' },
	{ clave: 'formacion', nombre: 'Formación', icono: 'fa-graduation-cap', fuente: 'Cursos obligatorios del módulo Formación' }
];

export type ConfigGrupo = Record<Clave, number> & { grupo: Grupo; frecuencia: Frecuencia; cobertura_minima: number };
export interface CompetenciaDesempeno {
	id_competencia: number;
	tipo: 'tecnica' | 'blanda';
	nombre: string;
	descripcion: string | null;
	orden: number;
	activo: boolean;
	grupos: Grupo[];
	/** Qué significa cada nota de 1 a 5 (vacío = sin descripción). */
	escala: string[];
}
export interface ParametroEvaluado {
	clave: Clave;
	peso: number;
	/** Nota calculada con los registros. null = sin información. */
	sugerido: number | null;
	puntaje: number | null;
	motivo: string | null;
	detalle: string | null;
}
export interface Desempeno {
	id_desempeno: number;
	id_personal: number;
	grupo: Grupo;
	cargo: string | null;
	area: string | null;
	frecuencia: Frecuencia;
	periodo: string;
	inicio: string;
	fin: string;
	parametros: ParametroEvaluado[];
	competencias: { id_competencia: number; nombre: string; calificacion: number; nivel: string | null }[];
	comentario: string | null;
	cobertura: number;
	cobertura_minima: number;
	puntaje: number | null;
	estado: EstadoDesempeno;
	evaluador: string;
	cerrada_en: string | null;
	historial: { texto: string; usuario: string; fecha: string }[];
}

// ───────────── Grupo ─────────────
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Grupo deducido: jefatura por el cargo; obrero por el régimen o el cargo; si no, oficina. */
export function grupoSugerido(p: Pick<Personal, 'cargo' | 'regimen' | 'categoria'>): Grupo {
	const c = sinTildes(cargoDe(p));
	if (/(gerent|director|\bjef[ea]\b|coordinador|administrador|supervisor|residente)/.test(c) && !/(asistente|practicante|auxiliar)/.test(c)) return 'jefatura';
	if (p.regimen === 'construccion_civil' || profesionDe(p) === 'obreros' || /(albanil|fierrer|carpinter|gasfiter|soldador|encofrador|ayudante|peon|almacenero|vigilante|guardian)/.test(c)) return 'obrero';
	return 'oficina';
}
export const grupoDe = (p: Pick<Personal, 'cargo' | 'regimen' | 'categoria' | 'grupo_desempeno'>): Grupo => p.grupo_desempeno ?? grupoSugerido(p);

// ───────────── Periodos ─────────────
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const frecuenciaDe = (periodo: string): Frecuencia => (periodo.includes('T') ? 'trimestral' : 'mensual');
export const periodoDe = (f: Frecuencia, fecha: string) => (f === 'mensual' ? fecha.slice(0, 7) : `${fecha.slice(0, 4)}-T${Math.ceil(Number(fecha.slice(5, 7)) / 3)}`);
export const periodoValido = (p: string) => /^\d{4}-(0[1-9]|1[0-2]|T[1-4])$/.test(p);
export function rangoDe(periodo: string): { inicio: string; fin: string } {
	const anio = Number(periodo.slice(0, 4));
	const tri = periodo[5] === 'T';
	const mes = tri ? Number(periodo[6]) * 3 - 2 : Number(periodo.slice(5, 7));
	const iso = (d: Date) => d.toISOString().slice(0, 10);
	return { inicio: iso(new Date(Date.UTC(anio, mes - 1, 1))), fin: iso(new Date(Date.UTC(anio, mes - 1 + (tri ? 3 : 1), 0))) };
}
export function nombreDePeriodo(periodo: string): string {
	if (periodo[5] !== 'T') return `${MESES[Number(periodo.slice(5, 7)) - 1]} ${periodo.slice(0, 4)}`;
	const t = Number(periodo[6]);
	return `${t}.º trimestre ${periodo.slice(0, 4)} (${MESES[t * 3 - 3].slice(0, 3)}–${MESES[t * 3 - 1].slice(0, 3)})`;
}
/** Los últimos periodos, el actual primero. */
export function opcionesDePeriodo(f: Frecuencia, hoy: string): { value: string; label: string }[] {
	const [a, m] = hoy.split('-').map(Number);
	return Array.from({ length: f === 'mensual' ? 18 : 8 }, (_, i) => {
		const d = new Date(Date.UTC(a, m - 1 - i * (f === 'mensual' ? 1 : 3), 1)).toISOString().slice(0, 10);
		const p = periodoDe(f, d);
		return { value: p, label: nombreDePeriodo(p) };
	});
}

// ───────────── Asistencia ─────────────
export interface AsistenciaDesempeno {
	puntaje: number;
	laborables: number;
	faltas: number;
	tardanzas: number;
	minutos: number;
}
/**
 * Promedio de los días laborables: puntual 100; falta 0; tardanza descuenta según los minutos pasada la tolerancia, hasta
 * la mitad del día (60 min o más). Un día corregido en el tareo como asistido vale 100. No cuentan feriados sin marcas,
 * días sin trabajo, días sin contrato ni el día en curso. null = sin horario fijo, o sin ningún registro en el periodo.
 */
export function asistenciaDesempeno(
	dias: Pick<DiaAsistencia, 'fecha' | 'programado' | 'estado' | 'marcas' | 'tardanza'>[],
	ajustes: ReadonlyMap<string, AjusteDia>,
	tolerancia: number
): AsistenciaDesempeno | null {
	const r = { laborables: 0, faltas: 0, tardanzas: 0, minutos: 0 };
	let suma = 0;
	let registros = 0;
	for (const d of dias) {
		if (!d.programado || d.estado === 'fuera_contrato') continue;
		const a = ajustes.get(d.fecha);
		if (d.marcas.length || a === 'asistio' || a === 'falta') registros++;
		const asistio = a === 'asistio' || (a !== 'falta' && d.marcas.length > 0);
		if (!asistio && (a === 'feriado' || a === 'sin_trabajo' || (!a && d.estado === 'en_curso'))) continue;
		r.laborables++;
		if (!asistio) {
			r.faltas++;
			continue;
		}
		const tarde = a === 'asistio' ? 0 : Math.max(0, d.tardanza - tolerancia);
		if (tarde) {
			r.tardanzas++;
			r.minutos += tarde;
		}
		suma += 100 - (Math.min(tarde, 60) / 60) * 50;
	}
	return r.laborables && registros ? { ...r, puntaje: Math.round((suma / r.laborables) * 10) / 10 } : null;
}
const n = (cantidad: number, uno: string, varios: string) => `${cantidad} ${cantidad === 1 ? uno : varios}`;
export const textoAsistencia = (a: AsistenciaDesempeno) =>
	`${n(a.laborables, 'día laborable', 'días laborables')}, ${n(a.faltas, 'falta', 'faltas')}, ${n(a.tardanzas, 'tardanza', 'tardanzas')}${a.minutos ? ` (${a.minutos} min pasada la tolerancia)` : ''}`;

export async function getAsistenciaDesempeno(client: SupabaseClient, p: Personal, inicio: string, fin: string, hoy: string): Promise<AsistenciaDesempeno | null> {
	const d = await getDiasPeriodo(client, p, inicio, fin, hoy);
	return d && asistenciaDesempeno(d.dias, d.ajustes, d.horario.tolerancia_min ?? 0);
}

// ───────────── Nota ─────────────
export const notaCompetencias = (calificaciones: number[]): number | null => {
	const c = calificaciones.filter((x) => x > 0);
	return c.length ? Math.round((c.reduce((t, x) => t + x, 0) / c.length / 5) * 1000) / 10 : null;
};
/** Misma regla que la base: promedio ponderado de lo que tiene información, si alcanza la cobertura mínima. */
export function calcularNota(parametros: Pick<ParametroEvaluado, 'peso' | 'puntaje'>[], minima: number): { cobertura: number; puntaje: number | null } {
	const con = parametros.filter((p) => p.puntaje != null);
	const cobertura = con.reduce((t, p) => t + p.peso, 0);
	if (!cobertura || cobertura < minima) return { cobertura, puntaje: null };
	return { cobertura, puntaje: Math.round((con.reduce((t, p) => t + p.peso * p.puntaje!, 0) / cobertura) * 10) / 10 };
}

// ───────────── Datos por completar (etapa 0) ─────────────
export type Faltante = 'cargo' | 'horario' | 'jefe';
export const FALTANTES: Record<Faltante, string> = { cargo: 'Sin cargo', horario: 'Sin horario', jefe: 'Sin jefe inmediato' };
export function faltantesDe(p: Pick<Personal, 'cargo' | 'categoria' | 'regimen' | 'id_horario' | 'id_jefe_inmediato'>, jefes: number[]): Faltante[] {
	return [...(cargoDe(p) ? [] : ['cargo' as const]), ...(p.id_horario ? [] : ['horario' as const]), ...(jefes.length || p.id_jefe_inmediato ? [] : ['jefe' as const])];
}

// ───────────── Lecturas y escrituras ─────────────
const numero = (v: unknown) => (v == null ? null : Number(v));
const aDesempeno = (r: any): Desempeno => ({ ...r, puntaje: numero(r.puntaje) });

export async function getGrupos(client: SupabaseClient): Promise<Record<Grupo, ConfigGrupo>> {
	const { data, error } = await client.from('desempeno_grupo').select('*');
	if (error) throw error;
	if ((data ?? []).length < 3) throw new Error('No tienes permiso para ver Desempeño.');
	return Object.fromEntries(data!.map((g) => [g.grupo, g])) as Record<Grupo, ConfigGrupo>;
}
export async function guardarGrupo(client: SupabaseClient, g: ConfigGrupo): Promise<void> {
	const pesos = Object.fromEntries(PARAMETROS.map((p) => [p.clave, g[p.clave]]));
	const { data, error } = await client
		.from('desempeno_grupo')
		.update({ ...pesos, frecuencia: g.frecuencia, cobertura_minima: g.cobertura_minima, updated_at: new Date().toISOString() })
		.eq('grupo', g.grupo)
		.select('grupo');
	if (error) throw error;
	if (!data?.length) throw new Error('No tienes permiso para cambiar los pesos.');
}
export async function getCompetenciasDesempeno(client: SupabaseClient): Promise<CompetenciaDesempeno[]> {
	const { data, error } = await client.from('rrhh_competencia').select('id_competencia, tipo, nombre, descripcion, orden, activo, grupos, escala').eq('activo', true).order('tipo', { ascending: false }).order('orden').order('nombre');
	if (error) throw error;
	return (data ?? []) as CompetenciaDesempeno[];
}
export async function guardarCompetenciaDesempeno(client: SupabaseClient, id: number, cambios: { grupos?: Grupo[]; escala?: string[] }): Promise<void> {
	const { data, error } = await client.from('rrhh_competencia').update(cambios).eq('id_competencia', id).select('id_competencia');
	if (error) throw error;
	if (!data?.length) throw new Error('No tienes permiso para cambiar las competencias.');
}

/** Evaluaciones de un periodo (o de un trabajador). Las dadas de baja, solo con eliminadas. */
export async function getDesempenos(client: SupabaseClient, filtro: { periodo?: string; idPersonal?: number; eliminadas?: boolean }): Promise<Desempeno[]> {
	const lista: Desempeno[] = [];
	for (let desde = 0; ; desde += 1000) {
		let q = client.from('desempeno_evaluacion').select('*').order('inicio', { ascending: false }).order('id_desempeno', { ascending: false });
		if (filtro.periodo) q = q.eq('periodo', filtro.periodo);
		if (filtro.idPersonal) q = q.eq('id_personal', filtro.idPersonal);
		q = filtro.eliminadas ? q.eq('estado', 'baja') : q.neq('estado', 'baja');
		const { data, error } = await q.range(desde, desde + 999);
		if (error) throw error;
		lista.push(...(data ?? []).map(aDesempeno));
		if ((data ?? []).length < 1000) return lista;
	}
}

async function llamar<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
	const { data, error } = await client.rpc(fn, args);
	if (error && (error.code === 'P0001' || error.code === '42501')) throw new Error(error.message); // mensajes ya escritos para el usuario
	if (error) throw error;
	return data as T;
}
export const puedeEvaluar = (client: SupabaseClient, idPersonal: number) => llamar<boolean>(client, 'fn_desempeno_puede_evaluar', { p_personal: idPersonal });
export interface FormacionPeriodo {
	a_tiempo: number;
	tarde: number;
	sin_terminar: number;
	puntaje: number | null;
}
export const getFormacionDesempeno = (client: SupabaseClient, idPersonal: number, desde: string, hasta: string) =>
	llamar<FormacionPeriodo>(client, 'fn_desempeno_formacion', { p_personal: idPersonal, p_desde: desde, p_hasta: hasta });
export const textoFormacion = (f: FormacionPeriodo) => `${f.a_tiempo} a tiempo, ${f.tarde} con retraso, ${f.sin_terminar} sin terminar`;

export interface DatosDesempeno {
	id_personal: number;
	grupo: Grupo;
	periodo: string;
	cargo: string;
	area: string;
	comentario: string;
	asistencia: { sugerido: number | null; detalle: string | null };
	ajustes: Partial<Record<Clave, { puntaje: number; motivo: string }>>;
	competencias: { id_competencia: number; calificacion: number }[];
}
export const guardarDesempeno = (client: SupabaseClient, p: DatosDesempeno, cerrar: boolean) => llamar<number>(client, 'fn_desempeno_guardar', { p, p_cerrar: cerrar });
export const cambiarEstadoDesempeno = (client: SupabaseClient, id: number, accion: 'reabrir' | 'baja' | 'restaurar', motivo: string | null = null) =>
	llamar<void>(client, 'fn_desempeno_cambiar_estado', { p_id: id, p_accion: accion, p_motivo: motivo });
export async function eliminarDesempeno(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('desempeno_evaluacion').delete().eq('id_desempeno', id).eq('estado', 'baja').select('id_desempeno');
	if (error) throw error;
	if (!data?.length) throw new Error('No se eliminó: la evaluación ya cambió de estado o no tienes permiso.');
}

/** Excel de la lista. Se genera en el dispositivo: igual en navegador, Windows y Android. */
export async function exportarDesempenoXLSX(filas: { nombre: string; documento: string; cargo: string; area: string; grupo: Grupo; ev: Desempeno | null }[], periodo: string, archivo: string): Promise<void> {
	const { tabla, guardar, XLSX_MIME } = await import('./formacionExportar');
	const b = await tabla(`Evaluación de desempeño · ${nombreDePeriodo(periodo)}`, 'Desempeño',
		[['Trabajador', 34], ['Documento', 14], ['Cargo', 28], ['Área', 14], ['Grupo', 22], ...PARAMETROS.map((p): [string, number] => [p.nombre, 24]), ['Peso con información (%)', 24], ['Nota final', 12], ['Estado', 14], ['Evaluador', 28]],
		filas.map((f) => [
			f.nombre, f.documento, f.cargo, f.area, GRUPOS[f.ev?.grupo ?? f.grupo],
			...PARAMETROS.map((p) => (f.ev ? (f.ev.parametros.find((x) => x.clave === p.clave)?.puntaje ?? 'Sin información') : '')),
			f.ev?.cobertura ?? '', f.ev ? (f.ev.puntaje ?? 'Incompleta') : '', f.ev ? (f.ev.estado === 'cerrada' ? 'Cerrada' : 'Borrador') : 'Por evaluar', f.ev?.evaluador ?? ''
		])
	);
	await guardar(b, archivo, XLSX_MIME);
}
