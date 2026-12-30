import { describe, expect, it } from 'vitest';
import { requerimiento, sumaLineas } from './liquidez';

const l = (...montos: number[]) => montos.map((monto, i) => ({ texto: `L${i}`, monto }));

describe('P4.1 requerimiento mensual de liquidez (mes armado a mano)', () => {
	const base = { personal: 19950, otrosFijos: 9500, variables: 4000, inversiones: l(2000, 1000), deudas: l(1500, 3750.5), bancos: l(30000, 5000), cobros: l(4000) };
	const r = requerimiento(base);
	it('cada tarjeta y el total', () => {
		expect(r).toMatchObject({ fijos: 29450, variables: 4000, inversiones: 3000, deudas: 5250.5, total: 41700.5 });
	});
	it('disponible, cobertura y brecha', () => {
		expect(r.disponible).toBe(39000);
		expect(r.cobertura).toBeCloseTo(39000 / 41700.5);
		expect(r.brecha).toBe(2700.5);
		expect(r.excedente).toBe(0);
		expect(r.nivel).toBe('deficit');
	});
	it('ajustado (cubre con menos de 10% de margen) y cubierto', () => {
		expect(requerimiento({ ...base, cobros: l(9000) }).nivel).toBe('ajustado');
		const c = requerimiento({ ...base, bancos: l(100000) });
		expect(c.nivel).toBe('cubierto');
		expect(c.excedente).toBe(104000 - 41700.5);
		expect(c.brecha).toBe(0);
	});
	it('sin nada que cubrir', () => {
		const v = requerimiento({ personal: 0, otrosFijos: 0, variables: 0, inversiones: [], deudas: [], bancos: l(10), cobros: [] });
		expect(v.cobertura).toBeNull();
		expect(v.nivel).toBe('sin_requerimiento');
	});
	it('suma de líneas redondea a céntimos', () => expect(sumaLineas(l(0.1, 0.2))).toBe(0.3));
});
