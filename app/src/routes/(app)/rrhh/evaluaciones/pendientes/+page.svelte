<script lang="ts">
	/**
	 * Evaluaciones → Pendientes: a quién falta evaluar en el periodo actual, las que están en curso (borrador u
	 * observadas), las enviadas a revisión de RR. HH. y las que están por vencer o vencidas (?ver=vencer).
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { getPersonal, hoyLima, type Personal } from '$lib/modules/personal/services/personal.service';
	import {
		ESTADOS_EVALUACION,
		TIPOS_EVALUACION,
		getEvaluaciones,
		nombreColaborador,
		nombrePeriodo,
		nombreProyecto,
		periodoDe,
		type EvaluacionLista,
		type TipoEvaluacion
	} from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';

	const hoy = hoyLima();
	type Vista = 'por_evaluar' | 'en_curso' | 'revision' | 'vencer';
	let vista = $state<Vista>(page.url.searchParams.get('ver') === 'vencer' ? 'vencer' : 'por_evaluar');
	let tipo = $state<TipoEvaluacion>('mensual');
	let cargando = $state(true);
	let personal = $state<Personal[]>([]);
	let evaluaciones = $state<EvaluacionLista[]>([]);
	let busqueda = $state('');
	const puedeAprobar = $derived(hasPermiso('aprobar_evaluaciones'));

	onMount(async () => {
		try {
			[personal, evaluaciones] = await Promise.all([getPersonal(supabase), getEvaluaciones(supabase, { desdePeriodo: `${Number(hoy.slice(0, 4)) - 1}-01` })]);
		} catch (err) {
			toast.error(`No se pudieron cargar las evaluaciones. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	});

	const periodo = $derived(periodoDe(tipo, hoy));
	const coincide = (texto: string) => !busqueda.trim() || texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(busqueda.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
	const nombreP = (p: Personal) => [p.nombres, p.apellidos].filter(Boolean).join(' ') || p.nombre || `Código ${p.pin}`;

	/** Trabajadores activos sin evaluación (de ningún estado) en el periodo actual. */
	const porEvaluar = $derived.by(() => {
		const con = new Set(evaluaciones.filter((e) => e.tipo === tipo && e.periodo === periodo).map((e) => e.id_personal));
		return personal.filter((p) => !con.has(p.id_personal) && coincide(`${nombreP(p)} ${p.cargo ?? ''} ${p.centro_costo?.nombre ?? ''}`));
	});
	const enCurso = $derived(evaluaciones.filter((e) => (e.estado === 'borrador' || e.estado === 'observada') && coincide(`${nombreColaborador(e.personal)} ${nombreProyecto(e.centro_costo)}`)));
	const enRevision = $derived(evaluaciones.filter((e) => e.estado === 'en_revision' && coincide(`${nombreColaborador(e.personal)} ${nombreProyecto(e.centro_costo)}`)));
	/** Siguiente evaluación de la última evaluación de cada trabajador y tipo: vencida o en los próximos 15 días. */
	const porVencer = $derived.by(() => {
		const ultima = new Map<string, EvaluacionLista>();
		for (const e of evaluaciones) {
			const k = `${e.id_personal}-${e.tipo}`;
			const previa = ultima.get(k);
			if (!previa || e.periodo > previa.periodo) ultima.set(k, e);
		}
		const limite = new Date(Date.parse(`${hoy}T00:00:00Z`) + 15 * 86_400_000).toISOString().slice(0, 10);
		return [...ultima.values()]
			.filter((e) => e.siguiente_evaluacion && e.siguiente_evaluacion <= limite && coincide(nombreColaborador(e.personal)))
			.sort((a, b) => a.siguiente_evaluacion!.localeCompare(b.siguiente_evaluacion!));
	});
	const diasHasta = (f: string) => Math.round((Date.parse(`${f}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000);
	const fecha = (f: string | null | undefined) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');

	const VISTAS = $derived([
		{ id: 'por_evaluar' as Vista, texto: 'Por evaluar', n: porEvaluar.length, icono: 'fa-user-clock' },
		{ id: 'en_curso' as Vista, texto: 'En curso', n: enCurso.length, icono: 'fa-pen-to-square' },
		{ id: 'revision' as Vista, texto: 'En revisión RR. HH.', n: enRevision.length, icono: 'fa-user-check' },
		{ id: 'vencer' as Vista, texto: 'Por vencer', n: porVencer.length, icono: 'fa-calendar-xmark' }
	]);
</script>

<svelte:head>
	<title>Evaluaciones pendientes | Recursos Humanos - Construni ERP</title>
</svelte:head>

{#snippet filaEvaluacion(e: EvaluacionLista, accion: string)}
	<tr class="border-b border-slate-100 hover:bg-slate-50/60">
		<td class="px-3 py-2"><div class="font-medium text-slate-800">{nombreColaborador(e.personal)}</div><div class="text-[11px] text-slate-400">{e.puesto ?? e.personal?.cargo ?? ''}</div></td>
		<td class="px-3 py-2 text-slate-600">{nombreProyecto(e.centro_costo)}</td>
		<td class="px-3 py-2 text-slate-600">{e.tipo === 'mensual' ? 'Mensual' : '6 Meses'} · {nombrePeriodo(e.tipo, e.periodo)}</td>
		<td class="px-3 py-2 text-slate-600">{e.evaluador?.nombre ?? '—'}</td>
		<td class="px-3 py-2"><span class={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${ESTADOS_EVALUACION[e.estado].clase}`}>{ESTADOS_EVALUACION[e.estado].texto}</span></td>
		<td class="px-3 py-2 text-right"><a href={`/rrhh/evaluaciones/nueva?id=${e.id_evaluacion}`} class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700">{accion}</a></td>
	</tr>
{/snippet}

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Evaluaciones Pendientes" subtitulo="Evaluaciones de Desempeño › Pendientes">
		{#snippet acciones()}
			<input bind:value={busqueda} placeholder="Buscar colaborador o proyecto…" class="h-10 w-60 rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
			<a href="/rrhh/evaluaciones/nueva" class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700"><i class="fas fa-plus"></i> Nueva Evaluación</a>
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
			{#each VISTAS as v}
				<button type="button" onclick={() => (vista = v.id)} class={`rounded-2xl border p-4 text-left flex items-center gap-3 transition-colors ${vista === v.id ? 'bg-blue-600 border-blue-600 text-white shadow' : 'bg-white border-slate-100 text-slate-700 hover:bg-slate-50 shadow-sm'}`}>
					<i class={`fas ${v.icono} text-xl ${vista === v.id ? 'text-white' : 'text-blue-600'}`}></i>
					<span><span class="block text-2xl font-extrabold leading-none">{cargando ? '…' : v.n}</span><span class="text-xs">{v.texto}</span></span>
				</button>
			{/each}
		</div>

		{#if cargando}
			<div class="flex items-center justify-center py-16 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando…</span></div>
		{:else if vista === 'por_evaluar'}
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
				<div class="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100">
					<h2 class="text-sm font-bold text-slate-800">Sin evaluación en {nombrePeriodo(tipo, periodo)}</h2>
					<div class="flex rounded-xl border border-slate-200 p-0.5 text-xs">
						{#each TIPOS_EVALUACION as t}<button type="button" onclick={() => (tipo = t.value)} class={`px-3 py-1.5 rounded-lg font-semibold ${tipo === t.value ? 'bg-blue-600 text-white' : 'text-slate-600'}`}>{t.corto}</button>{/each}
					</div>
				</div>
				{#if !porEvaluar.length}
					<p class="py-12 text-center text-sm text-slate-400">Todos los colaboradores tienen su evaluación de este periodo.</p>
				{:else}
					<div class="overflow-x-auto">
						<table class="w-full text-sm">
							<thead class="bg-slate-50 text-xs text-slate-500 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-2 [&_th]:text-left"><tr><th>Colaborador</th><th>Cargo</th><th>Obra o área</th><th></th></tr></thead>
							<tbody>
								{#each porEvaluar as p (p.id_personal)}
									<tr class="border-b border-slate-100 hover:bg-slate-50/60">
										<td class="px-3 py-2 font-medium text-slate-800">{nombreP(p)}</td>
										<td class="px-3 py-2 text-slate-600">{p.cargo ?? '—'}</td>
										<td class="px-3 py-2 text-slate-600">{p.centro_costo?.nombre ?? '—'}</td>
										<td class="px-3 py-2 text-right"><a href={`/rrhh/evaluaciones/nueva?tipo=${tipo}&personal=${p.id_personal}&periodo=${periodo}`} class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"><i class="fas fa-clipboard-check"></i> Evaluar</a></td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</div>
		{:else if vista === 'vencer'}
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
				<h2 class="px-4 py-3 text-sm font-bold text-slate-800 border-b border-slate-100">Próxima evaluación vencida o en los próximos 15 días</h2>
				{#if !porVencer.length}
					<p class="py-12 text-center text-sm text-slate-400">No hay evaluaciones por vencer.</p>
				{:else}
					<div class="overflow-x-auto">
						<table class="w-full text-sm">
							<thead class="bg-slate-50 text-xs text-slate-500 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-2 [&_th]:text-left"><tr><th>Colaborador</th><th>Tipo</th><th>Última evaluación</th><th>Próxima</th><th></th></tr></thead>
							<tbody>
								{#each porVencer as e (e.id_evaluacion)}
									{@const d = diasHasta(e.siguiente_evaluacion!)}
									<tr class="border-b border-slate-100">
										<td class="px-3 py-2 font-medium text-slate-800">{nombreColaborador(e.personal)}</td>
										<td class="px-3 py-2 text-slate-600">{e.tipo === 'mensual' ? 'Mensual' : '6 Meses'}</td>
										<td class="px-3 py-2 text-slate-600">{nombrePeriodo(e.tipo, e.periodo)}</td>
										<td class="px-3 py-2"><span class={`text-xs font-semibold px-2 py-0.5 rounded-full border ${d < 0 ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>{fecha(e.siguiente_evaluacion)} · {d < 0 ? `vencida hace ${-d} día${d === -1 ? '' : 's'}` : d === 0 ? 'hoy' : `en ${d} día${d === 1 ? '' : 's'}`}</span></td>
										<td class="px-3 py-2 text-right"><a href={`/rrhh/evaluaciones/nueva?tipo=${e.tipo}&personal=${e.id_personal}`} class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"><i class="fas fa-clipboard-check"></i> Evaluar</a></td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</div>
		{:else}
			{@const lista = vista === 'en_curso' ? enCurso : enRevision}
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
				<h2 class="px-4 py-3 text-sm font-bold text-slate-800 border-b border-slate-100">{vista === 'en_curso' ? 'Borradores y evaluaciones observadas por RR. HH.' : 'Enviadas a revisión de RR. HH.'}</h2>
				{#if !lista.length}
					<p class="py-12 text-center text-sm text-slate-400">No hay evaluaciones aquí.</p>
				{:else}
					<div class="overflow-x-auto">
						<table class="w-full text-sm">
							<thead class="bg-slate-50 text-xs text-slate-500 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-2 [&_th]:text-left"><tr><th>Colaborador</th><th>Proyecto / Obra</th><th>Periodo</th><th>Evaluador</th><th>Estado</th><th></th></tr></thead>
							<tbody>
								{#each lista as e (e.id_evaluacion)}
									{@render filaEvaluacion(e, vista === 'en_curso' ? 'Continuar' : puedeAprobar ? 'Revisar' : 'Ver')}
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</div>
		{/if}

		<AccesosRapidos />
	</div>
</div>
