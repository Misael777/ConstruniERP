<script lang="ts">
	/** Evaluaciones → Reportes: resumen de un rango de periodos y exportación a Excel. */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import {
		ESCALA,
		ESTADOS_EVALUACION,
		TIPOS_EVALUACION,
		getEvaluaciones,
		nivelDe,
		nombrePeriodo,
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

	const hoy = hoyLima();
	let tipo = $state<TipoEvaluacion>('mensual');
	let desde = $state(opcionesPeriodo('mensual', hoy, 6).at(-1)!.value);
	let hasta = $state(periodoDe('mensual', hoy));
	let soloEnviadas = $state(true);
	let cargando = $state(true);
	let exportando = $state(false);
	let evaluaciones = $state<EvaluacionLista[]>([]);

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
	const estados: EstadoEvaluacion[] = ['en_revision', 'aprobada'];
	const lista = $derived(evaluaciones.filter((e) => e.tipo === tipo && e.periodo >= (desde <= hasta ? desde : hasta) && e.periodo <= (desde <= hasta ? hasta : desde) && (!soloEnviadas || estados.includes(e.estado))));
	const conNota = $derived(lista.filter((e) => e.puntaje_final != null));
	const promedio = $derived(conNota.length ? conNota.reduce((t, e) => t + e.puntaje_final!, 0) / conNota.length : null);
	const niveles = $derived(ESCALA.map((n) => ({ ...n, cantidad: conNota.filter((e) => nivelDe(e.puntaje_final)?.nivel === n.nivel).length })));
	const porArea = $derived(
		[...new Set(conNota.map((e) => e.area || 'Sin área'))].map((a) => {
			const l = conNota.filter((e) => (e.area || 'Sin área') === a);
			return { area: a, n: l.length, promedio: l.reduce((t, e) => t + e.puntaje_final!, 0) / l.length };
		})
	);

	async function exportar() {
		if (!lista.length) return void toast.error('No hay evaluaciones en ese rango.');
		exportando = true;
		try {
			const rango = desde === hasta ? nombrePeriodo(tipo, desde) : `${nombrePeriodo(tipo, desde)} a ${nombrePeriodo(tipo, hasta)}`;
			await exportarEvaluacionesXLSX(lista, `Evaluaciones de desempeño · ${tipo === 'mensual' ? 'Mensual' : 'Semestral'} · ${rango}`, `evaluaciones_${tipo}_${desde}_${hasta}.xlsx`);
		} catch (err) {
			toast.error(`No se pudo exportar. ${describeError(err)}`);
		} finally {
			exportando = false;
		}
	}
</script>

<svelte:head>
	<title>Reportes de evaluaciones | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Reportes de Evaluaciones" subtitulo="Evaluaciones de Desempeño › Reportes">
		{#snippet acciones()}
			<button type="button" onclick={exportar} disabled={exportando || cargando} class="h-10 px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700 disabled:opacity-60"><i class={`fas ${exportando ? 'fa-spinner fa-spin' : 'fa-file-excel'}`}></i> Exportar Excel</button>
		{/snippet}
	</Encabezado>
	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
			<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Tipo</span><SelectConSaldo value={tipo} options={TIPOS_EVALUACION.map((t) => ({ value: t.value, label: t.label }))} onchange={elegirTipo} /></div>
			<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Desde</span><SelectConSaldo value={desde} options={opcionesPeriodo(tipo, hoy, 24)} onchange={(v) => (desde = v)} /></div>
			<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Hasta</span><SelectConSaldo value={hasta} options={opcionesPeriodo(tipo, hoy, 24)} onchange={(v) => (hasta = v)} /></div>
			<label class="flex items-center gap-2 text-sm text-slate-600 h-[38px]"><input type="checkbox" bind:checked={soloEnviadas} /> Solo enviadas y aprobadas</label>
		</div>

		{#if cargando}
			<div class="flex items-center justify-center py-16 text-slate-400"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i></div>
		{:else}
			<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col items-center gap-3">
					<h2 class="self-start text-sm font-bold text-slate-800">Distribución</h2>
					<Dona segmentos={niveles.map((n) => ({ valor: n.cantidad, color: n.color }))} centro={promedio != null ? `${Math.round(promedio)}%` : '—'} subtitulo="Promedio" size={150} />
					<div class="w-full flex flex-col gap-1 text-xs">{#each niveles as n}<div class="flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-full" style:background-color={n.color}></span><span class="flex-1 text-slate-600">{n.texto}</span><b>{n.cantidad}</b></div>{/each}</div>
				</section>
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
					<h2 class="text-sm font-bold text-slate-800">Resumen</h2>
					<dl class="grid grid-cols-2 gap-3 text-sm">
						<div class="rounded-xl bg-slate-50 p-3"><dt class="text-xs text-slate-500">Evaluaciones</dt><dd class="text-2xl font-extrabold text-slate-800">{lista.length}</dd></div>
						<div class="rounded-xl bg-slate-50 p-3"><dt class="text-xs text-slate-500">Colaboradores</dt><dd class="text-2xl font-extrabold text-slate-800">{new Set(lista.map((e) => e.id_personal)).size}</dd></div>
						{#each Object.entries(ESTADOS_EVALUACION) as [k, e]}
							<div class="rounded-xl bg-slate-50 p-3"><dt class="text-xs text-slate-500">{e.texto}</dt><dd class="text-xl font-bold text-slate-800">{lista.filter((x) => x.estado === k).length}</dd></div>
						{/each}
					</dl>
				</section>
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
					<h2 class="text-sm font-bold text-slate-800">Promedio por Área</h2>
					{#each porArea as a}
						<div class="grid grid-cols-[6.5rem_minmax(0,1fr)_3rem] items-center gap-2 text-xs"><span class="text-slate-600 truncate">{a.area}</span><span class="h-2.5 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full rounded-full bg-blue-600" style:width={`${a.promedio}%`}></span></span><span class="text-right font-semibold">{a.promedio.toFixed(1)}</span></div>
					{:else}
						<p class="py-8 text-center text-sm text-slate-400">Sin datos en este rango.</p>
					{/each}
				</section>
			</div>
			<p class="text-xs text-slate-500"><i class="fas fa-circle-info"></i> El Excel trae una hoja «Evaluaciones» (una fila por evaluación, con sus puntajes) y una hoja «Detalle» (cada competencia y KPI calificado).</p>
		{/if}
		<AccesosRapidos />
	</div>
</div>
