import { describe, expect, it } from 'vitest';
import {
	aMensual,
	cuentaEnMes,
	distribucionConceptos,
	fijoMensual,
	limitesMes,
	realVariables,
	repartoPersona,
	resumenGastos,
	sueldoMensual,
	validarDistribucion,
	vigenteEnMes,
	type EgresoMes,
	type GastoFijoBase,
	type PersonaSueldo
} from './gastoCalculo';

const per = (id: number, monto: number, periodicidad: string, ambito: PersonaSueldo['ambito'], extra: Partial<PersonaSueldo> = {}): PersonaSueldo => ({
	id_personal: id,
	nombre: `P${id}`,
	cargo: null,
	regimen: 'general',
	vinculo: null,
	estado: 'activo',
	fecha_ingreso: '2026-01-01',
	fecha_cese: null,
	monto_pago: monto,
	periodicidad_pago: periodicidad,
	dias_laborables: null,
	ambito,
	centro: null,
	...extra
});
const fijo = (ambito: GastoFijoBase['ambito'], monto: number, extra: Partial<GastoFijoBase> = {}): GastoFijoBase => ({
	ambito,
	categoria: 'software',
	frecuencia: 'mensual',
	moneda: 'PEN',
	tipo_cambio: null,
	monto,
	vigente_desde: '2026-01-01',
	vigente_hasta: null,
	...extra
});
const MES = '2027-02';

describe('conversión a mes', () => {
	it('límites del mes (febrero no bisiesto)', () => expect(limitesMes(MES)).toEqual({ inicio: '2027-02-01', fin: '2027-02-28' }));
	it('frecuencias', () => {
		expect(aMensual(1200, 'anual')).toBe(100);
		expect(aMensual(300, 'trimestral')).toBe(100);
		expect(aMensual(500, 'quincenal')).toBe(1000);
		expect(aMensual(120, 'semanal')).toBeCloseTo(520);
	});
	it('P2.1 sueldos mensual, quincenal, semanal y diaria (6 días)', () => {
		expect(sueldoMensual(per(1, 3000, 'mensual', 'corporativo'))).toBe(3000);
		expect(sueldoMensual(per(2, 1500, 'quincenal', 'corporativo'))).toBe(3000);
		expect(sueldoMensual(per(3, 600, 'semanal', 'obra'))).toBe(2600);
		expect(sueldoMensual(per(4, 100, 'diaria', 'obra'))).toBe(2600);
	});
	it('gasto fijo en dólares y anual', () => expect(fijoMensual(fijo('corporativo', 1200, { moneda: 'USD', tipo_cambio: 3.5, frecuencia: 'anual' }))).toBe(350));
	it('vigencia en el mes', () => {
		expect(vigenteEnMes({ vigente_desde: '2027-02-28', vigente_hasta: null }, MES)).toBe(true);
		expect(vigenteEnMes({ vigente_desde: '2027-03-01', vigente_hasta: null }, MES)).toBe(false);
		expect(vigenteEnMes({ vigente_desde: '2026-01-01', vigente_hasta: '2027-01-31' }, MES)).toBe(false);
	});
});

describe('quién cuenta', () => {
	it('sin obreros de construcción civil ni subcontratistas, salvo que se pidan los obreros', () => {
		expect(cuentaEnMes(per(1, 100, 'diaria', 'obra', { regimen: 'construccion_civil' }), MES)).toBe(false);
		expect(cuentaEnMes(per(1, 100, 'diaria', 'obra', { regimen: 'construccion_civil' }), MES, true)).toBe(true);
		expect(cuentaEnMes(per(1, 100, 'diaria', 'obra', { vinculo: 'subcontratista' }), MES, true)).toBe(false);
	});
	it('ingreso, cese, baja y sin monto', () => {
		expect(cuentaEnMes(per(1, 1000, 'mensual', 'corporativo', { fecha_ingreso: '2027-03-01' }), MES)).toBe(false);
		expect(cuentaEnMes(per(1, 1000, 'mensual', 'corporativo', { fecha_cese: '2027-01-31' }), MES)).toBe(false);
		expect(cuentaEnMes(per(1, 1000, 'mensual', 'corporativo', { fecha_cese: '2027-02-10' }), MES)).toBe(true);
		expect(cuentaEnMes(per(1, 1000, 'mensual', 'corporativo', { estado: 'baja' }), MES)).toBe(false);
		expect(cuentaEnMes(per(1, 0, 'mensual', 'corporativo'), MES)).toBe(false);
	});
});

