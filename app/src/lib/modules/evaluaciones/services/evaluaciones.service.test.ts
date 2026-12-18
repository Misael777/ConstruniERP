import { describe, expect, it } from 'vitest';
import {
	antiguedad,
	asistenciaPeriodo,
	cumplimientoKpi,
	esKpiAsistencia,
	estadoKpi,
	evaluacionNueva,
	nivelDe,
	nombrePeriodo,
	opcionesPeriodo,
	periodoAnterior,
	periodoDe,
	ponderadoKpi,
	puntajeCompetencias,
	puntajeFinal,
	puntajeKpis,
	rangoPeriodo,
	siguienteSugerida,
	sumaCompetencias,
	validarPaso,
	areaDeCentro,
	type CompetenciaEvaluada,
	type KpiEvaluado
} from './evaluaciones.service';

const comp = (tipo: 'tecnica' | 'blanda', calificacion: number): CompetenciaEvaluada => ({
	id_competencia: Math.random(),
	tipo,
	nombre: 'x',
	descripcion: null,
	icono: null,
	calificacion,
	comentario: ''
});
const kpi = (meta: number, resultado: number | null, peso: number, puntaje: number | null = null): KpiEvaluado => ({
	id_kpi: 1,
	nombre: 'k',
	descripcion: null,
	meta,
	peso,
	resultado,
	puntaje
});

describe('Evaluaciones: asistencia del periodo', () => {
	type Dia = Parameters<typeof asistenciaPeriodo>[0][number];
	const programado = { dia: 1, hora_entrada: '07:30', hora_salida: '17:00' } as Dia['programado'];
	const marca = { fecha: '', minuto: 450, huellero: 'H' };
	const dia = (fecha: string, o: Partial<Dia> = {}): Dia => ({ fecha, programado, estado: 'puntual', marcas: [marca], tardanza: 0, ...o });
	const falta = { estado: 'falta', marcas: [] } as Partial<Dia>;

	it('cuenta días laborables, faltas y tardanzas', () => {
		const dias = [dia('1'), dia('2', { estado: 'tarde', tardanza: 20 }), dia('3', falta), dia('4', { programado: null, estado: 'descanso', marcas: [] }), dia('5', { estado: 'en_curso', marcas: [] }), dia('6', { ...falta, estado: 'fuera_contrato' })];
		expect(asistenciaPeriodo(dias, new Map())).toEqual({ laborables: 3, asistidos: 2, tardanzas: 1, pct: 67 });
	});
	it('manda la corrección del Tareo; el feriado sin marcas no cuenta', () => {
		const dias = [dia('1', falta), dia('2', falta), dia('3', falta), dia('4')];
		expect(asistenciaPeriodo(dias, new Map([['1', 'feriado'], ['2', 'asistio'], ['3', 'sin_trabajo'], ['4', 'falta']]))).toEqual({ laborables: 2, asistidos: 1, tardanzas: 0, pct: 50 });
		expect(asistenciaPeriodo([dia('1')], new Map([['1', 'feriado']]))?.pct).toBe(100);
	});
	it('sin días laborables no sugiere nada', () => {
		expect(asistenciaPeriodo([dia('1', { programado: null })], new Map())).toBeNull();
		expect(esKpiAsistencia({ nombre: 'Asistencia y puntualidad' })).toBe(true);
		expect(esKpiAsistencia({ nombre: 'Calidad' })).toBe(false);
	});
});

describe('Evaluaciones: puntajes', () => {
	it('competencias: promedio de estrellas sobre 100 y suma por tipo', () => {
		const lista = [comp('tecnica', 4), comp('tecnica', 5), comp('blanda', 3), comp('blanda', 0)];
		// Promedio de las calificadas: (4+5+3)/3 = 4 → 80
		expect(puntajeCompetencias(lista)).toBe(80);
		expect(sumaCompetencias(lista, 'tecnica')).toEqual({ suma: 9, maximo: 10 });
		expect(sumaCompetencias(lista, 'blanda')).toEqual({ suma: 3, maximo: 10 });
		expect(puntajeCompetencias([comp('tecnica', 0)])).toBeNull();
	});

	it('KPI: cumplimiento, estado y ponderado', () => {
		expect(cumplimientoKpi(kpi(95, 98, 20))).toBe(103);
		expect(estadoKpi(kpi(95, 98, 20))).toBe('cumplido');
		expect(estadoKpi(kpi(90, 85, 15))).toBe('parcial');
		expect(estadoKpi(kpi(90, 70, 15))).toBe('no_cumplido');
		expect(estadoKpi(kpi(90, null, 15))).toBeNull();
		expect(ponderadoKpi(kpi(90, 85, 15, 85))).toBe(12.8);
	});

	it('KPIs: suma de ponderados sobre los pesos registrados', () => {
		const lista = [kpi(95, 98, 20, 100), kpi(90, 92, 20, 95), kpi(100, 100, 15, 100), kpi(90, 85, 15, 85), kpi(90, 95, 10, 95), kpi(90, 88, 10, 90), kpi(100, 98, 10, 100)];
		// 20 + 19 + 15 + 12.75 + 9.5 + 9 + 10 = 95.25
		expect(puntajeKpis(lista)).toBe(95.3);
		// Solo la mitad de los pesos registrados: se normaliza a 100.
		expect(puntajeKpis([kpi(90, 90, 50, 80), kpi(90, null, 50)])).toBe(80);
		expect(puntajeKpis([kpi(90, null, 50)])).toBeNull();
	});

	it('nota final: 40 % competencias + 60 % KPIs, y la escala', () => {
		expect(puntajeFinal(93.2, 95.3)).toBe(94.5);
		expect(puntajeFinal(null, 80)).toBe(80);
		expect(puntajeFinal(70, null)).toBe(70);
		expect(puntajeFinal(null, null)).toBeNull();
		expect(nivelDe(95)?.nivel).toBe('excelente');
		expect(nivelDe(89.9)?.nivel).toBe('bueno');
		expect(nivelDe(60)?.nivel).toBe('regular');
		expect(nivelDe(12)?.nivel).toBe('deficiente');
		expect(nivelDe(null)).toBeNull();
	});
});

