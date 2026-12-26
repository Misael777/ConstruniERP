/**
 * Servicio de agregación para "Movimientos de Caja y Financiamiento" — reporte de solo lectura
 * sobre la tabla `transaccion` (no crea/edita nada). Client-side puro (Supabase anon key), igual
 * que el resto del módulo, para funcionar igual en Web/Windows/Android.
 *
 * Solo cuenta las transacciones con estado='activo' (las 'anulado' se excluyen de saldos y KPIs,
 * igual que en el resto del ERP donde 'anulado' significa que el movimiento no ocurrió realmente).
 *
 * AJUSTAR: calcula el saldo acumulado trayendo TODAS las filas del período a memoria y sumando ahí
 * (no hay función SQL en el servidor). Con el volumen actual del ERP esto es instantáneo; si el
 * histórico de transacciones crece mucho, esto debería moverse a una vista o función SQL con
 * SUM() OVER (ORDER BY fecha) en vez de traer todo el período al cliente.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { getCentroCostoOptions } from './transacciones.service';
import type { Transaccion } from './transacciones.service';

export type TipoMovimiento = 'ingreso' | 'egreso' | 'financiamiento' | 'transferencia';

export interface FilaMovimiento {
	esSaldoInicial: boolean;
	id_transaccion: number | null;
	codigo: string;
	fecha: string;
	tipo: TipoMovimiento | 'saldo_inicial';
	concepto: string;
	centroCostoOrigenLabel: string;
	centroCostoDestinoLabel: string;
	categoria: string | null;
	ingreso: number | null;
	egreso: number | null;
	financiamiento: number | null;
	saldoAcumulado: number;
	/** Cuánto movió esta fila el saldo de lo filtrado (+ entra, − sale, 0 no lo toca) — ver efectoMonto.
	 * Los paneles de la pantalla suman esto, así siempre cuadran con la columna Saldo Acumulado. */
	efecto: number;
	/** Lo que entra y lo que sale de lo filtrado (efecto = entrada − salida). Una transferencia interna sin
	 * filtro entra y sale a la vez (entre centros propios); los paneles Recibido/Entregado la cuentan en los dos. */
	entrada: number;
	salida: number;
	/** Monto de la transacción (positivo), en su moneda. */
	monto: number;
	/** 'soles' (default) o 'dolares' — ver transaccion.tipo_moneda. `ingreso`/`egreso`/`financiamiento`
	 * y `saldoAcumulado` de esta fila están en ESTA moneda (el saldo acumulado corre por separado para
	 * cada moneda, nunca se suman entre sí — ver getMovimientosCaja). */
	moneda: 'soles' | 'dolares';
	aprobado: boolean;
	/** Fila completa de `transaccion` (null para la fila sintética de Saldo Inicial) — se usa para
	 * abrir TransaccionModal en modo edición directo desde la tabla (botón "Ver"), sin refetch. */
	raw: Transaccion | null;
}

export interface MovimientosCajaParams {
	/** Primer día del período, 'YYYY-MM-DD' */
	desde: string;
	/** Último día del período, 'YYYY-MM-DD' */
	hasta: string;
	idCentroCosto?: number | null;
	/** Lista de ids de centro de costo (ej. todos los de tipo 'obra') — a diferencia de idCentroCosto
	 * (un centro puntual, elegido a mano en el filtro "Proyecto/Servicio"), esto es para los botones
	 * "Consultoría"/"Obra"/"Corporativo"/"Otros" (mismo patrón que idsCentroCosto en
	 * cuentasPagar.service.ts/cuentasCobrar.service.ts) — filtra por el TIPO real del centro de costo,
	 * en cualquiera de los dos lados (origen o destino). Ambos filtros (idCentroCosto/idsCentroCosto)
	 * se pueden combinar; si ambos vienen, se combinan con AND (mismo criterio que el resto de filtros).
	 */
	idsCentroCosto?: number[] | null;
	/** N° de cuenta bancaria (cuenta_banco.numero_cuenta) — filtra movimientos donde esa cuenta sea
	 * origen O destino (misma idea que idCentroCosto: acota "de qué cuenta real es este dinero", así
	 * que también se aplica al saldo inicial, no solo al listado del período, ver getMovimientosCaja). */
	numeroCuentaBanco?: string | null;
	tipo?: TipoMovimiento | null;
	categoria?: string | null;
	/** Filtra por `transaccion.aprobado` — a diferencia de idCentroCosto/numeroCuentaBanco, es un
	 * filtro de presentación (el estado de aprobación no cambia si el dinero es "de" esta cuenta/centro),
	 * así que NO se aplica al saldo inicial, igual que tipo/categoria/search. */
	soloAprobado?: boolean | null;
	/** Filtra por `transaccion.documento_pendiente` — mismo criterio de "presentación" que soloAprobado
	 * de arriba (no se aplica al saldo inicial). */
	documentoPendiente?: 'si' | 'no' | null;
	search?: string;
}

