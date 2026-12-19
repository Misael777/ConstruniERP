/**
 * Ticket #172 — Flujo de caja y financiamiento: cálculos puros (sin Supabase ni Svelte), por semana.
 * Reglas de la clienta: CONSTRUNI_Reglas_Flujo_Semanal.xlsx (obra) y CONSTRUNI_Flujo_Semanal_Consultoria.xlsx.
 *  - Todo con IGV y en soles. Los montos salen solo de las transacciones; nunca se escriben a mano.
 *  - Obra: semanas de lunes a domingo; la 1 es la del inicio de la obra y lo anterior va en semanas 0, −1, −2…
 *  - Consultoría y Corporativo: semanas dentro del mes, cortadas el día 1 y el último día.
 *  - El saldo de caja sigue la regla de fn_saldo_centro_costo, así el cierre coincide con el saldo del ERP.
 */
import { CONCEPTOS, GRUPOS, REGLAS, type Ambito, type Bloque, type Concepto } from './flujoCatalogo';

export interface TransaccionFlujo {
	id_transaccion: number;
	fecha: string;
	tipo: string;
	categoria: string | null;
	descripcion: string | null;
	/** En soles. */
	monto: number;
	origen: number;
	destino: number;
}
export interface Configuracion {
	conceptos: { id_concepto: number; clave: string | null; grupo: string; nombre: string; oculto: boolean }[];
	reglas: { entrada: boolean; categoria: string; concepto: string }[];
	asignaciones: Map<number, string>;
}
export const SIN_CONFIGURACION: Configuracion = { conceptos: [], reglas: [], asignaciones: new Map() };

export type Naturaleza = 'operativo' | 'prestamo' | 'inyeccion' | 'transferencia';
export interface Movimiento {
	tx: TransaccionFlujo;
	entrada: boolean;
	naturaleza: Naturaleza;
	/** Fila de los movimientos operativos. */
	concepto: string;
	contraparte: number;
}
export const INGRESO_SIN_CLASIFICAR = 'ing_pc';
export const EGRESO_SIN_CLASIFICAR = 'egr_pc';

