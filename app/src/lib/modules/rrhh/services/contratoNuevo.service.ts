/**
 * Recursos Humanos → Contratos → Nuevo contrato (diseño de la clienta, 5 secciones). El contrato va en
 * personal_contrato y lo demás (modalidad, puesto, remuneración, documentos) en rrhh_contrato_detalle, que solo leen
 * quienes tienen ver_rrhh_contratos. Migración 20261219130000.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { guardarContrato, sumarDias, validarContrato, type Contrato, type DatosContrato, type TipoContrato } from './contratos.service';

/** Modalidades del contrato a plazo fijo (TUO del D. Leg. 728, D.S. 003-97-TR). */
export const MODALIDADES: { value: string; label: string; grupo: string }[] = [
	{ value: 'inicio_actividad', label: 'Inicio o incremento de actividad', grupo: 'Temporales' },
	{ value: 'necesidad_mercado', label: 'Necesidades del mercado', grupo: 'Temporales' },
	{ value: 'reconversion', label: 'Reconversión empresarial', grupo: 'Temporales' },
	{ value: 'ocasional', label: 'Ocasional', grupo: 'Accidentales' },
	{ value: 'suplencia', label: 'Suplencia', grupo: 'Accidentales' },
	{ value: 'emergencia', label: 'Emergencia', grupo: 'Accidentales' },
	{ value: 'obra_servicio', label: 'Obra determinada o servicio específico', grupo: 'De obra o servicio' },
	{ value: 'intermitente', label: 'Intermitente', grupo: 'De obra o servicio' },
	{ value: 'temporada', label: 'Temporada', grupo: 'De obra o servicio' }
];
export const MODALIDADES_PRACTICAS = [
	{ value: 'preprofesional', label: 'Prácticas preprofesionales' },
	{ value: 'profesional', label: 'Prácticas profesionales' }
];
export const etiquetaModalidad = (v: string | null) => [...MODALIDADES, ...MODALIDADES_PRACTICAS].find((m) => m.value === v)?.label ?? '';

export const PERIODOS_PRUEBA = [
	{ value: '0', label: 'Sin periodo de prueba' },
	{ value: '3', label: '3 meses' },
	{ value: '6', label: '6 meses (personal calificado o de confianza)' },
	{ value: '12', label: '12 meses (personal de dirección)' }
];
export const JORNADAS = [
	{ value: 'completa', label: 'Tiempo completo (48 h)', texto: 'jornada completa de hasta cuarenta y ocho (48) horas semanales' },
	{ value: 'parcial', label: 'Tiempo parcial (menos de 4 h diarias)', texto: 'jornada a tiempo parcial, menor de cuatro (4) horas diarias en promedio' },
	{ value: 'practicas', label: 'Prácticas (30 h)', texto: 'jornada formativa de hasta treinta (30) horas semanales' }
];
export const AREAS = ['Obra', 'Consultoría', 'Corporativo'].map((v) => ({ value: v, label: v }));
export const PLANTILLAS: { value: TipoContrato; label: string }[] = [
	{ value: 'plazo_fijo', label: 'Plazo fijo - estándar' },
	{ value: 'indefinido', label: 'Indefinido - estándar' },
	{ value: 'practicante', label: 'Convenio de prácticas - estándar' }
];
export const FIRMAS = [
	{ value: 'digital', label: 'Digital' },
	{ value: 'manuscrita', label: 'Manuscrita' }
];

export interface Adjunto {
	nombre: string;
	url: string;
}
export interface DetalleContratoDatos {
	modalidad: string | null;
	causa_objetiva: string;
	periodo_prueba: number;
	cargo: string;
	area: string | null;
	id_jefe: number | null;
	jefe: string;
	jornada: string;
	id_centro_costo: number | null;
	lugar: string;
	sueldo: number | null;
	sistema_pension: string | null;
	asignacion_familiar: boolean;
	cuenta_abono: string;
	plantilla: TipoContrato;
	firma: 'digital' | 'manuscrita';
	adjuntos: Adjunto[];
}
export const detalleVacio = (): DetalleContratoDatos => ({
	modalidad: 'inicio_actividad', causa_objetiva: '', periodo_prueba: 3, cargo: '', area: null, id_jefe: null, jefe: '', jornada: 'completa', id_centro_costo: null, lugar: '',
	sueldo: null, sistema_pension: null, asignacion_familiar: false, cuenta_abono: '', plantilla: 'plazo_fijo', firma: 'digital', adjuntos: []
});

/** Lo que cambia en el resto del formulario al elegir otro tipo de contrato. */
export function alCambiarTipo(tipo: TipoContrato, det: DetalleContratoDatos): Partial<DetalleContratoDatos> {
	const practicas = tipo === 'practicante';
	const lista = practicas ? MODALIDADES_PRACTICAS : tipo === 'plazo_fijo' ? MODALIDADES : [];
	return {
		plantilla: tipo,
		modalidad: lista.some((m) => m.value === det.modalidad) ? det.modalidad : (lista[0]?.value ?? null),
		periodo_prueba: practicas ? 0 : det.periodo_prueba || 3,
		jornada: practicas ? 'practicas' : det.jornada === 'practicas' ? 'completa' : det.jornada
	};
}

