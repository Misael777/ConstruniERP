import { describe, expect, it } from 'vitest';
import {
	calculoERP,
	comparativoAreas,
	distribucion,
	financiamiento,
	hayEscenarios,
	planDelAnio,
	puntos,
	tablaEscenarios,
	tipoDelAnio,
	validarPlan,
	variacion,
	type Escenario,
	type InversionProy,
	type Movimiento,
	type PagoHecho,
	type PlanAnual
} from './proyeccionCalculo';
import type { PagoPaso } from './inversionCalculo';

const paso = (id: number, costo: number) => ({ id_paso: id, orden: 1, costo, frecuencia: 'unica' as const, numero_pagos: 1, fecha_pago: '2026-03-01', completado: false });
const inv = (id: number, anio: number, area: string, fin: 'propio' | 'externo', pasos: ReturnType<typeof paso>[], estado: InversionProy['estado'] = 'pendiente'): InversionProy => ({
	id_inversion: id,
	anio_plan: anio,
	area_inversion: area,
	financiamiento: fin,
	estado,
	pasos
});

const movs: Movimiento[] = [
	{ fecha: '2025-03-10', tipo: 'ingreso', monto: 1000 },
	{ fecha: '2025-08-10', tipo: 'egreso', monto: 400 },
	{ fecha: '2026-01-05', tipo: 'ingreso', monto: 5000 },
	{ fecha: '2026-02-05', tipo: 'egreso', monto: 1500 }
];
const inversiones = [
	inv(1, 2026, 'tecnologia', 'propio', [paso(11, 80000)]),
	inv(2, 2026, 'vehiculos', 'externo', [paso(21, 70000)]),
	inv(3, 2026, 'calidad', 'propio', [paso(31, 15000)], 'cancelado'),
	inv(4, 2025, 'tecnologia', 'propio', [paso(41, 30000)])
];
const pagos: PagoPaso[] = [];
const hechos: PagoHecho[] = [
	{ id_inversion_paso: 41, monto: 30000, fecha_pago: '2025-06-01' },
	{ id_inversion_paso: 11, monto: 10000, fecha_pago: '2026-04-01' },
	{ id_inversion_paso: 21, monto: 5000, fecha_pago: '2025-12-31' }
];

const planVacio = (anio: number, tipo: PlanAnual['tipo']): PlanAnual => ({
	anio,
	tipo,
	facturacion: null,
	utilidad_neta: null,
	inversion_total: null,
	recursos_propios: null,
	financiamiento_externo: null,
	impacto_ventas_pct: null,
	inversion_areas: null,
	observacion: null
});

describe('tipoDelAnio', () => {
	it('pasado = real; actual y futuro = proyectado', () => {
		expect(tipoDelAnio(2025, 2026)).toBe('real');
		expect(tipoDelAnio(2026, 2026)).toBe('proyectado');
		expect(tipoDelAnio(2027, 2026)).toBe('proyectado');
	});
});

describe('calculoERP', () => {
	it('real: ingresos, egresos y pagos de inversión hechos en el año, por área y financiamiento (C-18, C-19, C-20)', () => {
		const c = calculoERP(2025, 'real', movs, inversiones, pagos, hechos);
		expect(c.ingresos).toBe(1000);
		expect(c.egresos).toBe(400);
		expect(c.conMovimientos).toBe(true);
		expect(c.areas).toEqual({ tecnologia: 30000, vehiculos: 5000 });
		expect(c.propios).toBe(30000);
		expect(c.externo).toBe(5000);
		expect(c.inversion).toBe(35000);
	});
	it('proyectado: costo total de las inversiones del año, sin canceladas', () => {
		const c = calculoERP(2026, 'proyectado', movs, inversiones, pagos, hechos);
		expect(c.areas).toEqual({ tecnologia: 80000, vehiculos: 70000 });
		expect(c.inversion).toBe(150000);
		expect(c.propios).toBe(80000);
		expect(c.externo).toBe(70000);
		expect(c.proyectos).toBe(2);
		expect(c.numAreas).toBe(2);
	});
	it('año sin movimientos', () => {
		const c = calculoERP(2024, 'real', movs, inversiones, pagos, hechos);
		expect(c.conMovimientos).toBe(false);
		expect(c.inversion).toBe(0);
	});
});

