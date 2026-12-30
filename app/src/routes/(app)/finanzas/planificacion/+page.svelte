<script lang="ts">
	/**
	 * Finanzas → Planificación Financiera → Resumen (Fase 4, diseño «Requerimiento Mensual de Liquidez» de Miro):
	 * Gastos fijos + Variables + Inversiones + Cuotas de deudas = Total requerido del mes, y su cobertura con los
	 * saldos bancarios y los cobros esperados (regla C-12, liquidez.ts). Cada tarjeta muestra su detalle al pasar el
	 * cursor y lleva a su pestaña.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import { getDatosLiquidez, type DatosLiquidez } from '$lib/modules/planificacion/services/liquidez.service';
	import { requerimiento, type DetalleLinea } from '$lib/modules/planificacion/services/liquidez';
	import { dolares, nombreMes, porcentaje, soles } from '$lib/modules/planificacion/services/formato';

	const hoy = hoyLima();
	const puedeVer = $derived(hasPermiso('ver_finanzas_planificacion'));

	let mes = $state(hoy.slice(0, 7));
	let cargando = $state(true);
	let datos = $state.raw<DatosLiquidez | null>(null);

	async function cargar() {
		cargando = true;
		try {
			datos = await getDatosLiquidez(supabase, mes);
		} catch (err) {
			toast.error(`No se pudo calcular el requerimiento. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(() => {
		if (puedeVer) cargar();
	});
	function cambiarMes(v: string) {
		if (!v || v === mes) return;
		mes = v;
		cargar();
	}

	const r = $derived(datos ? requerimiento(datos.entrada) : null);
	const NIVEL = {
		cubierto: { texto: 'Cubierto', clase: 'bg-green-50 text-green-700', barra: 'bg-green-500' },
		ajustado: { texto: 'Ajustado', clase: 'bg-amber-50 text-amber-700', barra: 'bg-amber-500' },
		deficit: { texto: 'Déficit', clase: 'bg-red-50 text-red-600', barra: 'bg-red-500' },
		sin_requerimiento: { texto: 'Sin requerimiento', clase: 'bg-slate-100 text-slate-600', barra: 'bg-slate-300' }
	};

	const tarjetas = $derived(
		r && datos
			? [
					{
						id: 'fijos',
						titulo: 'Gastos Fijos',
						icono: 'fa-building',
						color: 'bg-blue-50 text-blue-600',
						valor: r.fijos,
						sub: `Personal ${soles(datos.entrada.personal)} · Otros ${soles(datos.entrada.otrosFijos)}`,
						href: '/finanzas/planificacion/gastos',
						lineas: [
							{ texto: 'Personal (sueldos desde Personal)', monto: datos.gastos.personal },
							{ texto: 'Otros gastos fijos (software, servicios…)', monto: datos.gastos.fijosManual },
							...(['corporativo', 'consultoria', 'obra'] as const).map((a) => ({ texto: `· ${a === 'corporativo' ? 'Corporativo' : a === 'consultoria' ? 'Consultoría' : 'Obra (gestión)'}`, monto: datos!.gastos.porArea[a].totalFijos }))
						] as DetalleLinea[]
					},
					{
						id: 'variables',
						titulo: 'Gastos Variables',
						icono: 'fa-chart-line',
						color: 'bg-amber-50 text-amber-600',
						valor: r.variables,
						sub: 'Estimados del mes',
						href: '/finanzas/planificacion/gastos',
						lineas: (['corporativo', 'consultoria', 'obra'] as const).map((a) => ({
							texto: a === 'corporativo' ? 'Corporativo' : a === 'consultoria' ? 'Consultoría' : 'Obras',
							detalle: `Real hasta hoy ${soles(datos!.gastos.porArea[a].variablesReal)}`,
							monto: datos!.gastos.porArea[a].variablesEstimado
						}))
					},
					{
						id: 'inversiones',
						titulo: 'Inversiones',
						icono: 'fa-seedling',
						color: 'bg-green-50 text-green-600',
						valor: r.inversiones,
						sub: `${datos.entrada.inversiones.length} pago(s) por hacer`,
						href: '/finanzas/planificacion/inversiones',
						lineas: datos.entrada.inversiones
					},
					{
						id: 'deudas',
						titulo: 'Cuotas de Deudas',
						icono: 'fa-building-columns',
						color: 'bg-orange-50 text-orange-500',
						valor: r.deudas,
						sub: `${datos.entrada.deudas.length} deuda(s) con cuota`,
						href: '/finanzas/planificacion/deudas',
						lineas: datos.entrada.deudas
					}
				]
			: []
	);
</script>

{#snippet detalle(id: string, titulo: string, lineas: DetalleLinea[], total: number, alinear: 'izq' | 'der' = 'izq')}
	<div {id} role="tooltip" class={`hidden group-hover:block group-focus-within:block absolute top-full mt-2 z-40 left-0 right-0 xl:w-[26rem] ${alinear === 'der' ? 'xl:left-auto' : 'xl:right-auto'} bg-white rounded-xl border border-slate-200 shadow-xl p-3 text-left cursor-default`}>
		<p class="text-xs font-bold text-slate-700 mb-2">{titulo}</p>
		{#if lineas.length}
			<ul class="flex flex-col gap-1 max-h-64 overflow-y-auto">
				{#each lineas.slice(0, 12) as x}
					<li class="flex items-start gap-2 text-xs">
						<span class="flex-1 min-w-0"><span class="text-slate-700">{x.texto}</span>{#if x.detalle}<span class="block text-[10px] text-slate-400 truncate">{x.detalle}</span>{/if}</span>
						<span class="tabular-nums whitespace-nowrap font-semibold text-slate-700">{soles(x.monto)}</span>
					</li>
				{/each}
			</ul>
			{#if lineas.length > 12}<p class="text-[10px] text-slate-400 mt-1">y {lineas.length - 12} más…</p>{/if}
		{:else}
			<p class="text-xs text-slate-400 italic">Nada en {nombreMes(mes)}.</p>
		{/if}
		<div class="mt-2 pt-2 border-t border-slate-100 flex justify-between text-xs font-bold text-slate-800"><span>Total</span><span class="tabular-nums">{soles(total)}</span></div>
	</div>
{/snippet}

{#if !puedeVer}
	<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-500">No tienes acceso a Planificación Financiera. Pide el permiso en IAM → Roles y Permisos.</div>
{:else}
	<div class="flex flex-col gap-4">
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-6 py-4 flex flex-wrap items-center gap-3">
			<div class="min-w-0 flex-1">
				<h1 class="text-2xl font-bold text-slate-800">Planificación Financiera</h1>
				<p class="text-sm text-slate-500">Requerimiento mensual de liquidez · {nombreMes(mes)}</p>
			</div>
			<label class="flex items-center gap-2 text-sm text-slate-600">
				<span class="font-semibold">Mes</span>
				<input type="month" aria-label="Mes" value={mes} onchange={(e) => cambiarMes(e.currentTarget.value)} class="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
			</label>
		</div>

		{#if cargando && !datos}
			<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-400">Calculando…</div>
		{:else if datos && r}
			{#if datos.faltan.length}
				<div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
					Faltan las tablas de {datos.faltan.join(', ')} en la base de datos: esas tarjetas salen en cero hasta correr sus migraciones.
				</div>
			{/if}

			<!-- Requerimiento mensual de liquidez -->
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm flex flex-col xl:flex-row min-w-0">
				<div class="relative shrink-0 xl:w-52 rounded-t-2xl xl:rounded-l-2xl xl:rounded-tr-none overflow-hidden">
					<div class="absolute inset-0 bg-orange-500 corte"></div>
					<div class="relative h-full bg-slate-900 text-white flex items-center gap-3 px-5 py-4 corte-int">
						<i class="fas fa-droplet text-2xl"></i><span class="text-sm font-semibold leading-tight">Requerimiento Mensual de Liquidez</span>
					</div>
				</div>
				<div class="flex-1 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr_auto_1.2fr] items-stretch gap-2 p-3 min-w-0">
					{#each tarjetas as t, i (t.id)}
						<a
							href={t.href}
							class="group relative rounded-xl border border-slate-100 hover:border-blue-200 hover:bg-blue-50/30 px-3 py-2.5 flex items-center gap-3 min-w-0 focus:outline-none focus:ring-2 focus:ring-blue-200"
							aria-describedby={`liq-${t.id}`}
							data-tarjeta={t.id}
						>
							<span class={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${t.color}`}><i class={`fas ${t.icono} text-lg`}></i></span>
							<span class="min-w-0">
								<span class="block text-[11px] font-semibold text-slate-500">{t.titulo}</span>
								<b class="block text-lg text-slate-800 leading-tight tabular-nums whitespace-nowrap">{soles(t.valor)}</b>
								<span class="block text-[10px] text-slate-400 leading-tight truncate">{t.sub}</span>
							</span>
							{@render detalle(`liq-${t.id}`, `${t.titulo} · ${nombreMes(mes)}`, t.lineas, t.valor, i >= 2 ? 'der' : 'izq')}
						</a>
						<span class="hidden xl:flex items-center text-slate-400 font-bold text-lg">{i < 3 ? '+' : '='}</span>
					{/each}
					<div class="rounded-xl bg-slate-900 text-white px-4 py-2.5 flex flex-col justify-center min-w-0" data-tarjeta="total">
						<span class="text-[11px] font-semibold text-slate-300">Total requerido</span>
						<b class="text-2xl leading-tight tabular-nums whitespace-nowrap">{soles(r.total)}</b>
						<span class="text-[10px] text-slate-400">{nombreMes(mes)}</span>
					</div>
				</div>
			</div>

			<!-- Cobertura -->
			<div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
				<div class="xl:col-span-2 bg-white border border-slate-100 rounded-2xl shadow-sm p-5 flex flex-col gap-4 min-w-0">
					<div class="flex items-center gap-2">
						<h2 class="font-bold text-slate-800 flex-1"><i class="fas fa-shield-halved text-orange-500 mr-2"></i>Cobertura del mes</h2>
						<span class={`px-3 py-1 rounded-full text-sm font-bold ${NIVEL[r.nivel].clase}`} data-nivel={r.nivel}>{NIVEL[r.nivel].texto}</span>
					</div>
					<div class="grid grid-cols-1 md:grid-cols-3 gap-3">
						<button type="button" class="group relative rounded-xl border border-slate-100 p-3 text-left cursor-default focus:outline-none focus:ring-2 focus:ring-blue-200" aria-describedby="liq-bancos" data-tarjeta="bancos">
							<span class="block text-xs text-slate-500"><i class="fas fa-landmark mr-1 text-slate-400"></i>Saldo en bancos (soles)</span>
							<b class="block text-xl text-slate-800 tabular-nums">{soles(r.bancos)}</b>
							<span class="block text-[10px] text-slate-400">{datos.entrada.bancos.length} cuenta(s) activa(s)</span>
							{@render detalle('liq-bancos', 'Cuentas bancarias activas en soles', datos.entrada.bancos, r.bancos)}
						</button>
						<button type="button" class="group relative rounded-xl border border-slate-100 p-3 text-left cursor-default focus:outline-none focus:ring-2 focus:ring-blue-200" aria-describedby="liq-cobros" data-tarjeta="cobros">
							<span class="block text-xs text-slate-500"><i class="fas fa-hand-holding-dollar mr-1 text-slate-400"></i>Cobros esperados del mes</span>
							<b class="block text-xl text-slate-800 tabular-nums">{soles(r.cobros)}</b>
							<span class="block text-[10px] text-slate-400">{datos.entrada.cobros.length} Cuenta(s) por Cobrar que vencen en el mes</span>
							{@render detalle('liq-cobros', `Cuentas por Cobrar que vencen en ${nombreMes(mes)}`, datos.entrada.cobros, r.cobros)}
						</button>
						<div class="rounded-xl bg-slate-50 p-3" data-tarjeta="disponible">
							<span class="block text-xs text-slate-500">Disponible</span>
							<b class="block text-xl text-slate-800 tabular-nums">{soles(r.disponible)}</b>
							<span class="block text-[10px] text-slate-400">Bancos + cobros del mes</span>
						</div>
					</div>
					<div class="flex flex-col gap-1.5">
						<div class="flex items-center justify-between text-sm">
							<span class="text-slate-600">Cobertura (disponible ÷ requerido)</span>
							<b class="tabular-nums" data-tarjeta="cobertura">{r.cobertura === null ? '—' : porcentaje(r.cobertura)}</b>
						</div>
						<div class="h-3 rounded-full bg-slate-100 overflow-hidden"><div class={`h-full ${NIVEL[r.nivel].barra}`} style={`width:${Math.min(100, Math.round((r.cobertura ?? 0) * 100))}%`}></div></div>
					</div>
					{#if r.brecha > 0}
						<div class="rounded-xl bg-red-50 text-red-700 px-4 py-3 flex items-center gap-3" data-tarjeta="brecha">
							<i class="fas fa-triangle-exclamation text-lg"></i>
							<span class="flex-1 text-sm">Faltan <b class="tabular-nums">{soles(r.brecha)}</b> para cubrir el requerimiento de {nombreMes(mes)}.</span>
						</div>
					{:else if r.total > 0}
						<div class="rounded-xl bg-green-50 text-green-700 px-4 py-3 flex items-center gap-3" data-tarjeta="excedente">
							<i class="fas fa-circle-check text-lg"></i>
							<span class="flex-1 text-sm">Cubierto, con <b class="tabular-nums">{soles(r.excedente)}</b> de margen.</span>
						</div>
					{/if}
					<ul class="text-[11px] text-slate-400 flex flex-col gap-0.5">
						{#if datos.bancosDolares.cuentas}<li>No incluye {datos.bancosDolares.cuentas} cuenta(s) en dólares ({dolares(datos.bancosDolares.saldo)}).</li>{/if}
						{#if datos.cobrosVencidos.cuentas}<li>No incluye {datos.cobrosVencidos.cuentas} Cuenta(s) por Cobrar vencidas antes del mes ({soles(datos.cobrosVencidos.saldo)}).</li>{/if}
						<li>El personal se cuenta una sola vez: con los sueldos de Personal (no con las planillas estimadas).</li>
					</ul>
				</div>

				<!-- Accesos -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-5 flex flex-col gap-3">
					<h2 class="font-bold text-slate-800"><i class="fas fa-compass-drafting text-orange-500 mr-2"></i>Planificación</h2>
					{#each [
						{ href: '/finanzas/planificacion/deudas', icono: 'fa-building-columns', titulo: 'Deudas', texto: `Cuotas del mes ${soles(r.deudas)}` },
						{ href: '/finanzas/planificacion/gastos', icono: 'fa-wallet', titulo: 'Gastos', texto: `Fijos ${soles(r.fijos)} · Variables ${soles(r.variables)}` },
						{ href: '/finanzas/planificacion/inversiones', icono: 'fa-seedling', titulo: 'Inversiones', texto: `Pagos del mes ${soles(r.inversiones)}` },
						{ href: '/finanzas/planificacion/metas', icono: 'fa-bullseye', titulo: 'Metas de ingresos', texto: 'Meta vs real de Obras y Consultoría' },
						{ href: '/finanzas/planificacion/proyecciones', icono: 'fa-chart-area', titulo: 'Proyecciones e inversiones', texto: 'Plan del año, escenarios y financiamiento' }
					] as a (a.href)}
						<a href={a.href} class="flex items-center gap-3 rounded-xl border border-slate-100 px-3 py-2.5 hover:bg-slate-50">
							<span class="w-9 h-9 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center"><i class={`fas ${a.icono}`}></i></span>
							<span class="flex-1 min-w-0"><b class="block text-sm text-slate-800">{a.titulo}</b><span class="block text-xs text-slate-500 truncate">{a.texto}</span></span>
							<i class="fas fa-chevron-right text-xs text-slate-400"></i>
						</a>
					{/each}
				</div>
			</div>
		{/if}
	</div>
{/if}

<style>
	.corte {
		clip-path: polygon(0 0, 100% 0, calc(100% - 18px) 100%, 0 100%);
	}
	.corte-int {
		clip-path: polygon(0 0, calc(100% - 8px) 0, calc(100% - 26px) 100%, 0 100%);
	}
</style>
