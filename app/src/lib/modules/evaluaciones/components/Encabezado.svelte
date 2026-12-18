<script lang="ts">
	import type { Snippet } from 'svelte';
	/** Encabezado de las páginas de Evaluaciones (título, migas y acciones a la derecha). */
	let { titulo, subtitulo, acciones }: { titulo: string; subtitulo: string; acciones?: Snippet } = $props();
</script>

<div class="flex-shrink-0 px-4 sm:px-6 py-4 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-3">
	<div class="min-w-0">
		<h1 class="font-bold text-slate-800 text-2xl leading-tight">{titulo}</h1>
		<p class="text-sm text-slate-500">{subtitulo}</p>
	</div>
	{#if acciones}<div class="flex flex-wrap items-center gap-2">{@render acciones()}</div>{/if}
</div>
