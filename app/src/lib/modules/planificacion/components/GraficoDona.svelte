<script lang="ts">
	/** Planificación Financiera → Proyecciones: dona de distribución (el total va al centro, fuera del canvas). */
	import { onDestroy } from 'svelte';
	import Chart from 'chart.js/auto';
	import { soles } from '../services/formato';

	let { partes, alto = 170 }: { partes: { nombre: string; monto: number; color: string }[]; alto?: number } = $props();

	let canvas = $state<HTMLCanvasElement | null>(null);
	let chart: Chart | null = null;

	$effect(() => {
		const p = partes.filter((x) => x.monto > 0);
		if (!canvas) return;
		chart?.destroy();
		chart = new Chart(canvas, {
			type: 'doughnut',
			data: {
				labels: p.length ? p.map((x) => x.nombre) : ['Sin inversión'],
				datasets: [{ data: p.length ? p.map((x) => x.monto) : [1], backgroundColor: p.length ? p.map((x) => x.color) : ['#e2e8f0'], borderWidth: 2, borderColor: '#fff' }]
			},
			options: {
				responsive: true,
				maintainAspectRatio: false,
				animation: false,
				cutout: '62%',
				plugins: {
					legend: { display: false },
					tooltip: { enabled: p.length > 0, callbacks: { label: (c: any) => `${c.label}: ${soles(c.raw)}` } }
				}
			}
		});
	});

	onDestroy(() => chart?.destroy());
</script>

<div style:height={`${alto}px`} class="relative"><canvas bind:this={canvas}></canvas></div>
