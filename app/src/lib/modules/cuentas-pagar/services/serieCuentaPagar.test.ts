import { describe, it, expect, vi } from 'vitest';
vi.mock('$lib/supabaseClient', () => ({ supabase: {}, ENTORNO: 'test', SUPABASE_URL: '', SUPABASE_ANON_KEY: '' }));
import { serieConectada, tramosSerie, planCambioSerie, validarCambioSerie, type CuentaSerie } from './cuentasPagar.service';

/** Serie semanal de prueba: 6 cuentas desde el 01/12/2026, encadenadas por id_cuenta_pagar_padre. */
function serie(montos: number[], pagados: number[] = []): CuentaSerie[] {
	return montos.map((monto, i) => {
		const d = new Date('2026-12-01T00:00:00');
		d.setDate(d.getDate() + 7 * i);
		const f = d.toISOString().slice(0, 10);
		return {
			id_cuenta_pagar: 100 + i,
			id_cuenta_pagar_padre: i ? 99 + i : null,
			id_proveedor: 1,
			frecuencia_pago: 'semanal',
			fin_periodo_pago: '2027-01-05',
			fecha_emision: f,
			fecha_vencimiento: f,
			fecha_pago_programada: null,
			moneda: 'PEN',
			monto_dolares: null,
			monto_comprometido: monto,
			monto_pagado: pagados[i] ?? 0,
			activo: true
		} as unknown as CuentaSerie;
	});
}

describe('Histórico de cuentas por pagar (ticket #164)', () => {
	it('une la serie por id_cuenta_pagar_padre y deja fuera las demás cuentas del proveedor', () => {
		const s = serie([100, 100, 100]);
		const otra = { ...s[0], id_cuenta_pagar: 500, id_cuenta_pagar_padre: null, fecha_emision: '2026-11-01' };
		expect(serieConectada([otra, ...s].reverse(), 102).map((c) => c.id_cuenta_pagar)).toEqual([100, 101, 102]);
	});

	it('agrupa en tramos con el mismo monto', () => {
		expect(tramosSerie(serie([100, 100, 300, 300, 300]))).toEqual([
			{ monto: 100, desde: '2026-12-01', hasta: '2026-12-08', cantidad: 2 },
			{ monto: 300, desde: '2026-12-15', hasta: '2026-12-29', cantidad: 3 }
		]);
	});

	it('100 semanales y, desde el 15/12, 300 hasta el 19/01: cambia las existentes y agrega las que faltan', () => {
		const s = serie([100, 100, 100, 100, 100, 100]); // 01/12 … 05/01
		const plan = planCambioSerie(s, '2026-12-15', 300, '2027-01-19');
		expect(plan.cambiarMonto.map((c) => c.fecha_emision)).toEqual(['2026-12-15', '2026-12-22', '2026-12-29', '2027-01-05']);
		expect(plan.agregar.map((f) => f.fecha_emision)).toEqual(['2027-01-12', '2027-01-19']);
		expect(plan.montoAgregadas).toBe(300);
		expect(plan.darDeBaja).toEqual([]);
		expect(validarCambioSerie(s, '2026-12-15', 300, '2027-01-19')).toBeNull();
	});

	it('acortar el fin da de baja las posteriores sin pagos; las que tienen pagos no se tocan', () => {
		const s = serie([100, 100, 100, 100, 100, 100], [100, 0, 0, 0, 0, 50]);
		const plan = planCambioSerie(s, '2026-12-01', 100, '2026-12-15');
		expect(plan.darDeBaja.map((c) => c.fecha_emision)).toEqual(['2026-12-22', '2026-12-29']);
		expect(plan.conPagos.map((c) => c.fecha_emision)).toEqual(['2027-01-05']);
		expect(plan.cambiarMonto).toEqual([]);
	});

	it('una cuenta ya pagada no cambia de monto', () => {
		const s = serie([100, 100, 100], [100, 0, 0]);
		const plan = planCambioSerie(s, '2026-12-01', 300, '2026-12-15');
		expect(plan.cambiarMonto.map((c) => c.id_cuenta_pagar)).toEqual([101, 102]);
		expect(plan.conPagos.map((c) => c.id_cuenta_pagar)).toEqual([100]);
	});

	it('extender sin cambiar el monto mantiene el de la última', () => {
		const s = serie([100, 100, 300]);
		const plan = planCambioSerie(s, '2026-12-15', 300, '2026-12-29');
		expect(plan.cambiarMonto).toEqual([]);
		expect(plan.agregar.map((f) => f.fecha_emision)).toEqual(['2026-12-22', '2026-12-29']);
		expect(plan.montoAgregadas).toBe(300);
	});

	it('valida fechas, monto y que haya algo que cambiar', () => {
		const s = serie([100, 100]);
		expect(validarCambioSerie(s, '2026-12-08', 0, '2026-12-08')).toMatch(/mayor a 0/);
		expect(validarCambioSerie(s, '2026-12-08', 100, '2026-12-01')).toMatch(/antes de/);
		expect(validarCambioSerie(s, '2026-12-01', 100, '2026-12-08')).toMatch(/nada que cambiar/);
		expect(validarCambioSerie(s, '2026-12-20', 300, '2027-01-05')).toMatch(/fecha de la serie/);
	});
});
