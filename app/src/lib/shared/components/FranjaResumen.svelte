<script lang="ts">
	/** Franja "Resumen" de los diseños de la clienta (título oscuro con corte naranja + indicadores). Tickets #206/#210. */
	let {
		titulo,
		icono = 'fa-chart-simple',
		items
	}: { titulo: string; icono?: string; items: { icono: string; color: string; valor: string; texto: string; detalle?: string }[] } = $props();
</script>

<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden flex flex-col lg:flex-row min-w-0">
	<div class="relative shrink-0 lg:w-48">
		<div class="absolute inset-0 bg-orange-500 corte"></div>
		<div class="relative h-full bg-slate-900 text-white flex items-center gap-3 px-5 py-4 corte-int">
			<i class={`fas ${icono} text-2xl`}></i><span class="text-sm font-semibold leading-tight">{titulo}</span>
		</div>
	</div>
	<div class="flex-1 grid grid-cols-2 md:grid-cols-3 xl:grid-flow-col xl:auto-cols-[minmax(min-content,1fr)] gap-y-2 py-2 min-w-0">
		{#each items as it}
			<div class="flex items-center gap-3 px-4 py-1.5 min-w-0 xl:border-l xl:first:border-l-0 border-slate-100">
				<span class={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${it.color}`}><i class={`fas ${it.icono} text-lg`}></i></span>
				<span class="min-w-0">
					<b class="block text-xl text-slate-800 leading-tight tabular-nums whitespace-nowrap">{it.valor}</b>
					<span class="block text-[11px] text-slate-600 leading-tight">{it.texto}</span>
					{#if it.detalle}<span class="block text-[10px] text-slate-400 leading-tight">{it.detalle}</span>{/if}
				</span>
			</div>
		{/each}
	</div>
</div>

<style>
	.corte {
		clip-path: polygon(0 0, 100% 0, calc(100% - 22px) 100%, 0 100%);
	}
	.corte-int {
		clip-path: polygon(0 0, calc(100% - 8px) 0, calc(100% - 30px) 100%, 0 100%);
	}
</style>
