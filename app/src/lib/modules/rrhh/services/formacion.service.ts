/**
 * Recursos Humanos → Formación: catálogo de cursos, rutas de capacitación, asignaciones y avance por empleado.
 * Migración 20261219140000. Asignar, registrar avance, ampliar plazo y recordar son funciones de la base (validan las
 * reglas); aquí van las lecturas, los cálculos que se muestran y las validaciones del formulario.
 *  - Avance de una asignación: promedio de sus etapas obligatorias (de todas, si ninguna lo es).
 *  - En riesgo: le quedan menos de 7 días y va por debajo de lo esperado según el tiempo transcurrido.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Personal } from '$lib/modules/personal/services/personal.service';
import { areaDeCentro, cargoDe, estadoFicha, type AreaPersonal, type CentroInfo } from './resumenPersonal.service';
import { nombreEmpleado, sumarDias } from './contratos.service';

export { nombreEmpleado, sumarDias };
export const PERMISO_FORMACION = 'ver_rrhh_formacion';

// ───────────── Catálogo ─────────────
const op = (...v: [string, string][]) => v.map(([value, label]) => ({ value, label }));
export const CATEGORIAS_CURSO = ['Inducción', 'SST', 'Habilidades blandas', 'Ofimática', 'Liderazgo', 'Cumplimiento', 'Operaciones'].map((v) => ({ value: v, label: v }));
export const MODALIDADES_CURSO = op(['presencial', 'Presencial'], ['virtual', 'Virtual'], ['mixta', 'Mixta']);
export const NIVELES_CURSO = op(['basico', 'Básico'], ['intermedio', 'Intermedio'], ['avanzado', 'Avanzado']);
export const TIPOS_CURSO = op(['interno', 'Interno'], ['externo', 'Externo']);
export const AL_VENCER = op(['asignar', 'Asignar renovación automáticamente'], ['avisar', 'Solo avisar'], ['nada', 'No hacer nada']);
export const AREAS_FORMACION = ['Obra', 'Consultoría', 'Corporativo'].map((v) => ({ value: v, label: v }));

const VERDE = 'bg-emerald-50 text-emerald-700 border-emerald-200';
const GRIS = 'bg-slate-100 text-slate-600 border-slate-200';
const ROJO = 'bg-rose-50 text-rose-700 border-rose-200';
const AMBAR = 'bg-amber-50 text-amber-700 border-amber-200';
const AZUL = 'bg-blue-50 text-blue-700 border-blue-200';
export interface Insignia {
	texto: string;
	clase: string;
}
export const INSIGNIA = 'inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full border whitespace-nowrap';

export type EstadoCurso = 'activo' | 'borrador' | 'inactivo' | 'baja';
export const ESTADOS_CURSO: Record<EstadoCurso, Insignia> = {
	activo: { texto: 'Activo', clase: VERDE },
	borrador: { texto: 'Borrador', clase: GRIS },
	inactivo: { texto: 'Inactivo', clase: ROJO },
	baja: { texto: 'Dado de baja', clase: ROJO }
};
export interface MaterialCurso {
	nombre: string;
	url: string;
}
export interface DatosCurso {
	codigo: string;
	nombre: string;
	categoria: string;
	nivel: string;
	descripcion: string | null;
	objetivos: string | null;
	modalidad: string;
	horas: number | null;
	tipo: string;
	responsable: string | null;
	costo: number | null;
	capacidad: number | null;
	lugar: string | null;
	requiere_evaluacion: boolean;
	nota_minima: number | null;
	asistencia_minima: number | null;
	intentos: number | null;
	emite_certificado: boolean;
	vigencia_meses: number | null;
	al_vencer: string;
	materiales: MaterialCurso[];
	enlace: string | null;
	estado: EstadoCurso;
	/** Niveles y lecciones (migración 20261224100000): false = el mismo personaje en todos los niveles. */
	cambiar_personaje: boolean;
	/** Personajes subidos para este curso, para volver a elegirlos. */
	personajes: Personaje[];
	/** Foto del curso para las tarjetas de «Mis cursos» (migración 20261225100000). */
	imagen: string | null;
}
export interface Curso extends DatosCurso {
	id_curso: number;
	horas: number;
	costo: number;
	estado_previo: string | null;
}

export const etiquetaDe = (lista: { value: string; label: string }[], v: string | null | undefined) => lista.find((x) => x.value === v)?.label ?? v ?? '';
export const responsableCurso = (c: Pick<Curso, 'tipo' | 'responsable'>) => [etiquetaDe(TIPOS_CURSO, c.tipo), c.responsable?.trim()].filter(Boolean).join(' · ');
export const horasTexto = (h: number) => `${Math.round(h * 10) / 10} h`;
export const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fechaCorta = (f: string | null | undefined) => (f ? f.slice(0, 10).split('-').reverse().join('/') : '—');
const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const contiene = (texto: string, q: string) => normal(q).split(/\s+/).every((x) => normal(texto).includes(x));

