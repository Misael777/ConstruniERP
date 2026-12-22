/**
 * Recursos Humanos → Bonos e Incentivos (diseño de la clienta, 18/12/2026). Migración 20261218140000_rrhh_bonos.sql.
 *  - Programas (rrhh_bono_programa): reglas con presupuesto y vigencia.
 *  - Bonos (rrhh_bono): borrador → pendiente (solicitud) → aprobado / rechazado → pagado (entregado). 'baja' = anulado.
 *  - Modalidades (migración 20261223100000): monetario, en especie (vales, regalos) o beneficio (capacitaciones…);
 *    monto = cantidad × valor unitario. Varios beneficiarios creados juntos comparten un "lote".
 * Montos en soles (S/), con los impuestos de ley incluidos (nota del diseño).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type TipoBono = 'desempeno' | 'productividad' | 'metas' | 'especial' | 'asistencia' | 'otro';
export type Periodicidad = 'mensual' | 'trimestral' | 'semestral' | 'anual' | 'unico';
export type EstadoPrograma = 'activo' | 'pausado' | 'finalizado' | 'baja';
export type EstadoBono = 'borrador' | 'pendiente' | 'aprobado' | 'rechazado' | 'pagado' | 'baja';
export type Modalidad = 'monetario' | 'especie' | 'beneficio';
export type TipoIncentivo =
	| 'transferencia'
	| 'efectivo'
	| 'planilla'
	| 'vale_supermercado'
	| 'vale_combustible'
	| 'vale_otro'
	| 'regalo'
	| 'canasta'
	| 'otro_especie'
	| 'capacitacion'
	| 'curso'
	| 'dia_libre'
	| 'seguro'
	| 'otro_beneficio';

export interface ProgramaBono {
	id_programa: number;
	nombre: string;
	tipo: TipoBono;
	descripcion: string | null;
	criterio: string | null;
	periodicidad: Periodicidad;
	fecha_inicio: string;
	fecha_fin: string | null;
	presupuesto: number;
	monto_referencial: number | null;
	id_centro_costo: number | null;
	estado: EstadoPrograma;
	created_at: string;
	centro: CentroBono | null;
}
export interface CentroBono {
	id_centro_costo: number;
	codigo: string;
	nombre: string;
}
export interface PersonalBono {
	id_personal: number;
	nombre: string | null;
	nombres: string | null;
	apellidos: string | null;
	cargo: string | null;
	foto_url: string | null;
	id_centro_costo: number | null;
}
export interface Bono {
	id_bono: number;
	id_personal: number;
	id_programa: number | null;
	tipo: TipoBono;
	id_centro_costo: number | null;
	periodo: string;
	/** Total = cantidad × valor_unitario (lo calcula la base). */
	monto: number;
	modalidad: Modalidad;
	tipo_incentivo: TipoIncentivo;
	/** Ej. "Curso de Revit", "Canasta navideña". */
	detalle: string | null;
	cantidad: number;
	valor_unitario: number;
	fecha_vencimiento: string | null;
	lote: string | null;
	motivo: string | null;
	solicitado_por: string | null;
	/** Usuario (auth) que hizo la solicitud; lo pone la base (migración 20261219110000). */
	creado_por?: string | null;
	fecha_solicitud: string;
	estado: EstadoBono;
	revisado_por: string | null;
	fecha_revision: string | null;
	comentario_revision: string | null;
	fecha_pago_programada: string | null;
	fecha_pago: string | null;
	referencia_pago: string | null;
	created_at: string;
	personal: PersonalBono | null;
	programa: { id_programa: number; nombre: string } | null;
	centro: CentroBono | null;
}

// ─────────────────────────── Catálogos ───────────────────────────

export const TIPOS_BONO: { value: TipoBono; label: string; color: string; icono: string }[] = [
	{ value: 'desempeno', label: 'Desempeño', color: '#2563eb', icono: 'fa-star' },
	{ value: 'productividad', label: 'Productividad en Obra', color: '#16a34a', icono: 'fa-helmet-safety' },
	{ value: 'metas', label: 'Cumplimiento de Metas', color: '#f59e0b', icono: 'fa-bullseye' },
	{ value: 'especial', label: 'Incentivos Especiales', color: '#8b5cf6', icono: 'fa-gift' },
	{ value: 'asistencia', label: 'Asistencia y Puntualidad', color: '#ef4444', icono: 'fa-clock' },
	{ value: 'otro', label: 'Otro', color: '#94a3b8', icono: 'fa-tag' }
];
/** Nombre corto del tipo para tablas ("Desempeño", "Metas"…). */
export const TIPO_CORTO: Record<TipoBono, string> = {
	desempeno: 'Desempeño',
	productividad: 'Productividad',
	metas: 'Metas',
	especial: 'Especial',
	asistencia: 'Asistencia',
	otro: 'Otro'
};
export const tipoBono = (t: TipoBono) => TIPOS_BONO.find((x) => x.value === t) ?? TIPOS_BONO[TIPOS_BONO.length - 1];

