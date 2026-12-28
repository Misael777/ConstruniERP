/**
 * Ticket #204 (Romina, 26/12/2026): no a todos se les evalúa. La ficha del trabajador dice si tiene evaluación periódica
 * y cada cuánto (migración 20261228100000_personal_evaluacion_periodica). Evaluaciones → Pendientes lista solo a ellos:
 *  - Vence el: la última evaluación del trabajador (o su ingreso, si nunca fue evaluado) + la periodicidad.
 *    «Una única vez»: su fecha límite (y deja de estar pendiente en cuanto tiene una evaluación).
 *  - Alerta (días antes de vencer), como la pidió: 1 semana → 2 días; 1 mes → 1 semana; 3 y 6 meses → 2 semanas.
 *    Anual y única vez no los indicó: se avisa 1 mes y 2 semanas antes.
 */
export type Periodicidad = 'semanal' | 'mensual' | 'trimestral' | 'semestral' | 'anual' | 'unica';
export type EstadoPendiente = 'pendiente' | 'proximo' | 'vencida' | 'en_curso' | 'en_revision';

export const PERIODICIDADES: { value: Periodicidad; label: string; diasAviso: number; clase: string }[] = [
	{ value: 'semanal', label: 'Semanal', diasAviso: 2, clase: 'bg-purple-50 text-purple-700 border-purple-200' },
	{ value: 'mensual', label: 'Mensual', diasAviso: 7, clase: 'bg-blue-50 text-blue-700 border-blue-200' },
	{ value: 'trimestral', label: 'Trimestral', diasAviso: 14, clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
	{ value: 'semestral', label: 'Semestral', diasAviso: 14, clase: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
	{ value: 'anual', label: 'Anual', diasAviso: 30, clase: 'bg-green-50 text-green-700 border-green-200' },
	{ value: 'unica', label: 'Fecha única', diasAviso: 14, clase: 'bg-orange-50 text-orange-700 border-orange-200' }
];
export const infoPeriodicidad = (p: Periodicidad | null | undefined) => PERIODICIDADES.find((x) => x.value === p) ?? null;

export const ESTADOS_PENDIENTE: Record<EstadoPendiente, { texto: string; clase: string; icono: string }> = {
	vencida: { texto: 'Vencida', clase: 'bg-rose-50 text-rose-700 border-rose-200', icono: 'fa-circle-xmark' },
	proximo: { texto: 'Próximo a vencer', clase: 'bg-amber-50 text-amber-700 border-amber-200', icono: 'fa-triangle-exclamation' },
	pendiente: { texto: 'Pendiente', clase: 'bg-blue-50 text-blue-700 border-blue-200', icono: 'fa-clock' },
	en_curso: { texto: 'En curso', clase: 'bg-slate-50 text-slate-700 border-slate-200', icono: 'fa-pen-to-square' },
	en_revision: { texto: 'En revisión RR. HH.', clase: 'bg-violet-50 text-violet-700 border-violet-200', icono: 'fa-user-check' }
};

const diaMs = 86_400_000;
const sumarDias = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * diaMs).toISOString().slice(0, 10);
export const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / diaMs);
function sumarMeses(f: string, n: number): string {
	const [a, m, d] = f.split('-').map(Number);
	const total = a * 12 + (m - 1) + n;
	const anio = Math.floor(total / 12);
	const mes = (total % 12) + 1;
	const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
	return `${anio}-${String(mes).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

/** Fecha en que vence la siguiente evaluación. null = «única vez» sin fecha límite. */
export function venceEl(periodicidad: Periodicidad, base: string, fechaLimite: string | null): string | null {
	switch (periodicidad) {
		case 'semanal':
			return sumarDias(base, 7);
		case 'mensual':
			return sumarMeses(base, 1);
		case 'trimestral':
			return sumarMeses(base, 3);
		case 'semestral':
			return sumarMeses(base, 6);
		case 'anual':
			return sumarMeses(base, 12);
		case 'unica':
			return fechaLimite;
	}
}

export interface TrabajadorPeriodico {
	id_personal: number;
	evaluacion_periodicidad: Periodicidad;
	evaluacion_fecha_limite: string | null;
	fecha_ingreso: string | null;
}
export interface EvaluacionResumen {
	id_evaluacion: number;
	id_personal: number;
	fecha_evaluacion: string | null;
	estado: 'borrador' | 'en_revision' | 'aprobada' | 'observada';
}
export interface Pendiente {
	id_personal: number;
	periodicidad: Periodicidad;
	/** Desde cuándo se cuenta: última evaluación aprobada (o el ingreso). */
	base: string | null;
	vence: string | null;
	dias: number | null;
	estado: EstadoPendiente;
	/** Evaluación en curso (borrador u observada) o en revisión, para continuarla. */
	id_evaluacion: number | null;
}

/**
 * Situación de un trabajador con evaluación periódica, o null si no le toca nada (única vez ya evaluada).
 * Una evaluación en borrador/observada o en revisión cuenta como «en curso» / «en revisión» y no vence.
 */
export function pendienteDe(t: TrabajadorPeriodico, evaluaciones: EvaluacionResumen[], hoy: string): Pendiente | null {
	const suyas = evaluaciones.filter((e) => e.id_personal === t.id_personal).sort((a, b) => (b.fecha_evaluacion ?? '').localeCompare(a.fecha_evaluacion ?? ''));
	const aprobada = suyas.find((e) => e.estado === 'aprobada');
	const abierta = suyas.find((e) => e.estado !== 'aprobada' && (!aprobada || (e.fecha_evaluacion ?? '') >= (aprobada.fecha_evaluacion ?? '')));
	if (t.evaluacion_periodicidad === 'unica' && aprobada) return null;
	const base = aprobada?.fecha_evaluacion ?? t.fecha_ingreso ?? null;
	const vence = base || t.evaluacion_periodicidad === 'unica' ? venceEl(t.evaluacion_periodicidad, base ?? hoy, t.evaluacion_fecha_limite) : null;
	const dias = vence ? diasEntre(hoy, vence) : null;
	const aviso = infoPeriodicidad(t.evaluacion_periodicidad)?.diasAviso ?? 7;
	let estado: EstadoPendiente;
	if (abierta) estado = abierta.estado === 'en_revision' ? 'en_revision' : 'en_curso';
	else if (dias != null && dias < 0) estado = 'vencida';
	else if (dias != null && dias <= aviso) estado = 'proximo';
	else estado = 'pendiente';
	return { id_personal: t.id_personal, periodicidad: t.evaluacion_periodicidad, base, vence, dias, estado, id_evaluacion: abierta?.id_evaluacion ?? null };
}

/** Tipo de evaluación del formulario según la periodicidad (el formulario tiene mensual y semestral). */
export const tipoFormulario = (p: Periodicidad): 'mensual' | 'semestral' => (p === 'semestral' || p === 'anual' ? 'semestral' : 'mensual');

/** Texto del periodo / frecuencia para la tabla. */
export function textoPeriodo(p: Pendiente): string {
	const info = infoPeriodicidad(p.periodicidad);
	if (p.periodicidad === 'unica') return 'Una única vez';
	return p.base ? `${info?.label ?? ''} · desde ${p.base.slice(8, 10)}/${p.base.slice(5, 7)}/${p.base.slice(0, 4)}` : (info?.label ?? '');
}

/**
 * Evaluaciones hechas en la ficha («Evaluar cargo», tabla personal_evaluacion_cargo). Todas las guardadas cuentan como
 * hechas (su estado —en evaluación, aprobado, ascenso— es el resultado, no un borrador); las dadas de baja no cuentan.
 */
export async function getEvaluacionesHechas(client: import('@supabase/supabase-js').SupabaseClient): Promise<EvaluacionResumen[]> {
	const lista: EvaluacionResumen[] = [];
	for (let desde = 0; ; desde += 1000) {
		const { data, error } = await client
			.from('personal_evaluacion_cargo')
			.select('id_evaluacion, id_personal, fecha_evaluacion')
			.neq('estado', 'baja')
			.order('id_evaluacion')
			.range(desde, desde + 999);
		if (error) {
			if (error.code === '42P01' || error.code === 'PGRST205') return lista;
			throw error;
		}
		for (const r of data ?? []) lista.push({ id_evaluacion: Number(r.id_evaluacion), id_personal: Number(r.id_personal), fecha_evaluacion: r.fecha_evaluacion, estado: 'aprobada' });
		if ((data ?? []).length < 1000) return lista;
	}
}
