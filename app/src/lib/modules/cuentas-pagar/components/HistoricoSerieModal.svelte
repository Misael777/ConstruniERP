<script lang="ts">
	/**
	 * Ticket #164: histórico de una cuenta por pagar periódica. Muestra la serie que ya generó su Frecuencia de Pago
	 * (no otro cronograma), agrupada en tramos con el mismo monto, y permite cambiar lo acordado:
	 * "Desde <fecha> pagar <monto> hasta <fecha>" — ej. 100 semanales y, desde el 05/01, 300 semanales hasta el 30/03.
	 */
	import { untrack } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { X, Loader2, History } from '@lucide/svelte';
	import { toast } from '$lib/stores/toast';
	import { confirmar } from '$lib/stores/confirmDialog.svelte';
	import { formatCurrency } from '$lib/shared/fieldConfig';
	import {
		getSerieCuentaPagar,
		tramosSerie,
		planCambioSerie,
		validarCambioSerie,
		aplicarCambioSerie,
		montoAcordado,
		type CuentaPagar,
		type CuentaSerie
	} from '$lib/modules/cuentas-pagar/services/cuentasPagar.service';

	let {
		open = false,
		cuenta,
		titulo = '',
		onClose,
		onSaved
	}: { open: boolean; cuenta: CuentaPagar | null; titulo?: string; onClose: () => void; onSaved: () => void } = $props();

	const FRECUENCIA: Record<string, string> = { semanal: 'semanal', quincenal: 'quincenal', mensual: 'mensual' };
	const ESTADO: Record<string, { texto: string; clase: string }> = {
		pendiente: { texto: 'Pendiente', clase: 'bg-amber-100 text-amber-700' },
		pagado: { texto: 'Pagado', clase: 'bg-emerald-100 text-emerald-700' },
		vencido: { texto: 'Vencido', clase: 'bg-red-100 text-red-700' }
	};

	let serie = $state<CuentaSerie[]>([]);
	let cargando = $state(false);
	let guardando = $state(false);
	let desde = $state('');
	let monto = $state('');
	let hasta = $state('');

	const fecha = (f: string | null | undefined) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');
	const hoy = () => new Date().toLocaleDateString('en-CA');

	const activas = $derived(serie.filter((c) => c.activo !== false));
	const tramos = $derived(tramosSerie(serie));
	const frecuencia = $derived(FRECUENCIA[activas[0]?.frecuencia_pago ?? ''] ?? '');
	const simbolo = $derived(activas[0]?.moneda === 'USD' ? 'US$ ' : 'S/ ');
	const dinero = (n: number) => (simbolo === 'US$ ' ? `US$ ${n.toFixed(2)}` : formatCurrency(n));
	const montoNum = $derived(Number(String(monto).replace(',', '.')));
	const error = $derived(serie.length ? validarCambioSerie(serie, desde, montoNum, hasta) : null);
	const plan = $derived(serie.length && desde && hasta && montoNum > 0 ? planCambioSerie(serie, desde, montoNum, hasta) : null);

	async function cargar(c: CuentaPagar) {
		cargando = true;
		try {
			serie = await getSerieCuentaPagar(supabase, c);
			const act = serie.filter((x) => x.activo !== false);
			// Por defecto: desde la próxima cuenta sin pagar, con su monto actual, hasta el fin de la serie.
			const proxima = act.find((x) => Number(x.monto_pagado) <= 0.004 && x.fecha_emision >= hoy()) ?? act.find((x) => Number(x.monto_pagado) <= 0.004) ?? act[act.length - 1];
			desde = proxima?.fecha_emision ?? '';
			monto = proxima ? String(montoAcordado(proxima)) : '';
			hasta = act[act.length - 1]?.fin_periodo_pago || act[act.length - 1]?.fecha_emision || '';
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'No se pudo cargar el histórico.');
			serie = [];
		} finally {
			cargando = false;
		}
	}

	$effect(() => {
		if (open && cuenta) {
			const c = cuenta;
			untrack(() => void cargar(c));
		}
	});

	async function aplicar() {
		if (error || !plan || guardando) return;
		const lineas = [
			plan.cambiarMonto.length && `• ${plan.cambiarMonto.length} cuenta(s) pasan a ${dinero(montoNum)}`,
			plan.agregar.length && `• Se agregan ${plan.agregar.length} cuenta(s) hasta el ${fecha(hasta)}`,
			plan.darDeBaja.length && `• Se dan de baja ${plan.darDeBaja.length} cuenta(s) posteriores al ${fecha(hasta)}`,
			plan.conPagos.length && `• ${plan.conPagos.length} cuenta(s) con pagos no se tocan`
		].filter(Boolean);
		const ok = await confirmar({ title: 'Cambiar lo acordado', message: lineas.join('\n'), confirmLabel: 'Aplicar cambio', danger: false });
		if (!ok) return;
		guardando = true;
		const { data: userData } = await supabase.auth.getUser();
		const res = await aplicarCambioSerie(supabase, serie, desde, montoNum, hasta, userData?.user?.email ?? null);
		guardando = false;
		if (!res.success) return void toast.error(res.message);
		toast.success(res.message);
		onSaved();
		if (cuenta) await cargar(cuenta);
	}