/** Siguiente código libre: CUR-001, CUR-002… (cuenta también los dados de baja, que conservan el suyo). */
export function siguienteCodigo(cursos: Pick<Curso, 'codigo'>[]): string {
	const n = Math.max(0, ...cursos.map((c) => Number(/^CUR-(\d+)$/i.exec(c.codigo.trim())?.[1] ?? 0)));
	return `CUR-${String(n + 1).padStart(3, '0')}`;
}
export const cursoVacio = (codigo: string): DatosCurso => ({
	codigo, nombre: '', categoria: '', nivel: 'basico', descripcion: null, objetivos: null, modalidad: 'presencial', horas: 1, tipo: 'interno', responsable: null,
	costo: 0, capacidad: null, lugar: null, requiere_evaluacion: true, nota_minima: 14, asistencia_minima: 80, intentos: 2, emite_certificado: true,
	vigencia_meses: 12, al_vencer: 'asignar', materiales: [], enlace: null, estado: 'borrador', cambiar_personaje: true, personajes: [], imagen: null
});
export function kpisCursos(cursos: Curso[]) {
	const a = cursos.filter((c) => c.estado === 'activo');
	const internos = a.filter((c) => c.tipo === 'interno').length;
	return { activos: a.length, horas: a.reduce((s, c) => s + Number(c.horas), 0), internos, externos: a.length - internos };
}
export function filtrarCursos(cursos: Curso[], f: { q: string; categoria: string; modalidad: string; estado: string }): Curso[] {
	return cursos.filter((c) => (!f.q || contiene(`${c.codigo} ${c.nombre}`, f.q)) && (!f.categoria || c.categoria === f.categoria) && (!f.modalidad || c.modalidad === f.modalidad) && (!f.estado || c.estado === f.estado));
}
const esEnlace = (s: string) => /^https?:\/\/\S+\.\S+/i.test(s.trim());
export function validarCurso(d: DatosCurso): string | null {
	if (!d.codigo.trim()) return 'Ingresa el código del curso.';
	if (!d.nombre.trim()) return 'Ingresa el nombre del curso.';
	if (!d.categoria) return 'Elige la categoría.';
	if (!d.horas || d.horas <= 0) return 'La duración debe ser mayor que 0 horas.';
	if ((d.costo ?? 0) < 0) return 'El costo no puede ser negativo.';
	if (d.capacidad != null && (d.capacidad < 1 || !Number.isInteger(d.capacidad))) return 'La capacidad máxima debe ser un número entero mayor que 0.';
	if (d.requiere_evaluacion && (d.nota_minima == null || d.nota_minima < 0 || d.nota_minima > 20)) return 'La nota mínima debe estar entre 0 y 20.';
	if (d.asistencia_minima != null && (d.asistencia_minima < 0 || d.asistencia_minima > 100)) return 'La asistencia mínima debe estar entre 0 y 100 %.';
	if (d.requiere_evaluacion && d.intentos != null && (d.intentos < 1 || d.intentos > 20 || !Number.isInteger(d.intentos))) return 'Los intentos permitidos deben ser entre 1 y 20.';
	if (d.emite_certificado && d.vigencia_meses != null && (d.vigencia_meses < 1 || d.vigencia_meses > 120 || !Number.isInteger(d.vigencia_meses))) return 'La vigencia del certificado debe ser de 1 a 120 meses (vacía = no vence).';
	if (d.enlace?.trim() && !esEnlace(d.enlace)) return 'El enlace externo debe empezar con http:// o https://.';
	return null;
}

