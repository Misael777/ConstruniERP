<script lang="ts">
	/** 1–5 estrellas. Con onchange se puede calificar (tocar la misma estrella otra vez la quita). */
	let { valor = 0, onchange, tamano = 'text-base', etiqueta = 'Calificación' }: { valor?: number; onchange?: (v: number) => void; tamano?: string; etiqueta?: string } = $props();
</script>

<span class="inline-flex items-center gap-0.5" role={onchange ? 'radiogroup' : 'img'} aria-label={`${etiqueta}: ${valor} de 5`}>
	{#each [1, 2, 3, 4, 5] as n}
		{#if onchange}
			<button type="button" role="radio" aria-checked={valor === n} aria-label={`${n} estrella${n === 1 ? '' : 's'}`} onclick={() => onchange(valor === n ? 0 : n)} class={`${tamano} leading-none transition-transform hover:scale-110 ${n <= valor ? 'text-amber-400' : 'text-slate-200 hover:text-amber-200'}`}>
				<i class="fas fa-star"></i>
			</button>
		{:else}
			<i class={`fas fa-star ${tamano} ${n <= valor ? 'text-amber-400' : 'text-slate-200'}`}></i>
		{/if}
	{/each}
</span>
