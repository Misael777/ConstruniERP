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
	costoUnitarioFila,
	faltantesContrato,
	calcularFechaFin,
	textoPlazo,
	estadoAlRestaurar,
	sumarPorMoneda,
	textoMontos,
	valorizacionEditable,
	registrarPago,
	pagadoPorValorizacion,
	observarValorizacion,
	type DatosContrato
} from './subcontratistas.service';

const hoy = '2026-12-18';

/** Contrato completo, listo para registrar. */
const completo: DatosContrato = {
	id_subcontratista: 1, id_centro_costo: 7, numero: 'SC-1', tipo_contrato: 'servicio', modalidad_pago: 'partidas', fecha_inicio: '2026-01-01',
	fecha_fin: '2026-06-30', moneda: 'PEN', monto: 118, incluye_igv: true, adelanto_pct: 0, retencion_pct: 5, penalidad_diaria: 0,
	supervisor: null, alcance: null, observacion: null, archivo_url: null, fecha_contrato: null, igv_pct: 18, forma_pago: null, garantia_pct: 0,
	valor_referencial: 100, partidas: [{ codigo: '', descripcion: 'Muro', unidad: 'm2', metrado: 1, precio_unitario: 100 }], planilla: [], equipos: [], duracion_meses: null,
	clase_contrato: 'ejecucion', plazo_ejecucion: 181, plazo_unidad: 'dias_calendario', jornada: 'diurno', horario_inicio: null, horario_fin: null,
	lugar_ejecucion: null, periodicidad_pago: null, penalidad_unidad: 'pct_diario', otras_penalidades: null, clausulas_especiales: null, objetivo: null,
	actividades: [], entregables: [], exclusiones: [], responsabilidades: [], normas: [], observacion_alcance: null,
	esquema_pago: 'valorizaciones', amortizar_adelanto: true, incluye_mano_obra: true, incluye_materiales: true, incluye_equipos: true,
	suministros: [], tratamiento_tributario: 'por_definir', comprobante_pago: 'factura', condiciones_pago: null
};

