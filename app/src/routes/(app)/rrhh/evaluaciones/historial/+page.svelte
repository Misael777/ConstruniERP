<script lang="ts">
	/**
	 * Evaluaciones → Historial (ticket #206, diseño de Romina): resumen arriba, filtros (periodo, tipo, área, proyecto,
	 * evaluador; estado en filtros avanzados), tabla con foto y DNI, y abajo evolución, evaluaciones por tipo y
	 * resultados. ?q= búsqueda, ?personal= un colaborador.
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import {
		ESCALA,
		ESTADOS_EVALUACION,
		MESES_CORTOS,
		eliminarEvaluacion,
		getEvaluaciones,
		nivelDe,
		nombreColaborador,
		nombrePeriodo,
		nombreProyecto,
		type EvaluacionLista
	} from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';
	import ResumenEvaluacionModal from '$lib/modules/evaluaciones/components/ResumenEvaluacionModal.svelte';
	import FranjaResumen from '$lib/modules/evaluaciones/components/FranjaResumen.svelte';
	import LineaEvolucion from '$lib/modules/evaluaciones/components/LineaEvolucion.svelte';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';

	const hoy = hoyLima();
	let cargando = $state(true);
	let evaluaciones = $state<EvaluacionLista[]>([]);
	let busqueda = $state(page.url.searchParams.get('q') ?? '');
	const idPersonal = Number(page.url.searchParams.get('personal')) || null;
	let fTipo = $state('');
	let fEstado = $state('');
	let fPeriodo = $state('');
	let fArea = $state('');
	let fProyecto = $state('');
	let fEvaluador = $state('');
	let avanzados = $state(false);
	let aEliminar = $state<EvaluacionLista | null>(null);
	let enResumen = $state<EvaluacionLista | null>(null);
	let menu = $state<number | null>(null);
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
	const unicos = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'es'));
	const periodos = $derived([...new Map(evaluaciones.map((e) => [`${e.tipo}|${e.periodo}`, nombrePeriodo(e.tipo, e.periodo)])).entries()].sort((a, b) => b[0].split('|')[1].localeCompare(a[0].split('|')[1])));
	const opciones = (xs: string[], todos = 'Todos') => [{ value: '', label: todos }, ...xs.map((x) => ({ value: x, label: x }))];
	const filtradas = $derived(
		evaluaciones.filter(
			(e) =>
				(!fTipo || e.tipo === fTipo) &&
				(!fEstado || e.estado === fEstado) &&
				(!fPeriodo || `${e.tipo}|${e.periodo}` === fPeriodo) &&
				(!fArea || e.area === fArea) &&
				(!fProyecto || nombreProyecto(e.centro_costo) === fProyecto) &&
				(!fEvaluador || e.evaluador?.nombre === fEvaluador) &&
				(!busqueda.trim() || norm(`${nombreColaborador(e.personal)} ${e.personal?.numero_documento ?? ''} ${e.puesto ?? ''} ${nombreProyecto(e.centro_costo)} ${e.evaluador?.nombre ?? ''} ${e.area ?? ''}`).includes(norm(busqueda.trim())))
		)
	);
	const hayFiltros = $derived(!!(fTipo || fEstado || fPeriodo || fArea || fProyecto || fEvaluador || busqueda));
	const limpiar = () => (fTipo = fEstado = fPeriodo = fArea = fProyecto = fEvaluador = busqueda = '');
	const fecha = (f: string | null | undefined) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');
	const puedeEliminar = (e: EvaluacionLista) => e.estado === 'borrador' || puedeAprobar;
	const pct = (n: number, t: number) => (t ? Math.round((n / t) * 100) : 0);

	// ── Resumen ──
	const resumen = $derived.by(() => {
		const t = filtradas.length;
		const c = (f: (e: EvaluacionLista) => boolean) => filtradas.filter(f).length;
		const aprobadas = c((e) => e.estado === 'aprobada');
		const enProceso = c((e) => e.estado === 'borrador' || e.estado === 'en_revision');
		const observadas = c((e) => e.estado === 'observada');
		return [
			{ icono: 'fa-clipboard-list', color: 'bg-blue-50 text-blue-600', valor: String(t), texto: 'Evaluaciones registradas' },
			{ icono: 'fa-circle-check', color: 'bg-emerald-50 text-emerald-600', valor: String(aprobadas), texto: 'Aprobadas', detalle: `(${pct(aprobadas, t)}%)` },
			{ icono: 'fa-rotate', color: 'bg-blue-50 text-blue-600', valor: String(enProceso), texto: 'En proceso', detalle: `Borrador o en revisión (${pct(enProceso, t)}%)` },
			{ icono: 'fa-triangle-exclamation', color: 'bg-amber-50 text-amber-500', valor: String(observadas), texto: 'Con observaciones', detalle: `(${pct(observadas, t)}%)` }
		];
	});

	// ── Tabla paginada ──
	const POR_PAGINA = 10;
	let pagina = $state(1);
	$effect(() => {
		void [fTipo, fEstado, fPeriodo, fArea, fProyecto, fEvaluador, busqueda];
		pagina = 1;
	});
	const paginas = $derived(Math.max(1, Math.ceil(filtradas.length / POR_PAGINA)));
	const filas = $derived(filtradas.slice((Math.min(pagina, paginas) - 1) * POR_PAGINA, Math.min(pagina, paginas) * POR_PAGINA));
	const numeros = $derived(Array.from({ length: paginas }, (_, i) => i + 1).filter((n) => n === 1 || n === paginas || Math.abs(n - pagina) <= 1));

	// ── Paneles de abajo ──
	const conNota = $derived(filtradas.filter((e) => (e.estado === 'aprobada' || e.estado === 'en_revision') && e.puntaje_final != null));
	const evolucion = $derived.by(() => {
		const [a, m] = hoy.slice(0, 7).split('-').map(Number);
		return Array.from({ length: 6 }, (_, k) => {
			const d = new Date(a, m - 1 - (5 - k), 1);
			const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
			const l = conNota.filter((e) => e.fecha_evaluacion.startsWith(mes));
			return { etiqueta: `${MESES_CORTOS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, valor: l.length ? l.reduce((t, e) => t + e.puntaje_final!, 0) / l.length : null };
		});
	});
	const porTipo = $derived([
		{ texto: 'Mensual', n: filtradas.filter((e) => e.tipo === 'mensual').length, color: '#16a34a' },
		{ texto: 'Semestral (6 meses)', n: filtradas.filter((e) => e.tipo === 'semestral').length, color: '#2563eb' }
	]);
	const resultados = $derived(ESCALA.map((n) => ({ ...n, cantidad: conNota.filter((e) => nivelDe(e.puntaje_final)?.nivel === n.nivel).length })));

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
	const ICONO_NIVEL: Record<string, string> = { excelente: 'fa-circle-check', bueno: 'fa-circle-check', regular: 'fa-triangle-exclamation', deficiente: 'fa-circle-xmark' };
</script>

<svelte:head>
	<title>Historial de evaluaciones | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Historial de Evaluaciones" subtitulo={idPersonal && evaluaciones[0] ? `Evaluaciones de ${nombreColaborador(evaluaciones[0].personal)}` : 'Registro de evaluaciones de desempeño del personal'}>
		{#snippet acciones()}
			<div class="relative">
				<i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400"></i>
				<input bind:value={busqueda} placeholder="Buscar colaborador, DNI, proyecto o evaluador…" class="h-10 w-64 sm:w-80 rounded-xl border border-slate-200 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
			</div>
			{#if idPersonal}<a href="/rrhh/evaluaciones/historial" class="h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-600 flex items-center hover:bg-slate-50">Ver todos</a>{/if}
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<FranjaResumen titulo="Resumen Historial" items={resumen} />

		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
			<div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-[repeat(5,minmax(0,1fr))_auto] gap-3 items-end">
				<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Periodo</span><SelectConSaldo value={fPeriodo} options={[{ value: '', label: 'Todos' }, ...periodos.map(([value, label]) => ({ value, label }))]} onchange={(v) => (fPeriodo = v)} /></div>
				<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Tipo de evaluación</span><SelectConSaldo value={fTipo} options={[{ value: '', label: 'Todos' }, { value: 'mensual', label: 'Mensual' }, { value: 'semestral', label: 'Semestral (6 meses)' }]} onchange={(v) => (fTipo = v)} /></div>
				<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Área</span><SelectConSaldo value={fArea} options={opciones(unicos(evaluaciones.map((e) => e.area)), 'Todas')} onchange={(v) => (fArea = v)} /></div>
				<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Proyecto / Obra</span><SelectConSaldo value={fProyecto} options={opciones(unicos(evaluaciones.map((e) => nombreProyecto(e.centro_costo))))} onchange={(v) => (fProyecto = v)} /></div>
				<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Evaluador</span><SelectConSaldo value={fEvaluador} options={opciones(unicos(evaluaciones.map((e) => e.evaluador?.nombre)))} onchange={(v) => (fEvaluador = v)} /></div>
				<div class="flex items-center gap-1.5">
					<button type="button" onclick={() => (avanzados = !avanzados)} class={`h-10 px-3 rounded-xl border text-sm font-semibold flex items-center gap-2 whitespace-nowrap ${avanzados ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}><i class="fas fa-sliders"></i>Filtros avanzados</button>
					{#if hayFiltros}<button type="button" onclick={limpiar} title="Limpiar filtros" aria-label="Limpiar filtros" class="h-10 w-10 shrink-0 rounded-xl border border-slate-200 text-slate-500 hover:text-rose-600"><i class="fas fa-xmark"></i></button>{/if}
				</div>
			</div>
			{#if avanzados}
				<div class="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-slate-100 pt-3">
					<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Estado</span><SelectConSaldo value={fEstado} options={[{ value: '', label: 'Todos' }, ...Object.entries(ESTADOS_EVALUACION).map(([value, e]) => ({ value, label: e.texto }))]} onchange={(v) => (fEstado = v)} /></div>
				</div>
			{/if}
		</div>

		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
			{#if cargando}
				<div class="flex items-center justify-center py-16 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando…</span></div>
			{:else if !filtradas.length}
				<p class="py-12 text-center text-sm text-slate-400">{evaluaciones.length ? 'Ninguna evaluación cumple los filtros.' : 'Todavía no hay evaluaciones registradas.'}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-sm min-w-[1000px]">
						<thead class="bg-slate-50 text-xs text-slate-500 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:whitespace-nowrap">
							<tr><th class="!text-center">#</th><th>Colaborador</th><th>Cargo</th><th>Área</th><th>Proyecto / Obra</th><th>Tipo · Periodo</th><th>Fecha</th><th>Evaluador</th><th class="!text-center">Puntaje</th><th>Resultado</th><th class="!text-center">Acciones</th></tr>
						</thead>
						<tbody>
							{#each filas as e, i (e.id_evaluacion)}
								{@const n = nivelDe(e.puntaje_final)}
								<tr class="border-b border-slate-100 hover:bg-slate-50/60">
									<td class="px-3 py-2 text-center text-slate-500">{(Math.min(pagina, paginas) - 1) * POR_PAGINA + i + 1}</td>
									<td class="px-3 py-2">
										<div class="flex items-center gap-2.5 min-w-[12rem]">
											<span class="w-9 h-9 rounded-full bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">{#if e.personal?.foto_url}<img src={toDriveThumbnailUrl(e.personal.foto_url, 80)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}<i class="fas fa-user text-slate-300 text-xs"></i>{/if}</span>
											<span><span class="block font-semibold text-slate-800 leading-tight">{nombreColaborador(e.personal)}</span><span class="block text-[11px] text-slate-400">{e.personal?.numero_documento ? `DNI: ${e.personal.numero_documento}` : ''}</span></span>
										</div>
									</td>
									<td class="px-3 py-2 text-slate-600 text-xs">{e.puesto ?? e.personal?.cargo ?? '—'}</td>
									<td class="px-3 py-2 text-slate-600 text-xs">{e.area ?? '—'}</td>
									<td class="px-3 py-2 text-slate-600 text-xs">{nombreProyecto(e.centro_costo)}</td>
									<td class="px-3 py-2 text-slate-600 text-xs whitespace-nowrap">{e.tipo === 'mensual' ? 'Mensual' : 'Semestral'} · {nombrePeriodo(e.tipo, e.periodo)}</td>
									<td class="px-3 py-2 text-slate-600 text-xs whitespace-nowrap">{fecha(e.fecha_evaluacion)}</td>
									<td class="px-3 py-2 text-slate-600 text-xs">{e.evaluador?.nombre ?? '—'}</td>
									<td class="px-3 py-2 text-center">{#if e.puntaje_final != null}<span class={`text-xs font-bold px-2 py-1 rounded-lg border ${n?.clase}`}>{e.puntaje_final.toFixed(1)}</span>{:else}<span class="text-slate-300">—</span>{/if}</td>
									<td class="px-3 py-2">
										{#if n && e.puntaje_final != null}<span class={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${n.clase}`}><i class={`fas ${ICONO_NIVEL[n.nivel]}`}></i>{n.texto}</span>{/if}
										{#if e.estado !== 'aprobada'}<span class={`block mt-0.5 w-fit text-[10px] font-semibold px-1.5 rounded-full border ${ESTADOS_EVALUACION[e.estado].clase}`}>{ESTADOS_EVALUACION[e.estado].texto}</span>{/if}
									</td>
									<td class="px-3 py-2 text-center whitespace-nowrap">
										<button type="button" onclick={() => (enResumen = e)} class="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0f3b5e]" title="Ver resumen" aria-label="Ver resumen"><i class="far fa-eye"></i></button>
										<span class="relative inline-block">
											<button type="button" onclick={() => (menu = menu === e.id_evaluacion ? null : e.id_evaluacion)} class="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Más acciones" aria-expanded={menu === e.id_evaluacion}><i class="fas fa-ellipsis-vertical"></i></button>
											{#if menu === e.id_evaluacion}
												<button type="button" class="fixed inset-0 z-20 cursor-default" aria-label="Cerrar menú" onclick={() => (menu = null)}></button>
												<span class="absolute right-0 top-9 z-30 w-44 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
													<a href={`/rrhh/evaluaciones/nueva?id=${e.id_evaluacion}`} class="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-blue-50"><i class={`fas ${e.estado === 'borrador' || e.estado === 'observada' ? 'fa-pen' : 'fa-file-lines'} w-4 text-blue-600`}></i>{e.estado === 'borrador' || e.estado === 'observada' ? 'Continuar' : 'Abrir evaluación'}</a>
													{#if puedeEliminar(e)}<button type="button" onclick={() => { menu = null; aEliminar = e; }} class="w-full flex items-center gap-2 px-3 py-2 text-xs text-rose-600 hover:bg-rose-50"><i class="fas fa-trash-can w-4"></i>Eliminar</button>{/if}
												</span>
											{/if}
										</span>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 text-xs text-slate-500">
					<span>Mostrando {(Math.min(pagina, paginas) - 1) * POR_PAGINA + 1} a {Math.min(pagina * POR_PAGINA, filtradas.length)} de {filtradas.length} evaluaciones</span>
					{#if paginas > 1}
						<div class="flex items-center gap-1">
							<button type="button" disabled={pagina === 1} onclick={() => pagina--} class="w-8 h-8 rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Anterior"><i class="fas fa-chevron-left text-[10px]"></i></button>
							{#each numeros as n, i (n)}
								{#if i && n - numeros[i - 1] > 1}<span class="px-1">…</span>{/if}
								<button type="button" onclick={() => (pagina = n)} class={`min-w-8 h-8 px-1 rounded-lg border text-xs ${pagina === n ? 'bg-blue-600 border-blue-600 text-white font-bold' : 'border-slate-200 hover:bg-slate-50'}`}>{n}</button>
							{/each}
							<button type="button" disabled={pagina === paginas} onclick={() => pagina++} class="w-8 h-8 rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Siguiente"><i class="fas fa-chevron-right text-[10px]"></i></button>
						</div>
					{/if}
				</div>
			{/if}
		</div>

		{#if !cargando && evaluaciones.length}
			<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-2">Evolución del Desempeño General</h3>
					<LineaEvolucion puntos={evolucion} />
				</div>
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-3">Evaluaciones por Tipo</h3>
					<div class="flex flex-col sm:flex-row items-center gap-4">
						<Dona segmentos={porTipo.map((t) => ({ valor: t.n, color: t.color }))} centro={String(filtradas.length)} subtitulo="Evaluaciones" size={130} />
						<div class="w-full flex flex-col gap-2 text-xs">
							{#each porTipo as t}
								<div class="flex items-center gap-2"><span class="w-3 h-3 rounded-full shrink-0" style:background-color={t.color}></span><span class="flex-1 text-slate-600">{t.texto}</span><b class="text-slate-800">{t.n}</b><span class="text-slate-400 w-10 text-right">({pct(t.n, filtradas.length)}%)</span></div>
							{/each}
						</div>
					</div>
				</div>
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-3">Resultados de Evaluación</h3>
					<div class="flex flex-col gap-3">
						{#each resultados as r}
							<div class="grid grid-cols-[8rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs">
								<span class="text-slate-600">{r.texto} ({r.rango})</span>
								<span class="h-2.5 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full rounded-full" style:width={`${pct(r.cantidad, conNota.length)}%`} style:background-color={r.color}></span></span>
								<span class="text-right font-semibold text-slate-700">{pct(r.cantidad, conNota.length)}%</span>
							</div>
						{/each}
						<p class="text-[10px] text-slate-400">Evaluaciones enviadas o aprobadas con puntaje.</p>
					</div>
				</div>
			</div>
		{/if}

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
