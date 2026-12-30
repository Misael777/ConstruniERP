import { describe, expect, it } from 'vitest';
import { ambitoDeCentro, nombreAmbito } from './ambito';

describe('ambitoDeCentro', () => {
	it('clasifica cada tipo de centro como Flujo y financiamiento', () => {
		expect(ambitoDeCentro('bolsa general')).toBe('corporativo');
		expect(ambitoDeCentro('consultoria')).toBe('consultoria');
		expect(ambitoDeCentro('proyecto', 'consultoria')).toBe('consultoria');
		expect(ambitoDeCentro('proyecto', 'obra')).toBe('obra');
		expect(ambitoDeCentro('proyecto', null)).toBe('obra');
		expect(ambitoDeCentro('obra')).toBe('obra');
		for (const t of ['empleado', 'cliente', 'proveedor', 'subcontratista', null, undefined]) expect(ambitoDeCentro(t)).toBeNull();
	});
	it('nombra el área', () => {
		expect(nombreAmbito('obra')).toBe('Obras');
		expect(nombreAmbito(null)).toBe('Sin área');
	});
});