export const normalizar = (t: string | null | undefined) =>
	(t ?? '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.trim();

const centimos = (n: number) => Math.round((n + Number.EPSILON * Math.sign(n)) * 100);
export const r2 = (n: number) => centimos(n) / 100 || 0;
const suma = (ns: number[]) => ns.reduce((t, n) => t + centimos(n), 0) / 100;

/** Catálogo de la app con los cambios guardados (nombres, filas ocultas y filas agregadas). */
export function conceptosDe(ambito: Ambito, cfg: Configuracion): Concepto[] {
	const cambios = new Map(cfg.conceptos.filter((x) => x.clave).map((x) => [x.clave!, x]));
	const base = CONCEPTOS[ambito].map((x) => {
		const cambio = cambios.get(x.clave);
		return cambio ? { ...x, nombre: cambio.nombre, oculto: cambio.oculto } : x;
	});
	const grupos = new Set(GRUPOS[ambito].map((x) => x.clave));
	const propios = cfg.conceptos.filter((x) => !x.clave && grupos.has(x.grupo)).map((x) => ({ clave: `c${x.id_concepto}`, grupo: x.grupo, nombre: x.nombre, oculto: x.oculto, propio: true }));
	return [...base, ...propios];
}

function naturalezaDe(t: TransaccionFlujo, ambito: Ambito, entrada: boolean): Naturaleza {
	const cat = normalizar(t.categoria);
	if (/^inyecci/.test(cat)) return 'inyeccion';
	if (t.tipo === 'transferencia') return /^prestamo/.test(cat) ? 'prestamo' : 'transferencia';
	if (t.tipo === 'financiamiento' || /^prestamos? otorgado/.test(cat)) return 'prestamo';
	// En Corporativo, "Préstamo" y "Reembolso" como egreso son el pago de cuotas y tarjetas: tienen su propia fila.
	if (!entrada && ambito === 'corporativo') return 'operativo';
	return /^(prestamos?|reembolso|otros prestamo)$/.test(cat) ? 'prestamo' : 'operativo';
}

/** Movimientos de uno o varios centros. Lo que se mueve entre centros del mismo grupo no entra ni sale. */
export function clasificar(txs: TransaccionFlujo[], centros: Set<number>, ambito: Ambito, cfg: Configuracion): Movimiento[] {
	const bloques = new Map(GRUPOS[ambito].map((x) => [x.clave, x.bloque]));
	const esIngreso = new Map(conceptosDe(ambito, cfg).map((x) => [x.clave, bloques.get(x.grupo) === 'ingreso']));
	const valido = (clave: string | undefined, entrada: boolean) => (clave !== undefined && esIngreso.get(clave) === entrada ? clave : undefined);
	const reglas = new Map(cfg.reglas.map((x) => [`${x.entrada}|${normalizar(x.categoria)}`, x.concepto]));
	const movs: Movimiento[] = [];
	for (const tx of txs) {
		const entra = centros.has(tx.destino) && ['ingreso', 'financiamiento', 'transferencia'].includes(tx.tipo);
		const sale = centros.has(tx.origen) && ['egreso', 'transferencia'].includes(tx.tipo);
		if (entra === sale) continue;
		const cat = normalizar(tx.categoria);
		const concepto =
			valido(cfg.asignaciones.get(tx.id_transaccion), entra) ??
			valido(reglas.get(`${entra}|${cat}`), entra) ??
			valido(REGLAS[ambito][entra ? 'entrada' : 'salida'].find(([re]) => re.test(cat))?.[1], entra) ??
			(entra ? INGRESO_SIN_CLASIFICAR : EGRESO_SIN_CLASIFICAR);
		movs.push({ tx, entrada: entra, naturaleza: naturalezaDe(tx, ambito, entra), concepto, contraparte: entra ? tx.origen : tx.destino });
	}
	return movs;
}

// ───────────── Periodos ─────────────
const DIA = 86400000;
const aMs = (f: string) => Date.parse(`${f.slice(0, 10)}T00:00:00Z`);
const aIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const sumarDias = (f: string, n: number) => aIso(aMs(f) + n * DIA);
export const lunesDe = (f: string) => sumarDias(f, -((new Date(aMs(f)).getUTCDay() + 6) % 7));
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export function rango(desde: string, hasta: string): string {
	const [, m1, d1] = desde.split('-').map(Number);
	const [, m2, d2] = hasta.split('-').map(Number);
	if (desde === hasta) return `${d1} ${MES[m1 - 1]}`;
	return m1 === m2 ? `${d1}-${d2} ${MES[m1 - 1]}` : `${d1} ${MES[m1 - 1]}-${d2} ${MES[m2 - 1]}`;
}

export interface Semana {
	numero: number;
	desde: string;
	hasta: string;
	titulo: string;
}
export interface BloqueSemanas {
	clave: string;
	titulo: string;
	semanas: Semana[];
	desde: string;
	hasta: string;
}
const SEMANAS_POR_BLOQUE = 6;
const dosDigitos = (n: number) => (n < 0 ? `−${Math.abs(n)}` : String(n).padStart(2, '0'));

/** Bloques de 6 semanas. `inicio`: inicio de la obra; sin él, el primer movimiento. */
export function bloquesObra(inicio: string | null, fechas: string[], hoy: string): BloqueSemanas[] {
	const orden = [...fechas].sort();
	const semana1 = lunesDe(inicio ?? orden[0] ?? hoy);
	const numero = (f: string) => Math.round((aMs(lunesDe(f)) - aMs(semana1)) / (7 * DIA)) + 1;
	const bloque = (n: number) => Math.floor((n - 1) / SEMANAS_POR_BLOQUE);
	const primero = bloque(Math.min(1, numero(orden[0] ?? semana1)));
	const ultimo = bloque(Math.max(1, numero(orden.at(-1) ?? semana1), numero(hoy)));
	const bloques: BloqueSemanas[] = [];
	for (let b = primero; b <= ultimo; b++) {
		const semanas = Array.from({ length: SEMANAS_POR_BLOQUE }, (_, i) => {
			const n = b * SEMANAS_POR_BLOQUE + i + 1;
			const desde = sumarDias(semana1, (n - 1) * 7);
			return { numero: n, desde, hasta: sumarDias(desde, 6), titulo: `Semana ${dosDigitos(n)}` };
		});
		bloques.push({ clave: String(b), titulo: `Semanas ${dosDigitos(semanas[0].numero)} a ${dosDigitos(semanas[5].numero)}`, semanas, desde: semanas[0].desde, hasta: semanas[5].hasta });
	}
	return bloques;
}

/** Un bloque por mes; las semanas cuentan solo los días de ese mes. */
export function bloquesMes(fechas: string[], hoy: string): BloqueSemanas[] {
	const orden = [...fechas, hoy].sort();
	const [y0, m0] = orden[0].split('-').map(Number);
	const [y1, m1] = orden.at(-1)!.split('-').map(Number);
	const bloques: BloqueSemanas[] = [];
	for (let i = y0 * 12 + m0 - 1; i <= y1 * 12 + m1 - 1; i++) {
		const y = Math.floor(i / 12);
		const m = i % 12;
		const desde = aIso(Date.UTC(y, m, 1));
		const hasta = aIso(Date.UTC(y, m + 1, 0));
		const semanas: Semana[] = [];
		for (let d = desde; d <= hasta; ) {
			const domingo = sumarDias(lunesDe(d), 6);
			const h = domingo < hasta ? domingo : hasta;
			semanas.push({ numero: semanas.length + 1, desde: d, hasta: h, titulo: `Semana ${semanas.length + 1}` });
			d = sumarDias(h, 1);
		}
		bloques.push({ clave: desde.slice(0, 7), titulo: `${MESES[m]} ${y}`, semanas, desde, hasta });
	}
	return bloques;
}

// ───────────── Tablas ─────────────
export interface Columna {
	titulo: string;
	detalle: string;
	desde: string;
	hasta: string;
	semana?: Semana;
	/** Semana que todavía no empieza y no tiene movimientos. */
	futura?: boolean;
}
export interface FilaTabla {
	estilo: 'seccion' | 'grupo' | 'fila' | 'subtotal' | 'total' | 'final';
	clave: string;
	nombre: string;
	valores: (number | null)[];
	/** Movimientos que forman la fila (para abrir su detalle). */
	movs?: Movimiento[];
}
const FIN_DE_LOS_TIEMPOS = '9999-12-31';
export const TODO = { desde: '0000-01-01', hasta: FIN_DE_LOS_TIEMPOS };
export const enRango = (movs: Movimiento[], x: { desde: string; hasta: string }) => movs.filter((m) => m.tx.fecha >= x.desde && m.tx.fecha <= x.hasta);
export const totalDe = (movs: Movimiento[]) => suma(movs.map((m) => m.tx.monto));
const entradas = (movs: Movimiento[]) => movs.filter((m) => m.entrada);
const salidas = (movs: Movimiento[]) => movs.filter((m) => !m.entrada);
const neto = (movs: Movimiento[]) => r2(totalDe(entradas(movs)) - totalDe(salidas(movs)));
const restar = (a: (number | null)[], b: (number | null)[]) => a.map((x, i) => (x === null || b[i] === null ? null : r2(x - b[i]!)));

export interface Datos {
	ambito: Ambito;
	movs: Movimiento[];
	conceptos: Concepto[];
	nombreCentro: (id: number) => string;
}
function bloqueDe(d: Datos): (m: Movimiento) => Bloque | undefined {
	const grupos = new Map(GRUPOS[d.ambito].map((x) => [x.clave, x.bloque]));
	const porConcepto = new Map(d.conceptos.map((x) => [x.clave, grupos.get(x.grupo)]));
	return (m) => porConcepto.get(m.concepto);
}

export interface Resumen {
	ingresos: number;
	/** Egresos operativos sin el cobro de utilidad. */
	egresos: number;
	directo: number;
	utilidad: number;
	saldo: number;
	/** Préstamos, inyecciones y transferencias. */
	finEntradas: number;
	finSalidas: number;
	financiamiento: number;
	/** Cantidad de movimientos operativos y de todos. */
	movimientos: number;
	todos: number;
}
export function resumir(d: Datos, x: { desde: string; hasta: string }): Resumen {
	const bloque = bloqueDe(d);
	const movs = enRango(d.movs, x);
	const ops = movs.filter((m) => m.naturaleza === 'operativo');
	const fin = movs.filter((m) => m.naturaleza !== 'operativo');
	const ingresos = totalDe(entradas(ops));
	const utilidad = totalDe(salidas(ops).filter((m) => bloque(m) === 'utilidad'));
	const egresos = r2(totalDe(salidas(ops)) - utilidad);
	return {
		ingresos,
		egresos,
		directo: totalDe(salidas(ops).filter((m) => bloque(m) === 'directo')),
		utilidad,
		saldo: r2(ingresos - egresos - utilidad),
		finEntradas: totalDe(entradas(fin)),
		finSalidas: totalDe(salidas(fin)),
		financiamiento: neto(fin),
		movimientos: ops.length,
		todos: movs.length
	};
}

/** Saldo vigente con la regla de fn_saldo_centro_costo: punto de corte + lo movido después de él. */
export function saldoVigente(movs: Movimiento[], corte: { fecha: string; monto: number } | null): number {
	return r2((corte?.monto ?? 0) + neto(corte ? movs.filter((x) => x.tx.fecha > corte.fecha) : movs));
}
/** Saldo de caja antes de un día: el saldo vigente menos lo que se movió desde ese día. */
export const saldoAntesDe = (movs: Movimiento[], vigente: number, fecha: string) => r2(vigente - neto(movs.filter((m) => m.tx.fecha >= fecha)));
export const diaSiguiente = (f: string) => (f === FIN_DE_LOS_TIEMPOS ? f : sumarDias(f, 1));

function armador(columnas: Columna[]) {
	const filas: FilaTabla[] = [];
	const val = (movs: Movimiento[]) => columnas.map((x) => (x.futura ? null : totalDe(enRango(movs, x))));
	return {
		filas,
		val,
		titulo: (estilo: 'seccion' | 'grupo', clave: string, nombre: string) => filas.push({ estilo, clave, nombre, valores: [] }),
		fila: (estilo: FilaTabla['estilo'], clave: string, nombre: string, movs: Movimiento[]) => filas.push({ estilo, clave, nombre, valores: val(movs), movs }),
		calculada: (estilo: FilaTabla['estilo'], clave: string, nombre: string, valores: (number | null)[]) => filas.push({ estilo, clave, nombre, valores })
	};
}
type Armador = ReturnType<typeof armador>;

function filasConcepto(t: Armador, d: Datos, grupo: string, movs: Movimiento[]) {
	for (const x of d.conceptos.filter((k) => k.grupo === grupo)) {
		const suyos = movs.filter((m) => m.concepto === x.clave);
		// Una fila oculta que tiene pagos se muestra igual: si no, el total no se podría explicar.
		if (!x.oculto || suyos.length) t.fila('fila', x.clave, x.nombre, suyos);
	}
}
function filaSinClasificar(t: Armador, movs: Movimiento[], clave: string) {
	const suyos = movs.filter((m) => m.concepto === clave);
	if (suyos.length) t.fila('fila', clave, 'Por clasificar', suyos);
}
/** Préstamos, inyecciones y transferencias sin tipo, con una fila por cada centro con el que hubo movimiento. */
function filasFinanciamiento(t: Armador, d: Datos, entrada: boolean) {
	const titulos: [Naturaleza, string][] = entrada
		? [['inyeccion', 'Inyecciones recibidas'], ['prestamo', 'Préstamos recibidos'], ['transferencia', 'Transferencias recibidas por clasificar']]
		: [['inyeccion', 'Inyecciones entregadas'], ['prestamo', 'Préstamos entregados y devoluciones'], ['transferencia', 'Transferencias entregadas por clasificar']];
	for (const [naturaleza, titulo] of titulos) {
		const movs = d.movs.filter((m) => m.naturaleza === naturaleza && m.entrada === entrada);
		if (!movs.length && naturaleza === 'transferencia') continue;
		const clave = `${naturaleza}_${entrada ? 'e' : 's'}`;
		t.fila('subtotal', clave, titulo, movs);
		const porCentro = new Map<number, Movimiento[]>();
		for (const m of movs) porCentro.set(m.contraparte, [...(porCentro.get(m.contraparte) ?? []), m]);
		for (const [id, lista] of [...porCentro].sort((a, b) => d.nombreCentro(a[0]).localeCompare(d.nombreCentro(b[0]), 'es'))) t.fila('fila', `${clave}_${id}`, d.nombreCentro(id), lista);
	}
}

export function tablaFlujo(d: Datos, columnas: Columna[]): FilaTabla[] {
	const t = armador(columnas);
	const bloque = bloqueDe(d);
	const grupoDe = new Map(d.conceptos.map((x) => [x.clave, x.grupo]));
	// En Corporativo el flujo incluye lo recibido y entregado por financiamiento.
	const contados = d.ambito === 'corporativo' ? d.movs : d.movs.filter((m) => m.naturaleza === 'operativo');
	const ing = entradas(contados).filter((m) => m.naturaleza === 'operativo');
	const egr = salidas(contados).filter((m) => m.naturaleza === 'operativo');
	const de = (b: Bloque) => egr.filter((m) => bloque(m) === b);
	const grupos = (b: Bloque, conTotal: boolean) => {
		for (const x of GRUPOS[d.ambito].filter((k) => k.bloque === b)) {
			if (conTotal) t.fila('subtotal', `g_${x.clave}`, x.titulo, egr.filter((m) => grupoDe.get(m.concepto) === x.clave));
			else t.titulo('grupo', `g_${x.clave}`, x.titulo);
			filasConcepto(t, d, x.clave, egr);
		}
	};

	t.titulo('seccion', 's_ing', 'Ingresos');
	filasConcepto(t, d, 'ing', ing);
	if (d.ambito === 'corporativo') filasFinanciamiento(t, d, true);
	filaSinClasificar(t, ing, INGRESO_SIN_CLASIFICAR);
	t.fila('subtotal', 't_ing', 'Total de ingresos', entradas(contados));

	if (d.ambito === 'obra') {
		t.titulo('seccion', 's_egr', 'Egresos de obra');
		grupos('directo', false);
		t.fila('subtotal', 't_directo', 'Total costo directo', de('directo'));
		grupos('indirecto', false);
		t.fila('subtotal', 't_indirecto', 'Total costo indirecto', de('indirecto'));
		filaSinClasificar(t, egr, EGRESO_SIN_CLASIFICAR);
		t.fila('total', 't_egr', 'Total de egresos', egr.filter((m) => bloque(m) !== 'utilidad'));
		t.titulo('seccion', 's_uti', 'Utilidad');
		filasConcepto(t, d, 'uti', egr);
		t.fila('subtotal', 't_uti', 'Cobro de utilidad', de('utilidad'));
	} else if (d.ambito === 'consultoria') {
		t.titulo('seccion', 's_egr', 'Egresos de consultoría');
		t.titulo('grupo', 'b_directo', 'Costo directo');
		grupos('directo', true);
		t.fila('subtotal', 't_directo', 'Total costo directo', de('directo'));
		t.calculada('subtotal', 't_bruta', 'Utilidad bruta', restar(t.val(ing), t.val(de('directo'))));
		t.titulo('grupo', 'b_operativo', 'Gastos operativos');
		grupos('operativo', true);
		t.fila('subtotal', 't_operativo', 'Total gastos operativos', de('operativo'));
		filaSinClasificar(t, egr, EGRESO_SIN_CLASIFICAR);
		t.fila('total', 't_egr', 'Total de egresos', egr);
	} else {
		t.titulo('seccion', 's_egr', 'Egresos operativos');
		grupos('operativo', true);
		filaSinClasificar(t, egr, EGRESO_SIN_CLASIFICAR);
		t.titulo('seccion', 's_fin', 'Egresos por financiamiento');
		filasFinanciamiento(t, d, false);
		t.fila('total', 't_egr', 'Total de egresos', salidas(contados));
	}
	const nombre = { obra: 'Saldo operativo', consultoria: 'Utilidad neta', corporativo: 'Resultado del flujo' }[d.ambito];
	t.calculada('final', 'final', nombre, restar(t.val(entradas(contados)), t.val(salidas(contados))));
	return t.filas;
}

export function tablaFinanciamiento(d: Datos, columnas: Columna[], vigente: number): FilaTabla[] {
	const t = armador(columnas);
	const bloque = bloqueDe(d);
	const grupoDe = new Map(d.conceptos.map((x) => [x.clave, x.grupo]));
	const ops = d.movs.filter((m) => m.naturaleza === 'operativo');
	const ing = entradas(ops);
	const egr = salidas(ops);
	const saldo = (dia: (x: Columna) => string) => columnas.map((x) => (x.futura ? null : saldoAntesDe(d.movs, vigente, dia(x))));

	t.calculada('subtotal', 'inicial', 'Saldo inicial', saldo((x) => x.desde));
	t.titulo('seccion', 's_ing', 'Ingresos');
	if (d.ambito !== 'corporativo' || ing.length) {
		t.fila('subtotal', 'op_ing', 'Ingresos con IGV', ing);
		filasConcepto(t, d, 'ing', ing);
		filaSinClasificar(t, ing, INGRESO_SIN_CLASIFICAR);
	}
	filasFinanciamiento(t, d, true);
	t.fila('total', 't_ing', 'Total de ingresos', entradas(d.movs));

	t.titulo('seccion', 's_egr', 'Egresos');
	t.fila('subtotal', 'op_egr', 'Egresos con IGV', egr);
	if (d.ambito === 'corporativo') {
		for (const x of GRUPOS.corporativo) t.fila('fila', `g_${x.clave}`, x.titulo, egr.filter((m) => grupoDe.get(m.concepto) === x.clave));
	} else {
		const partes: [Bloque, string][] =
			d.ambito === 'obra' ? [['directo', 'Costo directo'], ['indirecto', 'Costo indirecto'], ['utilidad', 'Cobro de utilidad']] : [['directo', 'Costo directo'], ['operativo', 'Gastos operativos']];
		for (const [b, nombre] of partes) t.fila('fila', `b_${b}`, nombre, egr.filter((m) => bloque(m) === b));
	}
	filaSinClasificar(t, egr, EGRESO_SIN_CLASIFICAR);
	filasFinanciamiento(t, d, false);
	t.fila('total', 't_egr', 'Total de egresos', salidas(d.movs));
	t.calculada('final', 'final', 'Saldo de caja al cierre', saldo((x) => diaSiguiente(x.hasta)));
	return t.filas;
}

// ───────────── Interpretación semanal (textos de los Excel de la clienta) ─────────────
export interface Lectura {
	etiqueta: 'Sin movimiento' | 'Equilibrio' | 'Excedente' | 'Déficit';
	mensaje: string;
	nota?: string;
}
export const soles = (n: number) => `${n < 0 ? '−' : ''}S/ ${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function interpretarObra(x: { ingresos: number; egresos: number; utilidad: number; movimientos: number }): Lectura {
	const antes = r2(x.ingresos - x.egresos);
	const saldo = r2(antes - x.utilidad);
	const total = soles(r2(x.egresos + x.utilidad));
	const deficit = soles(Math.abs(saldo));
	if (!x.movimientos) return { etiqueta: 'Sin movimiento', mensaje: 'Esta semana no se registraron cobros ni salidas de caja.' };
	if (saldo === 0) return { etiqueta: 'Equilibrio', mensaje: `Los cobros de ${soles(x.ingresos)} cubrieron exactamente las salidas de ${total}. La semana cerró con saldo de S/ 0.00.` };
	if (saldo > 0) return { etiqueta: 'Excedente', mensaje: `Los cobros cubrieron las salidas y quedaron ${soles(saldo)} en la semana.` };
	if (x.ingresos === 0) return { etiqueta: 'Déficit', mensaje: `Esta semana no se registraron cobros. Las salidas sumaron ${total} y ese fue el faltante de caja.` };
	if (antes >= 0) return { etiqueta: 'Déficit', mensaje: `Los cobros cubrieron los pagos de obra. Después de la salida de ${soles(x.utilidad)} por cobro de utilidad, faltaron ${deficit} en la semana.` };
	if (x.utilidad > 0) return { etiqueta: 'Déficit', mensaje: `Los cobros quedaron ${soles(-antes)} por debajo de los pagos de obra. Con la salida de ${soles(x.utilidad)} por cobro de utilidad, el faltante subió a ${deficit}.` };
	return { etiqueta: 'Déficit', mensaje: `Los cobros quedaron ${deficit} por debajo de los pagos de obra.` };
}

export function interpretarConsultoria(x: { cobros: number; pagos: number; financiamiento: number; movimientos: number }): Lectura {
	const flujo = r2(x.cobros - x.pagos);
	const nota = x.financiamiento > 0 ? `El financiamiento aportó ${soles(x.financiamiento)} netos a la caja.` : x.financiamiento < 0 ? `Salieron ${soles(-x.financiamiento)} netos por financiamiento.` : undefined;
	const con = (etiqueta: Lectura['etiqueta'], mensaje: string): Lectura => (nota ? { etiqueta, mensaje, nota } : { etiqueta, mensaje });
	if (!x.movimientos) return con('Sin movimiento', 'Esta semana no hubo cobros ni pagos de consultoría.');
	if (flujo === 0) return con('Equilibrio', `Se cobraron ${soles(x.cobros)} y se pagó el mismo importe.`);
	if (flujo > 0) return con('Excedente', `Los cobros cubrieron los pagos de consultoría y quedaron ${soles(flujo)}.`);
	if (x.cobros === 0) return con('Déficit', `Esta semana no se cobró a clientes y se pagaron ${soles(x.pagos)}.`);
	return con('Déficit', `Los cobros no alcanzaron para cubrir los pagos. Faltaron ${soles(-flujo)}.`);
}

/** Corporativo no tiene Excel propio: cuenta todo lo que entra y sale, incluido el financiamiento. */
export function interpretarCorporativo(x: { entradas: number; salidas: number; movimientos: number }): Lectura {
	const r = r2(x.entradas - x.salidas);
	if (!x.movimientos) return { etiqueta: 'Sin movimiento', mensaje: 'Esta semana no hubo ingresos ni egresos.' };
	if (r === 0) return { etiqueta: 'Equilibrio', mensaje: `Ingresaron ${soles(x.entradas)} y salió el mismo importe.` };
	if (r > 0) return { etiqueta: 'Excedente', mensaje: `Los ingresos superaron los egresos en ${soles(r)}.` };
	return { etiqueta: 'Déficit', mensaje: `Los egresos superaron los ingresos en ${soles(-r)}.` };
}

/** Vista Financiamiento: cómo cerró la caja. */
export function interpretarCaja(x: { inicial: number; entradas: number; salidas: number; cierre: number }): Lectura {
	return {
		etiqueta: x.cierre > 0 ? 'Excedente' : x.cierre < 0 ? 'Déficit' : 'Equilibrio',
		mensaje: `Inició con ${soles(x.inicial)}, recibió ${soles(x.entradas)} y salieron ${soles(x.salidas)}. La caja cerró con ${soles(x.cierre)}.`
	};
}
