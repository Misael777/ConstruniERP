import { describe, expect, it } from 'vitest';
import {
	cuotaDelMes,
	cuotasPorPagar,
	estadoVisible,
	fechaCuota,
	numeroCuotasPlan,
	planCuotas,
	proximaSinGenerar,
	proximosVencimientos,
	resumenDeudas,
	saldoActual,
	sumarMeses,
	type CuotaGenerada,
	type DeudaBase
} from './deudaCalculo';

const deuda = (x: Partial<DeudaBase> = {}): DeudaBase => ({
	id_deuda: 1,
	moneda: 'PEN',
	tipo_cambio: null,
	monto_original: 20000,
	saldo_inicial: 12000,
	cuota: 1000,
	frecuencia: 'mensual',
	numero_cuotas: 12,
	fecha_primer_vencimiento: '2027-01-15',
	estado: 'activa',
	activo: true,
	ambito: 'corporativo',
	...x
});
const cuota = (x: Partial<CuotaGenerada> = {}): CuotaGenerada => ({
	id_cuenta_pagar: 100,
	id_deuda: 1,
	monto_comprometido: 1000,
	monto_pagado: 0,
	saldo_pendiente: 1000,
	fecha_vencimiento: '2027-01-15',
	activo: true,
	...x
});

describe('fechas', () => {
	it('suma meses sin pasarse del fin de mes', () => {
		expect(sumarMeses('2027-01-31', 1)).toBe('2027-02-28');
		expect(sumarMeses('2028-01-31', 1)).toBe('2028-02-29');
		expect(sumarMeses('2027-11-15', 3)).toBe('2028-02-15');
	});
	it('calcula la fecha de cada cuota según la frecuencia', () => {
		expect(fechaCuota('semanal', '2027-01-01', 2)).toBe('2027-01-15');
		expect(fechaCuota('quincenal', '2027-01-01', 2)).toBe('2027-01-31');
		expect(fechaCuota('mensual', '2027-01-15', 12)).toBe('2028-01-15');
		expect(fechaCuota('trimestral', '2027-01-15', 2)).toBe('2027-07-15');
		expect(fechaCuota('unica', '2027-01-15', 5)).toBe('2027-01-15');
	});
});

describe('plan de cuotas', () => {
	it('usa el número de cuotas indicado', () => {
		const p = planCuotas(deuda(), []);
		expect(p).toHaveLength(12);
		expect(p[11]).toMatchObject({ numero: 12, fecha: '2027-12-15', monto: 1000, generada: false });
	});
	it('sin número de cuotas cubre el saldo y la última es por el resto', () => {
		const d = deuda({ numero_cuotas: null, saldo_inicial: 15500, cuota: 1200 });
		expect(numeroCuotasPlan(d)).toBe(13);
		const p = planCuotas(d, []);
		expect(p[12].monto).toBe(1100);
		expect(p.reduce((t, c) => t + c.monto, 0)).toBe(15500);
	});
	it('saldo exacto no agrega una cuota de 0', () => {
		expect(numeroCuotasPlan(deuda({ numero_cuotas: null, saldo_inicial: 12000, cuota: 1000 }))).toBe(12);
	});
	it('pago único por todo el saldo', () => {
		const p = planCuotas(deuda({ frecuencia: 'unica', numero_cuotas: null, saldo_inicial: 5000 }), []);
		expect(p).toEqual([{ numero: 1, fecha: '2027-01-15', monto: 5000, generada: false }]);
	});
	it('marca como generadas las que ya tienen Cuenta por Pagar activa', () => {
		const p = planCuotas(deuda(), [cuota(), cuota({ id_cuenta_pagar: 101, fecha_vencimiento: '2027-02-15', activo: false })]);
		expect(p[0].generada).toBe(true);
		expect(p[1].generada).toBe(false);
	});
	it('en dólares convierte a soles', () => {
		const p = planCuotas(deuda({ moneda: 'USD', tipo_cambio: 3.75, cuota: 100 }), []);
		expect(p[0].monto).toBe(375);
	});
});

