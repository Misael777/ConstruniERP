<script lang="ts">
	/** Calendario del mes: entregas programadas (aprobados), solicitudes por aprobar y entregas hechas. */
	import { MESES_LARGOS, eventosCalendario, sumarMesesPeriodo, type Bono, type EventoCalendario } from '$lib/modules/rrhh/services/bonos.service';

	let { bonos, hoy }: { bonos: Bono[]; hoy: string } = $props();

	// svelte-ignore state_referenced_locally
	let mesCal = $state(hoy.slice(0, 7));
	const marcas = $derived(eventosCalendario(bonos, mesCal));
	const COLOR_CAL: Record<EventoCalendario, { texto: string; celda: string; punto: string }> = {
		programado: { texto: 'Entrega programada', celda: 'bg-emerald-100 text-emerald-800', punto: 'bg-emerald-500' },
		pendiente: { texto: 'Aprobación pendiente', celda: 'bg-blue-100 text-blue-800', punto: 'bg-blue-500' },
		pagado: { texto: 'Pagado / entregado', celda: 'bg-amber-100 text-amber-800', punto: 'bg-amber-500' }
	};
	const semanas = $derived.by(() => {
		const [a, m] = mesCal.split('-').map(Number);
		const dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
		const offset = (new Date(Date.UTC(a, m - 1, 1)).getUTCDay() + 6) % 7;
		const celdas: (string | null)[] = [...Array(offset).fill(null), ...Array.from({ length: dias }, (_, i) => `${mesCal}-${String(i + 1).padStart(2, '0')}`)];
		while (celdas.length % 7) celdas.push(null);
		return Array.from({ length: celdas.length / 7 }, (_, i) => celdas.slice(i * 7, i * 7 + 7));
	});
</script>

<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 flex flex-col gap-2">
	<h3 class="text-sm font-bold text-slate-800">Calendario de entregas</h3>
	<div class="flex items-center justify-between">
		<button type="button" onclick={() => (mesCal = sumarMesesPeriodo(mesCal, -1))} class="w-7 h-7 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Mes anterior"><i class="fas fa-chevron-left text-xs"></i></button>
		<span class="text-sm font-semibold text-slate-700">{MESES_LARGOS[Number(mesCal.slice(5, 7)) - 1]} {mesCal.slice(0, 4)}</span>
		<button type="button" onclick={() => (mesCal = sumarMesesPeriodo(mesCal, 1))} class="w-7 h-7 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Mes siguiente"><i class="fas fa-chevron-right text-xs"></i></button>
	</div>
	<div class="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-400">{#each ['LU', 'MA', 'MI', 'JU', 'VI', 'SÁ', 'DO'] as d}<span>{d}</span>{/each}</div>
	{#each semanas as semana}
		<div class="grid grid-cols-7 gap-1 text-center">
			{#each semana as f}
				{#if !f}<span></span>
				{:else}
					{@const tipos = [...(marcas.get(f) ?? [])]}
					{@const principal = tipos[0] ? COLOR_CAL[tipos[0]] : null}
					<span title={tipos.map((t) => COLOR_CAL[t].texto).join(', ')} class={`h-7 rounded-full flex items-center justify-center text-[11px] ${principal ? `${principal.celda} font-bold` : 'text-slate-600'} ${f === hoy ? 'ring-2 ring-blue-400' : ''}`}>{Number(f.slice(8))}</span>
				{/if}
			{/each}
		</div>
	{/each}
	<div class="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-500 pt-1">
		{#each Object.values(COLOR_CAL) as c}<span class="flex items-center gap-1"><span class={`w-2 h-2 rounded-full ${c.punto}`}></span>{c.texto}</span>{/each}
	</div>
</section>
