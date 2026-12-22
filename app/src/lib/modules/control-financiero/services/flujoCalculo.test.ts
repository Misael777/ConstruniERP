import { describe, expect, it } from 'vitest';
import * as f from './flujoCalculo';
import { CONCEPTOS, GRUPOS, REGLAS, type Ambito } from './flujoCatalogo';

let n = 0;
const tx = (fecha: string, tipo: string, categoria: string, monto: number, origen: number, destino: number): f.TransaccionFlujo => ({ id_transaccion: ++n, fecha, tipo, categoria, descripcion: null, monto, origen, destino });
const OBRA = 1;
const OTRA = 2;
const PROV = 8;
const CLIENTE = 9;
const datos = (txs: f.TransaccionFlujo[], ambito: Ambito = 'obra', cfg = f.SIN_CONFIGURACION, centros = [OBRA]): f.Datos => ({
	ambito,
	movs: f.clasificar(txs, new Set(centros), ambito, cfg),
	conceptos: f.conceptosDe(ambito, cfg),
	nombreCentro: (id) => `Centro ${id}`
});
const col = (desde: string, hasta: string): f.Columna => ({ titulo: '', detalle: '', desde, hasta });
const fila = (t: f.FilaTabla[], clave: string) => t.find((x) => x.clave === clave);

describe('interpretación de obra (hoja Ejemplos de la clienta)', () => {
	it.each([
		['Semana 07', 16232.48, 13190, 0, 'Excedente', 'quedaron S/ 3,042.48'],
		['Semana 08', 16298.66, 12398.66, 6400, 'Déficit', 'cubrieron los pagos de obra. Después de la salida de S/ 6,400.00 por cobro de utilidad, faltaron S/ 2,500.00'],
		['Semana 09', 0, 1058, 0, 'Déficit', 'no se registraron cobros. Las salidas sumaron S/ 1,058.00'],
		['Semana 12', 14960.22, 16390, 1004.3, 'Déficit', 'quedaron S/ 1,429.78 por debajo de los pagos de obra. Con la salida de S/ 1,004.30 por cobro de utilidad, el faltante subió a S/ 2,434.08'],
		['Equilibrio', 1000, 900, 100, 'Equilibrio', 'cubrieron exactamente las salidas de S/ 1,000.00'],
		['Déficit de operación', 800, 1000, 0, 'Déficit', 'quedaron S/ 200.00 por debajo']
	])('%s', (_, ingresos, egresos, utilidad, etiqueta, texto) => {
		const r = f.interpretarObra({ ingresos, egresos, utilidad, movimientos: 2 });
		expect(r.etiqueta).toBe(etiqueta);
		expect(r.mensaje).toContain(texto);
	});
	it('sin movimiento', () => expect(f.interpretarObra({ ingresos: 0, egresos: 0, utilidad: 0, movimientos: 0 }).etiqueta).toBe('Sin movimiento'));
});

describe('interpretación de consultoría (hoja Ejemplos de la clienta)', () => {
	it.each([
		['Cobros superan pagos', 12000, 8000, 0, 'Excedente', 'quedaron S/ 4,000.00', undefined],
		['Déficit con préstamo', 4000, 7000, 5000, 'Déficit', 'Faltaron S/ 3,000.00', 'El financiamiento aportó S/ 5,000.00 netos a la caja.'],
		['Pagos sin cobros', 0, 2500, 0, 'Déficit', 'se pagaron S/ 2,500.00', undefined],
		['Excedente con devolución', 9000, 6000, -4000, 'Excedente', 'quedaron S/ 3,000.00', 'Salieron S/ 4,000.00 netos por financiamiento.'],
		['Equilibrio', 3500, 3500, 0, 'Equilibrio', 'Se cobraron S/ 3,500.00', undefined],
		['Sin movimiento operativo', 0, 0, 2000, 'Sin movimiento', 'no hubo cobros ni pagos', 'El financiamiento aportó S/ 2,000.00 netos a la caja.'],
		['Déficit sin financiamiento', 2500, 3200, 0, 'Déficit', 'Faltaron S/ 700.00', undefined]
	])('%s', (_, cobros, pagos, financiamiento, etiqueta, texto, nota) => {
		const r = f.interpretarConsultoria({ cobros, pagos, financiamiento, movimientos: cobros + pagos > 0 ? 1 : 0 });
		expect([r.etiqueta, r.nota]).toEqual([etiqueta, nota]);
		expect(r.mensaje).toContain(texto);
	});
});

