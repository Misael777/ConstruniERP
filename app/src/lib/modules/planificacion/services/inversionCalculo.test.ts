import { describe, expect, it } from 'vitest';
import {
	avance,
	costoTotal,
	estadoInversion,
	pagosPorGenerar,
	pagosPrevistosMes,
	pendientesPaso,
	planPagos,
	proximoPago,
	type InversionBase,
	type PagoPaso,
	type PasoBase
} from './inversionCalculo';

const paso = (id: number, costo: number, x: Partial<PasoBase> = {}): PasoBase => ({ id_paso: id, orden: id, costo, frecuencia: 'unica', numero_pagos: 1, fecha_pago: '2027-02-15', completado: false, ...x });
const pago = (id: number, idPaso: number, monto: number, pagado: number, fecha: string, activo = true): PagoPaso => ({ id_cuenta_pagar: id, id_inversion_paso: idPaso, monto_comprometido: monto, monto_pagado: pagado, fecha_vencimiento: fecha, activo });
const inv = (pasos: PasoBase[], estado: InversionBase['estado'] = 'pendiente'): InversionBase => ({ estado, pasos });

describe('plan de pagos', () => {
	it('pago único', () => expect(planPagos(paso(1, 5000))).toEqual([{ numero: 1, fecha: '2027-02-15', monto: 5000 }]));
	it('mensual en 3 pagos: el último absorbe los centavos', () => {
		const p = planPagos(paso(1, 1000, { frecuencia: 'mensual', numero_pagos: 3, fecha_pago: '2027-01-31' }));
		expect(p.map((x) => x.monto)).toEqual([333.33, 333.33, 333.34]);
		expect(p.map((x) => x.fecha)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
	});
	it('sin fecha o sin costo no hay plan', () => {
		expect(planPagos(paso(1, 1000, { fecha_pago: null }))).toEqual([]);
		expect(planPagos(paso(1, 0))).toEqual([]);
	});
	it('no vuelve a generar un pago con Cuenta por Pagar activa; sí si está dada de baja', () => {
		const p = paso(1, 900, { frecuencia: 'por_hito', numero_pagos: 3, fecha_pago: '2027-01-10' });
		expect(pagosPorGenerar(p, [pago(1, 1, 300, 0, '2027-01-10')]).map((x) => x.numero)).toEqual([2, 3]);
		expect(pagosPorGenerar(p, [pago(1, 1, 300, 0, '2027-01-10', false)]).length).toBe(3);
	});
});

describe('P3.1 costo, avance y estado', () => {
	const pasos = [paso(1, 2000), paso(2, 3000), paso(3, 4000), paso(4, 1000)];
	it('costo total = suma de pasos', () => expect(costoTotal(inv(pasos))).toBe(10000));
	it('pendiente sin pagos ni pasos completados', () => expect(estadoInversion(inv(pasos), [])).toBe('pendiente'));
	it('P3.2 avance = pagado / costo; en proceso', () => {
		const pagos = [pago(1, 1, 2000, 2000, '2027-02-15'), pago(2, 2, 3000, 500, '2027-02-15')];
		expect(avance(inv(pasos), pagos)).toBeCloseTo(0.25);
		expect(estadoInversion(inv(pasos), pagos)).toBe('en_proceso');
	});
	it('completado cuando todos los pasos están completados; cancelado manda', () => {
		const todos = pasos.map((p) => ({ ...p, completado: true }));
		expect(estadoInversion(inv(todos), [])).toBe('completado');
		expect(estadoInversion(inv(todos, 'cancelado'), [])).toBe('cancelado');
		expect(estadoInversion(inv([]), [])).toBe('pendiente');
	});
	it('avance con costo 0 y tope de 100%', () => {
		expect(avance(inv([paso(1, 0)]), [])).toBe(0);
		expect(avance(inv([paso(1, 100)]), [pago(1, 1, 150, 150, '2027-02-15')])).toBe(1);
	});
});

describe('próximos pagos', () => {
	it('mezcla saldo generado y plan sin generar, en orden de fecha', () => {
		const p = paso(1, 900, { frecuencia: 'mensual', numero_pagos: 3, fecha_pago: '2027-01-10' });
		const pagos = [pago(1, 1, 300, 100, '2027-01-10')];
		expect(pendientesPaso(p, pagos)).toEqual([
			{ fecha: '2027-01-10', monto: 200, id_paso: 1, generado: true },
			{ fecha: '2027-02-10', monto: 300, id_paso: 1, generado: false },
			{ fecha: '2027-03-10', monto: 300, id_paso: 1, generado: false }
		]);
		expect(proximoPago(inv([p, paso(2, 50, { fecha_pago: '2026-12-01' })]), pagos)?.fecha).toBe('2026-12-01');
	});
	it('paso completado o inversión finalizada no tienen próximo pago', () => {
		expect(pendientesPaso(paso(1, 100, { completado: true }), [])).toEqual([]);
		expect(proximoPago(inv([paso(1, 100)], 'cancelado'), [])).toBeNull();
	});
	it('pagos previstos del mes', () => {
		const a = inv([paso(1, 900, { frecuencia: 'mensual', numero_pagos: 3, fecha_pago: '2027-01-10' }), paso(2, 50, { fecha_pago: '2027-02-20' })]);
		expect(pagosPrevistosMes([a, inv([paso(3, 999, { fecha_pago: '2027-02-01' })], 'cancelado')], [], '2027-02')).toBe(350);
	});
});
