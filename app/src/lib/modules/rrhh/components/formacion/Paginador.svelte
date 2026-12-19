<script lang="ts">
	let { pagina = $bindable(1), total, porPagina, nombre }: { pagina: number; total: number; porPagina: number; nombre: string } = $props();
	const paginas = $derived(Math.max(1, Math.ceil(total / porPagina)));
	const actual = $derived(Math.min(pagina, paginas));
	const B = 'h-9 px-3 rounded-lg border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40';
</script>

{#if total}
	<div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-100 text-xs text-slate-500">
		<span>Mostrando {Math.min(porPagina, total - (actual - 1) * porPagina)} de {total} {nombre}</span>
		{#if paginas > 1}
			<div class="flex items-center gap-2">
				<button type="button" class={B} onclick={() => (pagina = actual - 1)} disabled={actual === 1}>Anterior</button>
				<span>{actual} / {paginas}</span>
				<button type="button" class={B} onclick={() => (pagina = actual + 1)} disabled={actual === paginas}>Siguiente</button>
			</div>
		{/if}
	</div>
{/if}
