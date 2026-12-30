import { describe, expect, it } from 'vitest';
import {
	avancePorProyecto,
	claseIngreso,
	finPeriodo,
	inicioPeriodo,
	mapaEntregas,
	metaDelPeriodo,
	moverPeriodo,
	periodosDelAnio,
	planAnual,
	porCobrarDelMes,
	realPeriodo,
	resumenTramos,
	tarjetas,
	tramoDe,
	validarMeta,
	type CuotaCobro,
	type IngresoMeta,
	type MetaIngreso,
	type ProyectoMeta
} from './metaCalculo';

const proy = (id: number, o: Partial<ProyectoMeta> = {}): ProyectoMeta => ({
	id_proyecto: id,
	nombre: `P${id}`,
	cliente: null,
	linea: 'obra',
	estado: 'venta_cerrada',
	precio_venta: 100000,
	fecha_venta: '2027-01-10',
	fecha_entrega: null,
	...o
});
let n = 0;
const ing = (fecha: string, categoria: string, monto: number, id_proyecto: number | null = 1, linea: IngresoMeta['linea'] = 'obra'): IngresoMeta => ({
	id_transaccion: ++n,
	fecha,
	categoria,
	monto,
	linea,
	id_proyecto
});
const meta = (periodicidad: MetaIngreso['periodicidad'], periodo_inicio: string, v: number[], linea: MetaIngreso['linea'] = 'obra'): MetaIngreso => ({
	id_meta: ++n,
	linea,
	periodicidad,
	periodo_inicio,
	ventas: v[0],
	adelantos: v[1],
	avance: v[2],
	entregados: v[3],
	observacion: null,
	usuario_registro: null,
	updated_at: null
});

describe('periodos', () => {
	it('inicio y fin de cada periodicidad', () => {
		expect(inicioPeriodo('2027-02-17', 'semanal')).toBe('2027-02-15'); // lunes
		expect(inicioPeriodo('2027-02-14', 'semanal')).toBe('2027-02-08'); // domingo → lunes anterior
		expect(finPeriodo('2027-02-15', 'semanal')).toBe('2027-02-21');
		expect(inicioPeriodo('2027-02-17', 'mensual')).toBe('2027-02-01');
		expect(finPeriodo('2027-02-01', 'mensual')).toBe('2027-02-28');
		expect(inicioPeriodo('2027-05-17', 'trimestral')).toBe('2027-04-01');
		expect(finPeriodo('2027-04-01', 'trimestral')).toBe('2027-06-30');
		expect(inicioPeriodo('2027-08-17', 'semestral')).toBe('2027-07-01');
		expect(finPeriodo('2027-07-01', 'semestral')).toBe('2027-12-31');
		expect(inicioPeriodo('2027-08-17', 'anual')).toBe('2027-01-01');
		expect(moverPeriodo('2027-12-01', 'mensual', 1)).toBe('2028-01-01');
		expect(moverPeriodo('2027-01-04', 'semanal', -1)).toBe('2026-12-28');
	});
	it('periodos del año', () => {
		expect(periodosDelAnio(2027, 'mensual')).toHaveLength(12);
		expect(periodosDelAnio(2027, 'trimestral')).toEqual(['2027-01-01', '2027-04-01', '2027-07-01', '2027-10-01']);
		const s = periodosDelAnio(2027, 'semanal');
		expect(s[0]).toBe('2027-01-04');
		expect(s.every((x) => x.startsWith('2027'))).toBe(true);
	});
});

