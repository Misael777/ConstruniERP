<script lang="ts">
	/** Bloque compacto «Deudas por centro de costo»: cuota del mes de cada deuda activa y el total mensual. */
	import { supabase } from '$lib/supabaseClient';
	import { describeError } from '$lib/shared/describeError';
	import { cuotaDelMes, saldoActual } from '../services/deudaCalculo';
	import { getDeudas, nombreTipoDeuda, type CuotaDeuda, type Deuda } from '../services/deudas.service';
	import { cortoAmbito } from '../services/ambito';
	import { soles } from '../services/formato';

	let { mes, area = null, onTotal }: { mes: string; area?: string | null; onTotal?: (total: number) => void } = $props();

	const CHIP: Record<string, string> = {
		corporativo: 'bg-green-50 text-green-700 border-green-200',
		obra: 'bg-blue-50 text-blue-700 border-blue-200',
		consultoria: 'bg-amber-50 text-amber-700 border-amber-200',
		sin: 'bg-slate-50 text-slate-500 border-slate-200'
	};

	let deudas = $state.raw<Deuda[]>([]);
	let cuotas = $state.raw<CuotaDeuda[]>([]);
	let error = $state('');
	let cargando = $state(true);

	$effect(() => {
		getDeudas(supabase)
			.then((r) => {
				deudas = r.deudas.filter((d) => d.estado === 'activa');
				cuotas = r.cuotas;
			})
			.catch((e) => (error = describeError(e)))
			.finally(() => (cargando = false));
	});

	const filas = $derived(
		deudas
			.filter((d) => !area || d.ambito === area)
			.map((d) => ({ d, cuota: cuotaDelMes(d, cuotas, mes), saldo: saldoActual(d, cuotas) }))
			.filter((x) => x.saldo > 0 || x.cuota > 0)
			.sort((a, b) => b.cuota - a.cuota)
	);
	const total = $derived(filas.reduce((t, x) => t + x.cuota, 0));
	$effect(() => onTotal?.(total));
</script>

<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
	<div class="flex items-center gap-2">
		<h2 class="font-bold text-slate-800 flex-1"><i class="fas fa-building-columns text-orange-500 mr-2"></i>Deudas por Centro de Costo</h2>
		<a href="/finanzas/planificacion/deudas" class="text-xs font-semibold text-blue-600 hover:underline whitespace-nowrap">Ver deudas</a>
	</div>
	{#if cargando}
		<p class="text-sm text-slate-400 py-4">Cargando…</p>
	{:else if error}
		<p class="text-sm text-slate-400 py-4">No se pudieron leer las deudas. {error}</p>
	{:else if !filas.length}
		<p class="text-sm text-slate-400 italic py-4">Sin deudas activas{area ? ' en esta área' : ''}.</p>
	{:else}
		<div class="overflow-x-auto">
			<table class="w-full text-sm">
				<thead>
					<tr class="text-left text-xs text-slate-500 border-b border-slate-100">
						<th class="py-1.5 pr-2">Deuda</th>
						<th class="py-1.5 pr-2">Centro</th>
						<th class="py-1.5 text-right">Cuota del mes</th>
					</tr>
				</thead>
				<tbody>
					{#each filas.slice(0, 8) as x (x.d.id_deuda)}
						<tr class="border-b border-slate-50">
							<td class="py-1.5 pr-2 min-w-0">
								<span class="font-semibold text-slate-700 whitespace-nowrap">{x.d.codigo}</span>
								<span class="block text-[11px] text-slate-500 truncate max-w-48">{nombreTipoDeuda(x.d.tipo)} · {x.d.proveedor?.razon_social ?? ''}</span>
							</td>
							<td class="py-1.5 pr-2"><span class={`px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${CHIP[x.d.ambito ?? 'sin']}`}>{x.d.ambito === 'corporativo' ? cortoAmbito(x.d.ambito) : x.d.centro_costo?.codigo}</span></td>
							<td class="py-1.5 text-right tabular-nums whitespace-nowrap">{soles(x.cuota)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			{#if filas.length > 8}<p class="text-[11px] text-slate-400 mt-1">y {filas.length - 8} más…</p>{/if}
		</div>
	{/if}
	<div class="mt-auto rounded-lg bg-slate-50 px-3 py-2 flex items-center justify-between font-bold text-slate-700 text-sm">
		<span>Total cuota de deudas mensual</span><span class="tabular-nums whitespace-nowrap">{soles(total)}</span>
	</div>
</div>
