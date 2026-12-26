import { describe, expect, it } from 'vitest';
import { asistenciaDesempeno, calcularNota, faltantesDe, grupoDe, grupoSugerido, nombreDePeriodo, notaCompetencias, opcionesDePeriodo, periodoDe, rangoDe, textoAsistencia } from './desempeno.service';

const dia = (fecha: string, o: Record<string, unknown> = {}) => ({ fecha, programado: {}, estado: 'puntual', marcas: [{}], tardanza: 0, ...o }) as any;
const falta = (fecha: string) => dia(fecha, { estado: 'falta', marcas: [] });
const p = (cargo: string | null, o = {}) => ({ cargo, regimen: null, categoria: null, grupo_desempeno: null, ...o }) as any;

describe('asistencia', () => {
	it('promedia los días y descuenta la tardanza pasada la tolerancia, hasta la mitad del día', () => {
		const r = asistenciaDesempeno([dia('1'), dia('2', { tardanza: 40 }), dia('3', { tardanza: 200 }), falta('4')], new Map(), 10)!;
		expect(r).toEqual({ laborables: 4, faltas: 1, tardanzas: 2, minutos: 220, puntaje: 56.3 }); // 100 + 75 + 50 + 0
		expect(textoAsistencia(r)).toBe('4 días laborables, 1 falta, 2 tardanzas (220 min pasada la tolerancia)');
	});
	it('la corrección del tareo manda y lo que no es falta no cuenta', () => {
		const aj = new Map<string, any>([['2', 'asistio'], ['3', 'feriado'], ['4', 'sin_trabajo'], ['5', 'falta']]);
		const r = asistenciaDesempeno([dia('1'), dia('2', { tardanza: 90 }), falta('3'), falta('4'), dia('5'), dia('6', { estado: 'fuera_contrato', marcas: [] }), dia('7', { estado: 'en_curso', marcas: [] }), dia('8', { programado: null })], aj, 0);
		expect(r).toMatchObject({ laborables: 3, faltas: 1, tardanzas: 0, puntaje: 66.7 });
	});
	it('sin ningún registro no hay nota (no es un 0)', () => {
		expect(asistenciaDesempeno([falta('1'), falta('2')], new Map(), 0)).toBeNull();
		expect(asistenciaDesempeno([falta('1')], new Map([['1', 'falta' as const]]), 0)?.puntaje).toBe(0);
		expect(asistenciaDesempeno([dia('1', { programado: null })], new Map(), 0)).toBeNull();
	});
});

describe('nota', () => {
	it('promedio ponderado solo si alcanza la cobertura mínima', () => {
		const x = [{ peso: 20, puntaje: 90 }, { peso: 50, puntaje: 60 }, { peso: 30, puntaje: null }];
		expect(calcularNota(x, 70)).toEqual({ cobertura: 70, puntaje: 68.6 });
		expect(calcularNota(x, 71)).toEqual({ cobertura: 70, puntaje: null });
		expect(calcularNota([{ peso: 0, puntaje: 80 }], 1).puntaje).toBeNull();
	});
	it('competencias: las no calificadas no cuentan', () => {
		expect(notaCompetencias([5, 4, 0])).toBe(90);
		expect(notaCompetencias([0, 0])).toBeNull();
	});
});

it('grupo según cargo y régimen, salvo que se ponga a mano', () => {
	expect(['Operario albañil', 'Capataz', 'Ingeniero residente', 'Gerente general', 'Asistente de gerencia', 'Arquitecto', 'Jefe de obra'].map((c) => grupoSugerido(p(c)))).toEqual(['obrero', 'obrero', 'jefatura', 'jefatura', 'oficina', 'oficina', 'jefatura']);
	expect(grupoSugerido(p(null, { regimen: 'construccion_civil' }))).toBe('obrero');
	expect(grupoDe(p('Operario', { grupo_desempeno: 'oficina' }))).toBe('oficina');
});

it('periodos mensuales y trimestrales', () => {
	expect([periodoDe('mensual', '2026-12-20'), periodoDe('trimestral', '2026-12-20'), periodoDe('trimestral', '2026-03-31')]).toEqual(['2026-12', '2026-T4', '2026-T1']);
	expect(rangoDe('2028-02')).toEqual({ inicio: '2028-02-01', fin: '2028-02-29' });
	expect(rangoDe('2026-T4')).toEqual({ inicio: '2026-10-01', fin: '2026-12-31' });
	expect(nombreDePeriodo('2026-T4')).toBe('4.º trimestre 2026 (Oct–Dic)');
	expect(opcionesDePeriodo('trimestral', '2026-01-31').slice(0, 2).map((x) => x.value)).toEqual(['2026-T1', '2025-T4']);
	expect(opcionesDePeriodo('mensual', '2026-03-31').slice(0, 3).map((x) => x.value)).toEqual(['2026-03', '2026-02', '2026-01']);
});

