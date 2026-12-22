<script lang="ts">
	/**
	 * Cabecera de Bonos e incentivos (diseño de la clienta, 22/12/2026): título, mes opcional, acciones y el botón
	 * "Nuevo bono o incentivo"; debajo, las pestañas Resumen · Programas · Pagos y entregas · Ranking.
	 */
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { nombrePeriodoMes, sumarMesesPeriodo } from '$lib/modules/rrhh/services/bonos.service';

	let {
		subtitulo = '',
		periodo = $bindable(null),
		hoy,
		onNuevo,
		acciones
	}: {
		subtitulo?: string;
		/** Mes elegido (AAAA-MM); null = sin selector. */
		periodo?: string | null;
		hoy: string;
		onNuevo?: () => void;
		acciones?: Snippet;
	} = $props();

	const PESTANAS = [
		{ href: '/rrhh/bonos', texto: 'Resumen' },
		{ href: '/rrhh/bonos/programas', texto: 'Programas' },
		{ href: '/rrhh/bonos/pagos', texto: 'Pagos y entregas' },
		{ href: '/rrhh/bonos/ranking', texto: 'Ranking' }
	];
	const opcionesMes = $derived.by(() => {
		const lista = Array.from({ length: 15 }, (_, i) => sumarMesesPeriodo(hoy.slice(0, 7), 2 - i));
		if (periodo && !lista.includes(periodo)) lista.push(periodo);
		return lista.map((m) => ({ value: m, label: nombrePeriodoMes(m) }));
	});
</script>

<div class="flex-shrink-0 bg-white border-b border-slate-100 px-4 sm:px-6 pt-4">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="min-w-0">
			<h1 class="font-bold text-slate-800 text-2xl leading-tight">Bonos e incentivos</h1>
			{#if subtitulo}<p class="text-sm text-slate-500">{subtitulo}</p>{/if}
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if periodo != null}
				<div class="w-44">
					<SelectConSaldo options={opcionesMes} value={periodo} onchange={(v) => (periodo = v)} />
				</div>
			{/if}
			{@render acciones?.()}
			{#if onNuevo}
				<button type="button" onclick={onNuevo} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm"><i class="fas fa-plus"></i>Nuevo bono o incentivo</button>
			{/if}
		</div>
	</div>
	<nav class="flex gap-5 mt-3 text-sm overflow-x-auto" aria-label="Secciones de Bonos e incentivos">
		{#each PESTANAS as p}
			{@const activa = page.url.pathname === p.href}
			<a href={p.href} aria-current={activa ? 'page' : undefined} class={`pb-2.5 border-b-2 font-semibold whitespace-nowrap ${activa ? 'border-orange-500 text-slate-800' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>{p.texto}</a>
		{/each}
	</nav>
</div>
