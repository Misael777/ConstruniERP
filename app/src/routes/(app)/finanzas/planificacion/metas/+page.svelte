<script lang="ts">
	/**
	 * Finanzas → Planificación Financiera → Metas de ingresos (Fase 5, diseño «Planificación de Ingresos y Metas» de
	 * Miro). Por línea (Consultoría / Construcción) y periodo: meta vs real de ventas contratadas, adelantos, ingresos
	 * por avance y por entregados (reglas C-13 a C-17, metaCalculo.ts).
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import GraficoMetaReal from '$lib/modules/planificacion/components/GraficoMetaReal.svelte';
	import MetasModal from '$lib/modules/planificacion/components/MetasModal.svelte';
	import {
		LINEAS,
		PERIODICIDADES,
		avancePorProyecto,
		cumplimiento,
		etiquetaPeriodo,
		finPeriodo,
		inicioPeriodo,
		metaDelPeriodo,
		periodosDelAnio,
		planAnual,
		porCobrarDelMes,
		realPeriodo,
		resumenTramos,
		tarjetas,
		totalIngresos,
		type ClaveTramo,
		type Linea,
		type Periodicidad,
		type SerieAnual
	} from '$lib/modules/planificacion/services/metaCalculo';
	import { getDatosMetas, type DatosMetas } from '$lib/modules/planificacion/services/metas.service';
	import { fecha, nombreMes, porcentaje, soles } from '$lib/modules/planificacion/services/formato';

	const hoy = hoyLima();
	const puedeVer = $derived(hasPermiso('ver_finanzas_planificacion'));
	const puedeEditar = $derived(hasPermiso('editar_finanzas_planificacion'));

	let linea = $state<Linea>('obra');
	let per = $state<Periodicidad>('mensual');
	let inicio = $state(inicioPeriodo(hoy, 'mensual'));
	let cargando = $state(true);
	let datos = $state.raw<DatosMetas | null>(null);
	let modal = $state<'editar' | 'historial' | null>(null);

	async function cargar() {
		cargando = true;
		try {
			datos = await getDatosMetas(supabase);
		} catch (err) {
			toast.error(`No se pudieron cargar las metas. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(() => {
		if (puedeVer) cargar();
	});

	// ── Periodo ───────────────────────────────────────────────────────────────────────────────────────────────────
	const anio = $derived(Number(inicio.slice(0, 4)));
	const anios = $derived.by(() => {
		const a = Number(hoy.slice(0, 4));
		return [a - 2, a - 1, a, a + 1];
	});
	const opciones = $derived(periodosDelAnio(anio, per));
	const fin = $derived(finPeriodo(inicio, per));
	function cambiarPer(v: Periodicidad) {
		per = v;
		inicio = inicioPeriodo(hoy >= `${anio}-01-01` && hoy <= `${anio}-12-31` ? hoy : `${anio}-01-01`, v);
		if (inicio.slice(0, 4) !== String(anio)) inicio = periodosDelAnio(anio, v)[0];
	}
	function cambiarAnio(a: number) {
		const lista = periodosDelAnio(a, per);
		inicio = lista.find((x) => x.slice(4) === inicio.slice(4)) ?? lista[0];
	}
	/** Mes del medidor: el del periodo si es mensual; si no, el actual si cae en el periodo, o el último / primero. */
	const mesRef = $derived(per === 'mensual' ? inicio.slice(0, 7) : hoy > fin ? fin.slice(0, 7) : hoy < inicio ? inicio.slice(0, 7) : hoy.slice(0, 7));
	const corte = $derived(hoy < fin ? hoy : fin);

	// ── Cálculos ──────────────────────────────────────────────────────────────────────────────────────────────────
	const metaR = $derived(datos ? metaDelPeriodo(datos.metas, linea, per, inicio) : null);
	const real = $derived(datos ? realPeriodo(datos.ingresos, datos.proyectos, linea, inicio, fin) : null);
	const tarj = $derived(metaR && real ? tarjetas(metaR.meta, real) : []);

	const mesInicio = $derived(`${mesRef}-01`);
	const metaMes = $derived(datos ? metaDelPeriodo(datos.metas, linea, 'mensual', mesInicio) : null);
	const realMes = $derived(datos ? realPeriodo(datos.ingresos, datos.proyectos, linea, mesInicio, finPeriodo(mesInicio, 'mensual')) : null);
	const pctMes = $derived(metaMes && realMes ? cumplimiento(realMes.total, totalIngresos(metaMes.meta)) : null);

	const entregadosMes = $derived(datos ? planAnual('entregados', anio, linea, datos.metas, datos.ingresos, datos.proyectos, datos.cuotas) : []);
	let serie = $state<Exclude<SerieAnual, 'entregados'>>('ventas');
	const plan = $derived(datos ? planAnual(serie, anio, linea, datos.metas, datos.ingresos, datos.proyectos, datos.cuotas) : []);
	// El % del año solo compara los meses que tienen meta (un mes sin meta no debe inflar el cumplimiento).
	const planTotal = $derived({
		meta: plan.reduce((s, p) => s + p.meta, 0),
		real: plan.reduce((s, p) => s + p.real, 0),
		realConMeta: plan.filter((p) => p.meta > 0).reduce((s, p) => s + p.real, 0),
		mesesConMeta: plan.filter((p) => p.meta > 0).length
	});

	const avance = $derived(datos ? avancePorProyecto(datos.ingresos, datos.proyectos, linea, corte) : []);
	const tramos = $derived(resumenTramos(avance));
	const maxTramo = $derived(Math.max(1, ...tramos.map((t) => t.proyectos)));
	let tramoAbierto = $state<ClaveTramo | 'completo' | null>(null);

	const porCobrar = $derived(datos ? porCobrarDelMes(datos.cuotas, linea, mesRef) : []);
	const totalPorCobrar = $derived(porCobrar.reduce((s, p) => s + p.monto, 0));

	const entregadosPeriodo = $derived(datos ? datos.proyectos.filter((p) => p.linea === linea && p.fecha_entrega && p.fecha_entrega >= inicio && p.fecha_entrega <= fin) : []);

	// ── Presentación ──────────────────────────────────────────────────────────────────────────────────────────────
	const ESTILO: Record<string, { icono: string; color: string; barra: string }> = {
		ventas: { icono: 'fa-handshake', color: 'bg-blue-50 text-blue-600', barra: 'bg-blue-500' },
		adelantos: { icono: 'fa-hand-holding-dollar', color: 'bg-amber-50 text-amber-600', barra: 'bg-amber-500' },
		avance: { icono: 'fa-person-digging', color: 'bg-violet-50 text-violet-600', barra: 'bg-violet-500' },
		entregados: { icono: 'fa-key', color: 'bg-green-50 text-green-600', barra: 'bg-green-500' },
		total: { icono: 'fa-sack-dollar', color: 'bg-slate-800 text-white', barra: 'bg-orange-500' }
	};
	const colorPct = (p: number | null) => (p === null ? 'text-slate-400' : p >= 1 ? 'text-green-600' : p >= 0.7 ? 'text-amber-600' : 'text-red-600');
	const ORIGEN: Record<string, string> = { propia: '', suma: '', prorrateo: '', ninguna: 'Sin meta para este periodo' };
	const SERIES: { clave: Exclude<SerieAnual, 'entregados'>; nombre: string }[] = [
		{ clave: 'ventas', nombre: 'Ventas' },
		{ clave: 'ingresos', nombre: 'Ingresos' },
		{ clave: 'cobros', nombre: 'Cobros' }
	];

	// Medidor semicircular: arco de 180° (radio 40).
	const ARCO = Math.PI * 40;
	const llenado = $derived(Math.min(1, Math.max(0, pctMes ?? 0)) * ARCO);
	const colorMedidor = $derived(pctMes === null ? '#cbd5e1' : pctMes >= 1 ? '#16a34a' : pctMes >= 0.7 ? '#d97706' : '#dc2626');

	const campo = 'rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 bg-white';
