import { describe, expect, it } from 'vitest';
import type { Personal } from '$lib/modules/personal/services/personal.service';
import { armarFilas, datosRenovacion, filtrarContratos, kpisContratos, siguienteNumero, textoEstado, tipoDe, validarContrato, type Contrato, type DatosContrato } from './contratos.service';

const HOY = '2026-12-18';
const c = (o: Partial<Contrato>): Contrato => ({
	id_contrato: 1, id_personal: 1, numero: '001-2026', tipo: 'plazo_fijo', fecha_inicio: '2026-01-01', fecha_fin: '2027-06-30', firmado: true, fecha_firma: null,
	archivo_url: null, observacion: null, estado: 'activo', id_contrato_origen: null, usuario: null, created_at: '', ...o
});
const p = (o: Partial<Personal>) =>
	({ id_personal: 1, pin: '1', nombre: null, nombres: 'María', apellidos: 'Quispe', numero_documento: '45678912', cargo: 'Analista contable', regimen: 'general', categoria: null, id_centro_costo: null, fecha_ingreso: null, fecha_cese: null, ...o }) as Personal;
const estadoDe = (cs: Contrato[], ps = [p({})]) => Object.fromEntries(armarFilas(cs, ps, new Map(), HOY).map((f) => [f.c.id_contrato, textoEstado(f)]));