describe('Evaluaciones: periodos y datos', () => {
	it('periodos mensuales y semestrales', () => {
		expect(periodoDe('mensual', '2026-05-25')).toBe('2026-05');
		expect(periodoDe('semestral', '2026-05-25')).toBe('2026-S1');
		expect(periodoDe('semestral', '2026-07-01')).toBe('2026-S2');
		expect(rangoPeriodo('mensual', '2026-02')).toEqual({ inicio: '2026-02-01', fin: '2026-02-28' });
		expect(rangoPeriodo('semestral', '2026-S2')).toEqual({ inicio: '2026-07-01', fin: '2026-12-31' });
		expect(nombrePeriodo('mensual', '2026-05')).toBe('Mayo 2026');
		expect(nombrePeriodo('semestral', '2026-S1')).toBe('1er Semestre 2026');
		expect(periodoAnterior('mensual', '2026-01')).toBe('2025-12');
		expect(periodoAnterior('semestral', '2026-S1')).toBe('2025-S2');
		expect(opcionesPeriodo('mensual', '2026-05-10', 3).map((o) => o.value)).toEqual(['2026-05', '2026-04', '2026-03']);
		expect(siguienteSugerida('mensual', '2026-01-31')).toBe('2026-02-28');
		expect(siguienteSugerida('semestral', '2026-05-25')).toBe('2026-11-25');
	});

	it('antigüedad legible', () => {
		expect(antiguedad('2023-02-15', '2026-05-25')).toBe('3 años, 3 meses');
		expect(antiguedad('2026-05-01', '2026-05-25')).toBe('Menos de un mes');
		expect(antiguedad(null, '2026-05-25')).toBe('—');
	});

	it('evaluación nueva copia el catálogo activo y valida cada paso', () => {
		const e = evaluacionNueva(
			'mensual',
			'2026-05-25',
			[
				{ id_competencia: 1, tipo: 'blanda', nombre: 'Comunicación', descripcion: null, icono: null, orden: 1, activo: true },
				{ id_competencia: 2, tipo: 'tecnica', nombre: 'Dominio', descripcion: null, icono: null, orden: 1, activo: true },
				{ id_competencia: 3, tipo: 'tecnica', nombre: 'Inactiva', descripcion: null, icono: null, orden: 2, activo: false }
			],
			[{ id_kpi: 1, nombre: 'Entregas', descripcion: null, meta: 95, peso: 100, orden: 1, activo: true }]
		);
		expect(e.periodo).toBe('2026-05');
		expect(e.periodo_inicio).toBe('2026-05-01');
		expect(e.siguiente_evaluacion).toBe('2026-06-25');
		expect(e.competencias.map((c) => c.nombre)).toEqual(['Dominio', 'Comunicación']);
		expect(validarPaso(e, 1)).toHaveLength(2);
		expect(validarPaso(e, 2)).toHaveLength(1);
		expect(validarPaso(e, 3)).toHaveLength(1);
		expect(validarPaso({ ...e, id_personal: 1, id_evaluador: 2 }, 1)).toEqual([]);
	});

	it('área según el centro de costo (misma regla que el tareo)', () => {
		expect(areaDeCentro({ tipo: 'proyecto', proyecto: { tipo_venta: 'obra' } })).toBe('Obra');
		expect(areaDeCentro({ tipo: 'proyecto', proyecto: [{ tipo_venta: 'consultoria' }] })).toBe('Consultoría');
		expect(areaDeCentro({ tipo: 'consultoria' })).toBe('Consultoría');
		expect(areaDeCentro({ tipo: 'bolsa general' })).toBe('Corporativo');
		expect(areaDeCentro(null)).toBe('Corporativo');
	});
});