// ───────────── Niveles y lecciones del curso ─────────────
export interface Personaje {
	nombre: string;
	url: string;
}
/** Personajes que trae la app (carpeta static). Los demás se suben con «Subir personaje». */
export const PERSONAJES_BASE: Personaje[] = [
	{ nombre: 'Snoopy constructor', url: '/snoopy-casco.webp' },
	{ nombre: 'Snoopy en acción', url: '/snoopy-salto.webp' }
];
export type TipoLeccion = 'video' | 'lectura' | 'practica' | 'quiz';
export const TIPOS_LECCION: Record<TipoLeccion, { texto: string; icono: string; clase: string }> = {
	video: { texto: 'Video', icono: 'fa-circle-play', clase: 'bg-blue-50 text-blue-600' },
	lectura: { texto: 'Lectura', icono: 'fa-book-open', clase: 'bg-sky-50 text-sky-600' },
	practica: { texto: 'Práctica', icono: 'fa-clipboard-list', clase: 'bg-amber-50 text-amber-600' },
	quiz: { texto: 'Quiz', icono: 'fa-circle-question', clase: 'bg-violet-50 text-violet-600' }
};
export const OPCIONES_LECCION = (Object.keys(TIPOS_LECCION) as TipoLeccion[]).map((v) => ({ value: v, label: TIPOS_LECCION[v].texto }));
export interface Leccion {
	/** Lección ya guardada: se conserva su id para no perder el avance de quienes llevan el curso. */
	id_leccion?: number;
	tipo: TipoLeccion;
	titulo: string;
	xp: number | null;
	duracion_min: number | null;
	enlace: string | null;
	descripcion: string | null;
}
export interface Nivel {
	id_nivel?: number;
	titulo: string;
	descripcion: string | null;
	personaje: string | null;
	personaje_nombre: string | null;
	lecciones: Leccion[];
}
export const MAX_NIVELES = 20;
export const MAX_LECCIONES = 30;
export const leccionVacia = (tipo: TipoLeccion = 'video'): Leccion => ({ tipo, titulo: '', xp: tipo === 'quiz' ? 50 : 30, duracion_min: null, enlace: null, descripcion: null });
export const xpNivel = (n: Pick<Nivel, 'lecciones'>) => n.lecciones.reduce((s, l) => s + (Number(l.xp) || 0), 0);
export const xpCurso = (niveles: Pick<Nivel, 'lecciones'>[]) => niveles.reduce((s, n) => s + xpNivel(n), 0);
export const textoLecciones = (n: number) => `${n} ${n === 1 ? 'lección' : 'lecciones'}`;
/** Personaje que se ve en un nivel: el suyo; si el curso no cambia de personaje, el del primer nivel. */
export function personajeDe(niveles: Nivel[], i: number, cambiar: boolean): Personaje {
	const n = cambiar ? niveles[i] : niveles[0];
	return n?.personaje ? { url: n.personaje, nombre: n.personaje_nombre || 'Personaje' } : PERSONAJES_BASE[0];
}
/** Nivel nuevo: sigue con el personaje del anterior (el usuario lo cambia si quiere). */
export function nivelNuevo(niveles: Nivel[]): Nivel {
	const p = personajeDe(niveles, niveles.length - 1, true);
	return { titulo: '', descripcion: null, personaje: p.url, personaje_nombre: p.nombre, lecciones: [] };
}
export function validarNiveles(niveles: Nivel[]): string | null {
	if (niveles.length > MAX_NIVELES) return `Un curso admite como máximo ${MAX_NIVELES} niveles.`;
	for (const [i, n] of niveles.entries()) {
		if (!n.titulo.trim()) return `Ponle nombre al nivel ${i + 1}.`;
		if (n.lecciones.length > MAX_LECCIONES) return `El nivel «${n.titulo.trim()}» tiene más de ${MAX_LECCIONES} lecciones.`;
		for (const [j, l] of n.lecciones.entries()) {
			const donde = `la lección ${j + 1} del nivel «${n.titulo.trim()}»`;
			if (!l.titulo.trim()) return `Ponle nombre a ${donde}.`;
			if (l.xp == null || !Number.isInteger(l.xp) || l.xp < 0 || l.xp > 1000) return `Los XP de ${donde} deben ser un número entero de 0 a 1000.`;
			if (l.duracion_min != null && (!Number.isInteger(l.duracion_min) || l.duracion_min < 1 || l.duracion_min > 600)) return `La duración de ${donde} debe ser de 1 a 600 minutos.`;
			if (l.enlace?.trim() && !esEnlace(l.enlace)) return `El enlace de ${donde} debe empezar con http:// o https://.`;
		}
	}
	return null;
}

// ───────────── Rutas ─────────────
export type EstadoRuta = 'borrador' | 'publicada' | 'baja';
export const ESTADOS_RUTA: Record<EstadoRuta, Insignia> = {
	publicada: { texto: 'Publicada', clase: VERDE },
	borrador: { texto: 'Borrador', clase: GRIS },
	baja: { texto: 'Dada de baja', clase: ROJO }
};
export interface Etapa {
	id_curso: number;
	orden: number;
	dia_inicio: number | null;
	dia_fin: number | null;
	/** Orden de la etapa que debe aprobarse antes. */
	requisito: number | null;
	obligatoria: boolean;
}
export interface DatosRuta {
	nombre: string;
	descripcion: string | null;
	area: string | null;
	cargo: string | null;
	id_centro_costo: number | null;
	plazo_dias: number | null;
	obligatoria: boolean;
	asignar_nuevos: boolean;
	respetar_orden: boolean;
	estado: EstadoRuta;
}
export interface Ruta extends DatosRuta {
	id_ruta: number;
	plazo_dias: number;
	estado_previo: string | null;
	etapas: Etapa[];
}
export const rutaVacia = (): DatosRuta => ({ nombre: '', descripcion: null, area: null, cargo: null, id_centro_costo: null, plazo_dias: 30, obligatoria: true, asignar_nuevos: false, respetar_orden: true, estado: 'borrador' });

