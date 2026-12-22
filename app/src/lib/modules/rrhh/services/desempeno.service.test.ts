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
