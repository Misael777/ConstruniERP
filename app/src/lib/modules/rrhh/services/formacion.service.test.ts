import { describe, expect, it } from 'vitest';
import type { Personal } from '$lib/modules/personal/services/personal.service';
import {
	armarFilasAsignacion, avancePorRuta, bloqueadaPor, certificadosPorVencer, cumplePublico, cursoVacio, estadoAsignacion, etapaActual, filtrarAsignaciones, inicioPeriodo, kpisCursos, kpisSeguimiento,
	moverEtapa, porcentaje, reordenar, rutaVacia, siguienteCodigo, situacionEnRuta, textoRecordatorio, validarCurso, validarRuta, type Asignacion, type Avance, type Curso, type Etapa,
	PERSONAJES_BASE, leccionVacia, nivelNuevo, personajeDe, validarNiveles, xpCurso, xpNivel, type Nivel
} from './formacion.service';

const HOY = '2026-12-19';
const av = (orden: number, o: Partial<Avance> = {}): Avance => ({
	id_avance: orden, id_asignacion: 1, id_curso: orden, orden, requisito: orden > 1 ? orden - 1 : null, obligatoria: true, fecha_inicio: '2026-12-01', fecha_limite: '2026-12-30', resultado: 'pendiente',
	avance_pct: 0, nota: null, asistencia: null, intentos: 0, fecha_fin: null, certificado_url: null, certificado_vence: null, comentario: null, ...o
});
const ok = { resultado: 'aprobado', avance_pct: 100 } as const;
const as = (o: Partial<Asignacion> = {}): Asignacion => ({
	id_asignacion: 1, id_ruta: 1, titulo: 'Ruta A', id_personal: 1, fecha_inicio: '2026-12-01', fecha_limite: '2026-12-31', respetar_orden: true, id_responsable: null, recordatorio_dias: 3, origen: 'manual',
	completada_at: null, estado: 'activa', created_at: '', avances: [av(1), av(2)], ...o
});
const per = (o: Partial<Personal> = {}) => ({ id_personal: 1, nombres: 'María', apellidos: 'Quispe', numero_documento: '45678912', cargo: 'Analista contable', regimen: 'general', categoria: null, id_centro_costo: null, estado: 'activo', ...o }) as Personal;
const cur = (o: Partial<Curso>): Curso => ({ ...cursoVacio('CUR-001'), nombre: 'X', categoria: 'SST', id_curso: 1, horas: 4, costo: 10, estado: 'activo', estado_previo: null, ...o });