export function totalesRuta(etapas: Etapa[], cursos: Map<number, Pick<Curso, 'horas' | 'costo'>>) {
	const suma = (k: 'horas' | 'costo') => etapas.reduce((s, e) => s + Number(cursos.get(e.id_curso)?.[k] ?? 0), 0);
	return { etapas: etapas.length, horas: suma('horas'), costo: suma('costo'), obligatorias: etapas.filter((e) => e.obligatoria).length };
}
/** Renumera después de mover o quitar; un requisito que ya no queda antes de su etapa se borra. */
export function reordenar(nuevas: Etapa[]): Etapa[] {
	const posicion = new Map(nuevas.map((e, i) => [e.orden, i + 1]));
	return nuevas.map((e, i) => {
		const r = e.requisito == null ? undefined : posicion.get(e.requisito);
		return { ...e, orden: i + 1, requisito: r && r <= i ? r : null };
	});
}
export function moverEtapa(etapas: Etapa[], i: number, paso: -1 | 1): Etapa[] {
	const j = i + paso;
	if (j < 0 || j >= etapas.length) return etapas;
	const l = [...etapas];
	[l[i], l[j]] = [l[j], l[i]];
	return reordenar(l);
}
export function validarRuta(d: DatosRuta, etapas: Etapa[], cursos: Map<number, Pick<Curso, 'nombre' | 'estado'>>, publicar: boolean): string | null {
	if (!d.nombre.trim()) return 'Ingresa el nombre de la ruta.';
	if (!d.plazo_dias || d.plazo_dias < 1 || d.plazo_dias > 1095 || !Number.isInteger(d.plazo_dias)) return 'El plazo total debe ser de 1 a 1095 días.';
	for (const e of etapas) {
		const n = cursos.get(e.id_curso)?.nombre ?? `etapa ${e.orden}`;
		if (!e.dia_inicio || !e.dia_fin || e.dia_inicio < 1 || !Number.isInteger(e.dia_inicio) || !Number.isInteger(e.dia_fin)) return `Indica el día de inicio y de término de «${n}».`;
		if (e.dia_fin < e.dia_inicio) return `«${n}» termina antes de empezar.`;
		if (e.dia_fin > d.plazo_dias) return `«${n}» termina el día ${e.dia_fin}, después del plazo total de ${d.plazo_dias} días.`;
	}
	if (!publicar) return null;
	if (!etapas.length) return 'Agrega al menos un curso antes de publicar.';
	const inactivo = etapas.find((e) => cursos.get(e.id_curso)?.estado !== 'activo');
	return inactivo ? `El curso «${cursos.get(inactivo.id_curso)?.nombre ?? ''}» no está activo. Actívalo en el catálogo o quítalo de la ruta.` : null;
}
export const publicoTexto = (r: Pick<Ruta, 'area' | 'cargo' | 'id_centro_costo'>, sede?: string | null) =>
	[r.area ?? 'Todas las áreas', r.cargo ?? 'Todos los cargos', r.id_centro_costo ? sede || 'Una sede' : ''].filter(Boolean).join(' · ');

// ───────────── Asignaciones y avance ─────────────
export type Resultado = 'pendiente' | 'en_curso' | 'aprobado' | 'desaprobado';
export interface Avance {
	id_avance: number;
	id_asignacion: number;
	id_curso: number;
	orden: number;
	requisito: number | null;
	obligatoria: boolean;
	fecha_inicio: string;
	fecha_limite: string;
	resultado: Resultado;
	avance_pct: number;
	nota: number | null;
	asistencia: number | null;
	intentos: number;
	fecha_fin: string | null;
	certificado_url: string | null;
	certificado_vence: string | null;
	comentario: string | null;
}
export interface Asignacion {
	id_asignacion: number;
	id_ruta: number | null;
	titulo: string;
	id_personal: number;
	fecha_inicio: string;
	fecha_limite: string;
	respetar_orden: boolean;
	id_responsable: number | null;
	recordatorio_dias: number;
	origen: 'manual' | 'automatica' | 'renovacion';
	completada_at: string | null;
	estado: 'activa' | 'baja';
	created_at: string;
	avances: Avance[];
}
export interface EventoFormacion {
	id_evento: number;
	texto: string;
	usuario: string;
	created_at: string;
}
export type EstadoAsignacion = 'al_dia' | 'en_riesgo' | 'vencido' | 'completado';
export const ESTADOS_ASIGNACION: Record<EstadoAsignacion, Insignia & { color: string }> = {
	al_dia: { texto: 'Al día', clase: AZUL, color: '#2563eb' },
	en_riesgo: { texto: 'En riesgo', clase: AMBAR, color: '#f59e0b' },
	vencido: { texto: 'Vencido', clase: ROJO, color: '#e11d48' },
	completado: { texto: 'Completado', clase: VERDE, color: '#059669' }
};
const dias = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
export const exigibles = (av: Avance[]) => {
	const o = av.filter((x) => x.obligatoria);
	return o.length ? o : av;
};
export function porcentaje(a: Pick<Asignacion, 'completada_at' | 'avances'>): number {
	if (a.completada_at) return 100;
	const l = exigibles(a.avances);
	if (!l.length) return 0;
	return Math.min(99, Math.round(l.reduce((s, x) => s + (x.resultado === 'aprobado' ? 100 : Math.min(99, x.avance_pct)), 0) / l.length));
}
export function estadoAsignacion(a: Pick<Asignacion, 'completada_at' | 'avances' | 'fecha_inicio' | 'fecha_limite'>, hoy: string): EstadoAsignacion {
	if (a.completada_at) return 'completado';
	if (a.fecha_limite < hoy) return 'vencido';
	if (a.fecha_inicio > hoy || dias(hoy, a.fecha_limite) >= 7) return 'al_dia';
	const esperado = (dias(a.fecha_inicio, hoy) / Math.max(1, dias(a.fecha_inicio, a.fecha_limite))) * 100;
	return porcentaje(a) < esperado ? 'en_riesgo' : 'al_dia';
}
/** Etapa previa que aún no aprueba (null = la etapa está habilitada). */
export function bloqueadaPor(a: Pick<Asignacion, 'respetar_orden' | 'avances'>, e: Avance): number | null {
	if (!a.respetar_orden || e.requisito == null) return null;
	return a.avances.find((x) => x.orden === e.requisito)?.resultado === 'aprobado' ? null : e.requisito;
}
export const etapaActual = (a: Pick<Asignacion, 'respetar_orden' | 'avances'>): Avance | null => a.avances.find((e) => e.resultado !== 'aprobado' && bloqueadaPor(a, e) == null) ?? null;
export const ESTADOS_ETAPA: Record<Resultado, Insignia> = {
	aprobado: { texto: 'Aprobado', clase: VERDE },
	en_curso: { texto: 'En curso', clase: AZUL },
	desaprobado: { texto: 'Desaprobado', clase: ROJO },
	pendiente: { texto: 'Pendiente', clase: GRIS }
};

