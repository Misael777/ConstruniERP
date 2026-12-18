import { describe, expect, it } from 'vitest';
import {
	distribucionPorTipo,
	ejecucionPrograma,
	eventosCalendario,
	kpisBonos,
	nombrePeriodoMes,
	periodoPrograma,
	programaVigente,
	puedeCorregirBono,
	sumarMesesPeriodo,
	sumarPor,
	validarBono,
	validarPrograma,
	type Bono,
	type ProgramaBono
} from './bonos.service';

const bono = (o: Partial<Bono>): Bono =>
	({
		id_bono: 1, id_personal: 1, id_programa: null, tipo: 'desempeno', id_centro_costo: null, periodo: '2026-05', monto: 100, motivo: null,
		solicitado_por: null, fecha_solicitud: '2026-05-10', estado: 'aprobado', revisado_por: null, fecha_revision: null, comentario_revision: null,
		fecha_pago_programada: null, fecha_pago: null, referencia_pago: null, created_at: '', personal: null, programa: null, centro: null, ...o
	}) as Bono;
const programa = (o: Partial<ProgramaBono>): ProgramaBono =>
	({ id_programa: 1, nombre: 'P', tipo: 'desempeno', descripcion: null, criterio: null, periodicidad: 'mensual', fecha_inicio: '2026-05-01', fecha_fin: '2026-05-31', presupuesto: 1000, monto_referencial: null, id_centro_costo: null, estado: 'activo', created_at: '', centro: null, ...o }) as ProgramaBono;

describe('bonos', () => {
	it('corregir o anular: cada persona solo lo suyo; quien aprueba, todo', () => {
		const mio = bono({ estado: 'pendiente', creado_por: 'yo' });
		expect(puedeCorregirBono(mio, 'yo', false)).toBe(true);
		expect(puedeCorregirBono({ ...mio, estado: 'rechazado' }, 'yo', false)).toBe(true);
		expect(puedeCorregirBono(mio, 'otro', false)).toBe(false);
		expect(puedeCorregirBono(mio, 'otro', true)).toBe(true);
		// Solicitud antigua sin autor: solo quien aprueba.
		expect(puedeCorregirBono({ ...mio, creado_por: null }, null, false)).toBe(false);
		expect(puedeCorregirBono({ ...mio, estado: 'aprobado' }, 'yo', true)).toBe(false);
	});
	it('periodos y programas', () => {
		expect(nombrePeriodoMes('2026-05')).toBe('Mayo 2026');
		expect(sumarMesesPeriodo('2026-01', -1)).toBe('2025-12');
		expect(sumarMesesPeriodo('2026-12', 1)).toBe('2027-01');
		expect(periodoPrograma({ periodicidad: 'mensual', fecha_inicio: '2026-05-01', fecha_fin: null })).toBe('Mayo 2026');
		expect(periodoPrograma({ periodicidad: 'trimestral', fecha_inicio: '2026-04-01', fecha_fin: null })).toBe('Q2 2026');
		expect(periodoPrograma({ periodicidad: 'semestral', fecha_inicio: '2026-07-01', fecha_fin: null })).toBe('S2 2026');
		expect(periodoPrograma({ periodicidad: 'anual', fecha_inicio: '2026-01-01', fecha_fin: null })).toBe('2026');
		expect(periodoPrograma({ periodicidad: 'unico', fecha_inicio: '2026-05-01', fecha_fin: '2026-05-15' })).toBe('01/05/2026 - 15/05/2026');
		expect(programaVigente(programa({}), '2026-05-20')).toBe(true);
		expect(programaVigente(programa({}), '2026-06-01')).toBe(false);
		expect(programaVigente(programa({ estado: 'pausado' }), '2026-05-20')).toBe(false);
	});

	it('ejecución del programa', () => {
		const bonos = [bono({ id_programa: 1, monto: 300 }), bono({ id_programa: 1, monto: 450, estado: 'pagado' }), bono({ id_programa: 1, monto: 99, estado: 'pendiente' }), bono({ id_programa: 1, monto: 50, estado: 'rechazado' }), bono({ id_programa: 2, monto: 1000 })];
		expect(ejecucionPrograma(programa({}), bonos)).toEqual({ ejecutado: 750, pendiente: 99, avance: 75, disponible: 250 });
		expect(ejecucionPrograma(programa({ presupuesto: 0 }), bonos).avance).toBeNull();
	});

	it('indicadores del mes', () => {
		const bonos = [
			bono({ id_personal: 1, monto: 1000 }),
			bono({ id_personal: 1, monto: 500, estado: 'pagado' }),
			bono({ id_personal: 2, monto: 500 }),
			bono({ id_personal: 3, monto: 9, estado: 'pendiente' }),
			bono({ id_personal: 4, monto: 9, estado: 'rechazado' }),
			bono({ id_personal: 1, monto: 1000, periodo: '2026-04', fecha_solicitud: '2026-04-02' })
		];
		const k = kpisBonos(bonos, [programa({}), programa({ id_programa: 2, estado: 'baja' })], '2026-05', '2026-05-20');
		expect(k.total).toBe(2000);
		expect(k.totalVar).toBe(100);
		expect(k.beneficiados).toBe(2);
		expect(k.aprobados).toBe(3);
		expect(k.pendientes).toBe(1);
		expect(k.programas).toBe(1);
	});

	it('distribución, ranking y calendario', () => {
		const bonos = [bono({ tipo: 'metas', monto: 300 }), bono({ tipo: 'desempeno', monto: 100 }), bono({ tipo: 'desempeno', monto: 600, id_personal: 2 })];
		const d = distribucionPorTipo(bonos);
		expect(d.map((x) => [x.value, x.monto, x.pct])).toEqual([['desempeno', 700, 70], ['metas', 300, 30]]);
		expect(sumarPor(bonos, (b) => b.id_personal).map((x) => [x.clave, x.monto, x.cantidad])).toEqual([[2, 600, 1], [1, 400, 2]]);
		const cal = eventosCalendario(
			[bono({ fecha_pago_programada: '2026-05-30' }), bono({ estado: 'pendiente', fecha_solicitud: '2026-05-12' }), bono({ estado: 'pagado', fecha_pago: '2026-05-12' }), bono({ estado: 'pagado', fecha_pago: '2026-06-01' })],
			'2026-05'
		);
		expect([...cal.keys()].sort()).toEqual(['2026-05-12', '2026-05-30']);
		expect([...cal.get('2026-05-12')!].sort()).toEqual(['pagado', 'pendiente']);
	});

	it('validaciones', () => {
		const b = { id_personal: 1, id_programa: null, tipo: 'desempeno' as const, id_centro_costo: null, periodo: '2026-05', monto: 100, motivo: null, fecha_pago_programada: null };
		expect(validarBono(b)).toBeNull();
		expect(validarBono({ ...b, id_personal: 0 })).toMatch(/colaborador/);
		expect(validarBono({ ...b, monto: 0 })).toMatch(/mayor/);
		expect(validarBono({ ...b, periodo: '2026-13' })).toMatch(/periodo/);
		const p = { nombre: 'X', tipo: 'metas' as const, descripcion: null, criterio: null, periodicidad: 'mensual' as const, fecha_inicio: '2026-05-01', fecha_fin: '2026-04-30', presupuesto: 0, monto_referencial: null, id_centro_costo: null };
		expect(validarPrograma(p)).toMatch(/anterior/);
		expect(validarPrograma({ ...p, fecha_fin: null })).toBeNull();
		expect(validarPrograma({ ...p, nombre: ' ' })).toMatch(/nombre/);
	});
});
