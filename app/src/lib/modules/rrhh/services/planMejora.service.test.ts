import { describe, expect, it } from 'vitest';
import {
	avanceDe,
	avanceGeneral,
	conUnidad,
	continuarObjetivos,
	estadoObjetivo,
	faltantesEnvio,
	finPeriodo,
	historialObjetivo,
	mejoraEsperada,
	nombrePeriodo,
	objetivoVacio,
	proximaRevision,
	sumarMeses,
	textoPlazo,
	type Objetivo,
	type Plan
} from './planMejora.service';

const med = (fecha: string, valor: number, id = 0) => ({ id_medicion: id, id_objetivo: 1, fecha, valor, comentario: null, evidencia_url: null, usuario: null });
const obj = (x: Partial<Objetivo>): Objetivo => ({ ...objetivoVacio('2026-06'), objetivo: 'X', indicador: 'I', ...x });

// Los tres objetivos de la imagen "Seguimiento y avance" (corte al 22 jun 2026).
const planos = obj({ objetivo: 'Reducir observaciones en planos', valor_inicial: 10, meta: 2, mediciones: [med('2026-06-08', 8), med('2026-06-15', 6), med('2026-06-22', 4)] });
const entrega = obj({ objetivo: 'Reducir tiempo de entrega', valor_inicial: 8, meta: 4, mediciones: [med('2026-06-22', 6)] });
const revit = obj({ objetivo: 'Mejorar dominio de Revit', valor_inicial: 50, meta: 90, mediciones: [med('2026-06-22', 60)] });

describe('plan de mejora', () => {
	it('avance sirve si la meta baja o sube', () => {
		expect(avanceDe(4, 10, 2)).toBe(75);
		expect(avanceDe(6, 8, 4)).toBe(50);
		expect(avanceDe(60, 50, 90)).toBe(25);
		expect(avanceDe(12, 10, 2)).toBe(0); // empeoró: no baja de 0
		expect(avanceDe(1, 10, 2)).toBe(100); // superó la meta: tope 100
		expect(avanceGeneral([planos, entrega, revit])).toBe(50);
	});
	it('estado: en progreso / en riesgo / cumplido / vencido / sin avances', () => {
		expect(estadoObjetivo(planos, '2026-06-22')).toBe('en_progreso');
		expect(estadoObjetivo(entrega, '2026-06-22')).toBe('en_progreso');
		expect(estadoObjetivo(revit, '2026-06-22')).toBe('en_riesgo');
		expect(estadoObjetivo({ ...revit, mediciones: [med('2026-06-22', 95)] }, '2026-06-22')).toBe('cumplido');
		expect(estadoObjetivo(revit, '2026-07-01')).toBe('vencido');
		expect(estadoObjetivo({ ...revit, mediciones: [] }, '2026-06-10')).toBe('sin_medicion');
		expect(estadoObjetivo({ ...revit, mediciones: [] }, '2026-05-30')).toBe('por_iniciar');
	});
	it('próxima revisión según la frecuencia, sin pasar el plazo', () => {
		expect(proximaRevision(planos)).toBe('2026-06-29');
		expect(proximaRevision({ ...planos, frecuencia: 'quincenal' })).toBe('2026-06-30');
		expect(proximaRevision({ ...planos, mediciones: [] })).toBe('2026-06-08');
	});
	it('historial con el punto inicial', () => {
		expect(historialObjetivo(planos).map((h) => `${h.fecha.slice(8)}:${h.valor}:${h.avance}`)).toEqual(['01:10:0', '08:8:25', '15:6:50', '22:4:75']);
	});
	it('textos', () => {
		expect(nombrePeriodo('2026-06')).toBe('Junio 2026');
		expect(finPeriodo('2026-02')).toBe('2026-02-28');
		expect(sumarMeses('2026-12', 1)).toBe('2027-01');
		expect(textoPlazo('2026-06-01', '2026-06-30')).toBe('1 al 30 jun 2026');
		expect(textoPlazo('2026-05-15', '2026-06-30')).toBe('15 may al 30 jun 2026');
		expect(conUnidad(70, '%')).toBe('70 %');
		expect(conUnidad(10, 'observaciones por plano')).toBe('10 observaciones por plano');
		expect(mejoraEsperada({ valor_inicial: 70, meta: 95, unidad: '%' })).toBe('+25 puntos porcentuales');
		expect(mejoraEsperada({ valor_inicial: 10, meta: 2, unidad: 'observaciones por plano' })).toBe('−8 observaciones por plano');
	});
	it('envío: pide responsable y datos válidos', () => {
		expect(faltantesEnvio([])).toEqual(['al menos un objetivo']);
		expect(faltantesEnvio([obj({ valor_inicial: 5, meta: 5 })])[0]).toContain('distinta');
		expect(faltantesEnvio([obj({ valor_inicial: 5, meta: 8 })])[0]).toContain('responsable');
		expect(faltantesEnvio([obj({ valor_inicial: 5, meta: 8, id_responsable: 3 })])).toEqual([]);
	});
	it('continúa en el mes siguiente solo lo no cumplido, desde el último valor', () => {
		const anterior = { objetivos: [{ ...planos, id_objetivo: 7 }, { ...revit, id_objetivo: 8, mediciones: [med('2026-06-22', 90)] }] } as unknown as Plan;
		const sig = continuarObjetivos(anterior, '2026-07');
		expect(sig).toHaveLength(1);
		expect(sig[0]).toMatchObject({ objetivo: 'Reducir observaciones en planos', valor_inicial: 4, meta: 2, origen: 'anterior', origen_clave: 'obj:7', fecha_inicio: '2026-07-01', fecha_limite: '2026-07-31' });
	});
});
