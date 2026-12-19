<script lang="ts" module>
	export interface Kpi {
		titulo: string;
		valor: string | number;
		detalle?: string;
		icono: string;
		/** Clases del círculo del ícono. */
		color: string;
		clase?: string;
	}
</script>

<script lang="ts">
	let { lista, columnas = 'lg:grid-cols-4', compacta = false }: { lista: Kpi[]; columnas?: string; /** Sin ícono, para columnas angostas. */ compacta?: boolean } = $props();
</script>

<div class={`grid grid-cols-2 ${columnas} gap-3 sm:gap-4`}>
	{#each lista as k}
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex items-center gap-3 min-w-0">
			{#if !compacta}<span class={`w-11 h-11 rounded-full hidden sm:flex items-center justify-center shrink-0 ${k.color}`}><i class={`fas ${k.icono} text-lg`}></i></span>{/if}
			<div class="min-w-0">
				<div class="text-xs font-semibold text-slate-600 leading-tight">{k.titulo}</div>
				<div class={`${compacta ? 'text-lg' : 'text-2xl'} font-extrabold leading-tight whitespace-nowrap ${k.clase ?? 'text-slate-800'}`}>{k.valor}</div>
				{#if k.detalle}<div class="text-[11px] text-slate-500 leading-tight">{k.detalle}</div>{/if}
			</div>
		</div>
	{/each}
</div>
