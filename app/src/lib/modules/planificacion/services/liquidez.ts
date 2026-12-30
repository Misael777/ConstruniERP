/**
 * Planificación Financiera → Resumen (Fase 4): Requerimiento Mensual de Liquidez, cálculo puro (regla C-12).
 *  Total requerido = gastos fijos (personal + otros fijos, P-02) + variables estimados + pagos de inversión del mes
 *  (pendientes, como en Inversiones) + cuotas de deudas del mes (como en Deudas).
 *  Disponible = saldo de las cuentas bancarias activas en soles + cobros esperados del mes (Cuentas por Cobrar con
 *  saldo que vencen en el mes) (P-04). Cobertura = disponible / total; brecha = total − disponible si falta.
 *  El personal se cuenta una sola vez: sale de Personal (Gastos), no de las planillas estimadas (R-03).
 */

export interface DetalleLinea {
	texto: string;
	detalle?: string;
	monto: number;
}

export interface EntradaLiquidez {
	personal: number;
	otrosFijos: number;
	variables: number;
	inversiones: DetalleLinea[];
	deudas: DetalleLinea[];
	bancos: DetalleLinea[];
	cobros: DetalleLinea[];
}

export interface Requerimiento {
	fijos: number;
	variables: number;
	inversiones: number;
	deudas: number;
	total: number;
	bancos: number;
	cobros: number;
	disponible: number;
	/** null si no hay nada que cubrir. */
	cobertura: number | null;
	brecha: number;
	excedente: number;
	nivel: 'cubierto' | 'ajustado' | 'deficit' | 'sin_requerimiento';
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
export const sumaLineas = (l: DetalleLinea[]) => r2(l.reduce((t, x) => t + (Number(x.monto) || 0), 0));

/** Cobertura desde la que se considera «ajustado» (cubre, pero con poco margen se pasa a déficit). */
export const UMBRAL_AJUSTADO = 1.1;

export function requerimiento(e: EntradaLiquidez): Requerimiento {
	const fijos = r2(e.personal + e.otrosFijos);
	const variables = r2(e.variables);
	const inversiones = sumaLineas(e.inversiones);
	const deudas = sumaLineas(e.deudas);
	const total = r2(fijos + variables + inversiones + deudas);
	const bancos = sumaLineas(e.bancos);
	const cobros = sumaLineas(e.cobros);
	const disponible = r2(bancos + cobros);
	const cobertura = total > 0 ? disponible / total : null;
	return {
		fijos,
		variables,
		inversiones,
		deudas,
		total,
		bancos,
		cobros,
		disponible,
		cobertura,
		brecha: r2(Math.max(0, total - disponible)),
		excedente: r2(Math.max(0, disponible - total)),
		nivel: cobertura === null ? 'sin_requerimiento' : cobertura < 1 ? 'deficit' : cobertura < UMBRAL_AJUSTADO ? 'ajustado' : 'cubierto'
	};
}
