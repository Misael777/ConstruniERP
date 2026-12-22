import { describe, expect, it } from 'vitest';
import { cargoDesdeRecurso, combinarPorNombre, equipoDesdeRecurso } from './subcontratoCostos';

describe('Costos de personal y equipos (ticket #180)', () => {
	it('convierte recursos del catálogo', () => {
		expect(cargoDesdeRecurso({ nombre: 'Operario', unidad: 'hh', precio: 25 })).toEqual({ cargo: 'Operario', periodicidad: 'diaria', sueldo: 200, beneficios: 0 });
		expect(cargoDesdeRecurso({ nombre: 'Capataz', unidad: 'mes', precio: 4000 }).periodicidad).toBe('mensual');
		expect(equipoDesdeRecurso({ nombre: 'Retroexcavadora', unidad: 'hm', precio: 150 })).toEqual({ nombre: 'Retroexcavadora', unidad: 'hora', tarifa: 150 });
		expect(equipoDesdeRecurso({ nombre: 'Mezcladora', unidad: 'día', precio: 100 }).unidad).toBe('dia');
	});

	it('al importar no repite nombres y descarta filas vacías', () => {
		const r = combinarPorNombre([{ n: 'Operario', v: 1 }, { n: '', v: 0 }, { n: 'Peón', v: 2 }], [{ n: 'operario', v: 9 }], (x) => x.n);
		expect(r).toEqual([{ n: 'Peón', v: 2 }, { n: 'operario', v: 9 }]);
	});
});