describe('formación', () => {
	it('código siguiente y tarjetas del catálogo', () => {
		expect(siguienteCodigo([])).toBe('CUR-001');
		expect(siguienteCodigo([{ codigo: 'CUR-007' }, { codigo: 'cur-012' }, { codigo: 'OTRO-99' }])).toBe('CUR-013');
		expect(kpisCursos([cur({}), cur({ tipo: 'externo', horas: 2.5 }), cur({ estado: 'borrador' })])).toEqual({ activos: 2, horas: 6.5, internos: 1, externos: 1 });
	});

	it('valida el curso', () => {
		const d = { ...cursoVacio('CUR-001'), nombre: 'Trabajo en altura', categoria: 'SST' };
		expect(validarCurso(d)).toBeNull();
		expect(validarCurso({ ...d, nombre: ' ' })).toMatch(/nombre/);
		expect(validarCurso({ ...d, horas: 0 })).toMatch(/duración/);
		expect(validarCurso({ ...d, nota_minima: 21 })).toMatch(/nota/);
		expect(validarCurso({ ...d, nota_minima: null, requiere_evaluacion: false })).toBeNull();
		expect(validarCurso({ ...d, vigencia_meses: null })).toBeNull();
		expect(validarCurso({ ...d, enlace: 'javascript:alert(1)' })).toMatch(/enlace/);
	});

	it('al mover o quitar etapas no quedan requisitos hacia adelante', () => {
		const e = (orden: number, requisito: number | null): Etapa => ({ id_curso: orden * 10, orden, dia_inicio: 1, dia_fin: 2, requisito, obligatoria: true });
		const l = [e(1, null), e(2, 1), e(3, 2)];
		expect(moverEtapa(l, 2, -1).map((x) => [x.id_curso, x.orden, x.requisito])).toEqual([[10, 1, null], [30, 2, null], [20, 3, 1]]);
		expect(reordenar([l[0], l[2]]).map((x) => [x.id_curso, x.orden, x.requisito])).toEqual([[10, 1, null], [30, 2, null]]);
		expect(moverEtapa(l, 0, -1)).toBe(l);
	});

	it('valida la ruta: borrador incompleto sí, publicar exige cursos activos dentro del plazo', () => {
		const r = { ...rutaVacia(), nombre: 'Inducción' };
		const cursos = new Map([[1, { nombre: 'SST', estado: 'activo' as const }], [2, { nombre: 'Excel', estado: 'borrador' as const }]]);
		const e = (id: number, fin: number): Etapa => ({ id_curso: id, orden: 1, dia_inicio: 1, dia_fin: fin, requisito: null, obligatoria: true });
		expect(validarRuta(r, [], cursos, false)).toBeNull();
		expect(validarRuta(r, [], cursos, true)).toMatch(/al menos un curso/);
		expect(validarRuta(r, [e(1, 30)], cursos, true)).toBeNull();
		expect(validarRuta(r, [e(1, 31)], cursos, false)).toMatch(/después del plazo/);
		expect(validarRuta(r, [e(2, 5)], cursos, true)).toMatch(/no está activo/);
	});

	it('avance y estado de la asignación', () => {
		expect(porcentaje(as())).toBe(0);
		expect(porcentaje(as({ avances: [av(1, ok), av(2, { resultado: 'en_curso', avance_pct: 50 })] }))).toBe(75);
		expect(porcentaje(as({ avances: [av(1, ok), av(2, { obligatoria: false })], completada_at: HOY }))).toBe(100);
		expect(estadoAsignacion(as(), HOY)).toBe('al_dia'); // faltan 12 días
		expect(estadoAsignacion(as({ fecha_limite: '2026-12-25' }), HOY)).toBe('en_riesgo');
		expect(estadoAsignacion(as({ fecha_limite: '2026-12-26' }), HOY)).toBe('al_dia'); // 7 días exactos
		expect(estadoAsignacion(as({ fecha_limite: '2026-12-25', avances: [av(1, ok), av(2, { avance_pct: 90 })] }), HOY)).toBe('al_dia');
		expect(estadoAsignacion(as({ fecha_limite: '2026-12-18' }), HOY)).toBe('vencido');
		expect(estadoAsignacion(as({ fecha_limite: HOY }), HOY)).toBe('en_riesgo');
		expect(estadoAsignacion(as({ fecha_limite: '2026-12-18', completada_at: '2026-12-10' }), HOY)).toBe('completado');
	});

	it('etapa actual y bloqueo por requisito', () => {
		const a = as();
		expect(etapaActual(a)?.orden).toBe(1);
		expect(bloqueadaPor(a, a.avances[1])).toBe(1);
		expect(bloqueadaPor({ ...a, respetar_orden: false }, a.avances[1])).toBeNull();
		expect(etapaActual(as({ avances: [av(1, ok), av(2)] }))?.orden).toBe(2);
	});

	it('seguimiento: el periodo solo recorta lo completado', () => {
		const filas = armarFilasAsignacion(
			[as({ fecha_inicio: '2025-01-01', fecha_limite: '2025-02-01' }), as({ id_asignacion: 2, completada_at: '2026-09-30' }), as({ id_asignacion: 3, completada_at: '2026-12-02' }), as({ id_asignacion: 4, id_personal: 99 })],
			[per()], new Map(), new Map([[1, { nombre: 'SST' }]]), HOY
		);
		expect(filas).toHaveLength(3); // sin ficha no se muestra
		expect(filas[0].etapa).toBe('1. SST');
		expect(inicioPeriodo('trimestre', HOY)).toBe('2026-10-01');
		const base = { ruta: '', area: '', estado: '', periodo: 'trimestre' };
		expect(filtrarAsignaciones(filas, base, HOY).map((f) => f.a.id_asignacion)).toEqual([1, 3]);
		expect(filtrarAsignaciones(filas, { ...base, periodo: '', q: 'quispe MARIA' }, HOY)).toHaveLength(3);
		const k = kpisSeguimiento(filas, HOY);
		expect([k.activas, k.cumplimiento, k.porEstado.vencido, k.completadasMes]).toEqual([1, 67, 1, 1]);
		expect(kpisSeguimiento(filas, HOY, new Set([1])).cumplimiento).toBeNull(); // la ruta 1 es opcional
		expect(avancePorRuta(filas)).toEqual([{ titulo: 'Ruta A', pct: 67, n: 3 }]);
	});

	it('certificados por vencer: cuenta el último de cada persona y curso', () => {
		const c = (fecha_fin: string, certificado_vence: string, id_curso = 1) => ({ id_personal: 1, id_curso, fecha_fin, certificado_vence });
		expect(certificadosPorVencer([c('2025-12-25', '2026-12-25')], HOY)).toBe(1);
		expect(certificadosPorVencer([c('2025-12-25', '2026-12-25'), c('2026-12-10', '2027-12-10')], HOY)).toBe(0);
		expect(certificadosPorVencer([c('2025-12-10', '2026-12-10'), c('2026-01-19', '2027-01-19', 2)], HOY)).toBe(0);
	});

	it('público objetivo, quienes ya la tienen y texto del recordatorio', () => {
		expect(cumplePublico({ area: 'Corporativo', cargo: 'analista contable ', id_centro_costo: null }, per(), new Map())).toBe(true);
		expect(cumplePublico({ area: 'Obra', cargo: null, id_centro_costo: null }, per(), new Map())).toBe(false);
		expect([...situacionEnRuta([as(), as({ id_personal: 2, completada_at: HOY }), as({ id_personal: 3, estado: 'baja' }), as({ id_personal: 4, id_ruta: 2 })], 1)]).toEqual([[1, 'en_curso'], [2, 'completada']]);
		expect(textoRecordatorio(0, 3)).toMatch(/No se envió/);
		expect(textoRecordatorio(1, 3)).toMatch(/1 de 3/);
	});

	it('niveles y lecciones: XP, personaje y validación (diseño «Editar curso», 22/12/2026)', () => {
		const L = (tipo: 'video' | 'practica' | 'quiz', titulo: string, xp: number) => ({ ...leccionVacia(tipo), titulo, xp });
		const n1: Nivel = { titulo: 'Fundamentos Lean', descripcion: null, personaje: '/snoopy-casco.webp', personaje_nombre: 'Snoopy constructor', lecciones: [L('video', 'Qué es Lean', 30), L('practica', 'Mapa de valor', 40), L('quiz', 'Repaso', 30)] };
		const n2: Nivel = { titulo: 'Last Planner System', descripcion: null, personaje: 'https://drive.google.com/file/d/abc/view', personaje_nombre: 'Ingeniero', lecciones: [L('video', 'Planificación semanal', 30), L('practica', 'Identificar restricciones', 70), L('quiz', 'Verifica lo aprendido', 50)] };
		expect(xpNivel(n1)).toBe(100);
		expect(xpNivel(n2)).toBe(150);
		expect(xpCurso([n1, n2])).toBe(250);
		expect(leccionVacia('quiz').xp).toBe(50);
		// Con «cambiar de personaje» cada nivel muestra el suyo; sin él, todos el del primer nivel.
		expect(personajeDe([n1, n2], 1, true).nombre).toBe('Ingeniero');
		expect(personajeDe([n1, n2], 1, false).nombre).toBe('Snoopy constructor');
		expect(personajeDe([], 0, true)).toEqual(PERSONAJES_BASE[0]);
		expect(nivelNuevo([n1, n2]).personaje_nombre).toBe('Ingeniero');
		expect(validarNiveles([n1, n2])).toBeNull();
		expect(validarNiveles([{ ...n1, titulo: ' ' }])).toMatch(/nivel 1/);
		expect(validarNiveles([{ ...n1, lecciones: [L('video', '', 10)] }])).toMatch(/lección 1 del nivel «Fundamentos Lean»/);
		expect(validarNiveles([{ ...n1, lecciones: [L('video', 'A', 1001)] }])).toMatch(/0 a 1000/);
		expect(validarNiveles([{ ...n1, lecciones: [L('video', 'A', 5.5)] }])).toMatch(/entero/);
		expect(validarNiveles([{ ...n1, lecciones: [{ ...L('video', 'A', 5), enlace: 'drive/archivo' }] }])).toMatch(/http/);
		expect(validarNiveles([{ ...n1, lecciones: [{ ...L('video', 'A', 5), duracion_min: 0 }] }])).toMatch(/1 a 600/);
		expect(validarNiveles(Array.from({ length: 21 }, () => n1))).toMatch(/20 niveles/);
	});
});
