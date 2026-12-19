<script lang="ts">
	/** Alterna la lista normal con la de dados de baja. Solo lo ve el administrador. */
	import { isAdmin } from '$lib/stores/permisos.svelte';
	let { ver = $bindable(false) }: { ver: boolean } = $props();
</script>

{#if isAdmin()}
	<button type="button" onclick={() => (ver = !ver)} class={`h-10 px-3 rounded-xl border text-sm font-semibold flex items-center gap-2 ${ver ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
		<i class={`fas ${ver ? 'fa-arrow-left' : 'fa-trash-can-arrow-up'}`}></i>{ver ? 'Volver' : 'Ver eliminados'}
	</button>
{/if}
