<script lang="ts">
	/** Resumen de solo lectura de una evaluación (botón ⓘ del Historial): datos, puntajes, competencias, KPIs y comentarios. */
	import {
		ESTADOS_EVALUACION,
		PRIORIDADES,
		cumplimientoKpi,
		nivelDe,
		nombreColaborador,
		nombrePeriodo,
		nombreProyecto,
		sumaCompetencias,
		type EvaluacionLista
	} from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import Estrellas from './Estrellas.svelte';

	let { evaluacion, onClose }: { evaluacion: EvaluacionLista | null; onClose: () => void } = $props();

	const fecha = (f: string | null | undefined) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');
	const editable = $derived(evaluacion?.estado === 'borrador' || evaluacion?.estado === 'observada');
	const nivel = $derived(nivelDe(evaluacion?.puntaje_final));
	const tecnicas = $derived(evaluacion ? sumaCompetencias(evaluacion.competencias ?? [], 'tecnica') : { suma: 0, maximo: 0 });
	const blandas = $derived(evaluacion ? sumaCompetencias(evaluacion.competencias ?? [], 'blanda') : { suma: 0, maximo: 0 });
	const puntos = (n: number | null | undefined) => (n == null ? '—' : n.toFixed(1));

	function teclado(e: KeyboardEvent) {
		if (evaluacion && e.key === 'Escape') onClose();
	}
</script>

<svelte:window onkeydown={teclado} />