</script>

{#if !puedeVer}
	<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-500">No tienes acceso a Planificación Financiera. Pide el permiso en IAM → Roles y Permisos.</div>
{:else}
	<div class="flex flex-col gap-4">
		<!-- Encabezado -->
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-6 py-4 flex flex-col gap-3">
			<div class="flex flex-wrap items-center gap-3">
				<div class="min-w-0 flex-1">
					<h1 class="text-2xl font-bold text-slate-800">Planificación de Ingresos y Metas</h1>
					<p class="text-sm text-slate-500">Meta vs real por línea de negocio · {etiquetaPeriodo(inicio, per)}</p>
				</div>
				{#if puedeEditar}
					<button type="button" onclick={() => (modal = 'editar')} disabled={!datos || datos.sinMigracion} class="px-4 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"><i class="fas fa-bullseye mr-1.5"></i>Editar metas del periodo</button>
				{/if}
				<button type="button" onclick={() => (modal = 'historial')} disabled={!datos || datos.sinMigracion} class="px-4 py-2 rounded-lg text-sm font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50"><i class="fas fa-clock-rotate-left mr-1.5"></i>Historial de metas</button>
			</div>
			<div class="flex flex-wrap items-center gap-3">
				<div class="flex rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Línea de negocio">
					{#each LINEAS as l}
						<button type="button" role="tab" aria-selected={linea === l.clave} onclick={() => (linea = l.clave)} class={`px-4 py-1.5 rounded-lg text-sm font-semibold ${linea === l.clave ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{l.nombre}</button>
					{/each}
				</div>
				<span class="flex-1"></span>
				<select aria-label="Periodicidad" class={campo} value={per} onchange={(e) => cambiarPer(e.currentTarget.value as Periodicidad)}>
					{#each PERIODICIDADES as p}<option value={p.clave}>{p.nombre}</option>{/each}
				</select>
				<select aria-label="Año" class={campo} value={anio} onchange={(e) => cambiarAnio(Number(e.currentTarget.value))}>
					{#each anios as a}<option value={a}>{a}</option>{/each}
				</select>
				{#if per !== 'anual'}
					<select aria-label="Periodo" class={campo} value={inicio} onchange={(e) => (inicio = e.currentTarget.value)}>
						{#each opciones as o}<option value={o}>{etiquetaPeriodo(o, per)}</option>{/each}
					</select>
				{/if}
			</div>
		</div>

		{#if cargando && !datos}
			<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-400">Calculando…</div>
		{:else if datos && metaR && real}
			{#if datos.sinMigracion}
				<div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Falta la migración de Metas (20261231140000_fin_metas.sql) en esta base: se ve el real, pero no hay metas ni proyectos entregados.</div>
			{/if}

			<!-- Tarjetas meta vs real -->
			<div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
				{#each tarj as t (t.clave)}
					<div class={`rounded-2xl border shadow-sm p-4 flex flex-col gap-2 ${t.clave === 'total' ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-100'}`} data-tarjeta={t.clave}>
						<div class="flex items-center gap-2">
							<span class={`w-9 h-9 rounded-xl flex items-center justify-center ${ESTILO[t.clave].color}`}><i class={`fas ${ESTILO[t.clave].icono}`}></i></span>
							<span class={`text-xs font-semibold ${t.clave === 'total' ? 'text-slate-300' : 'text-slate-500'}`}>{t.nombre}</span>
						</div>
						<b class="text-xl tabular-nums leading-tight" data-real>{soles(t.real)}</b>
						<div class={`h-1.5 rounded-full overflow-hidden ${t.clave === 'total' ? 'bg-slate-700' : 'bg-slate-100'}`}>
							<div class={`h-full rounded-full ${ESTILO[t.clave].barra}`} style:width={`${Math.min(100, (t.pct ?? 0) * 100)}%`}></div>
						</div>
						<div class="flex items-center justify-between text-xs">
							<span class={t.clave === 'total' ? 'text-slate-400' : 'text-slate-500'}>Meta <span class="tabular-nums" data-meta>{soles(t.meta)}</span></span>
							<b class={t.clave === 'total' && t.pct !== null ? 'text-orange-300' : colorPct(t.pct)} data-pct>{t.pct === null ? '—' : porcentaje(t.pct)}</b>
						</div>
					</div>
				{/each}
			</div>
			{#if metaR.origen !== 'propia'}
				<p class="text-xs text-slate-500 -mt-2"><i class="fas fa-circle-info mr-1"></i>{metaR.nota || ORIGEN[metaR.origen]}{metaR.origen === 'ninguna' && puedeEditar ? ' — usa «Editar metas del periodo».' : '.'}</p>
			{/if}

			<div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
				<!-- Cumplimiento del mes -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-5 flex flex-col items-center gap-2" data-seccion="cumplimiento">
					<h2 class="font-bold text-slate-800 self-start"><i class="fas fa-gauge-high text-orange-500 mr-2"></i>Cumplimiento del mes</h2>
					<p class="text-xs text-slate-500 self-start"><span class="capitalize">{nombreMes(mesRef)}</span> · total de ingresos</p>
					<svg viewBox="0 0 100 58" class="w-56" role="img" aria-label="Cumplimiento del mes">
						<path d="M10 50 A40 40 0 0 1 90 50" fill="none" stroke="#e2e8f0" stroke-width="10" stroke-linecap="round" />
						<path d="M10 50 A40 40 0 0 1 90 50" fill="none" stroke={colorMedidor} stroke-width="10" stroke-linecap="round" stroke-dasharray={`${llenado} ${ARCO}`} />
						<text x="50" y="47" text-anchor="middle" class="fill-slate-800" style="font-size:14px;font-weight:700" data-medidor>{pctMes === null ? '—' : porcentaje(pctMes)}</text>
					</svg>
					<div class="grid grid-cols-2 gap-3 w-full text-center text-xs">
						<div class="rounded-xl bg-slate-50 p-2"><span class="block text-slate-500">Real</span><b class="tabular-nums text-slate-800">{soles(realMes?.total)}</b></div>
						<div class="rounded-xl bg-slate-50 p-2"><span class="block text-slate-500">Meta</span><b class="tabular-nums text-slate-800">{soles(metaMes ? totalIngresos(metaMes.meta) : 0)}</b></div>
					</div>
					{#if metaMes && metaMes.origen !== 'propia' && metaMes.origen !== 'ninguna'}<p class="text-[11px] text-slate-400">{metaMes.nota}</p>{/if}
				</div>

				<!-- Entregados por mes -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-5 flex flex-col gap-2 min-w-0" data-seccion="entregados">
					<h2 class="font-bold text-slate-800"><i class="fas fa-key text-green-600 mr-2"></i>Ingresos por entregados · {anio}</h2>
					<p class="text-xs text-slate-500">Meta vs real por mes (cobros desde la entrega del proyecto).</p>
					<GraficoMetaReal puntos={entregadosMes} colorReal="#16a34a" alto={200} etiqueta="Ingresos por entregados meta vs real por mes" />
				</div>

				<!-- Avance por tramo -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-5 flex flex-col gap-3 min-w-0" data-seccion="tramos">
					<div>
						<h2 class="font-bold text-slate-800"><i class="fas fa-bars-progress text-violet-600 mr-2"></i>Proyectos en ejecución por % de avance</h2>
						<p class="text-xs text-slate-500">Cobrado / monto de venta, al {fecha(corte)}. {avance.length} proyecto(s).</p>
					</div>
					{#each tramos as t (t.clave)}
						<button type="button" onclick={() => (tramoAbierto = tramoAbierto === t.clave ? null : t.clave)} class="text-left group" aria-expanded={tramoAbierto === t.clave} aria-label={`Tramo ${t.nombre}`} data-tramo={t.clave}>
							<div class="flex items-center justify-between text-xs mb-1">
								<span class="font-semibold text-slate-600">{t.nombre}</span>
								<span class="text-slate-500"><b class="text-slate-800" data-cuenta>{t.proyectos}</b> · por cobrar {soles(t.porCobrar)}</span>
							</div>
							<div class="h-3 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full bg-violet-500 group-hover:bg-violet-600" style:width={`${(t.proyectos / maxTramo) * 100}%`}></div></div>
						</button>
						{#if tramoAbierto === t.clave}
							<ul class="flex flex-col gap-1 -mt-1 pl-2 border-l-2 border-violet-100">
								{#each avance.filter((p) => p.tramo === t.clave) as p (p.id_proyecto)}
									<li class="flex justify-between gap-2 text-xs"><span class="truncate text-slate-700">{p.nombre}</span><span class="tabular-nums whitespace-nowrap text-slate-500">{porcentaje(p.pct)} · {soles(p.cobrado)} / {soles(p.precio_venta)}</span></li>
								{:else}
									<li class="text-xs text-slate-400 italic">Ninguno.</li>
								{/each}
							</ul>
						{/if}
					{/each}
				</div>
			</div>

			<div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
				<!-- Plan anual -->
				<div class="xl:col-span-2 bg-white border border-slate-100 rounded-2xl shadow-sm p-5 flex flex-col gap-3 min-w-0" data-seccion="plan">
					<div class="flex flex-wrap items-center gap-2">
						<h2 class="font-bold text-slate-800 flex-1"><i class="fas fa-chart-column text-blue-600 mr-2"></i>Plan anual {anio}</h2>
						<div class="flex rounded-lg bg-slate-100 p-0.5" role="tablist" aria-label="Serie del plan anual">
							{#each SERIES as s}
								<button type="button" role="tab" aria-selected={serie === s.clave} onclick={() => (serie = s.clave)} class={`px-3 py-1 rounded-md text-xs font-semibold ${serie === s.clave ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}`}>{s.nombre}</button>
							{/each}
						</div>
					</div>
					<p class="text-xs text-slate-500">
						{#if serie === 'cobros'}Meta = cuotas programadas en Cuentas por Cobrar; real = cuotas cobradas.{:else if serie === 'ventas'}Meta mensual de ventas contratadas vs ventas cerradas.{:else}Meta mensual de ingresos (adelantos + avance + entregados) vs lo cobrado.{/if}
						Año: meta <b class="tabular-nums">{soles(planTotal.meta)}</b> · real <b class="tabular-nums" data-plan-real>{soles(planTotal.real)}</b>
						{#if planTotal.meta > 0}· cumplimiento en {planTotal.mesesConMeta === 12 ? 'el año' : `${planTotal.mesesConMeta} mes(es) con meta`}: <b class={colorPct(planTotal.realConMeta / planTotal.meta)} data-plan-pct>{porcentaje(planTotal.realConMeta / planTotal.meta)}</b>{/if}
					</p>
					<GraficoMetaReal puntos={plan} conPorcentaje alto={260} etiqueta={`Plan anual de ${serie}`} />
				</div>

				<!-- Por cobrar este mes -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-5 flex flex-col gap-3 min-w-0" data-seccion="por-cobrar">
					<div>
						<h2 class="font-bold text-slate-800"><i class="fas fa-file-invoice-dollar text-amber-600 mr-2"></i>Proyectos por cobrar</h2>
						<p class="text-xs text-slate-500"><span class="capitalize">{nombreMes(mesRef)}</span> · {porCobrar.length} proyecto(s) · {soles(totalPorCobrar)}</p>
					</div>
					{#if porCobrar.length}
						<ul class="flex flex-col divide-y divide-slate-50 max-h-72 overflow-y-auto">
							{#each porCobrar as p (p.clave)}
								<li class="py-2 flex items-start gap-2 text-sm">
									<span class="flex-1 min-w-0"><span class="block font-semibold text-slate-700 truncate">{p.proyecto}</span><span class="block text-[11px] text-slate-400 truncate">{p.cliente ?? '—'} · {p.cuotas} cuota(s) · desde {fecha(p.proxima)}</span></span>
									<b class="tabular-nums whitespace-nowrap text-slate-800">{soles(p.monto)}</b>
								</li>
							{/each}
						</ul>
						<a href="/finanzas/cuentas-cobrar" class="text-xs font-semibold text-blue-600 hover:underline self-start">Ir a Cuentas por Cobrar →</a>
					{:else}
						<p class="text-sm text-slate-400 italic">No hay cuotas por cobrar este mes.</p>
					{/if}
				</div>
			</div>

			<!-- Resumen general del periodo -->
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-5 flex flex-col gap-3" data-seccion="resumen">
				<h2 class="font-bold text-slate-800"><i class="fas fa-table-list text-slate-500 mr-2"></i>Resumen general · {etiquetaPeriodo(inicio, per)}</h2>
				<div class="overflow-x-auto">
					<table class="w-full text-sm">
						<thead>
							<tr class="text-left text-xs text-slate-500 border-b border-slate-100">
								<th class="py-2 font-semibold">Concepto</th>
								<th class="py-2 font-semibold text-right">Meta</th>
								<th class="py-2 font-semibold text-right">Real</th>
								<th class="py-2 font-semibold text-right">Diferencia</th>
								<th class="py-2 font-semibold text-right">Cumplimiento</th>
							</tr>
						</thead>
						<tbody>
							{#each tarj as t (t.clave)}
								<tr class={`border-b border-slate-50 ${t.clave === 'total' ? 'font-bold' : ''}`} data-fila={t.clave}>
									<td class="py-2 text-slate-700">{t.nombre}</td>
									<td class="py-2 text-right tabular-nums">{soles(t.meta)}</td>
									<td class="py-2 text-right tabular-nums">{soles(t.real)}</td>
									<td class={`py-2 text-right tabular-nums ${t.real - t.meta < 0 ? 'text-red-600' : 'text-green-600'}`}>{soles(t.real - t.meta)}</td>
									<td class={`py-2 text-right font-bold ${colorPct(t.pct)}`}>{t.pct === null ? '—' : porcentaje(t.pct)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div class="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
					<span>Proyectos vendidos: <b class="text-slate-700">{real.proyectosVendidos}</b></span>
					<span>Proyectos entregados: <b class="text-slate-700">{real.proyectosEntregados}</b>{#if entregadosPeriodo.length}{` (${entregadosPeriodo.map((p) => p.nombre).join(', ')})`}{/if}</span>
					<span>En ejecución: <b class="text-slate-700">{avance.length}</b></span>
				</div>
				<p class="text-[11px] text-slate-400">Un proyecto se marca como entregado en Proyectos → Gestión. Desde esa fecha, sus valorizaciones, abonos y honorarios cuentan como «ingresos por entregados».</p>
			</div>
		{/if}
	</div>

	{#if modal && datos}
		<MetasModal
			{linea}
			periodicidad={per}
			periodoInicio={inicio}
			{datos}
			{puedeEditar}
			vista={modal}
			onClose={() => (modal = null)}
			onSaved={async () => {
				modal = null;
				await cargar();
			}}
		/>
	{/if}
{/if}
