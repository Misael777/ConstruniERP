import { describe, expect, it } from 'vitest';
import type { Personal } from '$lib/modules/personal/services/personal.service';
import { activoEn, contratosPorVencer, contratosVigentesEn, distribucionPlanilla, finMesAnterior, grupoPlanilla, montoMensual, subcontratistasEn, type ContratoPersonal } from './dashboardRrhh.service';

const per = (x: Partial<Personal>): Personal => ({ id_personal: 1, fecha_ingreso: null, fecha_cese: null, cargo: null, regimen: null, vinculo: null, empleador_nombre: null, empleador_ruc: null, referente_nombre: null, monto_pago: null, periodicidad_pago: null, ...x }) as Personal;

describe('Dashboard de RR. HH.', () => {
	it('planilla mensual según la periodicidad', () => {
		expect(montoMensual(per({ monto_pago: 3000, periodicidad_pago: 'mensual' }))).toBe(3000);
		expect(montoMensual(per({ monto_pago: 1500, periodicidad_pago: 'quincenal' }))).toBe(3000);
		expect(montoMensual(per({ monto_pago: 600, periodicidad_pago: 'semanal' }))).toBe(2600);
		expect(montoMensual(per({ monto_pago: 100, periodicidad_pago: 'diaria' }))).toBe(2600);
		expect(montoMensual(per({ monto_pago: 100, periodicidad_pago: 'diaria', dias_laborables: 7 }))).toBeCloseTo(3033.33, 2);
		expect(montoMensual(per({}))).toBe(0);
	});

	it('grupo de planilla por cargo', () => {
		expect(grupoPlanilla(per({ cargo: 'Ingeniero residente' }))).toBe('ingenieros');
		expect(grupoPlanilla(per({ cargo: 'Arquitecto proyectista' }))).toBe('arquitectos');
		expect(grupoPlanilla(per({ cargo: 'Operario albañil' }))).toBe('obreros');
		expect(grupoPlanilla(per({ cargo: null, regimen: 'construccion_civil' }))).toBe('obreros');
		expect(grupoPlanilla(per({ cargo: 'Contador' }))).toBe('administrativo');
		expect(grupoPlanilla(per({ cargo: 'Topógrafo' }))).toBe('otros');
		const d = distribucionPlanilla([per({ cargo: 'Contador', monto_pago: 1000, periodicidad_pago: 'mensual' }), per({ cargo: 'Operario pintor', monto_pago: 3000, periodicidad_pago: 'mensual' })]);
		expect(d.find((g) => g.id === 'administrativo')!.pct).toBe(25);
		expect(d.find((g) => g.id === 'obreros')!.monto).toBe(3000);
	});

	it('fechas, actividad y subcontratistas', () => {
		expect(finMesAnterior('2026-03-15')).toBe('2026-02-28');
		expect(finMesAnterior('2026-01-02')).toBe('2025-12-31');
		expect(activoEn(per({ fecha_ingreso: '2026-02-01' }), '2026-01-31')).toBe(false);
		expect(activoEn(per({ fecha_ingreso: '2026-01-01', fecha_cese: '2026-01-15' }), '2026-01-31')).toBe(false);
		const subs = subcontratistasEn(
			[
				per({ id_personal: 1, vinculo: 'subcontratista', empleador_nombre: 'Alfa SAC', empleador_ruc: '20123' }),
				per({ id_personal: 2, vinculo: 'subcontratista', empleador_nombre: 'ALFA S.A.C.', empleador_ruc: '20123' }),
				per({ id_personal: 3, vinculo: 'subcontratista', empleador_nombre: 'Beta' }),
				per({ id_personal: 4, vinculo: 'planilla_propia' })
			],
			'2026-12-17'
		);
		expect(subs.size).toBe(2);
		expect(subs.get('20123')!.trabajadores).toHaveLength(2);
	});

	it('contratos vigentes y por vencer', () => {
		const personal = [per({ id_personal: 1 }), per({ id_personal: 2, fecha_cese: '2026-11-30' })];
		const c = (id: number, id_personal: number, fecha_fin: string | null): ContratoPersonal => ({ id_contrato: id, id_personal, numero: null, fecha_inicio: '2026-01-01', fecha_fin });
		const contratos = [c(1, 1, '2026-12-31'), c(2, 1, '2027-06-30'), c(3, 1, '2026-12-01'), c(4, 2, null), c(5, 1, null)];
		expect(contratosVigentesEn(contratos, personal, '2026-12-17').map((x) => x.id_contrato)).toEqual([1, 2, 5]);
		// El 1 vence en 30 días, pero el 2 (misma persona) termina después y lo reemplaza: no hay nada que renovar.
		expect(contratosPorVencer(contratos, personal, '2026-12-17')).toEqual([]);
		expect(contratosPorVencer(contratos.filter((x) => x.id_contrato !== 2), personal, '2026-12-17').map((x) => x.id_contrato)).toEqual([1]);
	});
});
