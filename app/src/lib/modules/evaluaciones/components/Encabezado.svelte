<script lang="ts">
	import type { Snippet } from 'svelte';
	/** Encabezado de las páginas de Evaluaciones (título, migas y acciones a la derecha). */
	/** icono: clase de FontAwesome (p. ej. «fa-graduation-cap»); se muestra en un recuadro azul a la izquierda. */
	let { titulo, subtitulo, icono, acciones }: { titulo: string; subtitulo: string; icono?: string; acciones?: Snippet } = $props();
</script>

<div class="flex-shrink-0 px-4 sm:px-6 py-4 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-3">
	<div class="min-w-0 flex items-center gap-3">
		{#if icono}<span class="w-11 h-11 shrink-0 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm"><i class={`fas ${icono} text-lg`}></i></span>{/if}
		<div class="min-w-0">
		<h1 class="font-bold text-slate-800 text-2xl leading-tight">{titulo}</h1>
		<p class="text-sm text-slate-500">{subtitulo}</p>
		</div>
	</div>
	{#if acciones}<div class="flex flex-wrap items-center gap-2">{@render acciones()}</div>{/if}
</div>
