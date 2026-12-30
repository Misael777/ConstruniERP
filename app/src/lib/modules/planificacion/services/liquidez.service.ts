/**
 * Planificación Financiera → Resumen (Fase 4): reúne para un mes lo que ya calculan Deudas, Gastos e Inversiones,
 * más los saldos bancarios y los cobros esperados, y arma el Requerimiento Mensual de Liquidez (liquidez.ts).
 * Sin migración propia.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { cuotaDelMes } from './deudaCalculo';
import { getDeudas, nombreTipoDeuda } from './deudas.service';
import { getDatosGastos } from './gastos.service';
import { limitesMes, realVariables, resumenGastos, type ResumenGastos } from './gastoCalculo';
import { getInversiones } from './inversiones.service';
import { estadoInversion, pendientesPaso } from './inversionCalculo';
import type { DetalleLinea, EntradaLiquidez } from './liquidez';

export interface DatosLiquidez {
	entrada: EntradaLiquidez;
	gastos: ResumenGastos;
	/** Cuentas en dólares (no entran en el disponible en soles). */
	bancosDolares: { cuentas: number; saldo: number };
	/** Cuentas por Cobrar vencidas antes del mes y aún con saldo (no entran: no se sabe si se cobrarán). */
	cobrosVencidos: { cuentas: number; saldo: number };
	/** Pantallas cuya migración falta en esta base. */
	faltan: string[];
}

export async function getDatosLiquidez(client: SupabaseClient, mes: string): Promise<DatosLiquidez> {
	const { inicio, fin } = limitesMes(mes);
	const [g, d, inv, bancos, cobros] = await Promise.all([
		getDatosGastos(client, mes),
		getDeudas(client),
		getInversiones(client),
		client.from('cuenta_banco').select('id_cuenta_banco, nombre_banco, numero_cuenta, tipo_moneda, saldo_actual, estado, activo').eq('activo', true),
		client
			.from('cuentas_cobrar')
			.select('id_cuenta_cobrar, num_documento, saldo_pendiente, fecha_vencimiento, activo, cliente(nombre), proyecto(nombre_proyecto)')
			.neq('activo', false)
			.gt('saldo_pendiente', 0)
			.lte('fecha_vencimiento', fin)
	]);
	if (bancos.error) throw bancos.error;
	if (cobros.error) throw cobros.error;

	const gastos = resumenGastos(g.personas, g.distribuciones, g.fijos, g.variables, realVariables(g.egresos, mes, g.centrosDeFijos), mes);

	const deudas: DetalleLinea[] = d.deudas
		.filter((x) => x.estado === 'activa')
		.map((x) => ({ texto: `${x.codigo} · ${nombreTipoDeuda(x.tipo)}`, detalle: x.proveedor?.razon_social ?? '', monto: cuotaDelMes(x, d.cuotas, mes) }))
		.filter((x) => x.monto > 0)
		.sort((a, b) => b.monto - a.monto);

	const inversiones: DetalleLinea[] = [];
	for (const i of inv.inversiones) {
		if (estadoInversion(i, inv.pagos) === 'cancelado') continue;
		for (const p of i.pasos)
			for (const x of pendientesPaso(p, inv.pagos))
				if (x.fecha.startsWith(mes)) inversiones.push({ texto: `${i.codigo} · ${p.descripcion}`, detalle: `${i.objetivo} · vence ${x.fecha.slice(8, 10)}/${x.fecha.slice(5, 7)}`, monto: x.monto });
	}
	inversiones.sort((a, b) => b.monto - a.monto);

	const activas = (bancos.data ?? []).filter((b: any) => b.estado === 'activa');
	const enSoles = activas.filter((b: any) => b.tipo_moneda !== 'dolares');
	const enDolares = activas.filter((b: any) => b.tipo_moneda === 'dolares');

	const filasCobro = (cobros.data ?? []) as any[];
	const delMes = filasCobro.filter((c) => c.fecha_vencimiento >= inicio);
	const vencidos = filasCobro.filter((c) => c.fecha_vencimiento < inicio);

	return {
		entrada: {
			personal: gastos.personal,
			otrosFijos: gastos.fijosManual,
			variables: gastos.variablesEstimado,
			inversiones,
			deudas,
			bancos: enSoles
				.map((b: any) => ({ texto: b.nombre_banco ?? 'Cuenta', detalle: b.numero_cuenta ?? '', monto: Number(b.saldo_actual) || 0 }))
				.sort((a, b) => b.monto - a.monto),
			cobros: delMes
				.map((c) => ({ texto: c.num_documento || `CxC ${c.id_cuenta_cobrar}`, detalle: [c.cliente?.nombre, c.proyecto?.nombre_proyecto].filter(Boolean).join(' · '), monto: Number(c.saldo_pendiente) || 0 }))
				.sort((a, b) => b.monto - a.monto)
		},
		gastos,
		bancosDolares: { cuentas: enDolares.length, saldo: enDolares.reduce((t: number, b: any) => t + (Number(b.saldo_actual) || 0), 0) },
		cobrosVencidos: { cuentas: vencidos.length, saldo: vencidos.reduce((t, c) => t + (Number(c.saldo_pendiente) || 0), 0) },
		faltan: [d.sinMigracion && 'Deudas', g.sinMigracion && 'Gastos', inv.sinMigracion && 'Inversiones'].filter(Boolean) as string[]
	};
}