export interface FilaAsignacion {
	a: Asignacion;
	p: Personal;
	nombre: string;
	cargo: string;
	area: AreaPersonal;
	pct: number;
	estado: EstadoAsignacion;
	etapa: string;
}
export function armarFilasAsignacion(asignaciones: Asignacion[], personal: Personal[], centros: Map<number, CentroInfo>, cursos: Map<number, Pick<Curso, 'nombre'>>, hoy: string): FilaAsignacion[] {
	const porId = new Map(personal.map((p) => [p.id_personal, p]));
	return asignaciones.flatMap((a) => {
		const p = porId.get(a.id_personal);
		if (!p) return [];
		const e = a.completada_at ? null : etapaActual(a);
		return [{
			a, p, nombre: nombreEmpleado(p), cargo: cargoDe(p), area: areaDeCentro(p.id_centro_costo ? centros.get(p.id_centro_costo) : null),
			pct: porcentaje(a), estado: estadoAsignacion(a, hoy), etapa: e ? `${e.orden}. ${cursos.get(e.id_curso)?.nombre ?? ''}` : '—'
		}];
	});
}
export const PERIODOS = op(['mes', 'Este mes'], ['trimestre', 'Este trimestre'], ['anio', 'Este año'], ['', 'Todo']);
export function inicioPeriodo(periodo: string, hoy: string): string {
	const m = Number(hoy.slice(5, 7));
	if (periodo === 'mes') return `${hoy.slice(0, 7)}-01`;
	if (periodo === 'trimestre') return `${hoy.slice(0, 5)}${String(m - ((m - 1) % 3)).padStart(2, '0')}-01`;
	return periodo === 'anio' ? `${hoy.slice(0, 4)}-01-01` : '';
}
/** El periodo solo recorta las completadas (por su fecha de término): lo que sigue en curso siempre se ve. */
export function filtrarAsignaciones(filas: FilaAsignacion[], f: { ruta: string; area: string; estado: string; periodo: string; q?: string }, hoy: string): FilaAsignacion[] {
	const desde = inicioPeriodo(f.periodo, hoy);
	return filas.filter(
		(x) =>
			(!f.ruta || (f.ruta === 'renovacion' ? x.a.id_ruta == null : String(x.a.id_ruta) === f.ruta)) &&
			(!f.area || x.area === f.area) &&
			(!f.estado || x.estado === f.estado) &&
			(!x.a.completada_at || x.a.completada_at >= desde) &&
			(!f.q || contiene(`${x.nombre} ${x.p.numero_documento ?? ''} ${x.a.titulo}`, f.q))
	);
}
export const promedio = (v: number[]) => (v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null);
/** El cumplimiento no cuenta las rutas opcionales (`opcionales`: sus ids). */
export function kpisSeguimiento(filas: FilaAsignacion[], hoy: string, opcionales: Set<number> = new Set()) {
	const n = (e: EstadoAsignacion) => filas.filter((f) => f.estado === e).length;
	return {
		activas: filas.length - n('completado'),
		cumplimiento: promedio(filas.filter((f) => f.a.id_ruta == null || !opcionales.has(f.a.id_ruta)).map((f) => f.pct)),
		porEstado: { al_dia: n('al_dia'), en_riesgo: n('en_riesgo'), vencido: n('vencido'), completado: n('completado') } as Record<EstadoAsignacion, number>,
		completadasMes: filas.filter((f) => f.a.completada_at?.slice(0, 7) === hoy.slice(0, 7)).length
	};
}
export function avancePorRuta(filas: FilaAsignacion[]): { titulo: string; pct: number; n: number }[] {
	const m = new Map<string, { titulo: string; v: number[] }>();
	for (const f of filas) {
		const k = f.a.id_ruta == null ? 'r' : String(f.a.id_ruta);
		const g = m.get(k) ?? { titulo: f.a.id_ruta == null ? 'Renovación de certificados' : f.a.titulo, v: [] };
		g.v.push(f.pct);
		m.set(k, g);
	}
	return [...m.values()].map((g) => ({ titulo: g.titulo, pct: promedio(g.v) ?? 0, n: g.v.length })).sort((a, b) => b.pct - a.pct || a.titulo.localeCompare(b.titulo));
}
/** Certificados que vencen en los próximos 30 días: cuenta solo el último que cada persona aprobó de cada curso. */
export function certificadosPorVencer(l: { id_personal: number; id_curso: number; fecha_fin: string | null; certificado_vence: string | null }[], hoy: string): number {
	const ultimo = new Map<string, (typeof l)[number]>();
	for (const c of l) {
		const k = `${c.id_personal}|${c.id_curso}`;
		const u = ultimo.get(k);
		if (!u || (c.fecha_fin ?? '') > (u.fecha_fin ?? '')) ultimo.set(k, c);
	}
	return [...ultimo.values()].filter((c) => c.certificado_vence && c.certificado_vence >= hoy && c.certificado_vence <= sumarDias(hoy, 30)).length;
}

