/**
 * Área (ámbito) de un centro de costo: Corporativo, Obra o Consultoría. Una sola regla para Flujo y financiamiento
 * (ticket #172) y Planificación Financiera; la misma que la función SQL fin_ambito_centro
 * (migración 20261231100000_fin_planificacion_base.sql). Los centros de empleado, cliente, proveedor o
 * subcontratista no tienen área (null).
 */
import type { Ambito } from '$lib/modules/control-financiero/services/flujoCatalogo';

export type { Ambito };

export const AMBITOS: { clave: Ambito; nombre: string; corto: string }[] = [
	{ clave: 'corporativo', nombre: 'Corporativo', corto: 'CORP' },
	{ clave: 'obra', nombre: 'Obras', corto: 'OBRA' },
	{ clave: 'consultoria', nombre: 'Consultoría', corto: 'CONS' }
];

export function ambitoDeCentro(tipo: string | null | undefined, tipoVenta?: string | null): Ambito | null {
	if (tipo === 'consultoria' || (tipo === 'proyecto' && tipoVenta === 'consultoria')) return 'consultoria';
	if (tipo === 'proyecto' || tipo === 'obra') return 'obra';
	if (tipo === 'bolsa general') return 'corporativo';
	return null;
}

export const nombreAmbito = (a: Ambito | null) => AMBITOS.find((x) => x.clave === a)?.nombre ?? 'Sin área';
export const cortoAmbito = (a: Ambito | null) => AMBITOS.find((x) => x.clave === a)?.corto ?? '—';
