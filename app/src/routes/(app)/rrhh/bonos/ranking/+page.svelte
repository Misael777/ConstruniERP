<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e incentivos → Ranking (pestaña del diseño del 22/12/2026): colaboradores ordenados por
	 * incentivos otorgados (aprobados o entregados) en el mes o en el año elegido, con el monto por modalidad.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import CabeceraBonos from '$lib/modules/rrhh/components/bonos/CabeceraBonos.svelte';
	import NuevoBonoModal from '$lib/modules/rrhh/components/bonos/NuevoBonoModal.svelte';
	import AvatarBono from '$lib/modules/rrhh/components/bonos/AvatarBono.svelte';
	import { MODALIDADES, MODALIDADES_LISTA, getBonos, nombrePersona, rankingColaboradores, type Bono } from '$lib/modules/rrhh/services/bonos.service';

	const hoy = hoyLima();
	let periodo = $state<string | null>(hoy.slice(0, 7));
	let alcance = $state<'mes' | 'anio'>('mes');
	let cargando = $state(true);
	let bonos = $state<Bono[]>([]);
	let q = $state('');
	let nuevo = $state(false);

	async function cargar() {
		try {
			bonos = await getBonos(supabase);
		} catch (err) {
			toast.error(`No se pudo cargar el ranking. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	const mes = $derived(periodo ?? hoy.slice(0, 7));
	const delAlcance = $derived(bonos.filter((b) => b.estado !== 'baja' && (alcance === 'mes' ? b.periodo === mes : b.periodo.startsWith(mes.slice(0, 4)))));
	const ranking = $derived(rankingColaboradores(delAlcance));
	const filtrado = $derived(ranking.map((r, i) => ({ ...r, puesto: i + 1 })).filter((r) => !q.trim() || `${nombrePersona(r.personal)} ${r.personal?.cargo ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())));
	const total = $derived(ranking.reduce((t, r) => t + r.monto, 0));
	const maximo = $derived(Math.max(1, ...ranking.map((r) => r.monto)));
	const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
	const MEDALLA = ['bg-amber-100 text-amber-600 border-amber-200', 'bg-slate-100 text-slate-500 border-slate-200', 'bg-orange-100 text-orange-700 border-orange-200'];
</script>

<svelte:head>
	<title>Ranking de bonos | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<CabeceraBonos bind:periodo {hoy} onNuevo={() => (nuevo = true)}>
		{#snippet acciones()}
			<div class="flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs font-semibold" role="group" aria-label="Alcance del ranking">
				{#each [{ v: 'mes', t: 'Mes' }, { v: 'anio', t: `Año ${mes.slice(0, 4)}` }] as x}
					<button type="button" aria-pressed={alcance === x.v} onclick={() => (alcance = x.v as typeof alcance)} class={`h-9 px-3 rounded-lg ${alcance === x.v ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{x.t}</button>
				{/each}
			</div>
		{/snippet}
	</CabeceraBonos>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		{#if cargando}
			<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
		{:else if !ranking.length}
			<div class="rounded-2xl border border-slate-100 bg-white py-16 text-center text-sm text-slate-400"><i class="fas fa-trophy text-3xl text-slate-200 mb-2 block"></i>Sin incentivos otorgados en este {alcance === 'mes' ? 'mes' : 'año'}.</div>
		{:else}
			<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
				{#each ranking.slice(0, 3) as r, i (r.id_personal)}
					<div class="rounded-2xl bg-white border border-slate-100 shadow-sm p-4 flex items-center gap-3 min-w-0">
						<span class={`w-9 h-9 rounded-full border flex items-center justify-center font-bold shrink-0 ${MEDALLA[i]}`}>{i + 1}</span>
						<AvatarBono p={r.personal} clase="w-11 h-11" />
						<div class="min-w-0 flex-1">
							<div class="text-sm font-bold text-slate-800 truncate">{nombrePersona(r.personal)}</div>
							<div class="text-[11px] text-slate-500 truncate">{r.personal?.cargo ?? ''}</div>
							<div class="text-base font-bold text-blue-700 tabular-nums">{soles(r.monto)} <span class="text-[11px] font-normal text-slate-400">· {r.cantidad} {r.cantidad === 1 ? 'incentivo' : 'incentivos'}</span></div>
						</div>
					</div>
				{/each}
			</div>

			<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
				<div class="flex flex-wrap items-center justify-between gap-2 mb-3">
					<h2 class="text-sm font-bold text-slate-800">{ranking.length} colaboradores · {soles(total)}</h2>
					<input class="h-9 w-64 max-w-full rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" bind:value={q} placeholder="Buscar colaborador…" aria-label="Buscar colaborador" />
				</div>
				<div class="overflow-x-auto">
					<table class="w-full text-xs min-w-[44rem]">
						<thead><tr class="text-left text-[10px] uppercase text-slate-400 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2"><th class="w-10">#</th><th>Colaborador</th><th class="text-right">Incentivos</th>{#each MODALIDADES_LISTA as m}<th class="text-right">{MODALIDADES[m].texto}</th>{/each}<th>Total</th></tr></thead>
						<tbody>
							{#each filtrado as r (r.id_personal)}
								<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:px-2">
									<td class={`font-bold ${r.puesto <= 3 ? 'text-amber-500' : 'text-slate-400'}`}>{r.puesto}</td>
									<td><span class="flex items-center gap-2 min-w-0"><AvatarBono p={r.personal} clase="w-7 h-7" /><span class="min-w-0"><span class="block font-semibold text-slate-800 truncate">{nombrePersona(r.personal)}</span><span class="block text-[10px] text-slate-400 truncate">{r.personal?.cargo ?? ''}</span></span></span></td>
									<td class="text-right tabular-nums">{r.cantidad}</td>
									{#each MODALIDADES_LISTA as m}<td class={`text-right tabular-nums ${r.modalidades[m] ? 'text-slate-700' : 'text-slate-300'}`}>{r.modalidades[m] ? soles(r.modalidades[m]) : '—'}</td>{/each}
									<td class="min-w-[10rem]"><span class="flex items-center gap-2"><span class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full rounded-full bg-blue-600" style:width={`${(r.monto / maximo) * 100}%`}></span></span><b class="tabular-nums whitespace-nowrap">{soles(r.monto)}</b></span></td>
								</tr>
							{:else}
								<tr><td colspan="7" class="py-10 text-center text-slate-400">Nadie coincide con la búsqueda.</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>
			<p class="text-[11px] text-slate-500"><i class="fas fa-circle-info mr-1"></i>Cuenta los incentivos aprobados y los ya entregados del {alcance === 'mes' ? 'mes' : 'año'} (por su periodo), en soles con impuestos de ley.</p>
		{/if}
	</div>
</div>

<NuevoBonoModal open={nuevo} {hoy} onClose={() => (nuevo = false)} onGuardado={async () => { nuevo = false; await cargar(); }} />
