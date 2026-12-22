<script lang="ts">
	/** Evaluaciones → Historial: todas las evaluaciones, con filtros (?q= búsqueda, ?personal= un colaborador). */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import {
		ESTADOS_EVALUACION,
		eliminarEvaluacion,
		getEvaluaciones,
		nivelDe,
		nombreColaborador,
		nombrePeriodo,
		nombreProyecto,
		type EstadoEvaluacion,
		type EvaluacionLista
	} from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';
	import ResumenEvaluacionModal from '$lib/modules/evaluaciones/components/ResumenEvaluacionModal.svelte';

	let cargando = $state(true);
	let evaluaciones = $state<EvaluacionLista[]>([]);
	let busqueda = $state(page.url.searchParams.get('q') ?? '');
	const idPersonal = Number(page.url.searchParams.get('personal')) || null;
	let fTipo = $state('');
	let fEstado = $state('');
	let fPeriodo = $state('');
	let aEliminar = $state<EvaluacionLista | null>(null);
	let enResumen = $state<EvaluacionLista | null>(null);
	const puedeAprobar = $derived(hasPermiso('aprobar_evaluaciones'));

	async function cargar() {
		cargando = true;
		try {
			evaluaciones = await getEvaluaciones(supabase, idPersonal ? { idPersonal } : {});
		} catch (err) {
			toast.error(`No se pudo cargar el historial. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
	const periodos = $derived([...new Map(evaluaciones.map((e) => [`${e.tipo}|${e.periodo}`, nombrePeriodo(e.tipo, e.periodo)])).entries()].sort((a, b) => b[0].split('|')[1].localeCompare(a[0].split('|')[1])));
	const filtradas = $derived(
		evaluaciones.filter(
			(e) =>
				(!fTipo || e.tipo === fTipo) &&
				(!fEstado || e.estado === fEstado) &&
				(!fPeriodo || `${e.tipo}|${e.periodo}` === fPeriodo) &&
				(!busqueda.trim() || norm(`${nombreColaborador(e.personal)} ${e.puesto ?? ''} ${nombreProyecto(e.centro_costo)} ${e.evaluador?.nombre ?? ''} ${e.area ?? ''}`).includes(norm(busqueda.trim())))
		)
	);
	const fecha = (f: string | null | undefined) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');
	const puedeEliminar = (e: EvaluacionLista) => e.estado === 'borrador' || puedeAprobar;

	async function eliminar() {
		if (!aEliminar) return;
		try {
			await eliminarEvaluacion(supabase, aEliminar.id_evaluacion);
			toast.success('Evaluación eliminada.');
			evaluaciones = evaluaciones.filter((e) => e.id_evaluacion !== aEliminar!.id_evaluacion);
		} catch (err) {
			toast.error(`No se pudo eliminar. ${describeError(err)}`);
		} finally {
			aEliminar = null;
		}
	}
</script>

<svelte:head>
	<title>Historial de evaluaciones | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Historial de Evaluaciones" subtitulo={idPersonal && evaluaciones[0] ? `Evaluaciones de ${nombreColaborador(evaluaciones[0].personal)}` : 'Evaluaciones de Desempeño › Historial'}>
		{#snippet acciones()}
			{#if idPersonal}<a href="/rrhh/evaluaciones/historial" class="h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-600 flex items-center hover:bg-slate-50">Ver todos</a>{/if}
			<a href="/rrhh/evaluaciones/nueva" class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700"><i class="fas fa-plus"></i> Nueva Evaluación</a>
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
			<label class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Buscar</span><input bind:value={busqueda} placeholder="Colaborador, proyecto, evaluador…" class="h-[38px] rounded-lg border border-slate-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" /></label>
			<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Tipo</span><SelectConSaldo value={fTipo} options={[{ value: '', label: 'Todos' }, { value: 'mensual', label: 'Mensual' }, { value: 'semestral', label: 'Semestral (6 meses)' }]} onchange={(v) => (fTipo = v)} /></div>
			<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Periodo</span><SelectConSaldo value={fPeriodo} options={[{ value: '', label: 'Todos' }, ...periodos.map(([value, label]) => ({ value, label }))]} onchange={(v) => (fPeriodo = v)} /></div>
			<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Estado</span><SelectConSaldo value={fEstado} options={[{ value: '', label: 'Todos' }, ...Object.entries(ESTADOS_EVALUACION).map(([value, e]) => ({ value, label: e.texto }))]} onchange={(v) => (fEstado = v)} /></div>
		</div>

		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
			{#if cargando}
				<div class="flex items-center justify-center py-16 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando…</span></div>
			{:else if !filtradas.length}
				<p class="py-12 text-center text-sm text-slate-400">{evaluaciones.length ? 'Ninguna evaluación cumple los filtros.' : 'Todavía no hay evaluaciones registradas.'}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-sm min-w-[900px]">
						<thead class="bg-slate-50 text-xs text-slate-500 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:whitespace-nowrap">
							<tr><th>Colaborador</th><th>Proyecto / Obra</th><th>Tipo · Periodo</th><th>Fecha</th><th>Evaluador</th><th class="!text-right">Puntaje</th><th>Estado</th><th></th></tr>
						</thead>
						<tbody>
							{#each filtradas as e (e.id_evaluacion)}
								{@const n = nivelDe(e.puntaje_final)}
								<tr class="border-b border-slate-100 hover:bg-slate-50/60">
									<td class="px-3 py-2"><div class="font-medium text-slate-800">{nombreColaborador(e.personal)}</div><div class="text-[11px] text-slate-400">{e.puesto ?? ''}{e.area ? ` · ${e.area}` : ''}</div></td>
									<td class="px-3 py-2 text-slate-600">{nombreProyecto(e.centro_costo)}</td>
									<td class="px-3 py-2 text-slate-600 whitespace-nowrap">{e.tipo === 'mensual' ? 'Mensual' : '6 Meses'} · {nombrePeriodo(e.tipo, e.periodo)}</td>
									<td class="px-3 py-2 text-slate-600 whitespace-nowrap">{fecha(e.fecha_evaluacion)}</td>
									<td class="px-3 py-2 text-slate-600">{e.evaluador?.nombre ?? '—'}</td>
									<td class="px-3 py-2 text-right">{#if e.puntaje_final != null}<span class={`text-xs font-bold px-2 py-0.5 rounded border ${n?.clase}`}>{e.puntaje_final.toFixed(1)} · {n?.texto}</span>{:else}<span class="text-slate-300">—</span>{/if}</td>
									<td class="px-3 py-2"><span class={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${ESTADOS_EVALUACION[e.estado].clase}`}>{ESTADOS_EVALUACION[e.estado].texto}</span></td>
									<td class="px-3 py-2 text-right whitespace-nowrap">
										<button type="button" onclick={() => (enResumen = e)} class="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0f3b5e]" title="Ver resumen" aria-label="Ver resumen"><i class="fas fa-circle-info"></i></button>
										<a href={`/rrhh/evaluaciones/nueva?id=${e.id_evaluacion}`} class="inline-flex items-center justify-center w-8 h-8 rounded-lg text-blue-600 hover:bg-blue-50" title={e.estado === 'borrador' || e.estado === 'observada' ? 'Continuar' : 'Ver'}><i class={`fas ${e.estado === 'borrador' || e.estado === 'observada' ? 'fa-pen' : 'fa-eye'}`}></i></a>
										{#if puedeEliminar(e)}<button type="button" onclick={() => (aEliminar = e)} class="inline-flex items-center justify-center w-8 h-8 rounded-lg text-rose-500 hover:bg-rose-50" title="Eliminar"><i class="fas fa-trash-can"></i></button>{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<p class="px-4 py-2 text-xs text-slate-400 border-t border-slate-100">{filtradas.length} evaluación{filtradas.length === 1 ? '' : 'es'}</p>
			{/if}
		</div>

		<AccesosRapidos />
	</div>
</div>

<ResumenEvaluacionModal evaluacion={enResumen} onClose={() => (enResumen = null)} />

<ConfirmModal
	open={!!aEliminar}
	title="Eliminar evaluación"
	message={aEliminar ? `Se eliminará la evaluación de ${nombreColaborador(aEliminar.personal)} (${nombrePeriodo(aEliminar.tipo, aEliminar.periodo)}). No se puede deshacer.` : ''}
	confirmLabel="Eliminar"
	danger
	onConfirm={eliminar}
	onClose={() => (aEliminar = null)}
/>