describe('semanas', () => {
	it('obra: la semana 1 es la del inicio (ejemplo del ticket, 26/01) y va de lunes a domingo', () => {
		const [b] = f.bloquesObra('2026-01-26', ['2026-02-27'], '2026-02-27');
		expect([b.semanas[0].desde, b.semanas[0].hasta, b.semanas[1].desde, b.semanas[1].hasta]).toEqual(['2026-01-26', '2026-02-01', '2026-02-02', '2026-02-08']);
	});
	it('obra: si inicia a mitad de semana arranca el lunes, y lo anterior queda en semanas 0, −1…', () => {
		const b = f.bloquesObra('2026-01-28', ['2026-01-10'], '2026-01-28');
		expect(b).toHaveLength(2);
		expect(b[1].semanas[0]).toMatchObject({ numero: 1, desde: '2026-01-26' });
		expect(b[0].semanas.map((s) => s.numero)).toEqual([-5, -4, -3, -2, -1, 0]);
		expect(b[0].semanas.find((s) => s.desde <= '2026-01-10' && s.hasta >= '2026-01-10')?.numero).toBe(-2);
	});
	it('obra sin movimientos ni fecha de inicio: una sola vista desde hoy', () => expect(f.bloquesObra(null, [], '2026-12-19')).toHaveLength(1));
	it('mes: solo los días del mes, sin huecos ni cruces', () => {
		const b = f.bloquesMes(['2026-01-05'], '2026-03-10');
		expect(b.map((x) => x.titulo)).toEqual(['Enero 2026', 'Febrero 2026', 'Marzo 2026']);
		expect(b[1].semanas.map((s) => [s.desde, s.hasta])).toEqual([
			['2026-02-01', '2026-02-01'],
			['2026-02-02', '2026-02-08'],
			['2026-02-09', '2026-02-15'],
			['2026-02-16', '2026-02-22'],
			['2026-02-23', '2026-02-28']
		]);
		expect(f.bloquesMes(['2025-12-31'], '2026-01-01').map((x) => x.clave)).toEqual(['2025-12', '2026-01']);
	});
});

describe('catálogo', () => {
	it.each(['obra', 'consultoria', 'corporativo'] as Ambito[])('%s: claves únicas, grupos reales y reglas hacia filas que existen', (a) => {
		const claves = CONCEPTOS[a].map((x) => x.clave);
		expect(new Set(claves).size).toBe(claves.length);
		for (const x of CONCEPTOS[a]) expect(GRUPOS[a].map((k) => k.clave)).toContain(x.grupo);
		for (const [, destino] of [...REGLAS[a].entrada, ...REGLAS[a].salida]) expect(claves).toContain(destino);
	});
});

