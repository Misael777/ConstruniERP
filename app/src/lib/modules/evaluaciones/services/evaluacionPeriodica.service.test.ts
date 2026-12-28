import { describe, expect, it } from 'vitest';
import { pendienteDe, venceEl, tipoFormulario, type EvaluacionResumen, type TrabajadorPeriodico } from './evaluacionPeriodica.service';

const t = (p: Partial<TrabajadorPeriodico>): TrabajadorPeriodico => ({ id_personal: 1, evaluacion_periodicidad: 'mensual', evaluacion_fecha_limite: null, fecha_ingreso: '2026-10-15', ...p });
const ev = (e: Partial<EvaluacionResumen>): EvaluacionResumen => ({ id_evaluacion: 9, id_personal: 1, fecha_evaluacion: '2026-11-30', estado: 'aprobada', ...e });

describe('evaluación periódica (#204)', () => {
	it('vence según la periodicidad (fin de mes ajustado)', () => {
		expect(venceEl('mensual', '2026-01-31', null)).toBe('2026-02-28');
		expect(venceEl('semanal', '2026-12-28', null)).toBe('2027-01-04');
		expect(venceEl('semestral', '2026-08-31', null)).toBe('2027-02-28');
		expect(venceEl('anual', '2026-03-10', null)).toBe('2027-03-10');
		expect(venceEl('unica', '2026-03-10', '2027-01-05')).toBe('2027-01-05');
	});
	it('sin evaluaciones cuenta desde el ingreso', () => {
		const p = pendienteDe(t({}), [], '2026-11-01')!;
		expect(p.vence).toBe('2026-11-15');
		expect(p.estado).toBe('pendiente');
	});
	it('mensual: próximo a vencer 1 semana antes y vencida después', () => {
		expect(pendienteDe(t({}), [ev({})], '2026-12-24')!.estado).toBe('proximo');
		expect(pendienteDe(t({}), [ev({})], '2026-12-31')!.estado).toBe('vencida');
		expect(pendienteDe(t({}), [ev({})], '2026-12-10')!.estado).toBe('pendiente');
	});
	it('una evaluación abierta la deja en curso o en revisión', () => {
		const lista = [ev({}), ev({ id_evaluacion: 10, fecha_evaluacion: '2026-12-28', estado: 'borrador' })];
		const p = pendienteDe(t({}), lista, '2027-01-10')!;
		expect(p.estado).toBe('en_curso');
		expect(p.id_evaluacion).toBe(10);
		expect(pendienteDe(t({}), [ev({ estado: 'en_revision' })], '2027-01-10')!.estado).toBe('en_revision');
	});
	it('única vez: vence en su fecha límite y desaparece al aprobarse', () => {
		const u = t({ evaluacion_periodicidad: 'unica', evaluacion_fecha_limite: '2027-01-05' });
		expect(pendienteDe(u, [], '2026-12-28')!.estado).toBe('proximo');
		expect(pendienteDe(u, [ev({})], '2026-12-28')).toBeNull();
	});
	it('formulario: semestral y anual usan el de 6 meses', () => {
		expect(tipoFormulario('anual')).toBe('semestral');
		expect(tipoFormulario('trimestral')).toBe('mensual');
	});
});
