<script lang="ts">
	/** Gráfico de dona en SVG (sin librerías: igual en navegador, Windows y Android). */
	let {
		segmentos,
		centro = '',
		subtitulo = '',
		size = 150,
		grosor = 14,
		claseCentro = 'text-slate-800',
		escalaCentro = 0.18
	}: {
		segmentos: { valor: number; color: string }[];
		centro?: string;
		subtitulo?: string;
		size?: number;
		grosor?: number;
		claseCentro?: string;
		/** Tamaño del texto central relativo al diámetro (bajar para montos largos). */
		escalaCentro?: number;
	} = $props();
	const R = $derived(50 - grosor / 2);
	const C = $derived(2 * Math.PI * R);
	const total = $derived(segmentos.reduce((t, s) => t + Math.max(0, s.valor), 0));
	const arcos = $derived.by(() => {
		let acumulado = 0;
		return segmentos
			.filter((s) => s.valor > 0)
			.map((s) => {
				const largo = total ? (s.valor / total) * C : 0;
				const arco = { color: s.color, largo, desplazamiento: -acumulado };
				acumulado += largo;
				return arco;
			});
	});
</script>

<div class="relative shrink-0" style:width={`${size}px`} style:height={`${size}px`}>
	<svg viewBox="0 0 100 100" class="w-full h-full -rotate-90">
		<circle cx="50" cy="50" r={R} fill="none" stroke="#e2e8f0" stroke-width={grosor} />
		{#each arcos as a}
			<circle cx="50" cy="50" r={R} fill="none" stroke={a.color} stroke-width={grosor} stroke-dasharray={`${a.largo} ${C - a.largo}`} stroke-dashoffset={a.desplazamiento} />
		{/each}
	</svg>
	<div class="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
		<span class={`font-extrabold leading-none ${claseCentro}`} style:font-size={`${Math.round(size * escalaCentro)}px`}>{centro}</span>
		{#if subtitulo}<span class="text-[10px] text-slate-500 mt-1 leading-tight">{subtitulo}</span>{/if}
	</div>
</div>