export const PERIODICIDADES: { value: Periodicidad; label: string }[] = [
	{ value: 'mensual', label: 'Mensual' },
	{ value: 'trimestral', label: 'Trimestral' },
	{ value: 'semestral', label: 'Semestral' },
	{ value: 'anual', label: 'Anual' },
	{ value: 'unico', label: 'Único (una vez)' }
];
export const ESTADOS_PROGRAMA: Record<EstadoPrograma, { texto: string; clase: string }> = {
	activo: { texto: 'Activo', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
	pausado: { texto: 'Pausado', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
	finalizado: { texto: 'Finalizado', clase: 'bg-slate-100 text-slate-600 border-slate-200' },
	baja: { texto: 'Dado de baja', clase: 'bg-rose-50 text-rose-700 border-rose-200' }
};
export const ESTADOS_BONO: Record<EstadoBono, { texto: string; clase: string }> = {
	borrador: { texto: 'Borrador', clase: 'bg-slate-50 text-slate-600 border-slate-200' },
	pendiente: { texto: 'Pendiente', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
	aprobado: { texto: 'Aprobado', clase: 'bg-blue-50 text-blue-700 border-blue-200' },
	rechazado: { texto: 'Rechazado', clase: 'bg-rose-50 text-rose-700 border-rose-200' },
	pagado: { texto: 'Pagado', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
	baja: { texto: 'Anulado', clase: 'bg-slate-100 text-slate-500 border-slate-200' }
};

/** Modalidades del diseño (Resumen y Nuevo bono): colores, textos de la acción y del estado entregado. */
export const MODALIDADES: Record<
	Modalidad,
	{ texto: string; corto: string; icono: string; chip: string; tarjeta: string; acento: string; accion: string; hecho: string; subtitulo: string; referencia: string }
> = {
	monetario: {
		texto: 'Monetario',
		corto: 'Monetario',
		icono: 'fa-wallet',
		chip: 'bg-blue-50 text-blue-700 border-blue-200',
		tarjeta: 'from-blue-50 to-sky-100 border-blue-100',
		acento: 'text-blue-600',
		accion: 'Registrar pago',
		hecho: 'Pagado',
		subtitulo: 'Transferencias y efectivo',
		referencia: 'N° de operación, planilla…'
	},
	especie: {
		texto: 'En especie',
		corto: 'En especie',
		icono: 'fa-gift',
		chip: 'bg-emerald-50 text-emerald-700 border-emerald-200',
		tarjeta: 'from-emerald-50 to-teal-100 border-emerald-100',
		acento: 'text-emerald-600',
		accion: 'Registrar entrega',
		hecho: 'Entregado',
		subtitulo: 'Vales y regalos',
		referencia: 'N° de vale, quién lo recibió…'
	},
	beneficio: {
		texto: 'Beneficio',
		corto: 'Beneficio',
		icono: 'fa-graduation-cap',
		chip: 'bg-violet-50 text-violet-700 border-violet-200',
		tarjeta: 'from-violet-50 to-fuchsia-100 border-violet-100',
		acento: 'text-violet-600',
		accion: 'Registrar beneficio',
		hecho: 'Otorgado',
		subtitulo: 'Capacitaciones y otros beneficios',
		referencia: 'Constancia, inscripción…'
	}
};
export const MODALIDADES_LISTA = Object.keys(MODALIDADES) as Modalidad[];

/** Tipos de incentivo por modalidad. `unidad` / `plural`: cómo se cuentan ("20 vales"). `vale`: lleva vencimiento. */
export const TIPOS_INCENTIVO: { value: TipoIncentivo; modalidad: Modalidad; label: string; icono: string; unidad: string; plural: string; vale?: boolean }[] = [
	{ value: 'transferencia', modalidad: 'monetario', label: 'Transferencia', icono: 'fa-money-bill-transfer', unidad: 'pago', plural: 'pagos' },
	{ value: 'efectivo', modalidad: 'monetario', label: 'Efectivo', icono: 'fa-money-bill-wave', unidad: 'pago', plural: 'pagos' },
	{ value: 'planilla', modalidad: 'monetario', label: 'Por planilla', icono: 'fa-file-invoice-dollar', unidad: 'pago', plural: 'pagos' },
	{ value: 'vale_supermercado', modalidad: 'especie', label: 'Vale de supermercado', icono: 'fa-cart-shopping', unidad: 'vale', plural: 'vales', vale: true },
	{ value: 'vale_combustible', modalidad: 'especie', label: 'Vale de combustible', icono: 'fa-gas-pump', unidad: 'vale', plural: 'vales', vale: true },
	{ value: 'vale_otro', modalidad: 'especie', label: 'Otro vale', icono: 'fa-ticket', unidad: 'vale', plural: 'vales', vale: true },
	{ value: 'regalo', modalidad: 'especie', label: 'Regalo', icono: 'fa-gift', unidad: 'regalo', plural: 'regalos' },
	{ value: 'canasta', modalidad: 'especie', label: 'Canasta', icono: 'fa-basket-shopping', unidad: 'canasta', plural: 'canastas' },
	{ value: 'otro_especie', modalidad: 'especie', label: 'Otro (en especie)', icono: 'fa-box-open', unidad: 'unidad', plural: 'unidades' },
	{ value: 'capacitacion', modalidad: 'beneficio', label: 'Capacitación', icono: 'fa-graduation-cap', unidad: 'capacitación', plural: 'capacitaciones' },
	{ value: 'curso', modalidad: 'beneficio', label: 'Curso', icono: 'fa-chalkboard-user', unidad: 'curso', plural: 'cursos' },
	{ value: 'dia_libre', modalidad: 'beneficio', label: 'Día libre', icono: 'fa-umbrella-beach', unidad: 'día libre', plural: 'días libres' },
	{ value: 'seguro', modalidad: 'beneficio', label: 'Seguro', icono: 'fa-shield-heart', unidad: 'seguro', plural: 'seguros' },
	{ value: 'otro_beneficio', modalidad: 'beneficio', label: 'Otro beneficio', icono: 'fa-hand-holding-heart', unidad: 'beneficio', plural: 'beneficios' }
];
export const tipoIncentivo = (t: TipoIncentivo) => TIPOS_INCENTIVO.find((x) => x.value === t) ?? TIPOS_INCENTIVO[0];
export const tiposDe = (m: Modalidad) => TIPOS_INCENTIVO.filter((t) => t.modalidad === m);
/** "1 vale" / "20 vales". */
export const contar = (n: number, t: TipoIncentivo) => `${n} ${n === 1 ? tipoIncentivo(t).unidad : tipoIncentivo(t).plural}`;

export const MESES_LARGOS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// ─────────────────────────── Cálculos (puros) ───────────────────────────

const r2 = (n: number) => Math.round(n * 100) / 100;
export const PERIODO_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;
export const nombrePeriodoMes = (p: string) => (PERIODO_VALIDO.test(p) ? `${MESES_LARGOS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}` : p);
export function sumarMesesPeriodo(p: string, n: number): string {
	const [a, m] = p.split('-').map(Number);
	const t = a * 12 + (m - 1) + n;
	return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
/** Texto y color del estado; "pagado" se lee Entregado / Otorgado según la modalidad. */
export function estadoBono(b: Pick<Bono, 'estado' | 'modalidad'>): { texto: string; clase: string } {
	if (b.estado === 'pagado') return { ...ESTADOS_BONO.pagado, texto: MODALIDADES[b.modalidad ?? 'monetario'].hecho };
	return ESTADOS_BONO[b.estado];
}
/** Detalle corto como en el diseño: "Transferencia de S/ 500", "Vale de supermercado de S/ 100", "Curso de Revit", "2 vales de S/ 50". */
export function detalleBono(b: Pick<Bono, 'tipo_incentivo' | 'detalle' | 'cantidad' | 'valor_unitario'>): string {
	const t = tipoIncentivo(b.tipo_incentivo);
	if (t.modalidad === 'beneficio' && b.detalle) return b.detalle;
	const valor = `S/ ${Number(b.valor_unitario).toLocaleString('es-PE', { maximumFractionDigits: 2 })}`;
	const base = b.cantidad > 1 ? `${contar(b.cantidad, b.tipo_incentivo)} de ${valor}` : `${t.label} de ${valor}`;
	return b.detalle && t.modalidad !== 'beneficio' ? `${base} · ${b.detalle}` : base;
}

/** Bonos que cuentan como otorgados (aprobados o ya pagados). */
export const otorgado = (b: Pick<Bono, 'estado'>) => b.estado === 'aprobado' || b.estado === 'pagado';

/** Corregir o anular un borrador o una solicitud pendiente o rechazada: quien aprueba, cualquiera; los demás, solo las suyas. */
export const puedeCorregirBono = (b: Pick<Bono, 'estado' | 'creado_por'>, idUsuario: string | null, puedeAprobar: boolean) =>
	(b.estado === 'borrador' || b.estado === 'pendiente' || b.estado === 'rechazado') && (puedeAprobar || (!!idUsuario && b.creado_por === idUsuario));

export function nombrePersona(p: Pick<PersonalBono, 'nombre' | 'nombres' | 'apellidos'> | null | undefined): string {
	if (!p) return '—';
	return [p.nombres, p.apellidos].filter((x) => x?.trim()).join(' ').trim() || p.nombre?.trim() || '—';
}
export const nombreCentro = (c: CentroBono | null | undefined) => (c ? c.nombre || c.codigo : '—');

/** Periodo del programa como en el diseño: "Mayo 2026", "Q2 2026", "S1 2026", "2026" o el rango de fechas. */
export function periodoPrograma(p: Pick<ProgramaBono, 'periodicidad' | 'fecha_inicio' | 'fecha_fin'>): string {
	const a = p.fecha_inicio.slice(0, 4);
	const m = Number(p.fecha_inicio.slice(5, 7));
	switch (p.periodicidad) {
		case 'mensual':
			return nombrePeriodoMes(p.fecha_inicio.slice(0, 7));
		case 'trimestral':
			return `Q${Math.ceil(m / 3)} ${a}`;
		case 'semestral':
			return `S${m <= 6 ? 1 : 2} ${a}`;
		case 'anual':
			return a;
		default: {
			const f = (x: string) => x.split('-').reverse().join('/');
			return p.fecha_fin ? `${f(p.fecha_inicio)} - ${f(p.fecha_fin)}` : f(p.fecha_inicio);
		}
	}
}
/** Activo y dentro de su vigencia a la fecha dada. */
export const programaVigente = (p: Pick<ProgramaBono, 'estado' | 'fecha_inicio' | 'fecha_fin'>, hoy: string) =>
	p.estado === 'activo' && p.fecha_inicio <= hoy && (!p.fecha_fin || p.fecha_fin >= hoy);

/** Monto otorgado (aprobado + pagado) de un programa y su % sobre el presupuesto. */
export function ejecucionPrograma(p: Pick<ProgramaBono, 'id_programa' | 'presupuesto'>, bonos: Pick<Bono, 'id_programa' | 'estado' | 'monto'>[]) {
	const ejecutado = r2(bonos.filter((b) => b.id_programa === p.id_programa && otorgado(b)).reduce((t, b) => t + b.monto, 0));
	const pendiente = r2(bonos.filter((b) => b.id_programa === p.id_programa && b.estado === 'pendiente').reduce((t, b) => t + b.monto, 0));
	const avance = p.presupuesto > 0 ? Math.round((ejecutado / p.presupuesto) * 100) : null;
	return { ejecutado, pendiente, avance, disponible: r2(p.presupuesto - ejecutado) };
}

export const variacion = (actual: number, anterior: number) => (anterior ? Math.round(((actual - anterior) / anterior) * 1000) / 10 : null);

/** Indicadores del mes (periodo YYYY-MM) y del mes anterior, para las tarjetas del Dashboard. */
export function kpisBonos(bonos: Bono[], programas: ProgramaBono[], periodo: string, hoy: string) {
	const delMes = (p: string) => bonos.filter((b) => b.periodo === p && otorgado(b));
	const ant = sumarMesesPeriodo(periodo, -1);
	const act = delMes(periodo);
	const prev = delMes(ant);
	const total = r2(act.reduce((t, b) => t + b.monto, 0));
	const totalAnt = r2(prev.reduce((t, b) => t + b.monto, 0));
	const benef = new Set(act.map((b) => b.id_personal)).size;
	const benefAnt = new Set(prev.map((b) => b.id_personal)).size;
	// Pendientes: solicitudes por aprobar (todas); la variación compara las solicitadas este mes con las del anterior.
	const pendientes = bonos.filter((b) => b.estado === 'pendiente').length;
	const solicitadas = (p: string) => bonos.filter((b) => b.estado !== 'baja' && b.fecha_solicitud.slice(0, 7) === p).length;
	const activos = programas.filter((p) => programaVigente(p, hoy)).length;
	const finMesAnt = `${ant}-31`;
	const activosAnt = programas.filter((p) => p.estado !== 'baja' && p.fecha_inicio <= finMesAnt && (!p.fecha_fin || p.fecha_fin >= `${ant}-01`)).length;
	return {
		total,
		totalVar: variacion(total, totalAnt),
		beneficiados: benef,
		beneficiadosVar: variacion(benef, benefAnt),
		aprobados: act.length,
		aprobadosVar: variacion(act.length, prev.length),
		pendientes,
		pendientesVar: variacion(solicitadas(periodo), solicitadas(ant)),
		programas: activos,
		programasVar: activosAnt ? activos - activosAnt : null
	};
}

/**
 * Tarjetas del Resumen (diseño 22/12/2026) para un mes: costo total y beneficiarios (otorgados: aprobados o
 * entregados), entregas pendientes (aprobados sin entregar, de cualquier mes) y solicitudes por aprobar.
 */
export function resumenMes(bonos: Bono[], periodo: string) {
	const vivos = bonos.filter((b) => b.estado !== 'baja');
	const act = vivos.filter((b) => b.periodo === periodo && otorgado(b));
	return {
		costo: r2(act.reduce((t, b) => t + b.monto, 0)),
		beneficiarios: new Set(act.map((b) => b.id_personal)).size,
		entregasPendientes: vivos.filter((b) => b.estado === 'aprobado').length,
		porAprobar: vivos.filter((b) => b.estado === 'pendiente').length
	};
}
/** Por modalidad: total y desglose por tipo de incentivo ("20 vales · S/ 2,000"). Solo otorgados del mes. */
export function porModalidad(bonos: Bono[], periodo: string) {
	const act = bonos.filter((b) => b.periodo === periodo && otorgado(b));
	return MODALIDADES_LISTA.map((m) => {
		const xs = act.filter((b) => b.modalidad === m);
		const tipos = tiposDe(m)
			.map((t) => {
				const ys = xs.filter((b) => b.tipo_incentivo === t.value);
				return { tipo: t, cantidad: ys.reduce((s, b) => s + b.cantidad, 0), monto: r2(ys.reduce((s, b) => s + b.monto, 0)) };
			})
			.filter((x) => x.cantidad > 0)
			.sort((a, b) => b.monto - a.monto);
		return { modalidad: m, monto: r2(xs.reduce((t, b) => t + b.monto, 0)), cantidad: xs.length, tipos };
	});
}
/** Aprobados por entregar (pago, entrega o beneficio), los más próximos primero; sin fecha al final. */
export const pendientesDeEntrega = (bonos: Bono[]) =>
	bonos.filter((b) => b.estado === 'aprobado').sort((a, b) => (a.fecha_pago_programada ?? '9999').localeCompare(b.fecha_pago_programada ?? '9999') || a.id_bono - b.id_bono);

/** Ranking de colaboradores por incentivos otorgados (monto, cantidad y monto por modalidad). */
export function rankingColaboradores(bonos: Bono[]) {
	const m = new Map<number, { personal: PersonalBono | null; id_personal: number; monto: number; cantidad: number; modalidades: Record<Modalidad, number> }>();
	for (const b of bonos) {
		if (!otorgado(b)) continue;
		const x = m.get(b.id_personal) ?? { personal: b.personal, id_personal: b.id_personal, monto: 0, cantidad: 0, modalidades: { monetario: 0, especie: 0, beneficio: 0 } };
		x.monto = r2(x.monto + b.monto);
		x.cantidad++;
		x.modalidades[b.modalidad] = r2(x.modalidades[b.modalidad] + b.monto);
		m.set(b.id_personal, x);
	}
	return [...m.values()].sort((a, b) => b.monto - a.monto || b.cantidad - a.cantidad || nombrePersona(a.personal).localeCompare(nombrePersona(b.personal)));
}

/** Monto otorgado por tipo (para la dona), de mayor a menor. */
export function distribucionPorTipo(bonos: Bono[]) {
	const total = bonos.reduce((t, b) => t + b.monto, 0);
	return TIPOS_BONO.map((t) => {
		const monto = r2(bonos.filter((b) => b.tipo === t.value).reduce((s, b) => s + b.monto, 0));
		return { ...t, monto, pct: total ? Math.round((monto / total) * 100) : 0 };
	})
		.filter((x) => x.monto > 0)
		.sort((a, b) => b.monto - a.monto);
}

/** Suma por clave (proyecto, colaborador…), de mayor a menor. */
export function sumarPor<K>(bonos: Bono[], clave: (b: Bono) => K | null, limite = 5): { clave: K; monto: number; cantidad: number; muestra: Bono }[] {
	const m = new Map<K, { clave: K; monto: number; cantidad: number; muestra: Bono }>();
	for (const b of bonos) {
		const k = clave(b);
		if (k == null) continue;
		const x = m.get(k) ?? { clave: k, monto: 0, cantidad: 0, muestra: b };
		x.monto = r2(x.monto + b.monto);
		x.cantidad++;
		m.set(k, x);
	}
	return [...m.values()].sort((a, b) => b.monto - a.monto).slice(0, limite);
}

export type EventoCalendario = 'programado' | 'pendiente' | 'pagado';
/** Días del mes con pagos programados, solicitudes por aprobar o pagos hechos. */
export function eventosCalendario(bonos: Bono[], mes: string): Map<string, Set<EventoCalendario>> {
	const m = new Map<string, Set<EventoCalendario>>();
	const poner = (f: string | null, e: EventoCalendario) => {
		if (!f || !f.startsWith(mes)) return;
		(m.get(f) ?? m.set(f, new Set()).get(f)!).add(e);
	};
	for (const b of bonos) {
		if (b.estado === 'aprobado') poner(b.fecha_pago_programada, 'programado');
		if (b.estado === 'pendiente') poner(b.fecha_solicitud, 'pendiente');
		if (b.estado === 'pagado') poner(b.fecha_pago, 'pagado');
	}
	return m;
}

// ─────────────────────────── Validaciones ───────────────────────────

export type DatosPrograma = Omit<ProgramaBono, 'id_programa' | 'created_at' | 'centro' | 'estado'> & { estado?: EstadoPrograma };
export function validarPrograma(p: DatosPrograma): string | null {
	if (!p.nombre.trim()) return 'Ingresa el nombre del programa.';
	if (p.nombre.trim().length > 120) return 'El nombre no puede pasar de 120 caracteres.';
	if (!TIPOS_BONO.some((t) => t.value === p.tipo)) return 'Elige el tipo de bono.';
	if (!p.fecha_inicio) return 'Ingresa la fecha de inicio.';
	if (p.fecha_fin && p.fecha_fin < p.fecha_inicio) return 'La fecha de fin no puede ser anterior a la de inicio.';
	if (!(Number(p.presupuesto) >= 0)) return 'El presupuesto no es válido.';
	if (p.monto_referencial != null && !(Number(p.monto_referencial) >= 0)) return 'El monto referencial no es válido.';
	return null;
}

export type DatosBono = Pick<
	Bono,
	'id_personal' | 'id_programa' | 'tipo' | 'id_centro_costo' | 'periodo' | 'motivo' | 'fecha_pago_programada' | 'modalidad' | 'tipo_incentivo' | 'detalle' | 'cantidad' | 'valor_unitario' | 'fecha_vencimiento'
>;
/** Monto total de un bono (cantidad × valor unitario), como lo calcula la base. */
export const montoDe = (b: Pick<DatosBono, 'cantidad' | 'valor_unitario'>) => r2((Number(b.cantidad) || 0) * (Number(b.valor_unitario) || 0));
export function validarBono(b: DatosBono): string | null {
	if (!b.id_personal) return 'Elige al beneficiario.';
	if (!MODALIDADES[b.modalidad]) return 'Elige la modalidad.';
	if (!TIPOS_BONO.some((t) => t.value === b.tipo)) return 'Elige el motivo.';
	if (tipoIncentivo(b.tipo_incentivo).modalidad !== b.modalidad || !TIPOS_INCENTIVO.some((t) => t.value === b.tipo_incentivo)) return 'Elige el tipo de incentivo.';
	if (b.modalidad === 'beneficio' && !(b.detalle ?? '').trim()) return 'Describe el beneficio (ej. "Curso de Revit").';
	if (!PERIODO_VALIDO.test(b.periodo)) return 'Elige el periodo.';
	if (!Number.isInteger(Number(b.cantidad)) || Number(b.cantidad) < 1 || Number(b.cantidad) > 999) return 'La cantidad por persona debe estar entre 1 y 999.';
	if (!(Number(b.valor_unitario) > 0)) return 'El valor debe ser mayor que 0.';
	if (montoDe(b) > 9_999_999_999.99) return 'El monto es demasiado alto.';
	if (b.fecha_vencimiento && b.modalidad !== 'especie') return 'Solo los vales tienen vencimiento.';
	if (b.fecha_vencimiento && b.fecha_pago_programada && b.fecha_vencimiento < b.fecha_pago_programada) return 'El vencimiento del vale no puede ser anterior a la fecha de entrega.';
	return null;
}

// ─────────────────────────── Datos ───────────────────────────

const vacioANull = (s: string | null | undefined) => (s ?? '').trim() || null;
const CENTRO = 'centro:id_centro_costo(id_centro_costo, codigo, nombre)';
const SELECT_BONO = `*, personal:id_personal(id_personal, nombre, nombres, apellidos, cargo, foto_url, id_centro_costo), programa:id_programa(id_programa, nombre), ${CENTRO}`;

async function todas<T>(consulta: (desde: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[]> {
	const filas: T[] = [];
	for (let desde = 0; ; desde += 1000) {
		const { data, error } = await consulta(desde);
		if (error) throw error;
		filas.push(...((data ?? []) as T[]));
		if (!data || data.length < 1000) return filas;
	}
}
const aBono = (b: any): Bono => ({
	...b,
	monto: Number(b.monto),
	modalidad: b.modalidad ?? 'monetario',
	tipo_incentivo: b.tipo_incentivo ?? 'transferencia',
	cantidad: Number(b.cantidad ?? 1),
	valor_unitario: Number(b.valor_unitario ?? b.monto)
});
const aPrograma = (p: any): ProgramaBono => ({ ...p, presupuesto: Number(p.presupuesto), monto_referencial: p.monto_referencial == null ? null : Number(p.monto_referencial) });

/** Id de la sesión actual, para saber qué solicitudes son propias. */
export async function idUsuarioActual(client: SupabaseClient): Promise<string | null> {
	const { data } = await client.auth.getSession();
	return data.session?.user.id ?? null;
}

/** Todos los bonos (incluidos los anulados: cada página decide qué mostrar). */
export async function getBonos(client: SupabaseClient): Promise<Bono[]> {
	const filas = await todas<any>((d) => client.from('rrhh_bono').select(SELECT_BONO).order('id_bono', { ascending: false }).range(d, d + 999));
	return filas.map(aBono);
}
export async function getBono(client: SupabaseClient, id: number): Promise<Bono> {
	const { data, error } = await client.from('rrhh_bono').select(SELECT_BONO).eq('id_bono', id).single();
	if (error) throw error;
	return aBono(data);
}
export async function getProgramas(client: SupabaseClient): Promise<ProgramaBono[]> {
	const { data, error } = await client.from('rrhh_bono_programa').select(`*, ${CENTRO}`).order('fecha_inicio', { ascending: false }).order('nombre');
	if (error) throw error;
	return (data ?? []).map(aPrograma);
}
/** Personal activo, para elegir al colaborador. */
export async function getPersonalBonos(client: SupabaseClient): Promise<PersonalBono[]> {
	const filas = await todas<PersonalBono>((d) =>
		client.from('personal').select('id_personal, nombre, nombres, apellidos, cargo, foto_url, id_centro_costo').neq('estado', 'baja').order('apellidos', { nullsFirst: true }).order('nombre').range(d, d + 999)
	);
	return filas;
}
/** Obras / proyectos activos. */
export async function getCentrosBonos(client: SupabaseClient): Promise<CentroBono[]> {
	const { data, error } = await client.from('centro_costo').select('id_centro_costo, codigo, nombre').in('tipo', ['proyecto', 'obra', 'consultoria']).eq('estado', 'activo').order('codigo');
	if (error) throw error;
	return (data ?? []) as CentroBono[];
}

/** RLS no da error cuando no deja tocar la fila: simplemente no cambia nada. Esto lo convierte en un aviso claro. */
function exigirCambio(filas: unknown[] | null) {
	if (!filas?.length) throw new Error('No se guardó el cambio: el registro ya cambió de estado o no tienes permiso. Recarga la página.');
}

export async function guardarPrograma(client: SupabaseClient, datos: DatosPrograma, id: number | null, usuario: string | null): Promise<number> {
	const e = validarPrograma(datos);
	if (e) throw new Error(e);
	const fila = {
		...datos,
		nombre: datos.nombre.trim(),
		descripcion: vacioANull(datos.descripcion),
		criterio: vacioANull(datos.criterio),
		fecha_fin: datos.fecha_fin || null,
		presupuesto: r2(Number(datos.presupuesto) || 0),
		monto_referencial: datos.monto_referencial == null || (datos.monto_referencial as unknown) === '' ? null : r2(Number(datos.monto_referencial))
	};
	const { data, error } = id
		? await client.from('rrhh_bono_programa').update(fila).eq('id_programa', id).select('id_programa').single()
		: await client.from('rrhh_bono_programa').insert({ ...fila, usuario }).select('id_programa').single();
	if (error) {
		if (error.code === '23505') throw new Error(`Ya existe un programa llamado "${fila.nombre}".`);
		throw error;
	}
	return data.id_programa as number;
}
export async function cambiarEstadoPrograma(client: SupabaseClient, id: number, estado: EstadoPrograma): Promise<void> {
	const { data, error } = await client.from('rrhh_bono_programa').update({ estado }).eq('id_programa', id).select('id_programa');
	if (error) throw error;
	exigirCambio(data);
}
/** Borrado real (solo admin con contraseña). Los bonos del programa se conservan, sin programa. */
export async function eliminarProgramaPermanente(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('rrhh_bono_programa').delete().eq('id_programa', id).select('id_programa');
	if (error) throw error;
	exigirCambio(data);
}

function filaBono(datos: DatosBono) {
	const t = tipoIncentivo(datos.tipo_incentivo);
	return {
		...datos,
		cantidad: Number(datos.cantidad),
		valor_unitario: r2(Number(datos.valor_unitario)),
		monto: montoDe(datos),
		detalle: vacioANull(datos.detalle),
		motivo: vacioANull(datos.motivo),
		fecha_pago_programada: datos.fecha_pago_programada || null,
		fecha_vencimiento: t.vale ? datos.fecha_vencimiento || null : null
	};
}
/** UUID v4 (randomUUID no existe en contextos no seguros de algunos WebView). */
function nuevoUuid(): string {
	if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
	const h = [...crypto.getRandomValues(new Uint8Array(16))].map((x, i) => (i === 6 ? (x & 0x0f) | 0x40 : i === 8 ? (x & 0x3f) | 0x80 : x).toString(16).padStart(2, '0')).join('');
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const ESTADOS_CORREGIBLES = ['borrador', 'pendiente', 'rechazado'];

/**
 * Registra el mismo incentivo para varios beneficiarios (un "lote"): como borrador o enviado a aprobación (pendiente).
 * Devuelve los ids creados. Si falla, no queda nada a medias (una sola inserción).
 */
export async function crearBonos(client: SupabaseClient, datos: Omit<DatosBono, 'id_personal'>, beneficiarios: number[], enviar: boolean, usuario: string | null): Promise<number[]> {
	const ids = [...new Set(beneficiarios.filter(Boolean))];
	if (!ids.length) throw new Error('Agrega al menos un beneficiario.');
	if (ids.length > 200) throw new Error('Como máximo 200 beneficiarios a la vez.');
	for (const id of ids) {
		const e = validarBono({ ...datos, id_personal: id });
		if (e) throw new Error(e);
	}
	const lote = ids.length > 1 ? nuevoUuid() : null;
	const filas = ids.map((id) => ({ ...filaBono({ ...datos, id_personal: id }), lote, estado: enviar ? 'pendiente' : 'borrador', solicitado_por: usuario, usuario }));
	const { data, error } = await client.from('rrhh_bono').insert(filas).select('id_bono');
	if (error) throw error;
	return (data ?? []).map((x) => x.id_bono as number);
}

/** Corrige un borrador o una solicitud (pendiente o rechazada). Enviar = queda pendiente; si no, borrador. */
export async function guardarBono(client: SupabaseClient, datos: DatosBono, id: number, enviar: boolean): Promise<number> {
	const e = validarBono(datos);
	if (e) throw new Error(e);
	const { data, error } = await client
		.from('rrhh_bono')
		.update({ ...filaBono(datos), estado: enviar ? 'pendiente' : 'borrador', revisado_por: null, fecha_revision: null, comentario_revision: null })
		.eq('id_bono', id)
		.in('estado', ESTADOS_CORREGIBLES)
		.select('id_bono')
		.maybeSingle();
	if (error) throw error;
	if (!data) throw new Error('No se puede modificar: el bono ya fue aprobado o entregado, o lo registró otra persona.');
	return data.id_bono as number;
}

/** Envía a aprobación uno o varios borradores. Devuelve cuántos se enviaron. */
export async function enviarBorradores(client: SupabaseClient, ids: number[]): Promise<number> {
	if (!ids.length) return 0;
	const { data, error } = await client.from('rrhh_bono').update({ estado: 'pendiente' }).in('id_bono', ids).eq('estado', 'borrador').select('id_bono');
	if (error) throw error;
	exigirCambio(data);
	return data!.length;
}

/** Aprobar (con fecha de pago programada opcional) o rechazar (con motivo) una solicitud pendiente. */
export async function revisarBono(
	client: SupabaseClient,
	id: number,
	decision: 'aprobado' | 'rechazado',
	opciones: { comentario?: string; fechaPagoProgramada?: string | null; usuario: string | null }
): Promise<void> {
	const comentario = (opciones.comentario ?? '').trim();
	if (decision === 'rechazado' && !comentario) throw new Error('Indica el motivo del rechazo.');
	const cambios: Record<string, unknown> = { estado: decision, revisado_por: opciones.usuario, fecha_revision: new Date().toISOString(), comentario_revision: comentario || null };
	if (decision === 'aprobado' && opciones.fechaPagoProgramada !== undefined) cambios.fecha_pago_programada = opciones.fechaPagoProgramada || null;
	const { data, error } = await client.from('rrhh_bono').update(cambios).eq('id_bono', id).eq('estado', 'pendiente').select('id_bono').maybeSingle();
	if (error) throw error;
	if (!data) throw new Error('La solicitud ya no está pendiente (otra persona pudo haberla revisado). Recarga la página.');
}

/** Registrar el pago, la entrega (vale, regalo) o el beneficio otorgado de un bono aprobado. */
export async function registrarPagoBono(client: SupabaseClient, id: number, fecha: string, referencia: string): Promise<void> {
	if (!fecha) throw new Error('Ingresa la fecha.');
	const { data, error } = await client.from('rrhh_bono').update({ estado: 'pagado', fecha_pago: fecha, referencia_pago: vacioANull(referencia) }).eq('id_bono', id).eq('estado', 'aprobado').select('id_bono').maybeSingle();
	if (error) throw error;
	if (!data) throw new Error('Solo se registra la entrega de un bono aprobado. Recarga la página.');
}
/** Deshacer un pago registrado por error (vuelve a aprobado). */
export async function anularPagoBono(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('rrhh_bono').update({ estado: 'aprobado', fecha_pago: null, referencia_pago: null }).eq('id_bono', id).eq('estado', 'pagado').select('id_bono');
	if (error) throw error;
	exigirCambio(data);
}

/** Anular (dar de baja). Un bono pagado no se anula: primero se deshace el pago. */
export async function anularBono(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('rrhh_bono').update({ estado: 'baja' }).eq('id_bono', id).neq('estado', 'pagado').select('id_bono').maybeSingle();
	if (error) throw error;
	if (!data) throw new Error('No se pudo anular: el bono ya fue aprobado o pagado, o lo solicitó otra persona.');
}
/** Restaurar un anulado: vuelve como solicitud pendiente (se revisa de nuevo). */
export async function restaurarBono(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('rrhh_bono').update({ estado: 'pendiente', revisado_por: null, fecha_revision: null, comentario_revision: null }).eq('id_bono', id).eq('estado', 'baja').select('id_bono');
	if (error) throw error;
	exigirCambio(data);
}
export async function eliminarBonoPermanente(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('rrhh_bono').delete().eq('id_bono', id).select('id_bono');
	if (error) throw error;
	exigirCambio(data);
}
