<script lang="ts">
	/**
	 * Finanzas → Planificación Financiera → Proyecciones e Inversiones (Fase 6, diseño «Proyecciones e Inversiones» de
	 * Miro). Compara el plan de dos años (ejecutado vs proyectado): facturación, utilidad, inversión y margen; la
	 * distribución de la inversión por área; los objetivos estratégicos (Inversiones programadas, F3); los escenarios
	 * financieros y el financiamiento. Reglas C-18 a C-21 en proyeccionCalculo.ts.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import GraficoDona from '$lib/modules/planificacion/components/GraficoDona.svelte';
	import PlanAnualModal from '$lib/modules/planificacion/components/PlanAnualModal.svelte';
	import { AREAS_INVERSION, areaInversion, estadoInfo } from '$lib/modules/planificacion/services/inversiones.service';
	import { avance, costoTotal, estadoInversion } from '$lib/modules/planificacion/services/inversionCalculo';
	import {
		COLUMNAS_ESCENARIO,
		CONCEPTOS_ESCENARIO,
		calculoERP,
		comparativoAreas,
		distribucion,
		financiamiento,
		hayEscenarios,
		planDelAnio,
		puntos,
		tablaEscenarios,
		tipoDelAnio,
		variacion,
		type Origen,
		type PlanCalculado
	} from '$lib/modules/planificacion/services/proyeccionCalculo';
	import { exportarProyeccionesXLSX, getDatosProyecciones, type DatosProyecciones, type HojaExport } from '$lib/modules/planificacion/services/proyecciones.service';
	import { fecha, porcentaje, soles } from '$lib/modules/planificacion/services/formato';

	const hoy = hoyLima();
	const anioActual = Number(hoy.slice(0, 4));
	const puedeVer = $derived(hasPermiso('ver_finanzas_planificacion'));
	const puedeEditar = $derived(hasPermiso('editar_finanzas_planificacion'));

	let anioB = $state(anioActual);
	let anioA = $state(anioActual - 1);
	const anios = [anioActual - 3, anioActual - 2, anioActual - 1, anioActual, anioActual + 1, anioActual + 2];
	// Si el año de análisis pasa a ser el comparado, se compara con el anterior (o el siguiente si no hay anterior).
	$effect(() => {
		if (anioA === anioB) anioA = anios.includes(anioB - 1) ? anioB - 1 : anioB + 1;
	});

	let cargando = $state(true);
	let datos = $state.raw<DatosProyecciones | null>(null);
	let modal = $state<'plan' | 'escenarios' | null>(null);
	let exportando = $state(false);

	async function cargar() {
		cargando = true;
		try {
			datos = await getDatosProyecciones(supabase);
		} catch (err) {
			toast.error(`No se pudieron cargar las proyecciones. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(() => {
		if (puedeVer) cargar();
	});

	const tipoDe = (a: number) => tipoDelAnio(a, anioActual);
	function planDe(d: DatosProyecciones, a: number): PlanCalculado {
		const t = tipoDe(a);
		const inv = d.inversiones;
		return planDelAnio(a, t, d.planes.find((p) => p.anio === a && p.tipo === t), calculoERP(a, t, d.movimientos, inv.inversiones, inv.pagos, inv.realizados), d.escenarios);
	}
	const planA = $derived(datos ? planDe(datos, anioA) : null);
	const planB = $derived(datos ? planDe(datos, anioB) : null);

	const ORDEN: string[] = AREAS_INVERSION.map((a) => a.valor);
	const COLORES: Record<string, string> = {
		tecnologia: '#2563eb',
		marketing_ventas: '#1e3a8a',
		equipos_computo: '#94a3b8',
		capacitacion: '#f59e0b',
		topografia: '#f97316',
		vehiculos: '#c2410c',
		infraestructura: '#0ea5e9',
		calidad: '#16a34a',
		otros: '#a855f7'
	};
	const distA = $derived(planA ? distribucion(planA.areas.valores, ORDEN) : null);
	const distB = $derived(planB ? distribucion(planB.areas.valores, ORDEN) : null);
	const comparativo = $derived(planA && planB ? comparativoAreas(planA.areas.valores, planB.areas.valores, ORDEN) : []);
	const maxComp = $derived(Math.max(1, ...comparativo.flatMap((c) => [c.a, c.b])));

	const objetivos = $derived(
		datos
			? datos.inversiones.inversiones
					.filter((i) => i.anio_plan === anioB)
					.map((i) => ({ i, estado: estadoInversion(i, datos!.inversiones.pagos), costo: costoTotal(i), avance: avance(i, datos!.inversiones.pagos) }))
			: []
	);
	let abiertos = $state<Set<number>>(new Set());
	function alternar(id: number) {
		const s = new Set(abiertos);
		if (s.has(id)) s.delete(id);
		else s.add(id);
		abiertos = s;
	}

	const escenarios = $derived(datos ? tablaEscenarios(datos.escenarios, anioB) : null);
	const conEscenarios = $derived(datos ? hayEscenarios(datos.escenarios, anioB) : false);
	const finB = $derived(planB ? financiamiento(planB) : null);
	const varInversion = $derived(planA && planB ? variacion(planB.inversion.valor, planA.inversion.valor) : null);
	const impacto = $derived(planB?.impactoVentasPct !== null && planB?.impactoVentasPct !== undefined ? planB.impactoVentasPct / 100 : planA && planB ? variacion(planB.facturacion.valor, planA.facturacion.valor) : null);

	// ── Presentación ──────────────────────────────────────────────────────────────────────────────────────────────
	const titulo = (p: PlanCalculado) => (p.tipo === 'real' ? 'Ejecutado' : 'Proyectado');
	const ORIGENES: Record<string, string> = { manual: 'a mano', erp: 'ERP', escenario: 'escenario base' };
	const origen = (o: Origen) => (o ? ORIGENES[o] : 'sin dato');
	const montoTxt = (v: number | null) => (v === null ? '—' : soles(v));
	const pctTxt = (v: number | null) => (v === null ? '—' : `${(Math.round(v * 1000) / 10).toFixed(1)}%`);
	const varTxt = (v: number | null) => (v === null ? null : `${v >= 0 ? '↑' : '↓'} ${Math.abs(Math.round(v * 1000) / 10).toFixed(1)}%`);
	const colorVar = (v: number | null) => (v === null ? 'text-slate-400' : v >= 0 ? 'text-green-600' : 'text-red-600');
	const valorEsc = (v: number | null, unidad: 'soles' | 'pct') => (v === null ? '—' : unidad === 'pct' ? `${v.toFixed(1)}%` : soles(v).replace('S/ ', ''));

	function tarjetasDe(p: PlanCalculado, comparado: PlanCalculado | null) {
		return [
			{ k: 'facturacion', nombre: 'Facturación', icono: 'fa-chart-column', valor: montoTxt(p.facturacion.valor), origen: p.facturacion.origen, v: comparado ? varTxt(variacion(p.facturacion.valor, comparado.facturacion.valor)) : null, vNum: comparado ? variacion(p.facturacion.valor, comparado.facturacion.valor) : null },
			{ k: 'utilidad', nombre: 'Utilidad neta', icono: 'fa-coins', valor: montoTxt(p.utilidad.valor), origen: p.utilidad.origen, v: comparado ? varTxt(variacion(p.utilidad.valor, comparado.utilidad.valor)) : null, vNum: comparado ? variacion(p.utilidad.valor, comparado.utilidad.valor) : null },
			{ k: 'inversion', nombre: 'Inversión total', icono: 'fa-layer-group', valor: montoTxt(p.inversion.valor), origen: p.inversion.origen, v: comparado ? varTxt(variacion(p.inversion.valor, comparado.inversion.valor)) : null, vNum: comparado ? variacion(p.inversion.valor, comparado.inversion.valor) : null },
			{
				k: 'margen',
				nombre: 'Margen neto',
				icono: 'fa-percent',
				valor: pctTxt(p.margen),
				origen: null,
				v: comparado ? (puntos(p.margen, comparado.margen) === null ? null : `${puntos(p.margen, comparado.margen)! >= 0 ? '↑' : '↓'} ${Math.abs(puntos(p.margen, comparado.margen)!).toFixed(1)} pp`) : null,
				vNum: comparado ? puntos(p.margen, comparado.margen) : null
			}
		];
	}

	async function exportar() {
		if (!planA || !planB || !distA || !distB || !escenarios || !finB) return;
		exportando = true;
		try {
			const filaPlan = (n: string, f: (p: PlanCalculado) => number | null, pct = false) => [n, f(planA!), f(planB!), pct ? (puntos(f(planB!), f(planA!)) ?? null) : variacion(f(planB!), f(planA!))];
			const hojas: HojaExport[] = [
				{
					nombre: 'Plan',
					columnas: [
						{ titulo: 'Concepto', ancho: 26 },
						{ titulo: `${anioA} (${titulo(planA)})`, ancho: 20, formato: 'soles' },
						{ titulo: `${anioB} (${titulo(planB)})`, ancho: 20, formato: 'soles' },
						{ titulo: `Variación vs ${anioA}`, ancho: 18, formato: 'pct' }
					],
					filas: [
						filaPlan('Facturación', (p) => p.facturacion.valor),
						filaPlan('Utilidad neta', (p) => p.utilidad.valor),
						filaPlan('Inversión total', (p) => p.inversion.valor),
						filaPlan('Recursos propios', (p) => p.propios.valor),
						filaPlan('Financiamiento externo', (p) => p.externo.valor),
						['Margen neto (%)', planA.margen === null ? null : Math.round(planA.margen * 1000) / 10, planB.margen === null ? null : Math.round(planB.margen * 1000) / 10, null],
						['Variación del margen (pp)', null, puntos(planB.margen, planA.margen), null]
					]
				},
				{
					nombre: 'Inversión por área',
					columnas: [
						{ titulo: 'Área', ancho: 26 },
						{ titulo: `${anioA}`, ancho: 18, formato: 'soles' },
						{ titulo: `% ${anioA}`, ancho: 10, formato: 'pct' },
						{ titulo: `${anioB}`, ancho: 18, formato: 'soles' },
						{ titulo: `% ${anioB}`, ancho: 10, formato: 'pct' }
					],
					filas: [
						...distB.filas.map((f, i) => [areaInversion(f.area).nombre, distA.filas[i]?.monto ?? 0, distA.filas[i]?.pct ?? 0, f.monto, f.pct]),
						['Total', distA.total, distA.total ? 1 : 0, distB.total, distB.total ? 1 : 0]
					]
				},
				{
					nombre: `Objetivos ${anioB}`,
					columnas: [
						{ titulo: 'Código', ancho: 10 },
						{ titulo: 'Objetivo / paso', ancho: 38 },
						{ titulo: 'Área', ancho: 20 },
						{ titulo: 'Costo', ancho: 16, formato: 'soles' },
						{ titulo: 'Proveedor', ancho: 26 },
						{ titulo: 'Fecha límite / pago', ancho: 16 },
						{ titulo: 'Estado', ancho: 14 },
						{ titulo: 'Avance', ancho: 10, formato: 'pct' }
					],
					filas: objetivos.flatMap((o) => [
						[o.i.codigo, o.i.objetivo, areaInversion(o.i.area_inversion).nombre, o.costo, '', fecha(o.i.fecha_limite), estadoInfo(o.estado).nombre, o.avance],
						...o.i.pasos.map((p) => ['', `   ${p.descripcion}`, '', p.costo, p.proveedor?.razon_social ?? '', fecha(p.fecha_pago), p.completado ? 'Completado' : 'Pendiente', null])
					])
				},
				{
					nombre: `Escenarios ${anioB}`,
					columnas: [{ titulo: 'Concepto', ancho: 24 }, ...COLUMNAS_ESCENARIO.map((c) => ({ titulo: c.nombre, ancho: 18 }))],
					filas: CONCEPTOS_ESCENARIO.map((c) => [`${c.nombre} (${c.unidad === 'pct' ? '%' : 'S/'})`, ...COLUMNAS_ESCENARIO.map((col) => escenarios![c.clave][col.clave])])
				},
				{
					nombre: 'Financiamiento',
					columnas: [
						{ titulo: `Financiamiento ${anioB}`, ancho: 26 },
						{ titulo: 'Monto', ancho: 18, formato: 'soles' },
						{ titulo: '%', ancho: 10, formato: 'pct' }
					],
					filas: [
						['Recursos propios', finB.propios, finB.pctPropios],
						['Financiamiento externo', finB.externo, finB.pctExterno],
						['Total', finB.total, finB.total ? 1 : 0]
					]
				}
			];
			await exportarProyeccionesXLSX(hojas, `proyecciones_${anioA}_vs_${anioB}.xlsx`);
		} catch (err) {
			toast.error(`No se pudo exportar. ${describeError(err)}`);
		} finally {
			exportando = false;
		}
	}

	const campo = 'rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 bg-white';
</script>

{#snippet cardPlan(p: PlanCalculado, comparado: PlanCalculado | null)}
	{@const real = p.tipo === 'real'}
	<div class={`flex-1 rounded-2xl border shadow-sm overflow-hidden ${real ? 'border-slate-200 bg-white' : 'border-orange-200 bg-orange-50/40'}`} data-plan={p.anio}>
		<div class={`px-5 py-3 flex items-center gap-3 ${real ? 'bg-slate-900 text-white' : 'bg-orange-500 text-white'}`}>
			<i class={`fas ${real ? 'fa-chart-line' : 'fa-chart-area'}`}></i>
			<b class="text-lg">PLAN {p.anio}</b>
			<span class="text-sm opacity-90">({titulo(p)})</span>
			<span class={`ml-auto text-xs font-semibold px-2 py-0.5 rounded-full ${real ? 'border border-white/60' : 'bg-white text-orange-600'}`}>{real ? 'Real' : 'Proyección'}</span>
		</div>
		<div class="grid grid-cols-2 lg:grid-cols-4 divide-x divide-slate-100 [&>*]:min-w-0">
			{#each tarjetasDe(p, comparado) as t (t.k)}
				<div class="px-4 py-3 flex flex-col gap-0.5" data-campo={t.k}>
					<span class="text-xs text-slate-500"><i class={`fas ${t.icono} mr-1 ${real ? 'text-blue-500' : 'text-orange-500'}`}></i>{t.nombre}</span>
					<b class="text-base 2xl:text-lg tabular-nums text-slate-800 whitespace-nowrap" data-valor>{t.valor}</b>
					{#if t.v}<span class={`text-xs font-semibold ${colorVar(t.vNum)}`} data-var>{t.v} vs {comparado?.anio}</span>{/if}
					{#if t.k !== 'margen'}<span class="text-[11px] text-slate-400" data-origen>{origen(t.origen)}</span>{/if}
				</div>
			{/each}
		</div>
		{#if p.realALaFecha !== null}
			<p class="px-5 py-2 text-xs text-slate-500 border-t border-slate-100" data-real-fecha>Facturación real a la fecha (ERP): <b class="tabular-nums">{soles(p.realALaFecha)}</b></p>
		{/if}
	</div>
{/snippet}

{#snippet dona(p: PlanCalculado, d: { filas: { area: string; monto: number; pct: number }[]; total: number })}
	<div class="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 flex flex-col gap-3" data-seccion={`distribucion-${p.anio}`}>
		<div class="flex items-center gap-2">
			<i class="fas fa-chart-simple text-orange-500"></i>
			<h2 class="font-bold text-slate-800 whitespace-nowrap">Distribución de inversión {p.anio}</h2>
			<span class="ml-auto text-[11px] text-slate-400 text-right">{p.areas.origen === 'manual' ? 'Ingresada a mano' : p.tipo === 'real' ? 'Pagos hechos en el año' : 'Inversiones planificadas'}</span>
		</div>
		<div class="grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-3 items-center">
			<div class="relative">
				<GraficoDona partes={d.filas.map((f) => ({ nombre: areaInversion(f.area).nombre, monto: f.monto, color: COLORES[f.area] ?? '#64748b' }))} />
				<div class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
					<span class="text-[11px] text-slate-500">Total</span>
					<b class="text-sm tabular-nums text-slate-800" data-total>{soles(d.total)}</b>
				</div>
			</div>
			<table class="w-full text-xs">
				<thead><tr class="text-slate-500 border-b border-slate-100"><th class="text-left py-1 font-semibold">Área de inversión</th><th class="text-right py-1 pl-2 font-semibold whitespace-nowrap">Monto (S/)</th><th class="text-right py-1 pl-2 font-semibold">%</th></tr></thead>
				<tbody>
					{#each d.filas.filter((f) => f.monto > 0 || ORDEN.slice(0, 7).includes(f.area)) as f (f.area)}
						<tr class="border-b border-slate-50" data-area={f.area}>
							<td class="py-1"><span class="flex items-baseline gap-1.5"><span class="inline-block shrink-0 w-2 h-2 rounded-full" style:background={COLORES[f.area] ?? '#64748b'}></span>{areaInversion(f.area).nombre}</span></td>
							<td class="py-1 pl-2 text-right tabular-nums whitespace-nowrap">{f.monto ? soles(f.monto).replace('S/ ', '') : '—'}</td>
							<td class="py-1 pl-2 text-right tabular-nums">{porcentaje(f.pct)}</td>
						</tr>
					{/each}
					<tr class="font-bold bg-slate-50"><td class="py-1.5 px-1">Total inversión</td><td class="py-1.5 pl-2 text-right tabular-nums whitespace-nowrap">{soles(d.total).replace('S/ ', '')}</td><td class="py-1.5 pl-2 pr-1 text-right">{d.total ? '100%' : '0%'}</td></tr>
				</tbody>
			</table>
		</div>
	</div>
{/snippet}

{#if !puedeVer}
	<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-500">No tienes acceso a Planificación Financiera. Pide el permiso en IAM → Roles y Permisos.</div>
{:else}
	<div class="flex flex-col gap-4">
		<!-- Encabezado -->
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-6 py-4 flex flex-wrap items-center gap-3">
			<div class="min-w-0 flex-1">
				<h1 class="text-2xl font-bold text-slate-800">Proyecciones e Inversiones</h1>
				<p class="text-sm text-slate-500">Plan estratégico financiero y distribución de inversiones</p>
			</div>
			<label class="flex items-center gap-2 text-sm text-slate-600">
				Año de análisis
				<select aria-label="Año de análisis" class={campo} bind:value={anioB}>
					{#each anios as a}<option value={a}>{a}</option>{/each}
				</select>
			</label>
			<label class="flex items-center gap-2 text-sm text-slate-600">
				Comparar con
				<select aria-label="Comparar con" class={campo} bind:value={anioA}>
					{#each anios.filter((a) => a !== anioB) as a}<option value={a}>{a}</option>{/each}
				</select>
			</label>
			<button type="button" onclick={exportar} disabled={!datos || exportando} class="px-4 py-2 rounded-lg text-sm font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50"><i class="fas fa-download mr-1.5"></i>{exportando ? 'Exportando…' : 'Exportar'}</button>
			{#if puedeEditar}
				<button type="button" onclick={() => (modal = 'plan')} disabled={!datos || datos.sinMigracion} class="px-4 py-2 rounded-lg text-sm font-semibold bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"><i class="fas fa-plus mr-1.5"></i>Nuevo plan</button>
			{/if}
		</div>

		{#if cargando && !datos}
			<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-400">Calculando…</div>
		{:else if datos && planA && planB && distA && distB && escenarios && finB}
			{#if datos.sinMigracion}
				<div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Falta la migración de Proyecciones (20261231150000_fin_proyecciones.sql) en esta base: se ve lo calculado con el ERP, pero no se puede ingresar el plan a mano ni los escenarios.</div>
			{/if}

			<!-- Plan A vs plan B -->
			<div class="flex flex-col xl:flex-row items-stretch gap-3">
				{@render cardPlan(planA, null)}
				<span class="self-center w-10 h-10 shrink-0 rounded-full bg-slate-800 text-white text-sm font-bold flex items-center justify-center">VS</span>
				{@render cardPlan(planB, planA)}
			</div>

			<!-- Distribución y comparativo -->
			<div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
				{@render dona(planA, distA)}
				{@render dona(planB, distB)}
				<div class="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 flex flex-col gap-3" data-seccion="comparativo">
					<div class="flex items-center gap-2">
						<i class="fas fa-chart-bar text-orange-500"></i>
						<h2 class="font-bold text-slate-800">Comparativo de inversiones ({anioA} vs {anioB})</h2>
					</div>
					<div class="flex gap-4 text-xs text-slate-500">
						<span><span class="inline-block w-2.5 h-2.5 rounded-sm bg-slate-300 mr-1"></span>{anioA} ({titulo(planA).toLowerCase()})</span>
						<span><span class="inline-block w-2.5 h-2.5 rounded-sm bg-orange-500 mr-1"></span>{anioB} ({titulo(planB).toLowerCase()})</span>
					</div>
					{#if comparativo.length}
						<div class="flex flex-col gap-2.5">
							{#each comparativo as c (c.area)}
								<div class="grid grid-cols-[120px_1fr] gap-2 items-center text-xs" data-comp={c.area}>
									<span class="text-slate-600 text-right truncate">{areaInversion(c.area).nombre}</span>
									<div class="flex flex-col gap-0.5">
										<div class="flex items-center gap-1.5"><div class="h-2.5 rounded-sm bg-slate-300" style:width={`${(c.a / maxComp) * 80}%`}></div><span class="tabular-nums text-slate-500">{soles(c.a).replace('S/ ', '')}</span></div>
										<div class="flex items-center gap-1.5"><div class="h-2.5 rounded-sm bg-orange-500" style:width={`${(c.b / maxComp) * 80}%`}></div><span class="tabular-nums text-slate-700 font-semibold">{soles(c.b).replace('S/ ', '')}</span></div>
									</div>
								</div>
							{/each}
						</div>
					{:else}
						<p class="text-sm text-slate-400 italic text-center py-6">Sin inversiones en {anioA} ni en {anioB}.</p>
					{/if}
				</div>
			</div>

			<!-- Objetivos, escenarios y resumen -->
			<div class="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 flex flex-col gap-3 min-w-0" data-seccion="objetivos">
					<div class="flex items-center gap-2">
						<i class="fas fa-bullseye text-orange-500"></i>
						<h2 class="font-bold text-slate-800">Objetivos estratégicos {anioB}</h2>
						<a href="/finanzas/planificacion/inversiones" class="ml-auto text-sm font-semibold text-blue-600 hover:underline">Ver todos <i class="fas fa-arrow-right text-xs"></i></a>
					</div>
					{#if objetivos.length}
						<div class="overflow-x-auto">
							<table class="w-full text-xs">
								<thead>
									<tr class="text-left text-slate-500 border-b border-slate-100">
										<th class="py-2 px-2 font-semibold">Objetivo / pasos</th>
										<th class="py-2 px-2 font-semibold">Área</th>
										<th class="py-2 px-2 font-semibold text-right">Costo (S/)</th>
										<th class="py-2 px-2 font-semibold">Proveedor</th>
										<th class="py-2 px-2 font-semibold">Fecha límite</th>
										<th class="py-2 px-2 font-semibold">Estado</th>
										<th class="py-2 px-2 font-semibold">Avance</th>
									</tr>
								</thead>
								<tbody>
									{#each objetivos as o (o.i.id_inversion)}
										{@const est = estadoInfo(o.estado)}
										<tr class="border-b border-slate-50" data-objetivo={o.i.codigo}>
											<td class="py-2 px-2">
												<button type="button" onclick={() => alternar(o.i.id_inversion)} class="flex items-center gap-1.5 text-left font-semibold text-slate-700 hover:text-blue-600" aria-expanded={abiertos.has(o.i.id_inversion)} aria-label={`Ver pasos de ${o.i.objetivo}`}>
													<i class={`fas fa-chevron-${abiertos.has(o.i.id_inversion) ? 'down' : 'right'} text-[10px] text-slate-400`}></i>{o.i.objetivo}
												</button>
											</td>
											<td class="py-2 px-2 text-slate-500">{areaInversion(o.i.area_inversion).nombre}</td>
											<td class="py-2 px-2 text-right tabular-nums font-semibold">{soles(o.costo).replace('S/ ', '')}</td>
											<td class="py-2 px-2 text-slate-500 truncate max-w-[260px]">{[...new Set(o.i.pasos.map((p) => p.proveedor?.razon_social).filter(Boolean))].join(', ') || '—'}</td>
											<td class="py-2 px-2 text-slate-500 whitespace-nowrap">{fecha(o.i.fecha_limite)}</td>
											<td class="py-2 px-2"><span class={`px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${est.clase}`}>{est.nombre}</span></td>
											<td class="py-2 px-2">
												<div class="flex items-center gap-1.5"><div class="w-20 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-orange-500" style:width={`${o.avance * 100}%`}></div></div><span class="tabular-nums">{porcentaje(o.avance)}</span></div>
											</td>
										</tr>
										{#if abiertos.has(o.i.id_inversion)}
											{#each o.i.pasos as p (p.id_paso)}
												<tr class="bg-slate-50/60 border-b border-slate-50" data-paso={p.id_paso}>
													<td class="py-1.5 px-2 pl-7 text-slate-600"><i class={`far ${p.completado ? 'fa-square-check text-green-600' : 'fa-square text-slate-400'} mr-1.5`}></i>{p.descripcion}</td>
													<td></td>
													<td class="py-1.5 px-2 text-right tabular-nums">{soles(p.costo).replace('S/ ', '')}</td>
													<td class="py-1.5 px-2 text-slate-500 truncate max-w-[260px]">{p.proveedor?.razon_social ?? '—'}</td>
													<td class="py-1.5 px-2 text-slate-500 whitespace-nowrap">{fecha(p.fecha_pago)}</td>
													<td class="py-1.5 px-2"><span class={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${p.completado ? 'bg-green-50 text-green-700' : 'bg-slate-100 text-slate-600'}`}>{p.completado ? 'Completado' : 'Pendiente'}</span></td>
													<td></td>
												</tr>
											{/each}
										{/if}
									{/each}
								</tbody>
							</table>
						</div>
					{:else}
						<p class="text-sm text-slate-400 italic text-center py-6">No hay inversiones programadas para {anioB}. Regístralas en Inversiones.</p>
					{/if}
				</div>

			<div class="grid grid-cols-1 xl:grid-cols-[1.4fr_1fr] gap-4">

				<div class="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 flex flex-col gap-3" data-seccion="escenarios">
					<div class="flex items-center gap-2">
						<i class="fas fa-chart-column text-orange-500"></i>
						<h2 class="font-bold text-slate-800">Escenarios financieros {anioB}</h2>
					</div>
					{#if conEscenarios}
						<table class="w-full text-xs">
							<thead>
								<tr class="text-slate-500 border-b border-slate-100">
									<th class="text-left py-2 px-1 font-semibold">Concepto</th>
									{#each COLUMNAS_ESCENARIO as col}<th class="text-right py-2 px-1 font-semibold">{col.nombre}</th>{/each}
								</tr>
							</thead>
							<tbody>
								{#each CONCEPTOS_ESCENARIO as c (c.clave)}
									<tr class="border-b border-slate-50" data-escenario={c.clave}>
										<td class="py-2 px-1 text-slate-600">{c.nombre} <span class="text-[11px] text-slate-400">({c.unidad === 'pct' ? '%' : 'S/'})</span></td>
										{#each COLUMNAS_ESCENARIO as col}
											<td class={`py-2 px-1 text-right tabular-nums whitespace-nowrap ${col.clave === 'base' ? 'font-bold text-slate-800' : 'text-slate-600'}`} data-col={col.clave}>{valorEsc(escenarios[c.clave][col.clave], c.unidad)}</td>
										{/each}
									</tr>
								{/each}
							</tbody>
						</table>
					{:else}
						<p class="text-sm text-slate-400 italic text-center py-6">Aún no hay escenarios para {anioB}.</p>
					{/if}
					{#if puedeEditar && !datos.sinMigracion}
						<button type="button" onclick={() => (modal = 'escenarios')} class="mt-auto self-start text-sm font-semibold text-blue-600 hover:underline">{conEscenarios ? 'Editar escenarios' : 'Agregar escenarios'} <i class="fas fa-arrow-right text-xs"></i></button>
					{/if}
				</div>

				<div class="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 flex flex-col gap-3" data-seccion="resumen">
					<div class="flex items-center gap-2">
						<i class="fas fa-layer-group text-orange-500"></i>
						<h2 class="font-bold text-slate-800">Resumen de inversión {anioB}</h2>
					</div>
					<div class="rounded-xl bg-orange-50 px-4 py-3 flex items-center gap-3">
						<div class="flex-1">
							<span class="text-xs text-slate-600">Total inversión plan {anioB}</span>
							<b class="block text-xl tabular-nums text-slate-800" data-total-inversion>{montoTxt(planB.inversion.valor)}</b>
						</div>
						{#if varTxt(varInversion)}<span class={`text-sm font-bold ${colorVar(varInversion)}`} data-var-inversion>{varTxt(varInversion)}<span class="block text-[11px] font-normal text-slate-500">vs inversión {anioA}</span></span>{/if}
					</div>
					<div class="grid grid-cols-3 gap-2 text-center">
						<div class="rounded-xl border border-slate-100 p-2"><span class="block text-[11px] text-slate-500">Proyectos relacionados</span><b class="text-lg" data-proyectos>{planB.proyectos}</b></div>
						<div class="rounded-xl border border-slate-100 p-2"><span class="block text-[11px] text-slate-500">Áreas beneficiadas</span><b class="text-lg" data-areas>{planB.numAreas}</b></div>
						<div class="rounded-xl border border-slate-100 p-2"><span class="block text-[11px] text-slate-500">Impacto esperado en ventas</span><b class={`text-lg ${colorVar(impacto)}`} data-impacto>{impacto === null ? '—' : `${impacto >= 0 ? '+' : ''}${Math.round(impacto * 100)}%`}</b></div>
					</div>
					<div class="flex flex-col gap-1 text-sm">
						<b class="text-slate-700">Financiamiento</b>
						<div class="flex justify-between" data-fin="propios"><span class="text-slate-600">Recursos propios</span><span class="tabular-nums">{soles(finB.propios)} <span class="text-slate-400 text-xs w-12 inline-block text-right">{pctTxt(finB.pctPropios)}</span></span></div>
						<div class="flex justify-between" data-fin="externo"><span class="text-slate-600">Financiamiento externo</span><span class="tabular-nums">{soles(finB.externo)} <span class="text-slate-400 text-xs w-12 inline-block text-right">{pctTxt(finB.pctExterno)}</span></span></div>
						<div class="flex justify-between rounded-lg bg-amber-50 px-2 py-1.5 font-bold" data-fin="total"><span>Total</span><span class="tabular-nums">{soles(finB.total)} <span class="text-xs w-12 inline-block text-right">{finB.total ? '100%' : '0%'}</span></span></div>
					</div>
					<a href="/finanzas/planificacion/deudas" class="mt-auto text-sm font-semibold text-blue-600 hover:underline">Ver plan de financiamiento <i class="fas fa-arrow-right text-xs"></i></a>
				</div>
			</div>
		{/if}
	</div>

	{#if modal && datos}
		<PlanAnualModal {datos} anioInicial={anioB} {tipoDe} vista={modal} onClose={() => (modal = null)} onSaved={() => { modal = null; cargar(); }} />
	{/if}
{/if}