describe('P5.1 real del periodo (C-13 a C-16)', () => {
	const proyectos = [
		proy(1),
		proy(2, { precio_venta: 50000, fecha_venta: '2027-01-20', fecha_entrega: '2027-01-25' }),
		proy(3, { linea: 'consultoria', precio_venta: 20000 }),
		proy(4, { estado: 'activo', precio_venta: 999 }), // venta no cerrada
		proy(5, { fecha_venta: '2026-12-31' }) // otro mes
	];
	const ingresos = [
		ing('2027-01-05', 'Adelanto', 30000, 1),
		ing('2027-01-15', 'Valorización', 10000, 1),
		ing('2027-01-16', 'Abonos', 2000, 1),
		ing('2027-01-20', 'Valorización', 5000, 2), // antes de la entrega → avance
		ing('2027-01-25', 'Valorización', 8000, 2), // el día de la entrega → entregado
		ing('2027-01-28', 'Abonos', 1000, 2), // después → entregado
		ing('2027-01-10', 'Honorarios', 4000, 3, 'consultoria'),
		ing('2027-01-10', 'Préstamo', 50000, null), // no cuenta
		ing('2027-02-01', 'Adelanto', 7000, 1) // otro mes
	];
	const r = realPeriodo(ingresos, proyectos, 'obra', '2027-01-01', '2027-01-31');
	it('cada concepto', () => {
		expect(r).toMatchObject({ ventas: 150000, adelantos: 30000, avance: 17000, entregados: 9000, total: 56000, proyectosVendidos: 2, proyectosEntregados: 1 });
	});
	it('la otra línea por separado', () => {
		expect(realPeriodo(ingresos, proyectos, 'consultoria', '2027-01-01', '2027-01-31')).toMatchObject({ ventas: 20000, avance: 4000, total: 4000 });
	});
	it('clase de un ingreso', () => {
		const e = mapaEntregas(proyectos);
		expect(claseIngreso({ fecha: '2027-01-24', categoria: 'Abonos', id_proyecto: 2 }, e)).toBe('avance');
		expect(claseIngreso({ fecha: '2027-01-25', categoria: 'Abonos', id_proyecto: 2 }, e)).toBe('entregado');
		expect(claseIngreso({ fecha: '2027-01-25', categoria: 'Adelanto', id_proyecto: 2 }, e)).toBe('adelanto');
		expect(claseIngreso({ fecha: '2027-01-25', categoria: 'Detracción', id_proyecto: 2 }, e)).toBeNull();
	});
	it('tarjetas con % de cumplimiento', () => {
		const t = tarjetas({ ventas: 300000, adelantos: 20000, avance: 0, entregados: 10000 }, r);
		expect(t.map((x) => x.pct)).toEqual([0.5, 1.5, null, 0.9, 56000 / 30000]);
		expect(t[4].meta).toBe(30000);
	});
});

describe('meta del periodo', () => {
	const metas = [
		meta('mensual', '2027-01-01', [100, 10, 20, 30]),
		meta('mensual', '2027-02-01', [200, 20, 40, 60]),
		meta('trimestral', '2027-04-01', [300, 30, 60, 90]),
		meta('mensual', '2027-01-01', [9, 9, 9, 9], 'consultoria')
	];
	it('propia', () => {
		const m = metaDelPeriodo(metas, 'obra', 'mensual', '2027-01-01');
		expect(m.origen).toBe('propia');
		expect(m.meta).toEqual({ ventas: 100, adelantos: 10, avance: 20, entregados: 30 });
		expect(m.fila?.id_meta).toBe(metas[0].id_meta);
	});
	it('trimestre sin meta propia = suma de las mensuales', () => {
		const m = metaDelPeriodo(metas, 'obra', 'trimestral', '2027-01-01');
		expect(m.origen).toBe('suma');
		expect(m.meta).toEqual({ ventas: 300, adelantos: 30, avance: 60, entregados: 90 });
	});
	it('mes sin meta propia = trimestral ÷ 3', () => {
		const m = metaDelPeriodo(metas, 'obra', 'mensual', '2027-05-01');
		expect(m.origen).toBe('prorrateo');
		expect(m.meta).toEqual({ ventas: 100, adelantos: 10, avance: 20, entregados: 30 });
	});
	it('ninguna', () => {
		expect(metaDelPeriodo(metas, 'obra', 'semanal', '2027-01-04').origen).toBe('ninguna');
	});
});