describe('reparto', () => {
	it('P2.2 20/30/50: corporativo recibe el 20%', () => {
		const r = repartoPersona(per(1, 3000, 'mensual', 'consultoria'), { id_personal: 1, pct_corporativo: 20, pct_consultoria: 30, pct_obra: 50 });
		expect(r).toEqual({ corporativo: 600, consultoria: 900, obra: 1500, sin: 0 });
	});
	it('sin reparto va entero a su área; sin área queda aparte', () => {
		expect(repartoPersona(per(1, 3000, 'mensual', 'obra'), null).obra).toBe(3000);
		expect(repartoPersona(per(1, 3000, 'mensual', null), null).sin).toBe(3000);
	});
	it('los centavos no se pierden', () => {
		const r = repartoPersona(per(1, 1000, 'mensual', 'obra'), { id_personal: 1, pct_corporativo: 33.33, pct_consultoria: 33.33, pct_obra: 33.34 });
		expect(r.corporativo + r.consultoria + r.obra).toBeCloseTo(1000, 2);
	});
	it('valida que sume 100', () => {
		expect(validarDistribucion({ pct_corporativo: 20, pct_consultoria: 30, pct_obra: 50 })).toBeNull();
		expect(validarDistribucion({ pct_corporativo: 20, pct_consultoria: 30, pct_obra: 40 })).toMatch(/sumar 100/);
		expect(validarDistribucion({ pct_corporativo: -5, pct_consultoria: 55, pct_obra: 50 })).toMatch(/0 a 100/);
	});
});

describe('P2.3 real del mes', () => {
	const e = (x: Partial<EgresoMes>): EgresoMes => ({ fecha: '2027-02-10', tipo: 'egreso', categoria: 'Servicios', monto: 100, ambito: 'corporativo', destino: 50, pagoDeuda: false, ...x });
	it('excluye planillas, préstamos, cuotas de deuda, otros meses, ingresos y proveedores de gastos fijos', () => {
		const r = realVariables(
			[
				e({}),
				e({ ambito: 'obra', monto: 40 }),
				e({ categoria: 'Planilla' }),
				e({ categoria: 'Préstamo' }),
				e({ categoria: 'Inversión' }),
				e({ pagoDeuda: true }),
				e({ fecha: '2027-03-01' }),
				e({ tipo: 'ingreso' }),
				e({ tipo: 'transferencia' }),
				e({ destino: 99 })
			],
			MES,
			new Set([99])
		);
		expect(r).toEqual({ corporativo: 100, consultoria: 0, obra: 40, sin: 0 });
	});
});

describe('resumen', () => {
	const personas = [per(1, 3000, 'mensual', 'corporativo'), per(2, 1500, 'quincenal', 'consultoria'), per(3, 1000, 'mensual', null)];
	const fijos = [fijo('corporativo', 500), fijo('obra', 1200, { categoria: 'gestion_obra', frecuencia: 'anual' }), fijo('corporativo', 999, { vigente_hasta: '2026-12-31' })];
	const variables = [
		{ ambito: 'corporativo' as const, monto_estimado: 300 },
		{ ambito: 'obra' as const, monto_estimado: 200 }
	];
	const real = { corporativo: 350, consultoria: 0, obra: 150, sin: 0 };
	const r = resumenGastos(personas, [{ id_personal: 2, pct_corporativo: 20, pct_consultoria: 80, pct_obra: 0 }], fijos, variables, real, MES);
	it('fijos por área = sueldos (con reparto) + fijos a mano vigentes', () => {
		expect(r.porArea.corporativo).toMatchObject({ personal: 3600, fijosManual: 500, totalFijos: 4100, variablesEstimado: 300, variablesReal: 350, diferencia: 50, total: 4400 });
		expect(r.porArea.consultoria.personal).toBe(2400);
		expect(r.porArea.obra).toMatchObject({ personal: 0, fijosManual: 100, variablesEstimado: 200, diferencia: -50 });
	});
	it('totales y personas sin área', () => {
		expect(r.personal).toBe(7000);
		expect(r.totalFijos).toBe(7600);
		expect(r.total).toBe(8100);
		expect(r.personasSinArea).toBe(1);
	});
	it('distribución por concepto, todas y solo obra', () => {
		expect(distribucionConceptos(r, fijos, MES, null)).toEqual({ personal: 7000, servicios: 0, gestion_obra: 100, software: 500, variables: 500 });
		expect(distribucionConceptos(r, fijos, MES, 'obra')).toEqual({ personal: 0, servicios: 0, gestion_obra: 100, software: 0, variables: 200 });
	});
});
