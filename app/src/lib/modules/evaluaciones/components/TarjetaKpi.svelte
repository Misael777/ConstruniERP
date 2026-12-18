<script lang="ts">
	/** Tarjeta de indicador del tablero (ícono, título, número, detalle y variación vs. el periodo anterior). */
	let {
		icono,
		color,
		titulo,
		valor,
		detalle = '',
		variacion = null,
		textoVariacion = 'vs. mes anterior',
		unidadVariacion = '%',
		claseValor = 'text-slate-800'
	}: {
		icono: string;
		/** Clases del círculo del ícono, p. ej. "bg-blue-50 text-blue-600". */
		color: string;
		titulo: string;
		valor: string;
		detalle?: string;
		variacion?: number | null;
		textoVariacion?: string;
		unidadVariacion?: string;
		claseValor?: string;
	} = $props();
</script>

<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-2 min-w-0">
	<div class="flex items-start gap-3 min-w-0">
		<div class={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${color}`}><i class={`${icono} text-lg`}></i></div>
		<div class="min-w-0">
			<div class="text-xs font-semibold text-slate-700 leading-tight">{titulo}</div>
			<div class={`text-2xl font-extrabold leading-tight ${claseValor}`}>{valor}</div>
			{#if detalle}<div class="text-[11px] text-slate-500 truncate">{detalle}</div>{/if}
		</div>
	</div>
	<div class="text-[11px] text-slate-400 flex items-center gap-1.5 mt-auto">
		{#if variacion != null && Number.isFinite(variacion)}
			<span class={`font-bold ${variacion > 0 ? 'text-emerald-600' : variacion < 0 ? 'text-rose-600' : 'text-slate-500'}`}>
				<i class={`fas ${variacion > 0 ? 'fa-arrow-up' : variacion < 0 ? 'fa-arrow-down' : 'fa-minus'} text-[9px]`}></i>
				{Math.abs(Math.round(variacion * 10) / 10)}{unidadVariacion}
			</span>
		{:else}
			<span class="text-slate-300">—</span>
		{/if}
		<span>{textoVariacion}</span>
	</div>
</div>