describe('C-17 % de avance por tramo', () => {
	it('límites de los tramos', () => {
		expect([0, 0.25, 0.2501, 0.5, 0.75, 0.76, 0.999, 1, 1.2].map(tramoDe)).toEqual(['t25', 't25', 't50', 't50', 't75', 't99', 't99', 'completo', 'completo']);
	});
	it('cobrado / monto de venta, solo en ejecución', () => {
		const proyectos = [proy(1), proy(2, { fecha_entrega: '2027-01-25' }), proy(3, { precio_venta: 40000 }), proy(4, { precio_venta: 0 })];
		const ingresos = [ing('2027-01-05', 'Adelanto', 30000, 1), ing('2027-01-15', 'Valorización', 30000, 1), ing('2027-01-15', 'Valorización', 39000, 3), ing('2027-03-01', 'Valorización', 1000, 3)];
		const lista = avancePorProyecto(ingresos, proyectos, 'obra', '2027-01-31');
		expect(lista.map((p) => [p.id_proyecto, p.tramo, p.porCobrar])).toEqual([
			[1, 't75', 40000],
			[3, 't99', 1000]
		]);
		const t = resumenTramos(lista);
		expect(t.find((x) => x.clave === 't75')).toMatchObject({ proyectos: 1, venta: 100000, porCobrar: 40000 });
		// después de la entrega el proyecto 2 ya no está en ejecución; al cortar antes, sí
		expect(avancePorProyecto(ingresos, proyectos, 'obra', '2027-01-20').map((p) => p.id_proyecto)).toContain(2);
	});
});

describe('plan anual y por cobrar', () => {
	const cuota = (id: number, fecha: string, monto: number, cobrado: boolean, id_proyecto: number | null = 1): CuotaCobro => ({ id_cobro: id, fecha, monto, cobrado, linea: 'obra', id_proyecto, proyecto: `P${id_proyecto}`, cliente: 'C', documento: 'F-1' });
	const cuotas = [cuota(1, '2027-03-05', 1000, true), cuota(2, '2027-03-20', 3000, false), cuota(3, '2027-03-25', 500, false), cuota(4, '2027-03-10', 800, false, 2)];
	it('cobros: programado vs cobrado por mes', () => {
		const p = planAnual('cobros', 2027, 'obra', [], [], [], cuotas);
		expect(p).toHaveLength(12);
		expect(p[2]).toMatchObject({ mes: '2027-03', meta: 5300, real: 1000 });
		expect(p[0].pct).toBeNull();
	});
	it('ingresos: meta mensual vs total real', () => {
		const p = planAnual('ingresos', 2027, 'obra', [meta('mensual', '2027-01-01', [0, 100, 100, 100])], [ing('2027-01-05', 'Adelanto', 150, 1)], [proy(1)], []);
		expect(p[0]).toMatchObject({ meta: 300, real: 150, pct: 0.5 });
	});
	it('por cobrar del mes agrupado por proyecto', () => {
		const l = porCobrarDelMes(cuotas, 'obra', '2027-03');
		expect(l.map((x) => [x.proyecto, x.cuotas, x.monto, x.proxima])).toEqual([
			['P1', 2, 3500, '2027-03-20'],
			['P2', 1, 800, '2027-03-10']
		]);
	});
});

describe('validarMeta', () => {
	it('reglas', () => {
		expect(validarMeta({ periodicidad: 'mensual', periodo_inicio: '2027-01-01', ventas: 1 })).toBeNull();
		expect(validarMeta({ periodicidad: 'mensual', periodo_inicio: '2027-01-02', ventas: 1 })).toMatch(/periodo/);
		expect(validarMeta({ periodicidad: 'mensual', periodo_inicio: '2027-01-01', ventas: -1 })).toMatch(/negativas/);
		expect(validarMeta({ periodicidad: 'mensual', periodo_inicio: '2027-01-01' })).toMatch(/al menos/);
	});
});