describe('saldo y estado', () => {
	it('saldo = saldo inicial − pagado en cuotas activas', () => {
		const c = [cuota({ monto_pagado: 1000, saldo_pendiente: 0 }), cuota({ id_cuenta_pagar: 101, fecha_vencimiento: '2027-02-15', monto_pagado: 400, saldo_pendiente: 600 }), cuota({ id_cuenta_pagar: 102, monto_pagado: 999, activo: false })];
		expect(saldoActual(deuda(), c)).toBe(10600);
	});
	it('ignora cuotas de otras deudas', () => {
		expect(saldoActual(deuda(), [cuota({ id_deuda: 2, monto_pagado: 500 })])).toBe(12000);
	});
	it('nunca es negativo y queda pagada', () => {
		const c = [cuota({ monto_pagado: 13000, saldo_pendiente: 0 })];
		expect(saldoActual(deuda(), c)).toBe(0);
		expect(estadoVisible(deuda(), c, '2027-01-01')).toBe('pagada');
	});
	it('vencida si una cuota pasó su fecha sin pagarse (generada o no)', () => {
		expect(estadoVisible(deuda(), [], '2027-01-14')).toBe('activa');
		expect(estadoVisible(deuda(), [], '2027-01-16')).toBe('vencida');
		expect(estadoVisible(deuda(), [cuota({ monto_pagado: 1000, saldo_pendiente: 0 })], '2027-01-16')).toBe('activa');
	});
	it('dada de baja o cancelada manda sobre lo calculado', () => {
		expect(estadoVisible(deuda({ activo: false }), [], '2027-06-01')).toBe('baja');
		expect(estadoVisible(deuda({ estado: 'cancelada' }), [], '2027-06-01')).toBe('cancelada');
	});
});

describe('cuotas por pagar', () => {
	it('junta generadas con saldo y las del plan sin generar, sin pasar del saldo', () => {
		const c = [cuota({ monto_pagado: 400, saldo_pendiente: 600 })];
		const pp = cuotasPorPagar(deuda(), c);
		expect(pp[0]).toMatchObject({ fecha: '2027-01-15', monto: 600, generada: true, id_cuenta_pagar: 100 });
		expect(pp).toHaveLength(12);
		expect(pp.reduce((t, x) => t + x.monto, 0)).toBe(11600);
	});
	it('con pagos fuera del plan recorta desde el final', () => {
		const pp = cuotasPorPagar(deuda({ saldo_inicial: 2500 }), []);
		expect(pp.map((x) => x.monto)).toEqual([1000, 1000, 500]);
	});
	it('la bandeja genera la próxima sin Cuenta por Pagar', () => {
		expect(proximaSinGenerar(deuda(), [cuota()])).toMatchObject({ fecha: '2027-02-15', monto: 1000 });
	});
	it('una deuda cancelada no tiene nada por pagar', () => {
		expect(cuotasPorPagar(deuda({ estado: 'cancelada' }), [])).toEqual([]);
	});
});

describe('cuota del mes, vencimientos y resumen', () => {
	it('cuota del mes suma generadas (aunque estén pagadas) y del plan', () => {
		expect(cuotaDelMes(deuda(), [cuota({ monto_pagado: 1000, saldo_pendiente: 0 })], '2027-01')).toBe(1000);
		expect(cuotaDelMes(deuda(), [], '2027-03')).toBe(1000);
		expect(cuotaDelMes(deuda({ frecuencia: 'semanal', fecha_primer_vencimiento: '2027-03-01' }), [], '2027-03')).toBe(5000);
		expect(cuotaDelMes(deuda(), [], '2029-01')).toBe(0);
	});
	it('próximos vencimientos en 30 días con días restantes', () => {
		const v = proximosVencimientos([deuda()], [], '2027-01-01', 30);
		expect(v).toHaveLength(1);
		expect(v[0]).toMatchObject({ fecha: '2027-01-15', dias: 14 });
	});
	it('resumen por área solo con deudas activas', () => {
		const ds = [deuda(), deuda({ id_deuda: 2, ambito: 'obra', saldo_inicial: 3000, monto_original: 3000, fecha_primer_vencimiento: '2026-12-01' }), deuda({ id_deuda: 3, activo: false })];
		const r = resumenDeudas(ds, [], '2027-01-01');
		expect(r.activas).toBe(2);
		expect(r.total).toBe(23000);
		expect(r.saldo).toBe(15000);
		expect(r.vencidas).toBe(1);
		expect(r.vencido).toBe(1000);
		expect(r.cuotasMes).toBe(2000);
		expect(r.porAmbito.corporativo).toEqual({ saldo: 12000, cantidad: 1 });
		expect(r.porAmbito.obra).toEqual({ saldo: 3000, cantidad: 1 });
	});
});