export type SituacionRuta = 'completada' | 'en_curso';
/** Personas que ya tienen la ruta (no se les vuelve a asignar). */
export function situacionEnRuta(asignaciones: Asignacion[], idRuta: number): Map<number, SituacionRuta> {
	const m = new Map<number, SituacionRuta>();
	for (const a of asignaciones) if (a.id_ruta === idRuta && a.estado === 'activa' && m.get(a.id_personal) !== 'en_curso') m.set(a.id_personal, a.completada_at ? 'completada' : 'en_curso');
	return m;
}
const igual = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
/** Misma regla que la asignación automática de la base (trg_formacion_nuevo_ingreso). */
export const cumplePublico = (r: Pick<Ruta, 'area' | 'cargo' | 'id_centro_costo'>, p: Personal, centros: Map<number, CentroInfo>) =>
	(!r.area || r.area === areaDeCentro(p.id_centro_costo ? centros.get(p.id_centro_costo) : null)) && (!r.cargo || igual(r.cargo, p.cargo)) && (!r.id_centro_costo || r.id_centro_costo === p.id_centro_costo);
/** A quién se le puede asignar: fichas no cesadas que no son de un subcontratista. */
export const asignable = (p: Personal, hoy: string) => p.estado !== 'baja' && estadoFicha(p, hoy) !== 'cesado' && p.vinculo !== 'subcontratista' && p.regimen !== 'subcontrata';

// ───────────── Base de datos ─────────────
type Respuesta = PromiseLike<{ data: unknown[] | null; error: unknown }>;
/** PostgREST corta en 1000 filas: se lee por páginas (la consulta debe tener un orden fijo). */
async function todas<T>(consulta: (desde: number, hasta: number) => Respuesta): Promise<T[]> {
	const r: T[] = [];
	for (let d = 0; ; d += 1000) {
		const { data, error } = await consulta(d, d + 999);
		if (error) throw error;
		r.push(...((data ?? []) as T[]));
		if ((data?.length ?? 0) < 1000) return r;
	}
}
/** RLS no da error cuando no deja tocar la fila: simplemente no cambia nada. */
function exigirCambio(filas: unknown[] | null) {
	if (!filas?.length) throw new Error('No se guardó el cambio: el registro ya cambió de estado o no tienes permiso. Recarga la página.');
}
const porOrden = <T extends { orden: number }>(l: T[]) => [...l].sort((a, b) => a.orden - b.orden);

export const getCursos = (client: SupabaseClient): Promise<Curso[]> => todas<Curso>((d, h) => client.from('formacion_curso').select('*').order('codigo').order('id_curso').range(d, h));