describe('planDelAnio', () => {
	it('real sin plan a mano: usa el ERP; margen = utilidad / facturación', () => {
		const p = planDelAnio(2025, 'real', undefined, calculoERP(2025, 'real', movs, inversiones, pagos, hechos), []);
		expect(p.facturacion).toEqual({ valor: 1000, origen: 'erp' });
		expect(p.utilidad).toEqual({ valor: 600, origen: 'erp' });
		expect(p.margen).toBeCloseTo(0.6);
		expect(p.areas.origen).toBe('erp');
	});
	it('lo ingresado a mano manda, monto por monto (decisión: 2025 a mano)', () => {
		const plan = { ...planVacio(2025, 'real'), facturacion: 1840000, utilidad_neta: 420000, inversion_areas: { tecnologia: 30000, marketing_ventas: 15000 } };
		const p = planDelAnio(2025, 'real', plan, calculoERP(2025, 'real', movs, inversiones, pagos, hechos), []);
		expect(p.facturacion).toEqual({ valor: 1840000, origen: 'manual' });
		expect(p.margen).toBeCloseTo(420000 / 1840000);
		expect(p.inversion).toEqual({ valor: 45000, origen: 'manual' });
		expect(planDelAnio(2025, 'real', { ...plan, inversion_total: 50000 }, calculoERP(2025, 'real', movs, inversiones, pagos, hechos), []).inversion.valor).toBe(50000);
		expect(planDelAnio(2025, 'real', { ...plan, inversion_areas: null }, calculoERP(2025, 'real', movs, inversiones, pagos, hechos), []).inversion).toEqual({ valor: 35000, origen: 'erp' });
		expect(p.areas).toEqual({ valores: { tecnologia: 30000, marketing_ventas: 15000 }, origen: 'manual' });
		expect(p.numAreas).toBe(2);
	});
	it('real sin movimientos ni plan: facturación vacía, sin margen', () => {
		const p = planDelAnio(2024, 'real', undefined, calculoERP(2024, 'real', movs, inversiones, pagos, hechos), []);
		expect(p.facturacion.valor).toBeNull();
		expect(p.margen).toBeNull();
	});
	it('proyectado: facturación a mano o del escenario base; real a la fecha aparte', () => {
		const esc: Escenario[] = [{ anio: 2026, concepto: 'facturacion', conservador: 2100000, base: 2550000, agresivo: 3000000 }];
		const calc = calculoERP(2026, 'proyectado', movs, inversiones, pagos, hechos);
		const p = planDelAnio(2026, 'proyectado', undefined, calc, esc);
		expect(p.facturacion).toEqual({ valor: 2550000, origen: 'escenario' });
		expect(p.utilidad.valor).toBeNull();
		expect(p.realALaFecha).toBe(5000);
		expect(p.inversion).toEqual({ valor: 150000, origen: 'erp' });
		const p2 = planDelAnio(2026, 'proyectado', { ...planVacio(2026, 'proyectado'), facturacion: 2600000, utilidad_neta: 620000 }, calc, esc);
		expect(p2.facturacion.origen).toBe('manual');
		expect(p2.margen).toBeCloseTo(620000 / 2600000);
	});
});

describe('variaciones (C-21)', () => {
	it('variación y puntos porcentuales', () => {
		expect(variacion(2550000, 1840000)).toBeCloseTo(0.3859, 3);
		expect(variacion(100, 0)).toBeNull();
		expect(variacion(null, 10)).toBeNull();
		expect(variacion(-50, -100)).toBeCloseTo(0.5);
		expect(puntos(0.243, 0.228)).toBe(1.5);
		expect(puntos(null, 0.2)).toBeNull();
	});
});

describe('distribución y comparativo', () => {
	const orden = ['tecnologia', 'marketing_ventas', 'vehiculos'];
	it('distribución en el orden de áreas con % del total', () => {
		const d = distribucion({ tecnologia: 30000, vehiculos: 10000, otros: 0 }, orden);
		expect(d.total).toBe(40000);
		expect(d.filas.map((f) => f.area)).toEqual(['tecnologia', 'marketing_ventas', 'vehiculos', 'otros']);
		expect(d.filas[0].pct).toBeCloseTo(0.75);
		expect(d.filas[1].monto).toBe(0);
	});
	it('distribución vacía sin división por cero', () => {
		const d = distribucion({}, orden);
		expect(d.total).toBe(0);
		expect(d.filas.every((f) => f.pct === 0)).toBe(true);
	});
	it('comparativo: solo áreas con monto en algún año', () => {
		expect(comparativoAreas({ tecnologia: 30000 }, { tecnologia: 80000, vehiculos: 70000 }, orden)).toEqual([
			{ area: 'tecnologia', a: 30000, b: 80000 },
			{ area: 'vehiculos', a: 0, b: 70000 }
		]);
	});
});

describe('escenarios', () => {
	it('margen calculado si está vacío; el ingresado manda', () => {
		const esc: Escenario[] = [
			{ anio: 2026, concepto: 'facturacion', conservador: 2100000, base: 2550000, agresivo: 3000000 },
			{ anio: 2026, concepto: 'utilidad', conservador: 480000, base: 620000, agresivo: 820000 },
			{ anio: 2026, concepto: 'margen', conservador: null, base: 25, agresivo: null }
		];
		const t = tablaEscenarios(esc, 2026);
		expect(t.margen.conservador).toBe(22.9);
		expect(t.margen.base).toBe(25);
		expect(t.margen.agresivo).toBe(27.3);
		expect(t.roi.base).toBeNull();
		expect(hayEscenarios(esc, 2026)).toBe(true);
		expect(hayEscenarios(esc, 2025)).toBe(false);
	});
});

describe('financiamiento y validación', () => {
	it('recursos propios vs externo', () => {
		const p = planDelAnio(2026, 'proyectado', { ...planVacio(2026, 'proyectado'), recursos_propios: 190000, financiamiento_externo: 120000 }, calculoERP(2026, 'proyectado', [], [], [], []), []);
		const f = financiamiento(p);
		expect(f.total).toBe(310000);
		expect(f.pctPropios).toBeCloseTo(0.6129, 3);
	});
	it('montos negativos no válidos (utilidad sí puede ser negativa)', () => {
		expect(validarPlan({ facturacion: -1, inversion_total: 5 }, { tecnologia: -3, vehiculos: null })).toEqual({ facturacion: 'Debe ser 0 o más', 'area.tecnologia': 'Debe ser 0 o más' });
		expect(validarPlan({ facturacion: null }, {})).toEqual({});
	});
});
