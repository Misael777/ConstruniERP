import { describe, expect, it } from 'vitest';
import { cumpleFiltrosPresentacion, efectoMonto, entradaSalida } from './movimientosCaja.service';

const interna = { tipo: 'transferencia', id_centro_costo_origen: 1, id_centro_costo_destino: 2, cuente_origen: 'A', cuente_destino: 'B' };
// Cliente (centro 10) paga al proyecto 2 en la cuenta B; el proyecto 2 paga al proveedor (centro 20) desde la cuenta B.
const ingreso = { tipo: 'ingreso', id_centro_costo_origen: 10, id_centro_costo_destino: 2, cuente_origen: null, cuente_destino: 'B' };
const egreso = { tipo: 'egreso', id_centro_costo_origen: 2, id_centro_costo_destino: 20, cuente_origen: 'B', cuente_destino: null };
const sinFiltro = { centros: null, cuenta: null };

describe('efectoMonto', () => {
	it('sin filtro: ingreso suma, egreso resta, interna no cambia el total', () => {
		expect(efectoMonto(ingreso, 100, sinFiltro)).toBe(100);
		expect(efectoMonto(egreso, 100, sinFiltro)).toBe(-100);
		expect(efectoMonto(interna, 500, sinFiltro)).toBe(0);
	});

	it('filtrando un proyecto: ingreso suma si es su destino, egreso resta si es su origen', () => {
		const proyecto = { centros: new Set([2]), cuenta: null };
		expect(efectoMonto(ingreso, 100, proyecto)).toBe(100);
		expect(efectoMonto(egreso, 100, proyecto)).toBe(-100);
		// El otro lado (cliente o proveedor) no gana ni pierde saldo con ese movimiento.
		expect(efectoMonto(ingreso, 100, { centros: new Set([10]), cuenta: null })).toBe(0);
		expect(efectoMonto(egreso, 100, { centros: new Set([20]), cuenta: null })).toBe(0);
	});

	it('una interna suma al proyecto que la recibe y resta al que la entrega', () => {
		expect(efectoMonto(interna, 500, { centros: new Set([2]), cuenta: null })).toBe(500);
		expect(efectoMonto(interna, 500, { centros: new Set([1]), cuenta: null })).toBe(-500);
		expect(efectoMonto(interna, 500, { centros: new Set([1, 2]), cuenta: null })).toBe(0);
	});

	it('filtrando por cuenta: entra por la cuenta destino, sale por la cuenta origen', () => {
		expect(efectoMonto(interna, 500, { centros: null, cuenta: 'B' })).toBe(500);
		expect(efectoMonto(interna, 500, { centros: null, cuenta: 'A' })).toBe(-500);
		expect(efectoMonto(ingreso, 100, { centros: null, cuenta: 'B' })).toBe(100);
		expect(efectoMonto(egreso, 100, { centros: null, cuenta: 'B' })).toBe(-100);
	});

	it('proyecto y cuenta a la vez se combinan', () => {
		expect(efectoMonto(ingreso, 100, { centros: new Set([2]), cuenta: 'B' })).toBe(100);
		expect(efectoMonto(ingreso, 100, { centros: new Set([2]), cuenta: 'C' })).toBe(0);
	});
});

describe('cumpleFiltrosPresentacion', () => {
	const t = { tipo: 'egreso', categoria: 'Compras', aprobado: false, documento_pendiente: 'si', descripcion: 'Compra de cemento', num_documento: 'F001-25' };
	it('sin filtros pasa todo', () => {
		expect(cumpleFiltrosPresentacion(t, {})).toBe(true);
	});
	it('aplica tipo, aprobación, documento pendiente y búsqueda', () => {
		expect(cumpleFiltrosPresentacion(t, { tipo: 'ingreso' })).toBe(false);
		expect(cumpleFiltrosPresentacion(t, { soloAprobado: true })).toBe(false);
		expect(cumpleFiltrosPresentacion(t, { soloAprobado: false })).toBe(true);
		expect(cumpleFiltrosPresentacion(t, { documentoPendiente: 'no' })).toBe(false);
		expect(cumpleFiltrosPresentacion(t, { search: 'CEMENTO' })).toBe(true);
		expect(cumpleFiltrosPresentacion(t, { search: 'f001' })).toBe(true);
		expect(cumpleFiltrosPresentacion(t, { search: 'arena' })).toBe(false);
	});
});

describe('entradaSalida (paneles Egresos / Recibido / Entregado, 26/12/2026)', () => {
	it('sin filtro: la interna entra y sale a la vez (se cuenta en Recibido y en Entregado)', () => {
		expect(entradaSalida(interna, 500, sinFiltro)).toEqual({ entrada: 500, salida: 500 });
	});
	it('con filtro: la interna solo sale del origen y solo entra al destino', () => {
		expect(entradaSalida(interna, 500, { centros: new Set([1]), cuenta: null })).toEqual({ entrada: 0, salida: 500 });
		expect(entradaSalida(interna, 500, { centros: new Set([2]), cuenta: null })).toEqual({ entrada: 500, salida: 0 });
	});
	it('ingreso solo entra y egreso solo sale', () => {
		expect(entradaSalida(ingreso, 100, sinFiltro)).toEqual({ entrada: 100, salida: 0 });
		expect(entradaSalida(egreso, 100, sinFiltro)).toEqual({ entrada: 0, salida: 100 });
	});
});