export async function getRutas(client: SupabaseClient): Promise<Ruta[]> {
	const l = await todas<Ruta>((d, h) => client.from('formacion_ruta').select('*, etapas:formacion_ruta_etapa(id_curso, orden, dia_inicio, dia_fin, requisito, obligatoria)').order('nombre').order('id_ruta').range(d, h));
	return l.map((r) => ({ ...r, etapas: porOrden(r.etapas) }));
}
export async function getAsignaciones(client: SupabaseClient, f: { personal?: number; ruta?: number } = {}): Promise<Asignacion[]> {
	const l = await todas<Asignacion>((d, h) => {
		let q = client.from('formacion_asignacion').select('*, avances:formacion_avance(*)');
		if (f.personal) q = q.eq('id_personal', f.personal);
		if (f.ruta) q = q.eq('id_ruta', f.ruta);
		return q.order('id_asignacion', { ascending: false }).range(d, h);
	});
	return l.map((a) => ({ ...a, avances: porOrden(a.avances) }));
}
export async function getPorVencer(client: SupabaseClient, hoy: string): Promise<number> {
	const l = await todas<any>((d, h) =>
		client.from('formacion_avance').select('id_avance, id_curso, fecha_fin, certificado_vence, formacion_asignacion!inner(id_personal, estado)').eq('resultado', 'aprobado').eq('formacion_asignacion.estado', 'activa').order('id_avance').range(d, h)
	);
	return certificadosPorVencer(l.map((x) => ({ ...x, id_personal: x.formacion_asignacion.id_personal })), hoy);
}
export async function getEventos(client: SupabaseClient, idAsignacion: number): Promise<EventoFormacion[]> {
	const { data, error } = await client.from('formacion_evento').select('id_evento, texto, usuario, created_at').eq('id_asignacion', idAsignacion).order('id_evento', { ascending: false }).limit(200);
	if (error) throw error;
	return data as EventoFormacion[];
}

const t = (s: string | null) => s?.trim() || null;
export async function guardarCurso(client: SupabaseClient, d: DatosCurso, id: number | null, usuario: string | null): Promise<number> {
	const e = validarCurso(d);
	if (e) throw new Error(e);
	const fila = {
		codigo: d.codigo.trim(), nombre: d.nombre.trim(), categoria: d.categoria, nivel: d.nivel, descripcion: t(d.descripcion), objetivos: t(d.objetivos), modalidad: d.modalidad,
		horas: d.horas, tipo: d.tipo, responsable: t(d.responsable), costo: d.costo ?? 0, capacidad: d.capacidad, lugar: t(d.lugar),
		requiere_evaluacion: d.requiere_evaluacion, nota_minima: d.requiere_evaluacion ? d.nota_minima : null, asistencia_minima: d.asistencia_minima,
		intentos: d.requiere_evaluacion ? d.intentos : null, emite_certificado: d.emite_certificado, vigencia_meses: d.emite_certificado ? d.vigencia_meses : null,
		al_vencer: d.emite_certificado && d.vigencia_meses ? d.al_vencer : 'nada', materiales: d.materiales, enlace: t(d.enlace), estado: d.estado, cambiar_personaje: d.cambiar_personaje, personajes: d.personajes, imagen: d.imagen,
		updated_at: new Date().toISOString()
	};
	const { data, error } = id
		? await client.from('formacion_curso').update(fila).eq('id_curso', id).neq('estado', 'baja').select('id_curso')
		: await client.from('formacion_curso').insert({ ...fila, usuario }).select('id_curso');
	if (error?.code === '23505') throw new Error(`Ya existe un curso con el código ${fila.codigo}.`);
	if (error) throw error;
	exigirCambio(data);
	return (data as { id_curso: number }[])[0].id_curso;
}

export async function getNiveles(client: SupabaseClient, idCurso: number): Promise<Nivel[]> {
	const { data, error } = await client
		.from('formacion_curso_nivel')
		.select('id_nivel, orden, titulo, descripcion, personaje, personaje_nombre, lecciones:formacion_curso_leccion(id_leccion, orden, tipo, titulo, xp, duracion_min, enlace, descripcion)')
		.eq('id_curso', idCurso)
		.order('orden');
	if (error) throw error;
	return (data ?? []).map(({ orden: _o, lecciones, ...n }: any) => ({ ...n, lecciones: porOrden(lecciones).map(({ orden: _l, ...l }: any) => l) }));
}
export async function guardarNiveles(client: SupabaseClient, idCurso: number, niveles: Nivel[]): Promise<void> {
	const e = validarNiveles(niveles);
	if (e) throw new Error(e);
	const limpio = niveles.map((n) => ({
		id_nivel: n.id_nivel ?? null, titulo: n.titulo.trim(), descripcion: t(n.descripcion), personaje: n.personaje, personaje_nombre: n.personaje_nombre,
		lecciones: n.lecciones.map((l) => ({ id_leccion: l.id_leccion ?? null, tipo: l.tipo, titulo: l.titulo.trim(), xp: l.xp, duracion_min: l.duracion_min, enlace: t(l.enlace), descripcion: t(l.descripcion) }))
	}));
	await llamar<void>(client, 'fn_formacion_guardar_niveles', { p_curso: idCurso, p_niveles: limpio });
}

