<script lang="ts">
	/**
	 * Evaluaciones → Reportes (ticket #210, diseño de Romina): filtros (frecuencia, desde, hasta, área, proyecto), resumen,
	 * distribución, promedio por área, estado de evaluaciones, evolución del promedio y detalle por área con total.
	 * Exporta a Excel (datos) y a PDF (imagen del reporte).
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import {
		ESCALA,
		TIPOS_EVALUACION,
		getEvaluaciones,
		nivelDe,
		nombrePeriodo,
		nombreProyecto,
		opcionesPeriodo,
		periodoDe,
		type EstadoEvaluacion,
		type EvaluacionLista,
		type TipoEvaluacion
	} from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import { exportarEvaluacionesXLSX } from '$lib/modules/evaluaciones/services/evaluacionesExcel';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';
	import FranjaResumen from '$lib/modules/evaluaciones/components/FranjaResumen.svelte';
	import LineaEvolucion from '$lib/modules/evaluaciones/components/LineaEvolucion.svelte';

	const hoy = hoyLima();
	let tipo = $state<TipoEvaluacion>('mensual');
	let desde = $state(opcionesPeriodo('mensual', hoy, 6).at(-1)!.value);
	let hasta = $state(periodoDe('mensual', hoy));
	let fArea = $state('');
	let fProyecto = $state('');
	let soloEnviadas = $state(true);
	let cargando = $state(true);
	let exportando = $state<'' | 'excel' | 'pdf'>('');
	let evaluaciones = $state<EvaluacionLista[]>([]);
	let reporte = $state<HTMLDivElement | null>(null);

	onMount(async () => {
		try {
			evaluaciones = await getEvaluaciones(supabase);
		} catch (err) {
			toast.error(`No se pudieron cargar las evaluaciones. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	});
	function elegirTipo(v: string) {
		tipo = v as TipoEvaluacion;
		const ops = opcionesPeriodo(tipo, hoy, 6);
		desde = ops.at(-1)!.value;
		hasta = ops[0].value;
	}
	const unicos = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'es'));
	const rango = $derived(desde <= hasta ? [desde, hasta] : [hasta, desde]);
	const estadosEnviadas: EstadoEvaluacion[] = ['en_revision', 'aprobada'];
	const lista = $derived(
		evaluaciones.filter(
			(e) =>
				e.tipo === tipo &&
				e.periodo >= rango[0] &&
				e.periodo <= rango[1] &&
				(!soloEnviadas || estadosEnviadas.includes(e.estado)) &&
				(!fArea || (e.area || 'Sin área') === fArea) &&
				(!fProyecto || nombreProyecto(e.centro_costo) === fProyecto)
		)
	);
	const conNota = $derived(lista.filter((e) => e.puntaje_final != null));
	const prom = (l: EvaluacionLista[]) => (l.length ? l.reduce((t, e) => t + e.puntaje_final!, 0) / l.length : null);
	const promedio = $derived(prom(conNota));
	const pct = (n: number, t: number) => (t ? Math.round((n / t) * 100) : 0);
	const niveles = $derived(ESCALA.map((n) => ({ ...n, cantidad: conNota.filter((e) => nivelDe(e.puntaje_final)?.nivel === n.nivel).length })));
	const ESTADOS_REPORTE = [
		{ clave: 'aprobada', texto: 'Aprobadas', color: '#16a34a', es: (e: EvaluacionLista) => e.estado === 'aprobada' },
		{ clave: 'proceso', texto: 'En proceso', color: '#2563eb', es: (e: EvaluacionLista) => e.estado === 'borrador' || e.estado === 'en_revision' },
		{ clave: 'observada', texto: 'Con observaciones', color: '#f59e0b', es: (e: EvaluacionLista) => e.estado === 'observada' }
	];
	const estados = $derived(ESTADOS_REPORTE.map((s) => ({ ...s, n: lista.filter(s.es).length })));
	const resumen = $derived([
		{ icono: 'fa-clipboard-list', color: 'bg-blue-50 text-blue-600', valor: String(lista.length), texto: 'Evaluaciones' },
		{ icono: 'fa-users', color: 'bg-violet-50 text-violet-600', valor: String(new Set(lista.map((e) => e.id_personal)).size), texto: 'Colaboradores' },
		{ icono: 'fa-circle-check', color: 'bg-emerald-50 text-emerald-600', valor: String(estados[0].n), texto: 'Aprobadas', detalle: `(${pct(estados[0].n, lista.length)}%)` },
		{ icono: 'fa-rotate', color: 'bg-blue-50 text-blue-600', valor: String(estados[1].n), texto: 'En proceso', detalle: `(${pct(estados[1].n, lista.length)}%)` },
		{ icono: 'fa-triangle-exclamation', color: 'bg-amber-50 text-amber-500', valor: String(estados[2].n), texto: 'Con observaciones', detalle: `(${pct(estados[2].n, lista.length)}%)` }
	]);
	type FilaArea = { area: string; n: number; promedio: number | null; niveles: number[]; estados: number[] };
	const filaDe = (area: string, l: EvaluacionLista[]): FilaArea => {
		const cn = l.filter((e) => e.puntaje_final != null);
		return { area, n: l.length, promedio: prom(cn), niveles: ESCALA.map((x) => cn.filter((e) => nivelDe(e.puntaje_final)?.nivel === x.nivel).length), estados: ESTADOS_REPORTE.map((s) => l.filter(s.es).length) };
	};
	const porArea = $derived(unicos(lista.map((e) => e.area || 'Sin área')).map((a) => filaDe(a, lista.filter((e) => (e.area || 'Sin área') === a))).sort((a, b) => (b.promedio ?? 0) - (a.promedio ?? 0)));
	const total = $derived(filaDe('Total general', lista));
	/** Promedio por periodo del rango (máx. 12 puntos). */
	const evolucion = $derived(
		opcionesPeriodo(tipo, hoy, 36)
			.filter((o) => o.value >= rango[0] && o.value <= rango[1])
			.reverse()
			.slice(-12)
			.map((o) => ({ etiqueta: o.label.replace(/^(\w{3})\w*\s+(\d{2})?(\d{2})$/, '$1 $3'), valor: prom(conNota.filter((e) => e.periodo === o.value)) }))
	);
	const textoRango = $derived(rango[0] === rango[1] ? nombrePeriodo(tipo, rango[0]) : `${nombrePeriodo(tipo, rango[0])} a ${nombrePeriodo(tipo, rango[1])}`);

	async function exportarExcel() {
		if (!lista.length) return void toast.error('No hay evaluaciones en ese rango.');
		exportando = 'excel';
		try {
			await exportarEvaluacionesXLSX(lista, `Evaluaciones de desempeño · ${tipo === 'mensual' ? 'Mensual' : 'Semestral'} · ${textoRango}`, `evaluaciones_${tipo}_${rango[0]}_${rango[1]}.xlsx`);
		} catch (err) {
			toast.error(`No se pudo exportar. ${describeError(err)}`);
		} finally {
			exportando = '';
		}
	}
	async function exportarPdf() {
		if (!reporte) return;
		exportando = 'pdf';
		try {
			const [{ default: html2canvas }, { jsPDF }, { guardar }] = await Promise.all([import('html2canvas-pro'), import('jspdf'), import('$lib/modules/rrhh/services/formacionExportar')]);
			const canvas = await html2canvas(reporte, { scale: 2, backgroundColor: '#f8fafc' });
			const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
			const W = doc.internal.pageSize.getWidth() - 16;
			doc.setFontSize(13);
			doc.text(`Reporte de Evaluaciones de Desempeño · ${tipo === 'mensual' ? 'Mensual' : 'Semestral'} · ${textoRango}`, 8, 10);
			const alto = (canvas.height * W) / canvas.width;
			const altoPag = doc.internal.pageSize.getHeight() - 22;
			const img = canvas.toDataURL('image/png');
			// Si no entra en una hoja, se reparte en varias desplazando la imagen.
			for (let y = 0, pag = 0; y < alto; y += altoPag, pag++) {
				if (pag) doc.addPage();
				doc.addImage(img, 'PNG', 8, 14 - y, W, alto);
			}
			await guardar(doc.output('arraybuffer'), `Reporte_evaluaciones_${tipo}_${rango[0]}_${rango[1]}.pdf`, 'application/pdf');
		} catch (err) {
			toast.error(`No se pudo generar el PDF. ${describeError(err)}`);
		} finally {
			exportando = '';
		}
	}
