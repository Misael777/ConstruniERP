<script lang="ts">
	/** Evaluaciones → Ranking: colaboradores por nota final (solo evaluaciones enviadas o aprobadas) y promedio por proyecto. */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import {
		TIPOS_EVALUACION,
		getEvaluaciones,
		nivelDe,
		nombreColaborador,
		nombreProyecto,
		opcionesPeriodo,
		periodoDe,
		type EvaluacionLista,
		type TipoEvaluacion
	} from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';

	const hoy = hoyLima();
	let tipo = $state<TipoEvaluacion>('mensual');
	let periodo = $state(periodoDe('mensual', hoy));
	let fArea = $state('');
	let cargando = $state(true);
	let evaluaciones = $state<EvaluacionLista[]>([]);

	onMount(async () => {
		try {
			evaluaciones = await getEvaluaciones(supabase, { estados: ['en_revision', 'aprobada'] });
		} catch (err) {
			toast.error(`No se pudo cargar el ranking. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	});

	function elegirTipo(v: string) {
		tipo = v as TipoEvaluacion;
		periodo = periodoDe(tipo, hoy);
	}
	const delPeriodo = $derived(evaluaciones.filter((e) => e.tipo === tipo && e.periodo === periodo && e.puntaje_final != null && (!fArea || e.area === fArea)));
	const ranking = $derived([...delPeriodo].sort((a, b) => b.puntaje_final! - a.puntaje_final!));
	const porProyecto = $derived(
		[...new Map(delPeriodo.map((e) => [nombreProyecto(e.centro_costo), 0])).keys()]
			.map((p) => {
				const l = delPeriodo.filter((e) => nombreProyecto(e.centro_costo) === p);
				return { proyecto: p, n: l.length, promedio: l.reduce((t, e) => t + e.puntaje_final!, 0) / l.length };
			})
			.sort((a, b) => b.promedio - a.promedio)
	);
	const MEDALLAS = ['text-amber-400', 'text-slate-400', 'text-orange-400'];
</script>

<svelte:head>
	<title>Ranking de evaluaciones | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Ranking" subtitulo="Evaluaciones de Desempeño › Ranking de colaboradores y proyectos" />
	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
			<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Tipo</span><SelectConSaldo value={tipo} options={TIPOS_EVALUACION.map((t) => ({ value: t.value, label: t.label }))} onchange={elegirTipo} /></div>
			<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Periodo</span><SelectConSaldo value={periodo} options={opcionesPeriodo(tipo, hoy)} onchange={(v) => (periodo = v)} /></div>
			<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Área</span><SelectConSaldo value={fArea} options={[{ value: '', label: 'Todas' }, ...[...new Set(evaluaciones.map((e) => e.area).filter((a): a is string => !!a))].map((a) => ({ value: a, label: a }))]} onchange={(v) => (fArea = v)} /></div>
		</div>

		{#if cargando}
			<div class="flex items-center justify-center py-16 text-slate-400"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i></div>
		{:else}
			<div class="grid grid-cols-1 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4 items-start">
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
					<h2 class="px-4 py-3 text-sm font-bold text-slate-800 border-b border-slate-100">Ranking de Colaboradores</h2>
					{#if !ranking.length}
						<p class="py-12 text-center text-sm text-slate-400">Sin evaluaciones enviadas en este periodo.</p>
					{:else}
						<div class="overflow-x-auto">
							<table class="w-full text-sm">
								<thead class="bg-slate-50 text-xs text-slate-500 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-2 [&_th]:text-left"><tr><th class="w-12">#</th><th>Colaborador</th><th>Área</th><th>Proyecto</th><th class="!text-right">Puntaje</th></tr></thead>
								<tbody>
									{#each ranking as e, i (e.id_evaluacion)}
										{@const n = nivelDe(e.puntaje_final)}
										<tr class="border-b border-slate-100 hover:bg-slate-50/60">
											<td class="px-3 py-2 font-bold text-slate-500">{#if i < 3}<i class={`fas fa-medal ${MEDALLAS[i]}`}></i>{:else}{i + 1}{/if}</td>
											<td class="px-3 py-2">
												<a href={`/rrhh/evaluaciones/nueva?id=${e.id_evaluacion}`} class="flex items-center gap-2 hover:text-blue-700">
													<span class="w-8 h-8 rounded-full bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">{#if e.personal?.foto_url}<img src={toDriveThumbnailUrl(e.personal.foto_url, 80)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}<i class="fas fa-user text-slate-300 text-xs"></i>{/if}</span>
													<span><span class="block font-medium text-slate-800">{nombreColaborador(e.personal)}</span><span class="block text-[11px] text-slate-400">{e.puesto ?? ''}</span></span>
												</a>
											</td>
											<td class="px-3 py-2 text-slate-600">{e.area ?? '—'}</td>
											<td class="px-3 py-2 text-slate-600">{nombreProyecto(e.centro_costo)}</td>
											<td class="px-3 py-2 text-right"><span class={`text-xs font-bold px-2 py-0.5 rounded border ${n?.clase}`}>{e.puntaje_final!.toFixed(1)} /100</span></td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</section>
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
					<h2 class="text-sm font-bold text-slate-800">Ranking por Proyecto</h2>
					{#each porProyecto as p, i}
						<div class="flex flex-col gap-1">
							<div class="flex items-center justify-between text-xs"><span class="font-medium text-slate-700 truncate"><span class="text-slate-400 mr-1">{i + 1}°</span>{p.proyecto}</span><span class="text-slate-500 whitespace-nowrap">{p.n} eval. · <b class="text-slate-800">{p.promedio.toFixed(1)}</b></span></div>
							<span class="h-2.5 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full rounded-full" style:width={`${p.promedio}%`} style:background-color={nivelDe(p.promedio)?.color}></span></span>
						</div>
					{:else}
						<p class="py-8 text-center text-sm text-slate-400">Sin datos.</p>
					{/each}
				</section>
			</div>
		{/if}
		<AccesosRapidos />
	</div>
</div>