export interface MovimientosCajaResult {
	saldoInicial: number;
	saldoActual: number;
	/** Mismo saldo, pero solo de transacciones en Dólares — corre por separado del saldo en Soles, nunca
	 * mezclados. */
	saldoActualDolares: number;
	/** Cómo se llega al Saldo Actual en Soles (período completo, sin los filtros de presentación):
	 * saldoActual = saldoInicial + ingresos − egresos + recibido − entregado. "recibido"/"entregado" son las
	 * transferencias internas y préstamos que entran o salen del centro/cuenta filtrado. */
	desglose: { ingresos: number; egresos: number; recibido: number; entregado: number };
	filas: FilaMovimiento[]; // incluye la fila sintética de Saldo Inicial como primera fila
}

/** Qué se considera "dentro" del filtro, para saber si una transferencia interna entra o sale. */
interface ContextoFiltro {
	centros: Set<number> | null;
	cuenta: string | null;
}

/** Efecto de una transacción sobre el saldo de lo filtrado — misma regla que el saldo oficial de cada
 * centro de costo (fn_saldos_centros_costo): ingreso, financiamiento y transferencia SUMAN a su destino;
 * egreso y transferencia RESTAN de su origen. Con filtro de centro(s) solo cuenta el lado que cae dentro
 * del filtro; con filtro de cuenta bancaria, igual con cuente_destino/cuente_origen (ambos filtros a la
 * vez se combinan). Sin filtro una transferencia interna es 0: solo mueve dinero entre centros propios.
 * Antes toda transferencia sumaba siempre, y un ingreso/egreso contaba aunque el centro filtrado fuera el
 * otro lado (reporte de la clienta, 23/12/2026). */
export function efectoMonto(
	t: { tipo: string | null; id_centro_costo_origen?: number | null; id_centro_costo_destino?: number | null; cuente_origen?: string | null; cuente_destino?: string | null },
	monto: number,
	ctx: ContextoFiltro
): number {
	const { entrada, salida } = entradaSalida(t, monto, ctx);
	return entrada - salida;
}

/** Las dos partes de efectoMonto por separado: cuánto entra a lo filtrado y cuánto sale. */
export function entradaSalida(
	t: { tipo: string | null; id_centro_costo_origen?: number | null; id_centro_costo_destino?: number | null; cuente_origen?: string | null; cuente_destino?: string | null },
	monto: number,
	ctx: ContextoFiltro
): { entrada: number; salida: number } {
	const suma = t.tipo === 'ingreso' || t.tipo === 'financiamiento' || t.tipo === 'transferencia';
	const resta = t.tipo === 'egreso' || t.tipo === 'transferencia';
	let entra = true;
	let sale = true;
	if (ctx.centros) {
		entra = ctx.centros.has(Number(t.id_centro_costo_destino));
		sale = ctx.centros.has(Number(t.id_centro_costo_origen));
	}
	if (ctx.cuenta) {
		entra = entra && t.cuente_destino === ctx.cuenta;
		sale = sale && t.cuente_origen === ctx.cuenta;
	}
	return { entrada: suma && entra ? monto : 0, salida: resta && sale ? monto : 0 };
}

/** Filtros de "presentación" (tipo, categoría, aprobación, documento pendiente, búsqueda): solo ocultan
 * filas de la tabla, nunca cambian el saldo — se aplican en memoria DESPUÉS de calcular el saldo
 * acumulado sobre todo lo que pertenece al centro/cuenta filtrado. */
