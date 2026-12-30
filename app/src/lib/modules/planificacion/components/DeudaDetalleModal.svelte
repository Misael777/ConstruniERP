<script lang="ts">
	/** Planificación Financiera → Deudas: detalle (ojo). Datos, plan de cuotas con su estado, generar las cuotas que
	 * faltan como Cuentas por Pagar y vincular cuentas que ya existían del mismo acreedor. */
	import { fade, scale } from 'svelte/transition';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import { nombreAmbito } from '../services/ambito';
	import { estadoVisible, planCuotas, saldoActual, enSoles, cuotasPorPagar } from '../services/deudaCalculo';
	import {
		desvincularCuenta,
		generarCuotas,
		getCuentasVinculables,
		iconoTipoDeuda,
		nombreFrecuencia,
		nombreTipoDeuda,
		vincularCuentas,
		type CuotaDeuda,
		type Deuda
	} from '../services/deudas.service';
	import { dolares, fecha, porcentaje, soles } from '../services/formato';
	import EstadoDeudaChip from './EstadoDeudaChip.svelte';

	let {
		deuda,
		cuotas,
		hoy,
		puedeEditar,
		onClose,
		onCambio
	}: { deuda: Deuda; cuotas: CuotaDeuda[]; hoy: string; puedeEditar: boolean; onClose: () => void; onCambio: () => Promise<void> } = $props();

	const propias = $derived(cuotas.filter((c) => c.id_deuda === deuda.id_deuda && c.activo));
	const plan = $derived(planCuotas(deuda, cuotas));
	const porPagar = $derived(cuotasPorPagar(deuda, cuotas));
	const sinGenerar = $derived(porPagar.filter((c) => !c.generada));
	const saldo = $derived(saldoActual(deuda, cuotas));
	const estado = $derived(estadoVisible(deuda, cuotas, hoy));

	let generando = $state(false);
	let confirmarTodas = $state(false);
	let vinculables = $state<CuotaDeuda[] | null>(null);
	let elegidas = $state<number[]>([]);

	async function generar(cuales: 'proxima' | 'todas') {
		generando = true;
		try {
			const n = await generarCuotas(supabase, deuda, cuotas, cuales, permisosState.userName || null);
			toast.success(n ? `Se generaron ${n} cuota(s) en Cuentas por Pagar` : 'No había cuotas por generar');
			await onCambio();
		} catch (err) {
			toast.error(`No se pudieron generar las cuotas. ${describeError(err)}`);
		} finally {
			generando = false;
			confirmarTodas = false;
		}
	}

	async function abrirVincular() {
		try {
			vinculables = await getCuentasVinculables(supabase, deuda);
			elegidas = [];
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	async function vincular() {
		try {
			await vincularCuentas(supabase, deuda.id_deuda, elegidas);
			toast.success('Cuentas vinculadas a la deuda');
			vinculables = null;
			await onCambio();
		} catch (err) {
			toast.error(`No se pudo vincular. ${describeError(err)}`);
		}
	}
	async function desvincular(id: number) {
		try {
			await desvincularCuenta(supabase, id);
			toast.success('Cuenta desvinculada (sigue en Cuentas por Pagar)');
			await onCambio();
		} catch (err) {
			toast.error(describeError(err));
		}
	}

	/** Estado de una fila del plan. */
	function estadoCuota(fechaCuota: string, generada: boolean) {
		const cxp = propias.find((c) => c.fecha_vencimiento === fechaCuota);
		if (cxp && cxp.saldo_pendiente <= 0.005) return { texto: 'Pagada', clase: 'bg-green-50 text-green-700' };
		const pendiente = porPagar.find((c) => c.fecha === fechaCuota);
		if (!pendiente && !cxp) return { texto: 'Cubierta', clase: 'bg-slate-100 text-slate-500' };
		if (fechaCuota < hoy) return { texto: 'Vencida', clase: 'bg-red-50 text-red-600' };
		return generada ? { texto: 'En Cuentas por Pagar', clase: 'bg-blue-50 text-blue-700' } : { texto: 'Por generar', clase: 'bg-amber-50 text-amber-700' };
	}
	/** Cuentas vinculadas que no coinciden con una fecha del plan (préstamos ya registrados antes). */
	const fueraDelPlan = $derived(propias.filter((c) => !plan.some((p) => p.fecha === c.fecha_vencimiento)));
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !generando && !confirmarTodas && onClose()} />

<div class="fixed inset-0 z-50 flex items-center justify-center p-4" transition:fade={{ duration: 120 }}>
	<button type="button" class="absolute inset-0 bg-slate-900/40" aria-label="Cerrar" onclick={onClose}></button>
	<div role="dialog" aria-modal="true" aria-labelledby="det-deuda-titulo" class="relative w-full max-w-4xl max-h-[92vh] flex flex-col bg-white rounded-2xl shadow-xl" transition:scale={{ duration: 150, start: 0.96 }}>
		<div class="px-6 pt-5 pb-3 flex items-start gap-3 border-b border-slate-100">
			<span class="w-11 h-11 shrink-0 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center"><i class={`fas ${iconoTipoDeuda(deuda.tipo)} text-lg`}></i></span>
			<div class="min-w-0 flex-1">
				<h2 id="det-deuda-titulo" class="text-lg font-bold text-slate-800 flex items-center gap-2 flex-wrap">
					{deuda.codigo} · {nombreTipoDeuda(deuda.tipo)} <EstadoDeudaChip {estado} />
				</h2>
				<p class="text-sm text-slate-500">{deuda.proveedor?.razon_social ?? '—'} · {deuda.centro_costo?.codigo} {deuda.centro_costo?.nombre} ({nombreAmbito(deuda.ambito)})</p>
			</div>
			<button type="button" onclick={onClose} class="w-8 h-8 rounded-full text-slate-400 hover:bg-slate-100" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
		</div>

		<div class="px-6 py-4 overflow-y-auto flex flex-col gap-4">
			<div class="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
				{#each [
					['Monto original', soles(enSoles(deuda, deuda.monto_original)), deuda.moneda === 'USD' ? dolares(deuda.monto_original) : ''],
					['Saldo actual', soles(saldo), `${porcentaje(enSoles(deuda, deuda.monto_original) ? saldo / enSoles(deuda, deuda.monto_original) : 0)} del original`],
					['Cuota', soles(enSoles(deuda, deuda.cuota)), nombreFrecuencia(deuda.frecuencia)],
					['Próximo vencimiento', fecha(porPagar[0]?.fecha), porPagar[0] ? soles(porPagar[0].monto) : 'Sin cuotas pendientes']
				] as [t, v, d]}
					<div class="rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2">
						<span class="block text-[11px] text-slate-500">{t}</span>
						<b class="block text-slate-800 tabular-nums">{v}</b>
						{#if d}<span class="block text-[11px] text-slate-400">{d}</span>{/if}
					</div>
				{/each}
			</div>
			<div class="text-xs text-slate-500 flex flex-wrap gap-x-5 gap-y-1">
				<span>Destino: <b class="text-slate-700">{deuda.destino || '—'}</b></span>
				<span>Saldo al registrar: <b class="text-slate-700">{soles(enSoles(deuda, deuda.saldo_inicial))}</b></span>
				{#if deuda.tasa_anual != null}<span>Tasa anual: <b class="text-slate-700">{deuda.tasa_anual}%</b></span>{/if}
				{#if deuda.moneda === 'USD'}<span>Tipo de cambio: <b class="text-slate-700">{deuda.tipo_cambio}</b></span>{/if}
				<span>Registrada por: <b class="text-slate-700">{deuda.usuario_registro || '—'}</b></span>
				{#if deuda.observacion}<span class="w-full">Observación: {deuda.observacion}</span>{/if}
			</div>

			<div class="flex items-center justify-between gap-2 flex-wrap">
				<h3 class="text-sm font-bold text-slate-800">Plan de cuotas <span class="font-normal text-slate-400">({plan.length})</span></h3>
				<div class="flex gap-2 flex-wrap">
					<a href={`/finanzas/cuentas-pagar?q=${encodeURIComponent(deuda.codigo)}`} class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-50">Ver en Cuentas por Pagar</a>
					{#if puedeEditar && deuda.activo && deuda.estado === 'activa'}
						<button type="button" onclick={abrirVincular} class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-50">Vincular cuenta existente</button>
						<button type="button" disabled={generando || !sinGenerar.length} onclick={() => generar('proxima')} class="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-700 disabled:opacity-40">Generar próxima cuota</button>
						<button type="button" disabled={generando || !sinGenerar.length} onclick={() => (confirmarTodas = true)} class="px-3 py-1.5 rounded-lg bg-blue-600 text-xs font-semibold text-white disabled:opacity-40">Generar todas ({sinGenerar.length})</button>
					{/if}
				</div>
			</div>

			{#if vinculables}
				<div class="rounded-xl border border-blue-100 bg-blue-50/40 p-3 flex flex-col gap-2">
					<p class="text-xs text-slate-600">Cuentas por Pagar activas de <b>{deuda.proveedor?.razon_social}</b> que no están en ninguna deuda. Al vincularlas, lo pagado en ellas baja el saldo y no se vuelven a generar.</p>
					{#if vinculables.length}
						<div class="max-h-48 overflow-y-auto">
							{#each vinculables as c (c.id_cuenta_pagar)}
								<label class="flex items-center gap-3 py-1 text-xs text-slate-700">
									<input type="checkbox" checked={elegidas.includes(c.id_cuenta_pagar)} onchange={(e) => (elegidas = e.currentTarget.checked ? [...elegidas, c.id_cuenta_pagar] : elegidas.filter((x) => x !== c.id_cuenta_pagar))} />
									<span class="w-28">{c.num_documento || `CxP #${c.id_cuenta_pagar}`}</span>
									<span class="w-24">{fecha(c.fecha_vencimiento)}</span>
									<span class="tabular-nums">{soles(c.monto_comprometido)}</span>
									<span class="text-slate-400">saldo {soles(c.saldo_pendiente)}</span>
								</label>
							{/each}
						</div>
					{:else}
						<p class="text-xs text-slate-500 italic">No hay cuentas para vincular.</p>
					{/if}
					<div class="flex justify-end gap-2">
						<button type="button" onclick={() => (vinculables = null)} class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600">Cancelar</button>
						<button type="button" disabled={!elegidas.length} onclick={vincular} class="px-3 py-1.5 rounded-lg bg-blue-600 text-xs font-semibold text-white disabled:opacity-40">Vincular ({elegidas.length})</button>
					</div>
				</div>
			{/if}

			<div class="overflow-x-auto rounded-xl border border-slate-100">
				<table class="w-full text-xs">
					<thead class="bg-slate-50 text-slate-500">
						<tr><th class="px-3 py-2 text-left">N.º</th><th class="px-3 py-2 text-left">Vencimiento</th><th class="px-3 py-2 text-right">Cuota</th><th class="px-3 py-2 text-right">Pagado</th><th class="px-3 py-2 text-left">Estado</th><th class="px-3 py-2 text-left">Cuenta por Pagar</th></tr>
					</thead>
					<tbody>
						{#each plan as p (p.numero)}
							{@const cxp = propias.find((c) => c.fecha_vencimiento === p.fecha)}
							{@const e = estadoCuota(p.fecha, p.generada)}
							<tr class="border-t border-slate-100">
								<td class="px-3 py-1.5 text-slate-500">{p.numero}</td>
								<td class="px-3 py-1.5">{fecha(p.fecha)}</td>
								<td class="px-3 py-1.5 text-right tabular-nums">{soles(cxp ? cxp.monto_comprometido : p.monto)}</td>
								<td class="px-3 py-1.5 text-right tabular-nums">{cxp ? soles(cxp.monto_pagado) : '—'}</td>
								<td class="px-3 py-1.5"><span class={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${e.clase}`}>{e.texto}</span></td>
								<td class="px-3 py-1.5 text-slate-500">{cxp?.num_documento ?? '—'}</td>
							</tr>
						{/each}
						{#each fueraDelPlan as c (c.id_cuenta_pagar)}
							<tr class="border-t border-slate-100 bg-slate-50/50">
								<td class="px-3 py-1.5 text-slate-400">—</td>
								<td class="px-3 py-1.5">{fecha(c.fecha_vencimiento)}</td>
								<td class="px-3 py-1.5 text-right tabular-nums">{soles(c.monto_comprometido)}</td>
								<td class="px-3 py-1.5 text-right tabular-nums">{soles(c.monto_pagado)}</td>
								<td class="px-3 py-1.5"><span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">Vinculada</span></td>
								<td class="px-3 py-1.5 text-slate-500 flex items-center gap-2">
									{c.num_documento || `CxP #${c.id_cuenta_pagar}`}
									{#if puedeEditar}<button type="button" class="text-red-500 hover:underline" onclick={() => desvincular(c.id_cuenta_pagar)}>Desvincular</button>{/if}
								</td>
							</tr>
						{/each}
						{#if !plan.length && !fueraDelPlan.length}
							<tr><td colspan="6" class="px-3 py-4 text-center text-slate-400 italic">Sin cuotas.</td></tr>
						{/if}
					</tbody>
				</table>
			</div>
		</div>
	</div>
</div>

<ConfirmModal
	open={confirmarTodas}
	title="Generar todas las cuotas"
	message={`Se crearán ${sinGenerar.length} Cuentas por Pagar para ${deuda.codigo}, una por cada cuota pendiente. Después se pagan en Transacciones.`}
	confirmLabel="Generar"
	onConfirm={() => generar('todas')}
	onClose={() => (confirmarTodas = false)}
/>