describe('subcontratistas: aprobación, monedas y restauración', () => {
	it('soles y dólares no se suman', () => {
		const s = sumarPorMoneda([{ m: 'PEN', v: 100.1 }, { m: 'USD', v: 50 }, { m: 'PEN', v: 0.2 }] as const, (x) => x.m, (x) => x.v);
		expect(s).toEqual({ PEN: 100.3, USD: 50 });
		expect(textoMontos(s)).toBe('S/ 100.30 + US$ 50.00');
		expect(textoMontos({ PEN: 0, USD: 50 })).toBe('US$ 50.00');
		expect(textoMontos({ PEN: 0, USD: 0 })).toBe('S/ 0.00');
	});

	it('solo se corrige una valorización pendiente u observada', () => {
		expect((['pendiente', 'observada', 'aprobada', 'pagada'] as const).map((estado) => valorizacionEditable({ estado }))).toEqual([true, true, false, false]);
	});

	it('al pagar u observar exige el dato y avisa si la fila ya no está en el estado esperado', async () => {
		const llamadas: unknown[] = [];
		const q = { update: (c: unknown) => (llamadas.push(c), q), eq: () => q, in: (_: string, e: string[]) => (llamadas.push(e), q), select: async () => ({ data: [], error: null }) };
		const client = { from: () => q } as never;
		await expect(registrarPago(client, 1, '', '')).rejects.toThrow(/fecha de pago/);
		await expect(observarValorizacion(client, 1, ' ')).rejects.toThrow(/motivo/);
		expect(llamadas).toHaveLength(0);
		await expect(registrarPago(client, 1, hoy, 'OP')).rejects.toThrow(/cambió de estado/);
		expect(llamadas[1]).toEqual(['aprobada']);
	});

	it('las filas vacías de la modalidad que no se usa no bloquean el registro', () => {
		const vacia = { codigo: '', descripcion: '', unidad: '', metrado: 0, precio_unitario: 0 };
		const persona = { cargo: 'Capataz', periodicidad: 'mensual' as const, sueldo: 100, beneficios: 0 };
		expect(faltantesContrato({ ...completo, partidas: [vacia] }, 118)).toEqual(['Descripción de todas las partidas']);
		expect(faltantesContrato({ ...completo, modalidad_pago: 'planilla', partidas: [vacia], planilla: [persona], duracion_meses: 1 }, 118)).toEqual([]);
		expect(faltantesContrato({ ...completo, planilla: [{ ...persona, cargo: '' }] }, 118)).toEqual([]);
		expect(faltantesContrato({ ...completo, modalidad_pago: 'mixto', duracion_meses: 1, planilla: [{ ...persona, cargo: '' }] }, 118)).toEqual(['Cargo de todo el personal']);
		// Ticket #180: equipos sin nombre bloquean solo si se usan costos de personal y equipos.
		const sinNombre = { nombre: ' ', unidad: 'dia' as const, tarifa: 50 };
		expect(faltantesContrato({ ...completo, equipos: [sinNombre] }, 118)).toEqual([]);
		expect(faltantesContrato({ ...completo, modalidad_pago: 'planilla', equipos: [sinNombre] }, 118)).toEqual(['Nombre de todos los equipos y herramientas']);
	});

	it('un contrato se restaura como estaba', () => {
		expect(estadoAlRestaurar({ ...completo, estado_previo: 'borrador' })).toBe('borrador');
		expect(estadoAlRestaurar({ ...completo, estado_previo: 'finalizado' })).toBe('finalizado');
		// Dados de baja antes de que la base guardara el estado previo.
		expect(estadoAlRestaurar({ ...completo, estado_previo: null })).toBe('activo');
		expect(estadoAlRestaurar({ ...completo, id_centro_costo: null })).toBe('borrador');
	});
});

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
		// Sin "Amortizar el adelanto en cada valorización" no se descuenta el adelanto.
		expect(calcularValorizacion(10000, { adelanto_pct: 10, retencion_pct: 5, amortizar_adelanto: false })).toEqual({ amortizacion: 0, retencion: 500, penalidad: 0, neto: 9500 });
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
			valor_referencial: 0, partidas: [], planilla: [], equipos: [], duracion_meses: null, clase_contrato: 'ejecucion', plazo_ejecucion: 181,
			plazo_unidad: 'dias_calendario', jornada: 'diurno', horario_inicio: null, horario_fin: null, lugar_ejecucion: null, periodicidad_pago: null,
			penalidad_unidad: 'pct_diario', otras_penalidades: null, clausulas_especiales: null, objetivo: null, actividades: [], entregables: [],
			exclusiones: [], responsabilidades: [], normas: [], observacion_alcance: null,
		esquema_pago: 'valorizaciones', amortizar_adelanto: true, incluye_mano_obra: true, incluye_materiales: true, incluye_equipos: true,
		suministros: [], tratamiento_tributario: 'por_definir', comprobante_pago: 'factura', condiciones_pago: null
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
		const base = { igv_pct: 18, adelanto_pct: 10, retencion_pct: 5, garantia_pct: 10, valor_referencial: 999 };
		const partidas = [{ codigo: '', descripcion: 'Tarrajeo', unidad: 'm2', metrado: 100, precio_unitario: 25 }, { codigo: '', descripcion: 'Pintura', unidad: 'm2', metrado: 50, precio_unitario: 10 }];
		const p = totalesSubcontrato({ ...base, modalidad_pago: 'partidas', partidas });
		expect(p.subtotalPartidas).toBe(3000);
		expect(p.referencial).toBe(3000);
		expect(p.igv).toBe(540);
		expect(p.total).toBe(3540);
		expect(p.adelanto).toBe(354);
		expect(p.retencion).toBe(177);
		// Ticket #180: personal y equipos son tarifas referenciales; "por planilla" usa el valor referencial ingresado.
		const pl = totalesSubcontrato({ ...base, modalidad_pago: 'planilla', partidas });
		expect(pl.conDetalle).toBe(false);
		expect(pl.referencial).toBe(999);
		expect(totalesSubcontrato({ ...base, modalidad_pago: 'mixto', partidas }).referencial).toBe(3000);
		expect(costoUnitarioFila({ cargo: 'Operario', periodicidad: 'mensual', sueldo: 2500, beneficios: 1000 })).toBe(3500);
		const manual = totalesSubcontrato({ ...base, modalidad_pago: 'partidas', partidas: [] });
		expect(manual.conDetalle).toBe(false);
		expect(manual.total).toBe(1178.82);
	});

	it('faltantes para registrar', () => {
		const c = { id_subcontratista: 0, id_centro_costo: null, fecha_inicio: '', fecha_fin: '', modalidad_pago: 'planilla', planilla: [{ cargo: '', cantidad: 1, categoria: '', sueldo: 1, beneficios: 0 }], partidas: [], duracion_meses: null } as unknown as DatosContrato;
		expect(faltantesContrato(c, 0)).toEqual(['Subcontratista', 'Obra / Proyecto', 'Fechas de inicio y fin', 'Valor del contrato (partidas o valor referencial)', 'Cargo de todo el personal']);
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

import { AMBITOS_EVAL, ambitoDeArea, criteriosIniciales, desempenoDe, notaPonderada } from './subcontratistas.service';

describe('Evaluación por ámbito', () => {
	it('cada ámbito suma 100 y tiene claves únicas', () => {
		for (const a of AMBITOS_EVAL) {
			expect(a.criterios.reduce((t, c) => t + c.peso, 0)).toBe(100);
			expect(new Set(a.criterios.map((c) => c.clave)).size).toBe(a.criterios.length);
		}
		expect(AMBITOS_EVAL.map((a) => a.criterios.length)).toEqual([10, 8, 8]);
	});
	it('nota ponderada, desempeño y ámbito por área', () => {
		expect(notaPonderada(criteriosIniciales('obra'))).toBe(80);
		const c = criteriosIniciales('consultoria').map((x) => (x.clave === 'calidad' ? { ...x, puntaje: 100 } : x));
		expect(notaPonderada(c)).toBe(86); // 30·100 + 70·80 = 8600
		expect(desempenoDe(80).texto).toBe('Bueno');
		expect(desempenoDe(90).texto).toBe('Excelente');
		expect(desempenoDe(59.9).texto).toBe('Deficiente');
		expect(ambitoDeArea('Consultoría')).toBe('consultoria');
		expect(ambitoDeArea(null)).toBe('obra');
	});
	it('al cambiar de ámbito conserva las notas de los criterios que coinciden', () => {
		const obra = criteriosIniciales('obra').map((x) => (x.clave === 'plazo' ? { ...x, puntaje: 55 } : x));
		const corp = criteriosIniciales('corporativo', obra);
		expect(corp.find((x) => x.clave === 'plazo')!.puntaje).toBe(55);
		expect(corp.find((x) => x.clave === 'soporte')!.puntaje).toBe(80);
	});
});

describe('pagadoPorValorizacion (tickets #188/#194)', () => {
	it('suma por valorización lo pagado en transacciones vinculadas e ignora los egresos sueltos', () => {
		const m = pagadoPorValorizacion([
			{ id_valorizacion: 1, monto_soles: 500 },
			{ id_valorizacion: 1, monto_soles: 680.1 },
			{ id_valorizacion: null, monto_soles: 9975 },
			{ id_valorizacion: 2, monto_soles: 0.2 }
		]);
		expect(m.get(1)).toBe(1180.1);
		expect(m.get(2)).toBe(0.2);
		expect(m.size).toBe(2);
	});
});