export function cumpleFiltrosPresentacion(
	t: { tipo?: string | null; categoria?: string | null; aprobado?: boolean | null; documento_pendiente?: string | null; descripcion?: string | null; num_documento?: string | null },
	params: Pick<MovimientosCajaParams, 'tipo' | 'categoria' | 'soloAprobado' | 'documentoPendiente' | 'search'>
): boolean {
	if (params.tipo && t.tipo !== params.tipo) return false;
	if (params.categoria && t.categoria !== params.categoria) return false;
	if (params.soloAprobado === true && !t.aprobado) return false;
	if (params.soloAprobado === false && t.aprobado) return false;
	if (params.documentoPendiente && (t.documento_pendiente ?? 'no') !== params.documentoPendiente) return false;
	const search = params.search?.trim().toLowerCase();
	if (search && !String(t.descripcion ?? '').toLowerCase().includes(search) && !String(t.num_documento ?? '').toLowerCase().includes(search)) return false;
	return true;
}

/** Código legible por tipo, ej. "ING-0125", "EG-0098", "FIN-0012" — no existe como columna real,
 * se genera al vuelo a partir de tipo + id_transaccion (ver transaccion.config.ts, no hay campo `codigo`). */
export function codigoMovimiento(tipo: string | null, id: number): string {
	const prefijo = tipo === 'ingreso' ? 'ING' : tipo === 'egreso' ? 'EG' : tipo === 'financiamiento' ? 'FIN' : tipo === 'transferencia' ? 'TRF' : 'MOV';
	return `${prefijo}-${String(id).padStart(4, '0')}`;
}

/** Filtro OR "esta lista de ids como origen O como destino" — extraído porque se repite para
 * idCentroCosto (una lista de 1) e idsCentroCosto (una lista de N, ver Consultoría/Obra/Corporativo/
 * Otros en +page.svelte). PostgREST necesita el .in.(...) con paréntesis dentro del propio .or(). */
function filtroOrigenODestino(ids: number[]): string {
	const lista = ids.join(',');
	return `id_centro_costo_origen.in.(${lista}),id_centro_costo_destino.in.(${lista})`;
}