{#if evaluacion}
	{@const e = evaluacion}
	<div class="fixed inset-0 bg-black/50 backdrop-blur-sm z-[140] flex items-end sm:items-center justify-center sm:p-4" role="presentation" onclick={(ev) => ev.target === ev.currentTarget && onClose()}>
		<div class="bg-white w-full max-w-3xl sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col max-h-[95vh]" role="dialog" aria-modal="true" aria-labelledby="resumen-eval-titulo">
			<div class="flex items-start justify-between gap-2 px-5 py-4 border-b border-slate-100">
				<div class="min-w-0">
					<h2 id="resumen-eval-titulo" class="text-base font-bold text-slate-800 flex items-center gap-2"><i class="fas fa-circle-info text-blue-600"></i>Resumen de la evaluación</h2>
					<p class="text-xs text-slate-500 mt-0.5 truncate">{nombreColaborador(e.personal)} · {e.tipo === 'mensual' ? 'Mensual' : '6 Meses'} · {nombrePeriodo(e.tipo, e.periodo)}</p>
				</div>
				<button type="button" onclick={onClose} class="w-8 h-8 shrink-0 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
			</div>

			<div class="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4 text-sm">
				<!-- Datos generales -->
				<div class="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
					<div><div class="text-[11px] text-slate-400">Colaborador</div><div class="font-medium text-slate-800">{nombreColaborador(e.personal)}</div></div>
					<div><div class="text-[11px] text-slate-400">Puesto · Área</div><div class="text-slate-700">{e.puesto || '—'}{e.area ? ` · ${e.area}` : ''}</div></div>
					<div><div class="text-[11px] text-slate-400">Proyecto / Obra</div><div class="text-slate-700">{nombreProyecto(e.centro_costo)}</div></div>
					<div><div class="text-[11px] text-slate-400">Evaluador</div><div class="text-slate-700">{e.evaluador?.nombre ?? '—'}</div></div>
					<div><div class="text-[11px] text-slate-400">Fecha de evaluación</div><div class="text-slate-700">{fecha(e.fecha_evaluacion)}</div></div>
					<div><div class="text-[11px] text-slate-400">Estado</div><span class={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full border ${ESTADOS_EVALUACION[e.estado].clase}`}>{ESTADOS_EVALUACION[e.estado].texto}</span></div>
					<div><div class="text-[11px] text-slate-400">Periodo evaluado</div><div class="text-slate-700">{fecha(e.periodo_inicio)} – {fecha(e.periodo_fin)}</div></div>
					<div><div class="text-[11px] text-slate-400">Próxima evaluación</div><div class="text-slate-700">{fecha(e.siguiente_evaluacion)}</div></div>
				</div>

				<!-- Puntajes -->
				<div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
					<div class="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
						<div class="text-[11px] text-slate-500">Puntaje final</div>
						<div class="flex items-center gap-2 mt-0.5">
							<span class="text-xl font-bold text-slate-800">{puntos(e.puntaje_final)}</span>
							{#if nivel}<span class={`text-[11px] font-bold px-2 py-0.5 rounded border ${nivel.clase}`}>{nivel.texto}</span>{/if}
						</div>
					</div>
					<div class="rounded-xl border border-slate-100 bg-slate-50/60 p-3"><div class="text-[11px] text-slate-500">Competencias (40 %)</div><div class="text-xl font-bold text-slate-800 mt-0.5">{puntos(e.puntaje_competencias)}</div></div>
					<div class="rounded-xl border border-slate-100 bg-slate-50/60 p-3"><div class="text-[11px] text-slate-500">KPIs (60 %)</div><div class="text-xl font-bold text-slate-800 mt-0.5">{puntos(e.puntaje_kpis)}</div></div>
				</div>

				<!-- Competencias -->
				{#if e.competencias?.length}
					<section class="flex flex-col gap-2">
						<h3 class="text-xs font-bold text-slate-600 uppercase tracking-wide">Competencias <span class="font-normal normal-case text-slate-400">· técnicas {tecnicas.suma}/{tecnicas.maximo} · blandas {blandas.suma}/{blandas.maximo}</span></h3>
						<ul class="divide-y divide-slate-100 rounded-xl border border-slate-100">
							{#each e.competencias as c (c.id_competencia)}
								<li class="flex items-center justify-between gap-3 px-3 py-2">
									<div class="min-w-0"><div class="text-slate-700 truncate">{c.nombre}</div>{#if c.comentario}<div class="text-[11px] text-slate-400 truncate">{c.comentario}</div>{/if}</div>
									{#if c.calificacion > 0}<Estrellas valor={c.calificacion} tamano="text-xs" etiqueta={c.nombre} />{:else}<span class="text-[11px] text-slate-300">Sin calificar</span>{/if}
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				<!-- KPIs -->
				{#if e.kpis?.length}
					<section class="flex flex-col gap-2">
						<h3 class="text-xs font-bold text-slate-600 uppercase tracking-wide">KPIs</h3>
						<div class="overflow-x-auto rounded-xl border border-slate-100">
							<table class="w-full text-sm min-w-[420px]">
								<thead class="bg-slate-50 text-[11px] text-slate-500 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left">
									<tr><th>Indicador</th><th class="!text-right">Meta</th><th class="!text-right">Resultado</th><th class="!text-right">Cumpl.</th><th class="!text-right">Peso</th></tr>
								</thead>
								<tbody>
									{#each e.kpis as k (k.id_kpi)}
										{@const cu = cumplimientoKpi(k)}
										<tr class="border-t border-slate-100">
											<td class="px-3 py-1.5 text-slate-700">{k.nombre}</td>
											<td class="px-3 py-1.5 text-right text-slate-600">{k.meta}</td>
											<td class="px-3 py-1.5 text-right text-slate-600">{k.resultado ?? '—'}</td>
											<td class={`px-3 py-1.5 text-right font-semibold ${cu == null ? 'text-slate-300' : cu >= 100 ? 'text-emerald-600' : cu >= 70 ? 'text-amber-600' : 'text-rose-600'}`}>{cu == null ? '—' : `${cu} %`}</td>
											<td class="px-3 py-1.5 text-right text-slate-500">{k.peso} %</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					</section>
				{/if}

				<!-- Comentarios -->
				{#if e.fortalezas || e.aspectos_mejora || e.comentario_evaluador || e.comentario_colaborador || e.comentario_revision}
					<section class="grid grid-cols-1 sm:grid-cols-2 gap-2">
						{#if e.fortalezas}<div class="rounded-xl bg-emerald-50/60 border border-emerald-100 p-3"><div class="text-[11px] font-semibold text-emerald-700">Fortalezas</div><p class="text-slate-700 whitespace-pre-line mt-0.5">{e.fortalezas}</p></div>{/if}
						{#if e.aspectos_mejora}<div class="rounded-xl bg-amber-50/60 border border-amber-100 p-3"><div class="text-[11px] font-semibold text-amber-700">Aspectos a mejorar</div><p class="text-slate-700 whitespace-pre-line mt-0.5">{e.aspectos_mejora}</p></div>{/if}
						{#if e.comentario_evaluador}<div class="rounded-xl bg-slate-50 border border-slate-100 p-3"><div class="text-[11px] font-semibold text-slate-600">Comentario del evaluador</div><p class="text-slate-700 whitespace-pre-line mt-0.5">{e.comentario_evaluador}</p></div>{/if}
						{#if e.comentario_colaborador}<div class="rounded-xl bg-slate-50 border border-slate-100 p-3"><div class="text-[11px] font-semibold text-slate-600">Comentario del colaborador</div><p class="text-slate-700 whitespace-pre-line mt-0.5">{e.comentario_colaborador}</p></div>{/if}
						{#if e.comentario_revision}<div class="rounded-xl bg-violet-50/60 border border-violet-100 p-3 sm:col-span-2"><div class="text-[11px] font-semibold text-violet-700">Comentario de la revisión</div><p class="text-slate-700 whitespace-pre-line mt-0.5">{e.comentario_revision}</p></div>{/if}
					</section>
				{/if}

				<!-- Plan de mejora -->
				{#if e.plan_mejora?.length}
					<section class="flex flex-col gap-2">
						<h3 class="text-xs font-bold text-slate-600 uppercase tracking-wide">Acciones de mejora</h3>
						<ul class="flex flex-col gap-1.5">
							{#each e.plan_mejora as a}
								<li class="flex items-start gap-2 rounded-lg border border-slate-100 px-3 py-2">
									<span class={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${PRIORIDADES[a.prioridad]?.clase ?? ''}`}>{PRIORIDADES[a.prioridad]?.texto ?? a.prioridad}</span>
									<div class="min-w-0"><div class="text-slate-700">{a.objetivo || a.area}</div>{#if a.responsable || a.fecha_limite}<div class="text-[11px] text-slate-400">{a.responsable}{a.responsable && a.fecha_limite ? ' · ' : ''}{a.fecha_limite ? `hasta ${fecha(a.fecha_limite)}` : ''}</div>{/if}</div>
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				{#if !e.competencias?.some((c) => c.calificacion > 0) && !e.kpis?.some((k) => k.resultado != null)}
					<p class="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500"><i class="fas fa-circle-info"></i> Esta evaluación todavía no tiene calificaciones registradas.</p>
				{/if}
			</div>

			<div class="flex justify-end gap-2 px-5 py-3 border-t border-slate-100 bg-slate-50/60 sm:rounded-b-2xl">
				<button type="button" onclick={onClose} class="h-10 px-4 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-white">Cerrar</button>
				<a href={`/rrhh/evaluaciones/nueva?id=${e.id_evaluacion}`} class="h-10 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 flex items-center gap-2"><i class={`fas ${editable ? 'fa-pen' : 'fa-eye'}`}></i>{editable ? 'Continuar' : 'Ver completa'}</a>
			</div>
		</div>
	</div>
{/if}
