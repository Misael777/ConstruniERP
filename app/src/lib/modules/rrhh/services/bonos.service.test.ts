import { describe, expect, it } from 'vitest';
import {
	detalleBono,
	estadoBono,
	montoDe,
	pendientesDeEntrega,
	porModalidad,
	rankingColaboradores,
	resumenMes,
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
		modalidad: 'monetario', tipo_incentivo: 'transferencia', detalle: null, cantidad: 1, valor_unitario: 100, fecha_vencimiento: null, lote: null,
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
		const b = {
			id_personal: 1, id_programa: null, tipo: 'desempeno' as const, id_centro_costo: null, periodo: '2026-05', motivo: null, fecha_pago_programada: '2026-05-26',
			modalidad: 'especie' as const, tipo_incentivo: 'vale_supermercado' as const, detalle: null, cantidad: 1, valor_unitario: 100, fecha_vencimiento: '2026-06-30'
		};
		expect(validarBono(b)).toBeNull();
		expect(montoDe({ cantidad: 3, valor_unitario: 33.335 })).toBe(100.01);
		expect(validarBono({ ...b, id_personal: 0 })).toMatch(/beneficiario/);
		expect(validarBono({ ...b, valor_unitario: 0 })).toMatch(/mayor/);
		expect(validarBono({ ...b, cantidad: 0 })).toMatch(/cantidad/);
		expect(validarBono({ ...b, cantidad: 1.5 })).toMatch(/cantidad/);
		expect(validarBono({ ...b, periodo: '2026-13' })).toMatch(/periodo/);
		expect(validarBono({ ...b, tipo_incentivo: 'transferencia' })).toMatch(/tipo de incentivo/);
		expect(validarBono({ ...b, fecha_vencimiento: '2026-05-01' })).toMatch(/vencimiento/);
		expect(validarBono({ ...b, modalidad: 'monetario', tipo_incentivo: 'transferencia' })).toMatch(/vencimiento/);
		expect(validarBono({ ...b, modalidad: 'beneficio', tipo_incentivo: 'curso', fecha_vencimiento: null })).toMatch(/Describe/);
		expect(validarBono({ ...b, modalidad: 'beneficio', tipo_incentivo: 'curso', fecha_vencimiento: null, detalle: 'Curso de Revit' })).toBeNull();
		const p = { nombre: 'X', tipo: 'metas' as const, descripcion: null, criterio: null, periodicidad: 'mensual' as const, fecha_inicio: '2026-05-01', fecha_fin: '2026-04-30', presupuesto: 0, monto_referencial: null, id_centro_costo: null };
		expect(validarPrograma(p)).toMatch(/anterior/);
		expect(validarPrograma({ ...p, fecha_fin: null })).toBeNull();
		expect(validarPrograma({ ...p, nombre: ' ' })).toMatch(/nombre/);
	});

	it('modalidades: detalle, estado, resumen y ranking (valores del diseño)', () => {
		expect(detalleBono({ tipo_incentivo: 'transferencia', detalle: null, cantidad: 1, valor_unitario: 500 })).toBe('Transferencia de S/ 500');
		expect(detalleBono({ tipo_incentivo: 'vale_supermercado', detalle: null, cantidad: 1, valor_unitario: 100 })).toBe('Vale de supermercado de S/ 100');
		expect(detalleBono({ tipo_incentivo: 'vale_otro', detalle: null, cantidad: 2, valor_unitario: 50 })).toBe('2 vales de S/ 50');
		expect(detalleBono({ tipo_incentivo: 'curso', detalle: 'Curso de Revit', cantidad: 1, valor_unitario: 400 })).toBe('Curso de Revit');
		expect(estadoBono({ estado: 'pagado', modalidad: 'especie' }).texto).toBe('Entregado');
		expect(estadoBono({ estado: 'pagado', modalidad: 'beneficio' }).texto).toBe('Otorgado');
		expect(estadoBono({ estado: 'borrador', modalidad: 'monetario' }).texto).toBe('Borrador');

		const xs: Bono[] = [];
		let id = 1;
		for (let i = 0; i < 24; i++) xs.push(bono({ id_bono: id++, id_personal: (i % 10) + 1, monto: 500, valor_unitario: 500 }));
		for (let i = 0; i < 20; i++) xs.push(bono({ id_bono: id++, id_personal: (i % 10) + 1, modalidad: 'especie', tipo_incentivo: 'vale_supermercado', monto: 100, valor_unitario: 100, estado: 'pagado' }));
		for (let i = 0; i < 5; i++) xs.push(bono({ id_bono: id++, id_personal: 20 + i, modalidad: 'especie', tipo_incentivo: 'regalo', monto: 240, valor_unitario: 240 }));
		for (let i = 0; i < 3; i++) xs.push(bono({ id_bono: id++, id_personal: 30 + i, modalidad: 'beneficio', tipo_incentivo: 'capacitacion', detalle: 'Revit', monto: 400, valor_unitario: 400 }));
		xs.push(bono({ id_bono: id++, estado: 'pendiente', monto: 999 }), bono({ id_bono: id++, estado: 'borrador', monto: 999 }), bono({ id_bono: id++, estado: 'baja', monto: 999 }), bono({ id_bono: id++, periodo: '2026-04' }));
		const r = resumenMes(xs, '2026-05');
		expect(r.costo).toBe(16400);
		expect(r.beneficiarios).toBe(18);
		expect(r.porAprobar).toBe(1);
		expect(r.entregasPendientes).toBe(24 + 5 + 3 + 1);
		const pm = porModalidad(xs, '2026-05');
		expect(pm.map((m) => m.monto)).toEqual([12000, 3200, 1200]);
		expect(pm[1].tipos.map((t) => [t.tipo.value, t.cantidad, t.monto])).toEqual([['vale_supermercado', 20, 2000], ['regalo', 5, 1200]]);
		expect(pm[2].tipos[0].cantidad).toBe(3);
		expect(pendientesDeEntrega([bono({ id_bono: 2, fecha_pago_programada: null }), bono({ id_bono: 3, fecha_pago_programada: '2026-05-27' }), bono({ id_bono: 4, estado: 'pagado' }), bono({ id_bono: 5, fecha_pago_programada: '2026-05-25' })]).map((b) => b.id_bono)).toEqual([5, 3, 2]);
		const rk = rankingColaboradores(xs.filter((b) => b.periodo === '2026-05'));
		expect(rk[0]).toMatchObject({ id_personal: 1, monto: 1700, cantidad: 5, modalidades: { monetario: 1500, especie: 200, beneficio: 0 } });
		expect(rk.some((x) => x.monto === 999)).toBe(false);
	});
});