export async function getMovimientosCaja(client: SupabaseClient, params: MovimientosCajaParams): Promise<MovimientosCajaResult> {
	const centroCostoOptions = await getCentroCostoOptions(client);
	const centroCostoMap = new Map(centroCostoOptions.map((o) => [o.value, o.label]));
	// Con los dos filtros de centro de costo a la vez (se combinan con AND), manda el centro puntual.
	const ctx: ContextoFiltro = {
		centros: params.idCentroCosto ? new Set([Number(params.idCentroCosto)]) : params.idsCentroCosto ? new Set(params.idsCentroCosto.map(Number)) : null,
		cuenta: params.numeroCuentaBanco || null
	};

	// 1. Saldo inicial: neto de todo lo anterior a `desde` (mismos filtros de centro de costo/cuenta,
	// para que el saldo tenga sentido cuando se filtra por uno específico) — separado por moneda (ver
	// FilaMovimiento.moneda): Soles y Dólares nunca se suman entre sí.
	let queryAntes = client.from('transaccion').select('tipo, monto_total, tipo_moneda, id_centro_costo_origen, id_centro_costo_destino, cuente_origen, cuente_destino').eq('estado', 'activo').lt('fecha', params.desde);
	if (params.idCentroCosto) {
		queryAntes = queryAntes.or(`id_centro_costo_origen.eq.${params.idCentroCosto},id_centro_costo_destino.eq.${params.idCentroCosto}`);
	}
	if (params.idsCentroCosto) {
		// Bug real reportado por el usuario (con captura): un tipo de Centro de Costo elegido (ej.
		// "Consultoría") que hoy no tiene NINGÚN centro real de ese tipo (idsCentroCosto llega como []
		// — no es que el filtro no esté activo) hacía que el `if` de abajo (`.length > 0`) se salteara
		// por completo el filtro, mostrando TODOS los movimientos sin filtrar en vez de ninguno. Con
		// lista vacía, se fuerza una condición imposible (id_centro_costo_origen = -1, un id que nunca
		// existe) para que la consulta devuelva CERO filas, que es la respuesta correcta.
		queryAntes = params.idsCentroCosto.length > 0 ? queryAntes.or(filtroOrigenODestino(params.idsCentroCosto)) : queryAntes.eq('id_centro_costo_origen', -1);
	}
	if (params.numeroCuentaBanco) {
		queryAntes = queryAntes.or(`cuente_origen.eq.${params.numeroCuentaBanco},cuente_destino.eq.${params.numeroCuentaBanco}`);
	}
	const { data: previos, error: errorPrevios } = await queryAntes;
	if (errorPrevios) throw errorPrevios;
	let saldoInicial = 0;
	let saldoInicialDolares = 0;
	for (const t of (previos ?? []) as any[]) {
		if (t.tipo_moneda === 'dolares') saldoInicialDolares += efectoMonto(t, Number(t.monto_total), ctx);
		else saldoInicial += efectoMonto(t, Number(t.monto_total), ctx);
	}

	// 2. Movimientos del período del centro/cuenta filtrado. Los filtros de presentación se aplican después
	// (ver cumpleFiltrosPresentacion), para que el saldo acumulado no dependa de ellos.
	let query = client
		.from('transaccion')
		.select('*')
		.eq('estado', 'activo')
		.gte('fecha', params.desde)
		.lte('fecha', params.hasta)
		.order('fecha', { ascending: true })
		.order('id_transaccion', { ascending: true });
	if (params.idCentroCosto) {
		query = query.or(`id_centro_costo_origen.eq.${params.idCentroCosto},id_centro_costo_destino.eq.${params.idCentroCosto}`);
	}
	if (params.idsCentroCosto) {
		// Mismo fix que queryAntes de arriba — ver ese comentario para el bug real que corrige.
		query = params.idsCentroCosto.length > 0 ? query.or(filtroOrigenODestino(params.idsCentroCosto)) : query.eq('id_centro_costo_origen', -1);
	}
	if (params.numeroCuentaBanco) {
		query = query.or(`cuente_origen.eq.${params.numeroCuentaBanco},cuente_destino.eq.${params.numeroCuentaBanco}`);
	}
	const { data: rows, error } = await query;
	if (error) throw error;

	// Saldo acumulado corre por separado en cada moneda — una transacción en Dólares nunca mueve el
	// acumulado en Soles, y viceversa (ver FilaMovimiento.moneda/saldoActualDolares).
	let acumulado = saldoInicial;
	let acumuladoDolares = saldoInicialDolares;

	const filas: FilaMovimiento[] = [
		{
			esSaldoInicial: true,
			id_transaccion: null,
			codigo: 'SCI-0001',
			fecha: params.desde,
			tipo: 'saldo_inicial',
			concepto: 'Saldo inicial del período',
			centroCostoOrigenLabel: '—',
			centroCostoDestinoLabel: '—',
			categoria: null,
			ingreso: null,
			egreso: null,
			financiamiento: null,
			saldoAcumulado: saldoInicial,
			efecto: 0,
			entrada: 0,
			salida: 0,
			monto: 0,
			moneda: 'soles',
			aprobado: true,
			raw: null
		}
	];

	const desglose = { ingresos: 0, egresos: 0, recibido: 0, entregado: 0 };
	for (const t of (rows ?? []) as any[]) {
		const monto = Number(t.monto_total);
		const esDolares = t.tipo_moneda === 'dolares';
		const { entrada, salida } = entradaSalida(t, monto, ctx);
		const efecto = entrada - salida;
		if (esDolares) acumuladoDolares += efecto;
		else {
			acumulado += efecto;
			if (t.tipo === 'ingreso') desglose.ingresos += entrada;
			else if (t.tipo === 'egreso') desglose.egresos += salida;
			else {
				desglose.recibido += entrada;
				desglose.entregado += salida;
			}
		}

		if (!cumpleFiltrosPresentacion(t, params)) continue;

		filas.push({
			esSaldoInicial: false,
			id_transaccion: t.id_transaccion,
			codigo: codigoMovimiento(t.tipo, t.id_transaccion),
			fecha: t.fecha,
			tipo: t.tipo,
			concepto: t.descripcion || t.num_documento || `Transacción #${t.id_transaccion}`,
			centroCostoOrigenLabel: centroCostoMap.get(String(t.id_centro_costo_origen)) ?? `#${t.id_centro_costo_origen}`,
			centroCostoDestinoLabel: centroCostoMap.get(String(t.id_centro_costo_destino)) ?? `#${t.id_centro_costo_destino}`,
			categoria: t.categoria,
			ingreso: t.tipo === 'ingreso' ? monto : null,
			egreso: t.tipo === 'egreso' ? monto : null,
			financiamiento: t.tipo === 'financiamiento' ? monto : null,
			saldoAcumulado: esDolares ? acumuladoDolares : acumulado,
			efecto,
			entrada,
			salida,
			monto,
			moneda: esDolares ? 'dolares' : 'soles',
			aprobado: !!t.aprobado,
			raw: t as Transaccion
		});
	}

	return {
		saldoInicial,
		saldoActual: acumulado,
		saldoActualDolares: acumuladoDolares,
		desglose,
		filas
	};
}