const CLAVE = { formacion_curso: 'id_curso', formacion_ruta: 'id_ruta', formacion_asignacion: 'id_asignacion' } as const;
type Tabla = keyof typeof CLAVE;
async function cambiarEstado(client: SupabaseClient, tabla: Tabla, id: number, cambio: Record<string, unknown>, deBaja: boolean): Promise<void> {
	const q = client.from(tabla).update(cambio).eq(CLAVE[tabla], id);
	const { data, error } = await (deBaja ? q.neq('estado', 'baja') : q.eq('estado', 'baja')).select(CLAVE[tabla]);
	if (error?.code === '23505') throw new Error('Esa persona ya tiene otra asignación en curso de la misma ruta.');
	if (error) throw error;
	exigirCambio(data);
}
export const darDeBajaCurso = (client: SupabaseClient, c: Curso) => cambiarEstado(client, 'formacion_curso', c.id_curso, { estado: 'baja', estado_previo: c.estado }, true);
export const restaurarCurso = (client: SupabaseClient, c: Curso) => cambiarEstado(client, 'formacion_curso', c.id_curso, { estado: c.estado_previo ?? 'borrador', estado_previo: null }, false);
export const darDeBajaRuta = (client: SupabaseClient, r: Ruta) => cambiarEstado(client, 'formacion_ruta', r.id_ruta, { estado: 'baja', estado_previo: r.estado }, true);
export const restaurarRuta = (client: SupabaseClient, r: Ruta) => cambiarEstado(client, 'formacion_ruta', r.id_ruta, { estado: r.estado_previo ?? 'borrador', estado_previo: null }, false);
export const darDeBajaAsignacion = (client: SupabaseClient, id: number) => cambiarEstado(client, 'formacion_asignacion', id, { estado: 'baja' }, true);
export const restaurarAsignacion = (client: SupabaseClient, id: number) => cambiarEstado(client, 'formacion_asignacion', id, { estado: 'activa' }, false);

/** Borrado real (solo administrador y solo lo ya dado de baja; la página pide contraseña). */
export async function eliminarPermanente(client: SupabaseClient, tabla: Tabla, id: number): Promise<void> {
	const { data, error } = await client.from(tabla).delete().eq(CLAVE[tabla], id).eq('estado', 'baja').select(CLAVE[tabla]);
	if (error?.code === '23503') throw new Error(tabla === 'formacion_curso' ? 'No se puede eliminar: el curso forma parte de una ruta o ya se asignó a empleados.' : 'No se puede eliminar: la ruta tiene asignaciones. Elimínalas primero.');
	if (error) throw error;
	exigirCambio(data);
}

export async function llamar<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
	const { data, error } = await client.rpc(fn, args);
	if (error?.code === 'P0001') throw new Error(error.message); // reglas de la base: el mensaje ya es para el usuario
	if (error) throw error;
	return data as T;
}
export const guardarRuta = (client: SupabaseClient, id: number | null, d: DatosRuta, etapas: Etapa[]) => llamar<number>(client, 'fn_formacion_guardar_ruta', { p_id: id, p_ruta: d, p_etapas: etapas });
export interface DatosAsignar {
	inicio: string;
	limite: string;
	responsable: number | null;
	recordatorio: number;
	empleado: boolean;
	jefe: boolean;
}
export const asignarRuta = (client: SupabaseClient, ruta: number, personal: number[], d: DatosAsignar) =>
	llamar<number>(client, 'fn_formacion_asignar', { p_ruta: ruta, p_personal: personal, p_inicio: d.inicio, p_limite: d.limite, p_responsable: d.responsable, p_recordatorio: d.recordatorio, p_empleado: d.empleado, p_jefe: d.jefe });
export interface DatosAvance {
	resultado: Exclude<Resultado, 'pendiente'>;
	fecha: string | null;
	pct: number | null;
	nota: number | null;
	asistencia: number | null;
	certificado: string | null;
	comentario: string | null;
}
export const registrarAvance = (client: SupabaseClient, idAvance: number, d: DatosAvance) =>
	llamar<void>(client, 'fn_formacion_registrar_avance', { p_avance: idAvance, p_resultado: d.resultado, p_fecha: d.fecha, p_pct: d.pct, p_nota: d.nota, p_asistencia: d.asistencia, p_certificado: d.certificado, p_comentario: d.comentario });
export const ampliarPlazo = (client: SupabaseClient, id: number, limite: string) => llamar<void>(client, 'fn_formacion_ampliar_plazo', { p_asignacion: id, p_limite: limite });
/** Devuelve a cuántas asignaciones se les pudo avisar: solo si el empleado o su responsable usa la app en el celular. */
export const recordar = (client: SupabaseClient, ids: number[]) => llamar<number>(client, 'fn_formacion_recordar', { p_asignaciones: ids });
export function textoRecordatorio(enviados: number, total: number): string {
	if (!enviados) return 'No se envió ningún aviso: ni los empleados ni sus responsables tienen la app del ERP en el celular.';
	return enviados === total ? `Recordatorio enviado al celular (${enviados}).` : `Recordatorio enviado en ${enviados} de ${total} asignaciones; en las demás nadie tiene la app del ERP en el celular.`;
}
