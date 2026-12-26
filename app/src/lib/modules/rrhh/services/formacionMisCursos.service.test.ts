import { describe, expect, it } from 'vitest';
import { EVALUACION_FINAL, actividadPropia, armarActividades, enMes, estadoMio, opcionesMes, fechaMes, horarioNuevo, progreso, validarPlanificacion, type CursoMio, type LeccionMia } from './formacionMisCursos.service';

const lec = (id: number, titulo: string): LeccionMia => ({ id_leccion: id, nivel: 1, nivel_titulo: 'N1', orden: id, tipo: 'video', titulo, xp: 10, enlace: null });
const base = { lecciones: [lec(10, 'Intro'), lec(11, 'Last Planner')], avance_pct: 0, resultado: 'pendiente' as const };

describe('formación · mis cursos', () => {
	it('arma una actividad por lección más las propias, con lo guardado', () => {
		const acts = armarActividades({
			...base,
			actividades: [
				{ id_leccion: 11, titulo: null, orden: 2, fecha_programada: '2026-12-23', fecha_limite: '2026-12-26', hecha_at: '2026-12-22T10:00:00Z' },
				{ id_leccion: null, titulo: 'Repasar apuntes', orden: 3, fecha_programada: null, fecha_limite: null, hecha_at: null }
			]
		});
		expect(acts.map((a) => a.etiqueta)).toEqual(['Módulo 1 - Intro', 'Módulo 2 - Last Planner', 'Repasar apuntes']);
		expect(acts[1]).toMatchObject({ hecha: true, fecha_programada: '2026-12-23', fecha_limite: '2026-12-26' });
		expect(acts[0].hecha).toBe(false);
	});

	it('progreso por lecciones hechas; sin lecciones usa el avance de RR. HH.; aprobado = 100', () => {
		const acts = armarActividades({ ...base, actividades: [] });
		acts[0].hecha = true;
		acts.push({ ...actividadPropia(), titulo: 'x', hecha: true }); // las propias no cuentan
		expect(progreso(base, acts)).toEqual({ hechos: 1, total: 2, pct: 50 });
		expect(progreso({ lecciones: [], avance_pct: 30, resultado: 'en_curso' }, [])).toEqual({ hechos: 0, total: 0, pct: 30 });
		expect(progreso({ ...base, resultado: 'aprobado' }, []).pct).toBe(100);
	});

	it('estado del curso', () => {
		const c = (o: Partial<CursoMio>) => ({ resultado: 'pendiente', bloqueada: false, fecha_limite: '2026-12-31', avance_pct: 0, ...o }) as CursoMio;
		const hoy = '2026-12-22';
		expect(estadoMio(c({}), 0, hoy)).toBe('por_iniciar');
		expect(estadoMio(c({}), 25, hoy)).toBe('en_curso');
		expect(estadoMio(c({ fecha_limite: '2026-12-21' }), 25, hoy)).toBe('vencido');
		expect(estadoMio(c({ bloqueada: true }), 0, hoy)).toBe('bloqueado');
		expect(estadoMio(c({ resultado: 'aprobado', fecha_limite: '2026-01-01' }), 100, hoy)).toBe('completado');
		expect(estadoMio(c({ resultado: 'desaprobado' }), 100, hoy)).toBe('desaprobado');
	});

	it('valida la planificación', () => {
		const acts = armarActividades({ ...base, actividades: [] });
		expect(validarPlanificacion([horarioNuevo(1), horarioNuevo(3)], acts)).toBeNull();
		expect(validarPlanificacion([{ ...horarioNuevo(), hasta: '18:00' }], acts)).toMatch(/posterior/);
		expect(validarPlanificacion([{ ...horarioNuevo(), desde: '' }], acts)).toMatch(/Completa/);
		expect(validarPlanificacion([horarioNuevo(2), horarioNuevo(2)], acts)).toMatch(/mismo día/);
		expect(validarPlanificacion([], [...acts, actividadPropia()])).toMatch(/nombre de la actividad 3/);
		expect(validarPlanificacion([], [{ ...acts[0], fecha_programada: '2026-12-25', fecha_limite: '2026-12-24' }])).toMatch(/anterior/);
	});

	it('agrega «Evaluación final» si el curso la pide, una sola vez', () => {
		const sin = armarActividades({ ...base, actividades: [], fecha_limite: '2027-01-15', curso: { requiere_evaluacion: false } });
		expect(sin).toHaveLength(2);
		const con = armarActividades({ ...base, actividades: [], fecha_limite: '2027-01-15', curso: { requiere_evaluacion: true } });
		expect(con.at(-1)).toMatchObject({ id_leccion: null, titulo: EVALUACION_FINAL, fecha_limite: '2027-01-15', hecha: false });
		const guardada = armarActividades({ ...base, fecha_limite: '2027-01-15', curso: { requiere_evaluacion: true }, actividades: [{ id_leccion: null, titulo: 'Evaluación final', orden: 3, fecha_programada: null, fecha_limite: '2027-01-12', hecha_at: null }] });
		expect(guardada.filter((a) => a.titulo === EVALUACION_FINAL)).toHaveLength(1);
		expect(guardada.at(-1)?.fecha_limite).toBe('2027-01-12');
	});

	it('las hechas al abrir quedan marcadas para ocultarlas', () => {
		const acts = armarActividades({ ...base, actividades: [{ id_leccion: 10, titulo: null, orden: 1, fecha_programada: null, fecha_limite: null, hecha_at: '2026-12-20T10:00:00Z' }] });
		expect(acts.map((a) => !!a.hecha_antes)).toEqual([true, false]);
	});

	it('selector de mes y filtro por mes', () => {
		const m = opcionesMes('2026-09-22');
		expect(m[0]).toEqual({ value: '', label: 'Todos los meses' });
		expect(m.find((x) => x.value === '2026-09')?.label).toBe('Septiembre 2026');
		expect(m.find((x) => x.value === '2027-01')?.label).toBe('Enero 2027');
		expect(m.find((x) => x.value === '2026-03')?.label).toBe('Marzo 2026');
		const a = { fecha_programada: '2026-09-29', fecha_limite: '2026-10-02' };
		expect(enMes(a, '2026-09')).toBe(true);
		expect(enMes(a, '2026-10')).toBe(true);
		expect(enMes(a, '2026-11')).toBe(false);
		expect(enMes({ fecha_programada: null, fecha_limite: null }, '2026-11')).toBe(true);
		expect(enMes(a, '')).toBe(true);
	});

	it('fechas cortas', () => {
		expect(fechaMes('2026-09-22')).toBe('22 sep');
		expect(fechaMes('2026-09-30', true)).toBe('30 sep 2026');
		expect(fechaMes(null)).toBe('—');
	});
});