</script>

<svelte:head>
	<title>Reportes de evaluaciones | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Reportes de Evaluaciones" subtitulo="Evaluaciones de Desempeño › Reportes y consolidados">
		{#snippet acciones()}
			<button type="button" onclick={exportarPdf} disabled={!!exportando || cargando} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold flex items-center gap-2 hover:bg-slate-50 disabled:opacity-60"><i class={`fas ${exportando === 'pdf' ? 'fa-spinner fa-spin' : 'fa-file-pdf text-rose-500'}`}></i> Exportar PDF</button>
			<button type="button" onclick={exportarExcel} disabled={!!exportando || cargando} class="h-10 px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700 disabled:opacity-60"><i class={`fas ${exportando === 'excel' ? 'fa-spinner fa-spin' : 'fa-file-excel'}`}></i> Exportar Excel</button>
		{/snippet}
	</Encabezado>
	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-[repeat(5,minmax(0,1fr))_auto] gap-3 items-end">
			<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Frecuencia</span><SelectConSaldo value={tipo} options={TIPOS_EVALUACION.map((t) => ({ value: t.value, label: t.label }))} onchange={elegirTipo} /></div>
			<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Desde</span><SelectConSaldo value={desde} options={opcionesPeriodo(tipo, hoy, 24)} onchange={(v) => (desde = v)} /></div>
			<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Hasta</span><SelectConSaldo value={hasta} options={opcionesPeriodo(tipo, hoy, 24)} onchange={(v) => (hasta = v)} /></div>
			<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Área</span><SelectConSaldo value={fArea} options={[{ value: '', label: 'Todas' }, ...unicos(evaluaciones.map((e) => e.area || 'Sin área')).map((a) => ({ value: a, label: a }))]} onchange={(v) => (fArea = v)} /></div>
			<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Proyecto / Obra</span><SelectConSaldo value={fProyecto} options={[{ value: '', label: 'Todos' }, ...unicos(evaluaciones.map((e) => nombreProyecto(e.centro_costo))).map((a) => ({ value: a, label: a }))]} onchange={(v) => (fProyecto = v)} /></div>
			<label class="flex items-center gap-2 text-sm text-slate-600 h-10 whitespace-nowrap"><input type="checkbox" bind:checked={soloEnviadas} class="w-4 h-4 rounded" /> Solo enviadas y aprobadas</label>
		</div>

		{#if cargando}
			<div class="flex items-center justify-center py-16 text-slate-400"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i></div>
		{:else}
			<div bind:this={reporte} class="flex flex-col gap-4">
				<FranjaResumen titulo="Resumen del Reporte" items={resumen} />

				<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
					<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
						<h2 class="text-sm font-bold text-slate-800">Distribución de Resultados</h2>
						<div class="flex flex-col sm:flex-row items-center gap-4">
							<Dona segmentos={niveles.map((n) => ({ valor: n.cantidad, color: n.color }))} centro={promedio != null ? `${Math.round(promedio)}%` : '—'} subtitulo="Promedio general" size={140} />
							<div class="w-full flex flex-col gap-1.5 text-xs">
								{#each niveles as n}<div class="flex items-center gap-2"><span class="w-3 h-3 rounded-full shrink-0" style:background-color={n.color}></span><span class="flex-1 text-slate-600">{n.texto} ({n.rango})</span><b class="text-slate-800">{n.cantidad}</b><span class="text-slate-400 w-10 text-right">({pct(n.cantidad, conNota.length)}%)</span></div>{/each}
							</div>
						</div>
					</section>
					<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
						<h2 class="text-sm font-bold text-slate-800">Promedio por Área</h2>
						{#each porArea.filter((a) => a.promedio != null) as a}
							<div class="grid grid-cols-[7rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs"><span class="text-slate-600 truncate" title={a.area}>{a.area}</span><span class="h-2.5 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full rounded-full bg-blue-600" style:width={`${a.promedio}%`}></span></span><span class="text-right font-semibold">{a.promedio!.toFixed(1)}</span></div>
						{:else}
							<p class="py-8 text-center text-sm text-slate-400">Sin datos en este rango.</p>
						{/each}
					</section>
					<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
						<h2 class="text-sm font-bold text-slate-800">Estado de Evaluaciones</h2>
						{#if lista.length}
							<div class="flex h-12 rounded-lg overflow-hidden text-white text-sm font-bold">
								{#each estados.filter((s) => s.n) as s}<div class="flex items-center justify-center min-w-[2.5rem]" style:width={`${pct(s.n, lista.length)}%`} style:background-color={s.color}>{pct(s.n, lista.length)}%</div>{/each}
							</div>
							<div class="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
								{#each estados as s}<span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full" style:background-color={s.color}></span>{s.texto} ({pct(s.n, lista.length)}%)</span>{/each}
							</div>
							{#if soloEnviadas}<p class="text-[10px] text-slate-400">Con «Solo enviadas y aprobadas» los borradores y observadas no se cuentan.</p>{/if}
						{:else}
							<p class="py-8 text-center text-sm text-slate-400">Sin datos en este rango.</p>
						{/if}
					</section>
				</div>

				<div class="grid grid-cols-1 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4">
					<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						<h2 class="text-sm font-bold text-slate-800 mb-2">Evolución del Promedio General</h2>
						<LineaEvolucion puntos={evolucion} />
					</section>
					<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						<h2 class="text-sm font-bold text-slate-800 mb-2">Detalle de Evaluaciones por Área</h2>
						<div class="overflow-x-auto">
							<table class="w-full text-xs">
								<thead class="text-slate-500 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:text-center [&_th]:whitespace-nowrap border-b border-slate-100">
									<tr><th class="!text-left">Área</th><th>Evaluaciones</th><th>Promedio</th>{#each ESCALA as n}<th>{n.texto}</th>{/each}{#each ESTADOS_REPORTE as s}<th>{s.texto}</th>{/each}</tr>
								</thead>
								<tbody>
									{#each porArea as a}
										<tr class="border-b border-slate-50 [&_td]:py-1.5 [&_td]:px-2 [&_td]:text-center">
											<td class="!text-left text-slate-700">{a.area}</td><td>{a.n}</td>
											<td>{#if a.promedio != null}<span class="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">{a.promedio.toFixed(1)}</span>{:else}—{/if}</td>
											{#each a.niveles as x}<td>{x}</td>{/each}{#each a.estados as x}<td>{x}</td>{/each}
										</tr>
									{:else}
										<tr><td colspan="10" class="py-6 text-center text-slate-400">Sin datos en este rango.</td></tr>
									{/each}
								</tbody>
								{#if porArea.length}
									<tfoot>
										<tr class="bg-blue-50 font-bold text-[#0f3b5e] [&_td]:py-2 [&_td]:px-2 [&_td]:text-center">
											<td class="!text-left">Total general</td><td>{total.n}</td><td>{total.promedio != null ? `${Math.round(total.promedio)}%` : '—'}</td>
											{#each total.niveles as x}<td>{x}</td>{/each}{#each total.estados as x}<td>{x}</td>{/each}
										</tr>
									</tfoot>
								{/if}
							</table>
						</div>
					</section>
				</div>
			</div>
			<p class="text-xs text-slate-500"><i class="fas fa-circle-info"></i> El Excel trae una hoja «Evaluaciones» (una fila por evaluación, con sus puntajes) y una hoja «Detalle» (cada competencia y KPI calificado). El PDF es una imagen de este reporte.</p>
		{/if}
		<AccesosRapidos />
	</div>
</div>