it('datos por completar', () => {
	expect(faltantesDe(p(null, { id_horario: null }), [])).toEqual(['cargo', 'horario', 'jefe']);
	expect(faltantesDe(p('Operario', { id_horario: 1 }), [7])).toEqual([]);
});

import { avisosDesempeno, validarAlertas, venceDesde, type AlertaDesempeno } from './desempeno.service';

describe('Alertas para evaluar', () => {
	const al = (o: Partial<AlertaDesempeno>): AlertaDesempeno => ({ id_alerta: null, grupo: 'obrero', periodicidad: 'mes', tipo: 'principal', dias_aviso: 7, ...o });
	it('venceDesde suma el plazo (fin de mes ajustado) y Sin fecha no vence', () => {
		expect(venceDesde('2026-08-31', 'mes')).toBe('2026-09-30');
		expect(venceDesde('2026-06-30', 'semestre')).toBe('2026-12-30');
		expect(venceDesde('2026-11-30', 'trimestre')).toBe('2027-02-28');
		expect(venceDesde('2026-12-29', 'semana')).toBe('2027-01-05');
		expect(venceDesde('2026-12-01', 'sin_fecha')).toBeNull();
	});
	it('validarAlertas: repetidas, rango de días y secundaria después de la principal', () => {
		expect(validarAlertas([al({}), al({ tipo: 'secundaria', dias_aviso: 2 })])).toBeNull();
		expect(validarAlertas([al({}), al({})])).toMatch(/repetida/);
		expect(validarAlertas([al({ periodicidad: 'semana', dias_aviso: 7 })])).toMatch(/de 0 a 6/);
		expect(validarAlertas([al({ dias_aviso: 28 })])).toMatch(/de 0 a 27/);
		expect(validarAlertas([al({ dias_aviso: 1.5 })])).toMatch(/de 0 a 27/);
		expect(validarAlertas([al({}), al({ tipo: 'secundaria', dias_aviso: 7 })])).toMatch(/después de la principal/);
		expect(validarAlertas([al({ periodicidad: 'sin_fecha', dias_aviso: 99 })])).toBeNull();
	});
	it('avisosDesempeno: principal, luego secundaria, vencida y sin base', () => {
		const t = (o: object) => ({ id_personal: 1, nombre: 'Ana', grupo: 'obrero' as const, ultima: '2026-11-30', fecha_ingreso: '2020-01-01', ...o });
		const alertas = [al({}), al({ tipo: 'secundaria', dias_aviso: 2 }), al({ grupo: 'jefatura', periodicidad: 'semestre', dias_aviso: 14 }), al({ periodicidad: 'sin_fecha', dias_aviso: 0 })];
		// Vence el 30/12: principal desde el 23/12, secundaria desde el 28/12.
		expect(avisosDesempeno([t({})], alertas, '2026-12-22')).toEqual([]);
		expect(avisosDesempeno([t({})], alertas, '2026-12-23')).toEqual([{ id_personal: 1, nombre: 'Ana', periodicidad: 'mes', tipo: 'principal', vence: '2026-12-30', desde: 'evaluacion' }]);
		expect(avisosDesempeno([t({})], alertas, '2026-12-28')[0].tipo).toBe('secundaria');
		expect(avisosDesempeno([t({})], alertas, '2027-01-15')[0].vence).toBe('2026-12-30');
		// Sin evaluación: desde el ingreso; sin ingreso ni evaluación: no avisa.
		expect(avisosDesempeno([t({ ultima: null, fecha_ingreso: '2026-12-01' })], alertas, '2026-12-25')[0]).toMatchObject({ vence: '2027-01-01', desde: 'ingreso' });
		expect(avisosDesempeno([t({ ultima: null, fecha_ingreso: null })], alertas, '2027-06-01')).toEqual([]);
		// Otro grupo usa sus propias alertas.
		expect(avisosDesempeno([t({ grupo: 'jefatura', ultima: '2026-06-30' })], alertas, '2026-12-16')).toMatchObject([{ periodicidad: 'semestre', vence: '2026-12-30' }]);
		expect(avisosDesempeno([t({ grupo: 'oficina' })], alertas, '2027-06-01')).toEqual([]);
	});
});
