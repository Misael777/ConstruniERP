<script lang="ts">
	/** Planificación Financiera → Metas: barras meta vs real por mes y, opcional, la línea de % de cumplimiento. */
	import { onDestroy } from 'svelte';
	import Chart from 'chart.js/auto';
	import { etiquetaMes, type PuntoMes } from '../services/metaCalculo';
	import { soles } from '../services/formato';

	let { puntos, conPorcentaje = false, colorReal = '#2563eb', alto = 240, etiqueta = 'Meta vs real' }: { puntos: PuntoMes[]; conPorcentaje?: boolean; colorReal?: string; alto?: number; etiqueta?: string } = $props();

	let canvas = $state<HTMLCanvasElement | null>(null);
	let chart: Chart | null = null;

	$effect(() => {
		const p = puntos;
		const conPct = conPorcentaje;
		const color = colorReal;
		if (!canvas) return;
		chart?.destroy();
		const datasets: any[] = [
			{ type: 'bar', label: 'Meta', data: p.map((x) => x.meta), backgroundColor: '#cbd5e1', borderRadius: 4, order: 2, yAxisID: 'y' },
			{ type: 'bar', label: 'Real', data: p.map((x) => x.real), backgroundColor: color, borderRadius: 4, order: 2, yAxisID: 'y' }
		];
		if (conPct)
			datasets.push({ type: 'line', label: '% cumplimiento', data: p.map((x) => (x.pct === null ? null : Math.round(x.pct * 100))), borderColor: '#f97316', backgroundColor: '#f97316', tension: 0.3, pointRadius: 3, spanGaps: true, order: 1, yAxisID: 'pct' });
		chart = new Chart(canvas, {
			type: 'bar',
			data: { labels: p.map((x) => etiquetaMes(x.mes)), datasets },
			options: {
				responsive: true,
				maintainAspectRatio: false,
				animation: false,
				interaction: { mode: 'index', intersect: false },
				plugins: {
					legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } },
					tooltip: { callbacks: { label: (c: any) => (c.dataset.yAxisID === 'pct' ? `${c.dataset.label}: ${c.raw}%` : `${c.dataset.label}: ${soles(c.raw)}`) } }
				},
				scales: {
					x: { grid: { display: false }, ticks: { font: { size: 10 } } },
					y: { beginAtZero: true, ticks: { font: { size: 10 }, callback: (v: any) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : v) } },
					...(conPct ? { pct: { position: 'right', beginAtZero: true, grid: { display: false }, ticks: { font: { size: 10 }, callback: (v: any) => `${v}%` } } } : {})
				}
			} as any
		});
	});
	onDestroy(() => chart?.destroy());
</script>

<div style:height={`${alto}px`} class="relative w-full">
	<canvas bind:this={canvas} aria-label={etiqueta}></canvas>
</div>
