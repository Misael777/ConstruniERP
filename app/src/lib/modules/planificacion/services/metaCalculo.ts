/**
 * Planificación Financiera → Metas de ingresos (Fase 5). Cálculos puros, sin base de datos (reglas C-13 a C-17 del
 * plan). Solo las líneas Obra y Consultoría.
 *
 *  - Ventas contratadas (C-13): monto de venta de los proyectos de la línea con venta cerrada cuya fecha de venta cae
 *    en el periodo. La fecha de venta es la misma que usa la pantalla de Ventas: fecha_inicio_plan, o la de creación.
 *  - Adelantos (C-14): ingresos categoría Adelanto.
 *  - Avance (C-15): ingresos Valorización, Abonos y Honorarios cobrados ANTES de la entrega del proyecto.
 *  - Entregados (C-16): esos mismos ingresos cobrados desde la fecha de entrega (el último cobro).
 *  - % de avance (C-17): cobrado / monto de venta, por tramos (≤25, 26–50, 51–75, 76–99).
 * La línea de un ingreso es la del centro de costo que lo recibe.
 */

export type Linea = 'obra' | 'consultoria';
export type Periodicidad = 'semanal' | 'mensual' | 'trimestral' | 'semestral' | 'anual';

export const LINEAS: { clave: Linea; nombre: string }[] = [
	{ clave: 'consultoria', nombre: 'Consultoría' },
	{ clave: 'obra', nombre: 'Construcción' }
];
export const nombreLinea = (l: Linea) => LINEAS.find((x) => x.clave === l)?.nombre ?? l;

export const PERIODICIDADES: { clave: Periodicidad; nombre: string; meses: number }[] = [
	{ clave: 'semanal', nombre: 'Semanal', meses: 0 },
	{ clave: 'mensual', nombre: 'Mensual', meses: 1 },
	{ clave: 'trimestral', nombre: 'Trimestral', meses: 3 },
	{ clave: 'semestral', nombre: 'Semestral', meses: 6 },
	{ clave: 'anual', nombre: 'Anual', meses: 12 }
];

export const CATEGORIA_ADELANTO = 'Adelanto';
/** Cobros por avance del proyecto (P-05: Valorización y Abonos; Honorarios es el cobro equivalente en Consultoría). */
export const CATEGORIAS_AVANCE = ['Valorización', 'Abonos', 'Honorarios'];

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
const r2 = (n: number) => Math.round(n * 100) / 100;

// ── Fechas y periodos ─────────────────────────────────────────────────────────────────────────────────────────────