describe('clasificación', () => {
	it('separa operación de financiamiento y no pierde montos', () => {
		const d = datos([
			tx('2026-02-02', 'ingreso', 'Valorización', 1000, CLIENTE, OBRA),
			tx('2026-02-03', 'egreso', 'Planilla', 300, OBRA, PROV),
			tx('2026-02-03', 'egreso', 'Otros', 50, OBRA, PROV),
			tx('2026-02-04', 'egreso', 'Utilidad', 100, OBRA, PROV),
			tx('2026-02-04', 'transferencia', 'Préstamo', 200, OBRA, OTRA),
			tx('2026-02-05', 'transferencia', 'Inyección', 80, OTRA, OBRA),
			tx('2026-02-05', 'egreso', 'Reembolso', 20, OBRA, PROV),
			tx('2026-02-05', 'ingreso', 'Adelanto', 999, CLIENTE, OTRA)
		]);
		expect(f.resumir(d, f.TODO)).toMatchObject({ ingresos: 1000, egresos: 350, utilidad: 100, saldo: 550, financiamiento: -140, movimientos: 4, todos: 7 });
		const t = f.tablaFlujo(d, [col('2026-02-02', '2026-02-08')]);
		expect(['ci_planillas', f.EGRESO_SIN_CLASIFICAR, 't_egr', 'final'].map((k) => fila(t, k)?.valores[0])).toEqual([300, 50, 350, 550]);
		expect(f.saldoVigente(d.movs, null)).toBe(410);
	});
	it('un pago asignado manda sobre la regla, la regla sobre el catálogo, y si la fila no existe vuelve a la habitual', () => {
		const a = tx('2026-02-02', 'egreso', 'Compras', 10, OBRA, PROV);
		const b = tx('2026-02-02', 'egreso', 'Compras', 20, OBRA, PROV);
		const p = tx('2026-02-02', 'egreso', 'Planilla', 30, OBRA, PROV);
		const cfg: f.Configuracion = {
			conceptos: [{ id_concepto: 5, clave: null, grupo: 'mat', nombre: 'Pintura', oculto: false }],
			reglas: [{ entrada: false, categoria: 'compras', concepto: 'c5' }],
			asignaciones: new Map([[b.id_transaccion, 'ci_caja_chica'], [p.id_transaccion, 'c99']])
		};
		expect(datos([a, b, p], 'obra', cfg).movs.map((m) => m.concepto)).toEqual(['c5', 'ci_caja_chica', 'ci_planillas']);
		// Un egreso no puede caer en una fila de ingresos.
		expect(datos([a], 'obra', { ...cfg, reglas: [], asignaciones: new Map([[a.id_transaccion, 'ing_venta']]) }).movs[0].concepto).toBe('mat_otros');
	});
	it('una fila oculta reaparece si tiene pagos', () => {
		const cfg: f.Configuracion = { ...f.SIN_CONFIGURACION, conceptos: ['ci_planillas', 'mat_acero'].map((clave, i) => ({ id_concepto: i + 1, clave, grupo: clave.split('_')[0], nombre: clave, oculto: true })) };
		const t = f.tablaFlujo(datos([tx('2026-02-02', 'egreso', 'Planilla', 5, OBRA, PROV)], 'obra', cfg), [col('2026-02-01', '2026-02-28')]);
		expect([!!fila(t, 'ci_planillas'), !!fila(t, 'mat_acero')]).toEqual([true, false]);
	});
	it('consultoría agrupada: lo que se presta entre sus propios centros no cuenta', () => {
		const t = [tx('2026-02-02', 'transferencia', 'Préstamo', 70, OBRA, OTRA)];
		expect(datos(t, 'consultoria', f.SIN_CONFIGURACION, [OBRA, OTRA]).movs).toHaveLength(0);
		expect(datos(t, 'consultoria').movs).toHaveLength(1);
	});
	it('corporativo: pagar una cuota es gasto, prestar a una obra es financiamiento y el resultado suma todo', () => {
		const d = datos(
			[tx('2026-02-02', 'egreso', 'Préstamo', 40, OBRA, PROV), tx('2026-02-02', 'transferencia', 'Préstamo', 60, OBRA, OTRA), tx('2026-02-02', 'transferencia', 'Inyección', 150, OTRA, OBRA)],
			'corporativo'
		);
		expect(d.movs.map((m) => m.naturaleza)).toEqual(['operativo', 'prestamo', 'inyeccion']);
		expect(fila(f.tablaFlujo(d, [col('2026-02-01', '2026-02-28')]), 'final')?.valores).toEqual([50]);
	});
});

describe('saldo de caja', () => {
	const txs = [
		tx('2026-02-02', 'ingreso', 'Adelanto', 0.1, CLIENTE, OBRA),
		tx('2026-02-09', 'ingreso', 'Adelanto', 0.2, CLIENTE, OBRA),
		tx('2026-02-10', 'egreso', 'Compras', 500, OBRA, PROV),
		tx('2026-02-16', 'transferencia', 'Préstamo', 700, OTRA, OBRA)
	];
	it('cada semana empieza con el cierre de la anterior y la última termina en el saldo vigente', () => {
		const d = datos(txs);
		const vigente = f.saldoVigente(d.movs, null);
		const t = f.tablaFinanciamiento(d, [col('2026-02-02', '2026-02-08'), col('2026-02-09', '2026-02-15'), col('2026-02-16', '2026-02-22')], vigente);
		expect(fila(t, 'inicial')!.valores).toEqual([0, 0.1, -499.7]);
		expect(fila(t, 'final')!.valores).toEqual([0.1, -499.7, 200.3]);
		expect(vigente).toBe(200.3);
	});
	it('con punto de corte manda el saldo declarado, como en el ERP', () => {
		const { movs } = datos(txs);
		const vigente = f.saldoVigente(movs, { fecha: '2026-02-10', monto: 1000 });
		expect(vigente).toBe(1700);
		expect(f.saldoAntesDe(movs, vigente, '2026-02-11')).toBe(1000);
	});
	it('una semana futura queda en blanco', () => {
		const t = f.tablaFinanciamiento(datos(txs), [{ ...col('2026-03-02', '2026-03-08'), futura: true }], 1);
		expect(fila(t, 'final')!.valores).toEqual([null]);
	});
});