</script>

{#if open && cuenta}
	<div class="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
		<div class="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
			<div class="sticky top-0 flex items-center justify-between bg-white px-6 py-4 border-b border-slate-200 z-10">
				<div class="flex items-center gap-2 min-w-0">
					<History size={20} class="text-[#0f3b5e] shrink-0" />
					<div class="min-w-0">
						<h2 class="text-lg font-bold text-[#0f3b5e]">Histórico de pagos</h2>
						<p class="text-xs text-slate-500 truncate">{titulo}{frecuencia ? ` · pago ${frecuencia}` : ''}</p>
					</div>
				</div>
				<button type="button" onclick={onClose} class="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Cerrar"><X size={20} /></button>
			</div>

			{#if cargando}
				<div class="p-10 flex justify-center text-slate-400"><Loader2 class="animate-spin" size={24} /></div>
			{:else}
				<div class="p-6 space-y-5">
					<!-- Tramos: lo acordado en el tiempo -->
					<section>
						<h3 class="text-sm font-semibold text-slate-700 mb-2">Lo acordado</h3>
						<ol class="space-y-1.5">
							{#each tramos as t, i}
								<li class="flex flex-wrap items-baseline gap-x-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
									<span class="font-bold text-[#0f3b5e]">{dinero(t.monto)}</span>
									<span class="text-slate-600">{frecuencia}</span>
									<span class="text-slate-500">del {fecha(t.desde)} al {fecha(t.hasta)}</span>
									<span class="ml-auto text-xs text-slate-400">{t.cantidad} pago{t.cantidad === 1 ? '' : 's'}{i === tramos.length - 1 ? ' · actual' : ''}</span>
								</li>
							{:else}
								<li class="text-sm text-slate-400">Sin cuentas activas.</li>
							{/each}
						</ol>
					</section>

					<!-- Cambiar lo acordado -->
					<section class="rounded-xl border border-blue-200 bg-blue-50/60 p-4">
						<h3 class="text-sm font-semibold text-slate-700">Cambiar lo acordado</h3>
						<p class="text-xs text-slate-500 mb-3">Se modifica esta misma serie (no se crea otra). Las cuentas que ya tienen pagos no cambian.</p>
						<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
							<label class="text-xs font-medium text-slate-600">Desde
								<input type="date" bind:value={desde} class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
							</label>
							<label class="text-xs font-medium text-slate-600">Monto por pago ({simbolo.trim()})
								<input type="number" min="0" step="0.01" bind:value={monto} class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
							</label>
							<label class="text-xs font-medium text-slate-600">Hasta
								<input type="date" bind:value={hasta} class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
							</label>
						</div>
						{#if error}
							<p class="mt-3 text-xs text-amber-700">{error}</p>
						{:else if plan}
							<ul class="mt-3 text-xs text-slate-600 space-y-0.5">
								{#if plan.cambiarMonto.length}<li>{plan.cambiarMonto.length} pago{plan.cambiarMonto.length === 1 ? '' : 's'} pasa{plan.cambiarMonto.length === 1 ? '' : 'n'} a {dinero(montoNum)}.</li>{/if}
								{#if plan.agregar.length}<li>Se agrega{plan.agregar.length === 1 ? '' : 'n'} {plan.agregar.length} pago{plan.agregar.length === 1 ? '' : 's'} de {dinero(plan.montoAgregadas)} hasta el {fecha(plan.agregar[plan.agregar.length - 1].fecha_emision)}.</li>{/if}
								{#if plan.darDeBaja.length}<li>Se da{plan.darDeBaja.length === 1 ? '' : 'n'} de baja {plan.darDeBaja.length} pago{plan.darDeBaja.length === 1 ? '' : 's'} después del {fecha(hasta)}.</li>{/if}
								{#if plan.conPagos.length}<li class="text-amber-700">{plan.conPagos.length} pago{plan.conPagos.length === 1 ? '' : 's'} con pagos registrados no se toca{plan.conPagos.length === 1 ? '' : 'n'}.</li>{/if}
							</ul>
						{/if}
						<div class="mt-3 flex justify-end">
							<button type="button" onclick={aplicar} disabled={!!error || !plan || guardando} class="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0f3b5e] text-white text-sm font-medium hover:bg-[#0c2f4c] disabled:opacity-40">
								{#if guardando}<Loader2 size={16} class="animate-spin" />{/if} Aplicar cambio
							</button>
						</div>
					</section>

					<!-- Detalle: cada cuenta de la serie -->
					<section>
						<h3 class="text-sm font-semibold text-slate-700 mb-2">Pagos de la serie ({activas.length})</h3>
						<div class="overflow-x-auto rounded-lg border border-slate-200">
							<table class="w-full text-sm">
								<thead class="bg-slate-50 text-xs text-slate-500">
									<tr>
										<th class="px-3 py-2 text-left font-medium">Emisión</th>
										<th class="px-3 py-2 text-left font-medium">Vencimiento</th>
										<th class="px-3 py-2 text-right font-medium">Monto</th>
										<th class="px-3 py-2 text-right font-medium">Pagado</th>
										<th class="px-3 py-2 text-left font-medium">Estado</th>
									</tr>
								</thead>
								<tbody>
									{#each serie as c (c.id_cuenta_pagar)}
										{@const baja = c.activo === false}
										<tr class={`border-t border-slate-100 ${baja ? 'text-slate-400 line-through' : c.id_cuenta_pagar === cuenta.id_cuenta_pagar ? 'bg-blue-50' : ''}`}>
											<td class="px-3 py-1.5 whitespace-nowrap">{fecha(c.fecha_emision)}</td>
											<td class="px-3 py-1.5 whitespace-nowrap">{fecha(c.fecha_pago_programada || c.fecha_vencimiento)}</td>
											<td class="px-3 py-1.5 text-right whitespace-nowrap">{dinero(montoAcordado(c))}</td>
											<td class="px-3 py-1.5 text-right whitespace-nowrap">{formatCurrency(Number(c.monto_pagado))}</td>
											<td class="px-3 py-1.5">
												{#if baja}<span class="text-xs no-underline">Dada de baja</span>
												{:else}<span class={`inline-block whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-medium ${ESTADO[c.estado]?.clase ?? 'bg-slate-100 text-slate-600'}`}>{ESTADO[c.estado]?.texto ?? c.estado}</span>{/if}
											</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					</section>
				</div>
			{/if}
		</div>
	</div>
{/if}