describe('contratos de empleados', () => {
	it('estado por fechas y firma, con el límite de 30 días', () => {
		expect(estadoDe([c({})])).toEqual({ 1: 'Vigente' });
		expect(estadoDe([c({ tipo: 'indefinido', fecha_fin: null })])).toEqual({ 1: 'Vigente' });
		expect(estadoDe([c({ fecha_fin: '2027-01-17' })])).toEqual({ 1: 'Vence en 30 días' });
		expect(estadoDe([c({ fecha_fin: '2027-01-18' })])).toEqual({ 1: 'Vigente' });
		expect(estadoDe([c({ fecha_fin: '2026-12-19' })])).toEqual({ 1: 'Vence en 1 día' });
		expect(estadoDe([c({ fecha_fin: HOY })])).toEqual({ 1: 'Vence hoy' });
		expect(estadoDe([c({ fecha_fin: '2026-12-17' })])).toEqual({ 1: 'Vencido' });
		expect(estadoDe([c({ firmado: false })])).toEqual({ 1: 'Por firmar' });
		expect(estadoDe([c({ fecha_inicio: '2027-01-01' })])).toEqual({ 1: 'Por iniciar' });
	});

	it('la renovación solo reemplaza al anterior cuando está firmada y sin dar de baja', () => {
		const viejo = c({ fecha_fin: '2026-12-10' });
		const nuevo = c({ id_contrato: 2, fecha_inicio: '2026-12-11', fecha_fin: '2027-12-10', id_contrato_origen: 1 });
		expect(estadoDe([viejo, nuevo])).toEqual({ 1: 'Renovado', 2: 'Vigente' });
		expect(estadoDe([viejo, { ...nuevo, firmado: false }])).toEqual({ 1: 'Vencido', 2: 'Por firmar' });
		expect(estadoDe([viejo, { ...nuevo, estado: 'baja' }])[1]).toBe('Vencido');
		expect(estadoDe([viejo, { ...nuevo, id_personal: 2 }])[1]).toBe('Vencido');
		expect(estadoDe([viejo, c({ id_contrato: 2, tipo: 'indefinido', fecha_fin: null })])[1]).toBe('Renovado');
		const f = armarFilas([viejo, { ...nuevo, firmado: false }], [p({})], new Map(), HOY).find((x) => x.c.id_contrato === 1)!;
		expect(f.renovacionPendiente?.id_contrato).toBe(2);
		// Por vencer con la renovación ya firmada: no pide acción.
		expect(estadoDe([c({ fecha_fin: '2026-12-31' }), c({ id_contrato: 2, fecha_inicio: '2027-01-01', fecha_fin: '2027-12-31' })])).toEqual({ 1: 'Vigente', 2: 'Por iniciar' });
	});

	it('el personal cesado no aparece como vencido y las fichas de baja no se muestran', () => {
		expect(estadoDe([c({ fecha_fin: '2026-10-31' })], [p({ fecha_cese: '2026-10-31' })])).toEqual({ 1: 'Terminado (cesado)' });
		expect(estadoDe([c({ id_personal: 9 })])).toEqual({});
	});

	it('tipo deducido de los contratos registrados desde la ficha', () => {
		expect(tipoDe({ tipo: null, fecha_fin: '2027-01-01' }, p({}))).toBe('plazo_fijo');
		expect(tipoDe({ tipo: null, fecha_fin: null }, p({}))).toBeNull();
		expect(tipoDe({ tipo: null, fecha_fin: '2027-01-01' }, p({ regimen: 'practicas_profesionales' }))).toBe('practicante');
	});

	it('indicadores, orden y filtros', () => {
		const filas = armarFilas(
			[c({}), c({ id_contrato: 2, id_personal: 2, fecha_fin: '2026-12-01' }), c({ id_contrato: 3, id_personal: 3, firmado: false, tipo: 'practicante' }), c({ id_contrato: 4, id_personal: 4, fecha_fin: '2027-01-02' })],
			[p({}), p({ id_personal: 2, nombres: 'José', apellidos: 'Huamán' }), p({ id_personal: 3, nombres: 'Ana' }), p({ id_personal: 4, nombres: 'Luz' })],
			new Map(), HOY
		);
		expect(kpisContratos(filas)).toEqual({ borradores: 0, vigentes: 1, porVencer: 1, vencidos: 1, porFirmar: 1 });
		expect(filas.map((f) => f.estado)).toEqual(['vencido', 'por_vencer', 'por_firmar', 'vigente']);
		const ids = (q: string, o = {}) => filtrarContratos(filas, { q, tipo: '', estado: '', area: '', ...o }).map((f) => f.c.id_contrato);
		expect(ids('huaman jose')).toEqual([2]);
		expect(ids('45678912')).toHaveLength(4);
		expect(ids('contable', { tipo: 'practicante' })).toEqual([3]);
		expect(ids('', { estado: 'vigente', area: 'Corporativo' })).toEqual([1]);
		expect(ids('', { area: 'Obra' })).toEqual([]);
	});

	it('número correlativo del año', () => {
		expect(siguienteNumero([{ numero: '014-2026' }, { numero: '099-2025' }, { numero: 'CT-200' }, { numero: null }], '2026')).toBe('015-2026');
		expect(siguienteNumero([], '2027')).toBe('001-2027');
	});

	it('validación', () => {
		const d: DatosContrato = { id_personal: 1, numero: '002-2026', tipo: 'plazo_fijo', fecha_inicio: '2026-01-01', fecha_fin: '2026-12-31', firmado: false, fecha_firma: null, archivo_url: null, observacion: '', id_contrato_origen: null };
		expect(validarContrato(d, [c({})])).toBeNull();
		expect(validarContrato({ ...d, id_personal: null }, [])).toMatch(/empleado/);
		expect(validarContrato({ ...d, numero: ' 001-2026 ' }, [c({})])).toMatch(/Ya existe/);
		expect(validarContrato({ ...d, numero: '001-2026' }, [c({})], 1)).toBeNull();
		expect(validarContrato({ ...d, fecha_fin: null }, [])).toMatch(/fecha de fin/);
		expect(validarContrato({ ...d, fecha_fin: '2025-12-31' }, [])).toMatch(/anterior/);
		expect(validarContrato({ ...d, tipo: 'indefinido', fecha_fin: null }, [])).toBeNull();
		expect(validarContrato({ ...d, firmado: true }, [])).toMatch(/firma/);
	});

	it('renovación: sigue al anterior, con la misma duración y por firmar', () => {
		const r = datosRenovacion({ c: c({ fecha_inicio: '2026-01-01', fecha_fin: '2026-12-31' }), tipo: 'plazo_fijo' }, [c({})], HOY);
		expect(r).toMatchObject({ fecha_inicio: '2027-01-01', fecha_fin: '2027-12-31', numero: '001-2027', firmado: false, id_contrato_origen: 1 });
		expect(datosRenovacion({ c: c({ fecha_fin: '2026-11-30' }), tipo: 'plazo_fijo' }, [], HOY).fecha_inicio).toBe(HOY);
	});
});