/** Duración entre dos fechas, ambas incluidas: 11/01/2027 al 10/07/2027 = "6 meses". '' si faltan o están al revés. */
export function duracionTexto(inicio: string | null, fin: string | null): string {
	if (!inicio || !fin || fin < inicio) return '';
	const tope = sumarDias(fin, 1);
	const [a, m, d] = inicio.split('-').map(Number);
	const mas = (n: number) => {
		const ultimo = new Date(Date.UTC(a, m - 1 + n + 1, 0)).getUTCDate();
		return new Date(Date.UTC(a, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
	};
	let meses = 0;
	while (mas(meses + 1) <= tope) meses++;
	const dias = Math.round((Date.parse(tope) - Date.parse(mas(meses))) / 86_400_000);
	const partes = [
		[Math.floor(meses / 12), 'año', 'años'],
		[meses % 12, 'mes', 'meses'],
		[dias, 'día', 'días']
	] as const;
	return partes.filter(([n]) => n).map(([n, uno, varios]) => `${n} ${n === 1 ? uno : varios}`).join(' y ').replace(/ y (?=.* y )/, ', ');
}

/** Lo que falta para generar el contrato (el borrador solo pide el empleado). */
export function validarGeneracion(d: DatosContrato, det: DetalleContratoDatos, contratos: Contrato[], id: number | null): string | null {
	const e = validarContrato(d, contratos, id);
	if (e) return e;
	if (d.tipo !== 'indefinido' && !det.modalidad) return 'Elige la modalidad.';
	if (d.tipo === 'plazo_fijo' && !det.causa_objetiva.trim()) return 'Describe la causa objetiva: el contrato a plazo fijo debe indicar por qué es temporal.';
	if (!det.cargo.trim()) return 'Elige el cargo.';
	if (!det.area) return 'Elige el área.';
	if (!det.lugar.trim()) return 'Elige el lugar de trabajo.';
	if (!det.sueldo || det.sueldo <= 0) return d.tipo === 'practicante' ? 'Ingresa la subvención mensual.' : 'Ingresa el sueldo bruto mensual.';
	if (d.tipo !== 'practicante' && !det.sistema_pension) return 'Elige el sistema de pensiones.';
	if (det.plantilla !== d.tipo) return 'La plantilla no corresponde al tipo de contrato.';
	return null;
}

const SELECT = 'modalidad, causa_objetiva, periodo_prueba, cargo, area, id_jefe, jefe, jornada, id_centro_costo, lugar, sueldo, sistema_pension, asignacion_familiar, cuenta_abono, plantilla, firma, adjuntos';

/** Detalle guardado; null si el contrato se registró sin él (desde la ficha de Personal). */
export async function getDetalleContrato(client: SupabaseClient, id: number): Promise<DetalleContratoDatos | null> {
	const { data, error } = await client.from('rrhh_contrato_detalle').select(SELECT).eq('id_contrato', id).maybeSingle();
	if (error) {
		if (['42P01', 'PGRST205'].includes(error.code)) throw new Error('Falta actualizar la base de datos (migración 20261219130000_rrhh_contrato_nuevo).');
		throw error;
	}
	if (!data) return null;
	const x = data as any;
	const base = detalleVacio();
	return {
		...x,
		causa_objetiva: x.causa_objetiva ?? '',
		periodo_prueba: x.periodo_prueba ?? 0,
		cargo: x.cargo ?? '',
		jefe: x.jefe ?? '',
		jornada: x.jornada ?? base.jornada,
		lugar: x.lugar ?? '',
		sueldo: x.sueldo == null ? null : Number(x.sueldo),
		cuenta_abono: x.cuenta_abono ?? '',
		plantilla: x.plantilla ?? base.plantilla,
		firma: x.firma ?? base.firma,
		adjuntos: x.adjuntos ?? []
	};
}

const t = (v: string, max: number) => v.trim().slice(0, max) || null;
/** Guarda el contrato con su detalle. Si en un alta falla el detalle, no deja el contrato a medias. */
export async function guardarContratoCompleto(
	client: SupabaseClient,
	d: DatosContrato,
	det: DetalleContratoDatos,
	id: number | null,
	estado: 'activo' | 'borrador',
	usuario: string | null
): Promise<number> {
	const idContrato = await guardarContrato(client, d, id, usuario, estado);
	const { error } = await client.from('rrhh_contrato_detalle').upsert({
		id_contrato: idContrato,
		modalidad: d.tipo === 'indefinido' ? null : det.modalidad,
		causa_objetiva: d.tipo === 'plazo_fijo' ? t(det.causa_objetiva, 1000) : null,
		periodo_prueba: d.tipo === 'practicante' ? 0 : det.periodo_prueba,
		cargo: t(det.cargo, 100),
		area: det.area,
		id_jefe: det.id_jefe,
		jefe: t(det.jefe, 150),
		jornada: det.jornada,
		id_centro_costo: det.id_centro_costo,
		lugar: t(det.lugar, 250),
		sueldo: det.sueldo == null ? null : Math.round(det.sueldo * 100) / 100,
		sistema_pension: d.tipo === 'practicante' ? null : det.sistema_pension,
		asignacion_familiar: d.tipo !== 'practicante' && det.asignacion_familiar,
		cuenta_abono: t(det.cuenta_abono, 120),
		plantilla: det.plantilla,
		firma: det.firma,
		adjuntos: det.adjuntos,
		updated_at: new Date().toISOString()
	});
	if (error) {
		if (id === null) await client.from('personal_contrato').delete().eq('id_contrato', idContrato);
		throw error;
	}
	return idContrato;
}

export async function guardarDocumentoContrato(client: SupabaseClient, id: number, url: string): Promise<void> {
	const { error } = await client.from('personal_contrato').update({ archivo_url: url }).eq('id_contrato', id);
	if (error) throw error;
}
