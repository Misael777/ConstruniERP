import { describe, expect, it } from 'vitest';
import { areaDeCentro, contratoActual, estadoFicha, profesionDe, tipoPersonal, type CentroInfo } from './resumenPersonal.service';

const centro = (id: number, tipo: string, tipo_venta: string | null = null): CentroInfo => ({
	id_centro_costo: id,
	codigo: `C${id}`,
	nombre: `Centro ${id}`,
	tipo,
	proyecto: tipo === 'proyecto' ? { nombre_proyecto: `Proyecto ${id}`, tipo_venta } : null
});

describe('resumenPersonal', () => {
	it('clasifica el tipo de personal y el área por el centro principal', () => {
		const centros = new Map([
			[1, centro(1, 'proyecto', 'construccion')],
			[2, centro(2, 'proyecto', 'consultoria')],
			[3, centro(3, 'bolsa general')]
		]);
		expect(tipoPersonal({ id_centro_costo: 1 }, centros)).toBe('obra');
		expect(tipoPersonal({ id_centro_costo: 2 }, centros)).toBe('consultoria');
		expect(tipoPersonal({ id_centro_costo: 3 }, centros)).toBe('corporativo');
		expect(tipoPersonal({ id_centro_costo: null }, centros)).toBe('corporativo');
		expect(areaDeCentro(centros.get(1))).toBe('Obra');
		expect(areaDeCentro(centros.get(2))).toBe('Consultoría');
		expect(areaDeCentro(centros.get(3))).toBe('Corporativo');
	});

	it('estado de la ficha según ingreso y cese', () => {
		expect(estadoFicha({ fecha_ingreso: '2026-01-01', fecha_cese: null }, '2026-12-17')).toBe('activo');
		expect(estadoFicha({ fecha_ingreso: '2026-01-01', fecha_cese: '2026-12-16' }, '2026-12-17')).toBe('cesado');
		expect(estadoFicha({ fecha_ingreso: '2026-12-20', fecha_cese: null }, '2026-12-17')).toBe('por_ingresar');
	});

	it('profesión por cargo', () => {
		const p = (cargo: string | null, regimen: any = 'general') => profesionDe({ cargo, regimen, categoria: null });
		expect(p('Ingeniero residente')).toBe('civiles');
		expect(p('Ingeniero estructural')).toBe('estructurales');
		expect(p('Ingeniero sanitario')).toBe('sanitarios');
		expect(p('Ingeniero electricista')).toBe('electricos');
		expect(p('Arquitecto proyectista')).toBe('arquitectos');
		expect(p('Asistente de arquitectura')).toBe('otros');
		expect(p('Topógrafo')).toBe('topografos');
		expect(p('Contador')).toBe('administrativos');
		expect(p('Operario fierrero')).toBe('obreros');
		expect(p(null, 'construccion_civil')).toBe('obreros');
	});

	it('contrato actual: el vigente que vence más tarde, o el último', () => {
		const c = (id: number, ini: string, fin: string | null) => ({ id_contrato: id, id_personal: 1, numero: null, fecha_inicio: ini, fecha_fin: fin });
		expect(contratoActual([c(1, '2026-01-01', '2026-06-30'), c(2, '2026-07-01', '2026-12-31')], '2026-12-17')?.id_contrato).toBe(2);
		expect(contratoActual([c(1, '2025-01-01', '2025-06-30'), c(2, '2025-07-01', '2025-12-31')], '2026-12-17')?.id_contrato).toBe(2);
		expect(contratoActual([], '2026-12-17')).toBeNull();
	});
});
