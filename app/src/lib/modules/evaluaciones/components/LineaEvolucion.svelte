<script lang="ts">
	/** Línea con área verde del "Evolución del Desempeño / Promedio General" (tickets #206/#210). Los meses sin dato no se dibujan. */
	let { puntos }: { puntos: { etiqueta: string; valor: number | null }[] } = $props();

	const W = 320, H = 120, X0 = 30, X1 = 12, Y0 = 14, Y1 = 18;
	const MIN = 70;
	const y = (v: number) => Y0 + (H - Y0 - Y1) * (1 - (Math.max(MIN, Math.min(100, v)) - MIN) / (100 - MIN));
	const x = (i: number) => X0 + (i * (W - X0 - X1)) / Math.max(1, puntos.length - 1);
	const con = $derived(puntos.map((p, i) => ({ ...p, i })).filter((p) => p.valor != null) as { etiqueta: string; valor: number; i: number }[]);
	const linea = $derived(con.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.valor).toFixed(1)}`).join(' '));
	const area = $derived(con.length ? `${linea} L${x(con[con.length - 1].i).toFixed(1)},${H - Y1} L${x(con[0].i).toFixed(1)},${H - Y1} Z` : '');
</script>

{#if con.length}
	<svg viewBox={`0 0 ${W} ${H}`} class="w-full h-auto" role="img" aria-label="Evolución del promedio">
		{#each [70, 80, 90, 100] as g}
			<line x1={X0} x2={W - X1} y1={y(g)} y2={y(g)} stroke="#f1f5f9" />
			<text x={X0 - 4} y={y(g) + 3} text-anchor="end" font-size="8" class="fill-slate-400">{g}%</text>
		{/each}
		<path d={area} fill="#16a34a" fill-opacity="0.12" />
		<path d={linea} fill="none" stroke="#16a34a" stroke-width="2" stroke-linejoin="round" />
		{#each con as p, k}
			{@const ultimo = k === con.length - 1}
			<circle cx={x(p.i)} cy={y(p.valor)} r="3" fill="#fff" stroke="#16a34a" stroke-width="2" />
			{#if ultimo}
				<rect x={x(p.i) - 15} y={y(p.valor) - 19} width="30" height="13" rx="3" fill="#16a34a" />
				<text x={x(p.i)} y={y(p.valor) - 9.5} text-anchor="middle" font-size="8" font-weight="700" fill="#fff">{Math.round(p.valor)}%</text>
			{:else}
				<text x={x(p.i)} y={y(p.valor) - 6} text-anchor="middle" font-size="8" font-weight="700" class="fill-slate-700">{Math.round(p.valor)}%</text>
			{/if}
		{/each}
		{#each puntos as p, i}
			<text x={x(i)} y={H - 5} text-anchor="middle" font-size="8" class="fill-slate-500">{p.etiqueta}</text>
		{/each}
	</svg>
{:else}
	<p class="py-8 text-center text-xs text-slate-400">Sin evaluaciones con puntaje en los últimos meses.</p>
{/if}
