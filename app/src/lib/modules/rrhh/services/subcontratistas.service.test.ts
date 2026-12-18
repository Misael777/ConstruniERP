import { describe, expect, it } from 'vitest';
import {
	calcularValorizacion,
	contratoPorVencer,
	contratoVigente,
	estadoVisible,
	pagosPorMes,
	puntajeEvaluacion,
	siguienteNumeroValorizacion,
	validarContrato,
	totalesSubcontrato,
	faltantesContrato,
	calcularFechaFin,
	textoPlazo,
	type DatosContrato
} from './subcontratistas.service';

const hoy = '2026-12-18';

describe('subcontratistas', () => {
	it('estado visible, vigente y por vencer', () => {
		expect(estadoVisible({ estado: 'activo', fecha_fin: '2026-12-17' }, hoy)).toBe('vencido');
		expect(estadoVisible({ estado: 'activo', fecha_fin: '2026-12-18' }, hoy)).toBe('activo');
		expect(estadoVisible({ estado: 'finalizado', fecha_fin: '2026-01-01' }, hoy)).toBe('finalizado');
		expect(contratoVigente({ estado: 'activo', fecha_fin: '2027-01-01' }, hoy)).toBe(true);
		expect(contratoPorVencer({ estado: 'activo', fecha_fin: '2027-01-17' }, hoy)).toBe(true); // 30 días
		expect(contratoPorVencer({ estado: 'activo', fecha_fin: '2027-01-18' }, hoy)).toBe(false); // 31 días
		expect(contratoPorVencer({ estado: 'resuelto', fecha_fin: '2026-12-20' }, hoy)).toBe(false);
	});

	it('valorización: amortiza adelanto, retiene garantía y descuenta penalidad', () => {
		expect(calcularValorizacion(10000, { adelanto_pct: 10, retencion_pct: 5 }, 300)).toEqual({ amortizacion: 1000, retencion: 500, penalidad: 300, neto: 8200 });
		expect(calcularValorizacion(100, { adelanto_pct: 0, retencion_pct: 0 }, 500).neto).toBe(0);
	});

	it('puntaje de evaluación y número de valorización', () => {
		expect(puntajeEvaluacion({ calidad: 90, plazo: 80, seguridad: 95, orden: 70 })).toBe(83.8);
		expect(siguienteNumeroValorizacion([{ id_subcontrato: 1, numero: 2 }, { id_subcontrato: 1, numero: 5 }, { id_subcontrato: 2, numero: 9 }], 1)).toBe(6);
		expect(siguienteNumeroValorizacion([], 3)).toBe(1);
	});

	it('pagos por mes (últimos 6)', () => {
		const r = pagosPorMes(
			[
				{ estado: 'pagada', fecha_pago: '2026-12-02', monto_neto: 100 },
				{ estado: 'pagada', fecha_pago: '2026-12-10', monto_neto: 50.5 },
				{ estado: 'aprobada', fecha_pago: null, monto_neto: 999 },
				{ estado: 'pagada', fecha_pago: '2026-07-01', monto_neto: 10 },
				{ estado: 'pagada', fecha_pago: '2026-06-30', monto_neto: 7 }
			],
			hoy
		);
		expect(r.map((x) => x.mes)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
		expect(r[5].monto).toBe(150.5);
		expect(r[0].monto).toBe(10);
	});

	it('valida el contrato', () => {
		const base: DatosContrato = {
			id_subcontratista: 1, id_centro_costo: null, numero: 'SC-1', tipo_contrato: 'servicio', modalidad_pago: 'partidas', fecha_inicio: '2026-01-01',
			fecha_fin: '2026-06-30', moneda: 'PEN', monto: 1000, incluye_igv: true, adelanto_pct: 10, retencion_pct: 5, penalidad_diaria: 0,
			supervisor: null, alcance: null, observacion: null, archivo_url: null, fecha_contrato: null, igv_pct: 18, forma_pago: null, garantia_pct: 0,
			valor_referencial: 0, partidas: [], planilla: [], duracion_meses: null, clase_contrato: 'ejecucion', plazo_ejecucion: 181,
			plazo_unidad: 'dias_calendario', jornada: 'diurno', horario_inicio: null, horario_fin: null, lugar_ejecucion: null, periodicidad_pago: null,
			penalidad_unidad: 'pct_diario', otras_penalidades: null, clausulas_especiales: null, objetivo: null, actividades: [], entregables: [],
			exclusiones: [], responsabilidades: [], normas: [], observacion_alcance: null
		};
		expect(validarContrato(base)).toBeNull();
		expect(validarContrato({ ...base, fecha_fin: '2025-12-31' })).toMatch(/anterior/);
		expect(validarContrato({ ...base, retencion_pct: 120 })).toMatch(/retención/);
		expect(validarContrato({ ...base, plazo_ejecucion: 2.5 })).toMatch(/plazo/);
		expect(validarContrato({ ...base, penalidad_diaria: 150 })).toMatch(/penalidad/);
		expect(validarContrato({ ...base, penalidad_diaria: 150, penalidad_unidad: 'monto_diario' })).toBeNull();
		expect(validarContrato({ ...base, objetivo: 'x'.repeat(2001) })).toMatch(/objetivo/);
		expect(faltantesContrato({ ...base, actividades: [{ descripcion: ' ', partida: '', unidad: '', cantidad: 0, observacion: '' }] }, 1)).toEqual(['Obra / Proyecto', 'Descripción de todas las actividades']);
	});

	it('totales: partidas, planilla, mixto y valor manual', () => {
		const base = { igv_pct: 18, adelanto_pct: 10, retencion_pct: 5, garantia_pct: 10, valor_referencial: 999, duracion_meses: 2 };
		const partidas = [{ codigo: '', descripcion: 'Tarrajeo', unidad: 'm2', metrado: 100, precio_unitario: 25 }, { codigo: '', descripcion: 'Pintura', unidad: 'm2', metrado: 50, precio_unitario: 10 }];
		const planilla = [{ cargo: 'Operario', cantidad: 2, categoria: 'Operario', sueldo: 2000, beneficios: 500 }];
		const p = totalesSubcontrato({ ...base, modalidad_pago: 'partidas', partidas, planilla });
		expect(p.subtotalPartidas).toBe(3000);
		expect(p.costoPlanilla).toBe(0); // la planilla no cuenta en "por partidas"
		expect(p.referencial).toBe(3000);
		expect(p.igv).toBe(540);
		expect(p.total).toBe(3540);
		expect(p.adelanto).toBe(354);
		expect(p.retencion).toBe(177);
		const pl = totalesSubcontrato({ ...base, modalidad_pago: 'planilla', partidas, planilla });
		expect(pl.costoMensual).toBe(5000);
		expect(pl.costoPlanilla).toBe(10000);
		expect(pl.referencial).toBe(10000);
		expect(totalesSubcontrato({ ...base, modalidad_pago: 'mixto', partidas, planilla }).referencial).toBe(13000);
		const manual = totalesSubcontrato({ ...base, modalidad_pago: 'partidas', partidas: [], planilla: [] });
		expect(manual.conDetalle).toBe(false);
		expect(manual.total).toBe(1178.82);
	});

	it('faltantes para registrar', () => {
		const c = { id_subcontratista: 0, id_centro_costo: null, fecha_inicio: '', fecha_fin: '', modalidad_pago: 'planilla', planilla: [{ cargo: '', cantidad: 1, categoria: '', sueldo: 1, beneficios: 0 }], partidas: [], duracion_meses: null } as unknown as DatosContrato;
		expect(faltantesContrato(c, 0)).toEqual(['Subcontratista', 'Obra / Proyecto', 'Fechas de inicio y fin', 'Valor del contrato (partidas, planilla o valor referencial)', 'Duración estimada (meses)', 'Cargo de todo el personal']);
	});

	it('fecha de fin según el plazo', () => {
		expect(calcularFechaFin('2024-06-01', 90, 'dias_calendario')).toBe('2024-08-29');
		expect(calcularFechaFin('2024-06-01', 1, 'dias_calendario')).toBe('2024-06-01');
		// 01/06/2024 es sábado; lun-sáb hábiles: sáb 1, lun 3..sáb 8 = 7 días.
		expect(calcularFechaFin('2024-06-01', 7, 'dias_habiles')).toBe('2024-06-08');
		expect(calcularFechaFin('2024-06-02', 1, 'dias_habiles')).toBe('2024-06-03');
		expect(calcularFechaFin('2024-01-31', 1, 'meses')).toBe('2024-02-28');
		expect(calcularFechaFin('2024-06-01', 3, 'meses')).toBe('2024-08-31');
		expect(calcularFechaFin('', 3, 'meses')).toBeNull();
		expect(calcularFechaFin('2024-06-01', 2.5, 'dias_calendario')).toBeNull();
		expect(textoPlazo(90, 'dias_calendario')).toBe('90 días calendario');
		expect(textoPlazo(1, 'meses')).toBe('1 mes');
		expect(textoPlazo(null, 'meses')).toBe('—');
	});
});