const aFecha = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);
const aTexto = (d: Date) => d.toISOString().slice(0, 10);
function masDias(s: string, n: number): string {
	const d = aFecha(s);
	d.setUTCDate(d.getUTCDate() + n);
	return aTexto(d);
}
function masMeses(s: string, n: number): string {
	const d = aFecha(s);
	return aTexto(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
}

/** Inicio del periodo que contiene la fecha: lunes, o día 1 del mes / trimestre / semestre / año. */
export function inicioPeriodo(fecha: string, p: Periodicidad): string {
	const d = aFecha(fecha);
	const a = d.getUTCFullYear();
	const m = d.getUTCMonth();
	if (p === 'semanal') return masDias(fecha.slice(0, 10), -((d.getUTCDay() + 6) % 7));
	const mesInicio = p === 'mensual' ? m : p === 'trimestral' ? m - (m % 3) : p === 'semestral' ? m - (m % 6) : 0;
	return aTexto(new Date(Date.UTC(a, mesInicio, 1)));
}

/** Último día del periodo que empieza en `inicio`. */
export function finPeriodo(inicio: string, p: Periodicidad): string {
	if (p === 'semanal') return masDias(inicio, 6);
	const meses = PERIODICIDADES.find((x) => x.clave === p)!.meses;
	return masDias(masMeses(inicio, meses), -1);
}

/** Inicio del periodo n posiciones después (n negativo = antes). */
export function moverPeriodo(inicio: string, p: Periodicidad, n: number): string {
	if (p === 'semanal') return masDias(inicio, 7 * n);
	return masMeses(inicio, PERIODICIDADES.find((x) => x.clave === p)!.meses * n);
}

/** Periodos que empiezan dentro del año (las semanas: las que empiezan en él). */
export function periodosDelAnio(anio: number, p: Periodicidad): string[] {
	const fin = `${anio}-12-31`;
	let i = p === 'semanal' ? inicioPeriodo(`${anio}-01-01`, p) : `${anio}-01-01`;
	if (p === 'semanal' && i < `${anio}-01-01`) i = moverPeriodo(i, p, 1);
	const r: string[] = [];
	while (i <= fin) {
		r.push(i);
		i = moverPeriodo(i, p, 1);
	}
	return r;
}

export function etiquetaPeriodo(inicio: string, p: Periodicidad): string {
	const a = inicio.slice(0, 4);
	const m = Number(inicio.slice(5, 7));
	switch (p) {
		case 'semanal': {
			const f = finPeriodo(inicio, p);
			return `Semana ${inicio.slice(8, 10)}/${inicio.slice(5, 7)} – ${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
		}
		case 'mensual':
			return `${MESES[m - 1]} ${a}`;
		case 'trimestral':
			return `T${Math.ceil(m / 3)} ${a}`;
		case 'semestral':
			return `S${m <= 6 ? 1 : 2} ${a}`;
		default:
			return a;
	}
}

export const etiquetaMes = (ym: string) => MESES[Number(ym.slice(5, 7)) - 1];

// ── Datos ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface IngresoMeta {
	id_transaccion: number;
	fecha: string;
	categoria: string | null;
	/** En soles. */
	monto: number;
	linea: Linea | null;
	id_proyecto: number | null;
}

export interface ProyectoMeta {
	id_proyecto: number;
	nombre: string;
	cliente: string | null;
	linea: Linea | null;
	estado: string | null;
	precio_venta: number;
	/** fecha_inicio_plan, o la de creación. */
	fecha_venta: string | null;
	fecha_entrega: string | null;
}

/** Una cuota de Cuentas por Cobrar (tabla cobros), ya en soles. */
export interface CuotaCobro {
	id_cobro: number;
	fecha: string;
	monto: number;
	cobrado: boolean;
	linea: Linea | null;
	id_proyecto: number | null;
	proyecto: string | null;
	cliente: string | null;
	documento: string | null;
}

export interface Montos {
	ventas: number;
	adelantos: number;
	avance: number;
	entregados: number;
}
export const CERO: Montos = { ventas: 0, adelantos: 0, avance: 0, entregados: 0 };

export interface MetaIngreso extends Montos {
	id_meta: number;
	linea: Linea;
	periodicidad: Periodicidad;
	periodo_inicio: string;
	observacion: string | null;
	usuario_registro: string | null;
	updated_at: string | null;
}

export type ClaseIngreso = 'adelanto' | 'avance' | 'entregado';

/** A qué tarjeta va un ingreso (null = no cuenta: préstamos, detracciones, otros). */
export function claseIngreso(i: Pick<IngresoMeta, 'fecha' | 'categoria' | 'id_proyecto'>, entregas: Map<number, string | null>): ClaseIngreso | null {
	if (i.categoria === CATEGORIA_ADELANTO) return 'adelanto';
	if (!CATEGORIAS_AVANCE.includes(i.categoria ?? '')) return null;
	const entrega = i.id_proyecto ? entregas.get(i.id_proyecto) : null;
	return entrega && i.fecha >= entrega ? 'entregado' : 'avance';
}

export const mapaEntregas = (proyectos: ProyectoMeta[]) => new Map(proyectos.map((p) => [p.id_proyecto, p.fecha_entrega]));

const enRango = (f: string | null, inicio: string, fin: string) => !!f && f >= inicio && f <= fin;
const ventaValida = (p: ProyectoMeta) => p.estado === 'venta_cerrada';

// ── Real ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface RealPeriodo extends Montos {
	/** Adelantos + avance + entregados. */
	total: number;
	proyectosVendidos: number;
	proyectosEntregados: number;
}

export function realPeriodo(ingresos: IngresoMeta[], proyectos: ProyectoMeta[], linea: Linea, inicio: string, fin: string): RealPeriodo {
	const entregas = mapaEntregas(proyectos);
	const r = { ...CERO };
	for (const i of ingresos) {
		if (i.linea !== linea || !enRango(i.fecha, inicio, fin)) continue;
		const c = claseIngreso(i, entregas);
		if (c === 'adelanto') r.adelantos += i.monto;
		else if (c === 'avance') r.avance += i.monto;
		else if (c === 'entregado') r.entregados += i.monto;
	}
	const vendidos = proyectos.filter((p) => p.linea === linea && ventaValida(p) && enRango(p.fecha_venta, inicio, fin));
	r.ventas = vendidos.reduce((s, p) => s + p.precio_venta, 0);
	return {
		ventas: r2(r.ventas),
		adelantos: r2(r.adelantos),
		avance: r2(r.avance),
		entregados: r2(r.entregados),
		total: r2(r.adelantos + r.avance + r.entregados),
		proyectosVendidos: vendidos.length,
		proyectosEntregados: proyectos.filter((p) => p.linea === linea && enRango(p.fecha_entrega, inicio, fin)).length
	};
}

// ── Meta ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export type OrigenMeta = 'propia' | 'suma' | 'prorrateo' | 'ninguna';

export interface MetaResuelta {
	meta: Montos;
	origen: OrigenMeta;
	/** La fila propia del periodo, si existe (para editarla). */
	fila: MetaIngreso | null;
	/** Cuántas metas se sumaron o de qué periodicidad se prorrateó. */
	nota: string;
}

const sumar = (filas: Montos[]): Montos =>
	filas.reduce((s, f) => ({ ventas: s.ventas + f.ventas, adelantos: s.adelantos + f.adelantos, avance: s.avance + f.avance, entregados: s.entregados + f.entregados }), { ...CERO });
const escalar = (m: Montos, k: number): Montos => ({ ventas: r2(m.ventas * k), adelantos: r2(m.adelantos * k), avance: r2(m.avance * k), entregados: r2(m.entregados * k) });

/**
 * Meta de un periodo: la propia; si no hay y el periodo es de varios meses, la suma de las metas mensuales que caen en
 * él; si es un mes sin meta propia, la de su trimestre, semestre o año repartida por igual (÷3, ÷6, ÷12).
 */
export function metaDelPeriodo(metas: MetaIngreso[], linea: Linea, p: Periodicidad, inicio: string): MetaResuelta {
	const deLinea = metas.filter((m) => m.linea === linea);
	const propia = deLinea.find((m) => m.periodicidad === p && m.periodo_inicio === inicio) ?? null;
	if (propia) return { meta: { ventas: propia.ventas, adelantos: propia.adelantos, avance: propia.avance, entregados: propia.entregados }, origen: 'propia', fila: propia, nota: '' };

	if (p === 'trimestral' || p === 'semestral' || p === 'anual') {
		const fin = finPeriodo(inicio, p);
		const mensuales = deLinea.filter((m) => m.periodicidad === 'mensual' && enRango(m.periodo_inicio, inicio, fin));
		if (mensuales.length) return { meta: escalar(sumar(mensuales), 1), origen: 'suma', fila: null, nota: `Suma de ${mensuales.length} meta${mensuales.length === 1 ? '' : 's'} mensual${mensuales.length === 1 ? '' : 'es'}` };
	}
	if (p === 'mensual') {
		for (const mayor of ['trimestral', 'semestral', 'anual'] as Periodicidad[]) {
			const fila = deLinea.find((m) => m.periodicidad === mayor && m.periodo_inicio === inicioPeriodo(inicio, mayor));
			if (fila) {
				const meses = PERIODICIDADES.find((x) => x.clave === mayor)!.meses;
				return { meta: escalar(fila, 1 / meses), origen: 'prorrateo', fila: null, nota: `Meta ${mayor} ÷ ${meses}` };
			}
		}
	}
	return { meta: { ...CERO }, origen: 'ninguna', fila: null, nota: '' };
}

export const totalIngresos = (m: Montos) => r2(m.adelantos + m.avance + m.entregados);

/** Cumplimiento real / meta (null si no hay meta). */
export const cumplimiento = (real: number, meta: number): number | null => (meta > 0 ? real / meta : null);

// ── Tarjetas ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Tarjeta {
	clave: keyof Montos | 'total';
	nombre: string;
	meta: number;
	real: number;
	pct: number | null;
}

export function tarjetas(meta: Montos, real: RealPeriodo): Tarjeta[] {
	const t = (clave: Tarjeta['clave'], nombre: string, m: number, r: number): Tarjeta => ({ clave, nombre, meta: r2(m), real: r2(r), pct: cumplimiento(r, m) });
	return [
		t('ventas', 'Ventas contratadas', meta.ventas, real.ventas),
		t('adelantos', 'Adelantos', meta.adelantos, real.adelantos),
		t('avance', 'Ingresos por avance', meta.avance, real.avance),
		t('entregados', 'Ingresos por entregados', meta.entregados, real.entregados),
		t('total', 'Total de ingresos', totalIngresos(meta), real.total)
	];
}

// ── % de avance por tramo (C-17) ─────────────────────────────────────────────────────────────────────────────────

export const TRAMOS = [
	{ clave: 't25', nombre: '≤ 25%', hasta: 0.25 },
	{ clave: 't50', nombre: '26 – 50%', hasta: 0.5 },
	{ clave: 't75', nombre: '51 – 75%', hasta: 0.75 },
	{ clave: 't99', nombre: '76 – 99%', hasta: 0.99999 }
] as const;
export type ClaveTramo = (typeof TRAMOS)[number]['clave'];

export interface AvanceProyecto {
	id_proyecto: number;
	nombre: string;
	precio_venta: number;
	cobrado: number;
	pct: number;
	porCobrar: number;
	tramo: ClaveTramo | 'completo';
}

export function tramoDe(pct: number): ClaveTramo | 'completo' {
	for (const t of TRAMOS) if (pct <= t.hasta) return t.clave;
	return 'completo';
}

/**
 * Proyectos en ejecución de la línea (venta cerrada, sin entregar a la fecha de corte, con monto de venta) y cuánto
 * se ha cobrado de cada uno hasta esa fecha (adelantos + avance).
 */
export function avancePorProyecto(ingresos: IngresoMeta[], proyectos: ProyectoMeta[], linea: Linea, corte: string): AvanceProyecto[] {
	const cobrado = new Map<number, number>();
	for (const i of ingresos) {
		if (!i.id_proyecto || i.fecha > corte) continue;
		if (i.categoria !== CATEGORIA_ADELANTO && !CATEGORIAS_AVANCE.includes(i.categoria ?? '')) continue;
		cobrado.set(i.id_proyecto, (cobrado.get(i.id_proyecto) ?? 0) + i.monto);
	}
	return proyectos
		.filter((p) => p.linea === linea && ventaValida(p) && p.precio_venta > 0 && !(p.fecha_entrega && p.fecha_entrega <= corte) && (!p.fecha_venta || p.fecha_venta <= corte))
		.map((p) => {
			const c = r2(cobrado.get(p.id_proyecto) ?? 0);
			const pct = c / p.precio_venta;
			return { id_proyecto: p.id_proyecto, nombre: p.nombre, precio_venta: p.precio_venta, cobrado: c, pct, porCobrar: r2(Math.max(0, p.precio_venta - c)), tramo: tramoDe(pct) };
		})
		.sort((a, b) => a.pct - b.pct);
}

export function resumenTramos(lista: AvanceProyecto[]) {
	return [...TRAMOS.map((t) => ({ clave: t.clave as ClaveTramo | 'completo', nombre: t.nombre })), { clave: 'completo' as const, nombre: '100% cobrado' }].map((t) => {
		const de = lista.filter((p) => p.tramo === t.clave);
		return { ...t, proyectos: de.length, venta: r2(de.reduce((s, p) => s + p.precio_venta, 0)), porCobrar: r2(de.reduce((s, p) => s + p.porCobrar, 0)) };
	});
}

// ── Plan anual, entregados por mes y cobros del mes ──────────────────────────────────────────────────────────────

export type SerieAnual = 'ventas' | 'ingresos' | 'cobros' | 'entregados';

export interface PuntoMes {
	mes: string;
	meta: number;
	real: number;
	pct: number | null;
}

/** Meta y real de cada mes del año. En «cobros» la meta es lo programado en Cuentas por Cobrar y el real lo cobrado. */
export function planAnual(serie: SerieAnual, anio: number, linea: Linea, metas: MetaIngreso[], ingresos: IngresoMeta[], proyectos: ProyectoMeta[], cuotas: CuotaCobro[]): PuntoMes[] {
	return periodosDelAnio(anio, 'mensual').map((inicio) => {
		const mes = inicio.slice(0, 7);
		const fin = finPeriodo(inicio, 'mensual');
		let meta = 0;
		let real = 0;
		if (serie === 'cobros') {
			const del = cuotas.filter((c) => c.linea === linea && enRango(c.fecha, inicio, fin));
			meta = del.reduce((s, c) => s + c.monto, 0);
			real = del.filter((c) => c.cobrado).reduce((s, c) => s + c.monto, 0);
		} else {
			const m = metaDelPeriodo(metas, linea, 'mensual', inicio).meta;
			const r = realPeriodo(ingresos, proyectos, linea, inicio, fin);
			if (serie === 'ventas') [meta, real] = [m.ventas, r.ventas];
			else if (serie === 'entregados') [meta, real] = [m.entregados, r.entregados];
			else [meta, real] = [totalIngresos(m), r.total];
		}
		return { mes, meta: r2(meta), real: r2(real), pct: cumplimiento(real, meta) };
	});
}

export interface PorCobrarProyecto {
	clave: string;
	proyecto: string;
	cliente: string | null;
	cuotas: number;
	monto: number;
	proxima: string;
}

/** Cuotas aún por cobrar del mes, agrupadas por proyecto (las de mayor monto primero). */
export function porCobrarDelMes(cuotas: CuotaCobro[], linea: Linea, mes: string): PorCobrarProyecto[] {
	const g = new Map<string, PorCobrarProyecto>();
	for (const c of cuotas) {
		if (c.cobrado || c.linea !== linea || !c.fecha.startsWith(mes)) continue;
		const clave = c.id_proyecto ? `p${c.id_proyecto}` : `d${c.documento ?? c.id_cobro}`;
		const x = g.get(clave) ?? { clave, proyecto: c.proyecto ?? c.documento ?? 'Sin proyecto', cliente: c.cliente, cuotas: 0, monto: 0, proxima: c.fecha };
		x.cuotas += 1;
		x.monto = r2(x.monto + c.monto);
		if (c.fecha < x.proxima) x.proxima = c.fecha;
		g.set(clave, x);
	}
	return [...g.values()].sort((a, b) => b.monto - a.monto);
}

/** Validación del formulario de metas. */
export function validarMeta(m: Partial<Montos> & { periodicidad?: string; periodo_inicio?: string }): string | null {
	if (!PERIODICIDADES.some((p) => p.clave === m.periodicidad)) return 'Elige la periodicidad.';
	if (!m.periodo_inicio) return 'Elige el periodo.';
	if (inicioPeriodo(m.periodo_inicio, m.periodicidad as Periodicidad) !== m.periodo_inicio) return 'El periodo no empieza donde debe.';
	for (const k of ['ventas', 'adelantos', 'avance', 'entregados'] as const) {
		const v = Number(m[k] ?? 0);
		if (!Number.isFinite(v) || v < 0) return 'Las metas no pueden ser negativas.';
	}
	if (!['ventas', 'adelantos', 'avance', 'entregados'].some((k) => Number(m[k as keyof Montos] ?? 0) > 0)) return 'Pon al menos una meta mayor que cero.';
	return null;
}
