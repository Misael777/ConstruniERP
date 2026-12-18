<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e Incentivos → Dashboard (diseño de la clienta, 18/12/2026). Todo sale de rrhh_bono y
	 * rrhh_bono_programa (migración 20261218140000). "Otorgado" = aprobado o pagado; las tarjetas son del mes actual.
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';
	import TarjetaKpi from '$lib/modules/evaluaciones/components/TarjetaKpi.svelte';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import {
		ESTADOS_BONO,
		MESES_LARGOS,
		TIPO_CORTO,
		distribucionPorTipo,
		ejecucionPrograma,
		eventosCalendario,
		getBonos,
		getProgramas,
		kpisBonos,
		nombreCentro,
		nombrePeriodoMes,
		nombrePersona,
		otorgado,
		periodoPrograma,
		programaVigente,
		sumarMesesPeriodo,
		sumarPor,
		type Bono,
		type EventoCalendario,
		type PersonalBono,
		type ProgramaBono
	} from '$lib/modules/rrhh/services/bonos.service';

	const hoy = hoyLima();
	const mes = hoy.slice(0, 7);
	const puedeAprobar = hasPermiso('aprobar_bonos');
	let cargando = $state(true);
	let sinMigracion = $state(false);
	let bonos = $state<Bono[]>([]);
	let programas = $state<ProgramaBono[]>([]);

	onMount(async () => {
		try {
			[bonos, programas] = await Promise.all([getBonos(supabase), getProgramas(supabase)]);
		} catch (err) {
			if (/rrhh_bono/.test(describeError(err))) sinMigracion = true;
			else toast.error(`No se pudieron cargar los bonos. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	});

	const vivos = $derived(bonos.filter((b) => b.estado !== 'baja'));
	const k = $derived(kpisBonos(vivos, programas, mes, hoy));
	const delMes = $derived(vivos.filter((b) => b.periodo === mes && otorgado(b)));
	const distribucion = $derived(distribucionPorTipo(delMes));
	const totalMes = $derived(delMes.reduce((t, b) => t + b.monto, 0));
	const porProyecto = $derived(sumarPor(delMes, (b) => b.id_centro_costo, 5));
	const maxProyecto = $derived(Math.max(1, ...porProyecto.map((p) => p.monto)));
	const programasActivos = $derived(programas.filter((p) => programaVigente(p, hoy)).slice(0, 6));
	const pendientes = $derived(vivos.filter((b) => b.estado === 'pendiente').sort((a, b) => a.fecha_solicitud.localeCompare(b.fecha_solicitud)).slice(0, 5));
	const pagosRecientes = $derived(vivos.filter((b) => b.estado === 'pagado').sort((a, b) => (b.fecha_pago ?? '').localeCompare(a.fecha_pago ?? '')).slice(0, 5));
	const top = $derived(sumarPor(delMes, (b) => b.id_personal, 5));

	// Calendario
	let mesCal = $state(mes);
	const marcas = $derived(eventosCalendario(vivos, mesCal));
	const COLOR_CAL: Record<EventoCalendario, { texto: string; celda: string; punto: string }> = {
		programado: { texto: 'Pago Programado', celda: 'bg-emerald-100 text-emerald-800', punto: 'bg-emerald-500' },
		pendiente: { texto: 'Aprobación Pendiente', celda: 'bg-blue-100 text-blue-800', punto: 'bg-blue-500' },
		pagado: { texto: 'Pagado', celda: 'bg-amber-100 text-amber-800', punto: 'bg-amber-500' }
	};
	const semanasCal = $derived.by(() => {
		const [a, m] = mesCal.split('-').map(Number);
		const dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
		const offset = (new Date(Date.UTC(a, m - 1, 1)).getUTCDay() + 6) % 7;
		const celdas: (string | null)[] = [...Array(offset).fill(null), ...Array.from({ length: dias }, (_, i) => `${mesCal}-${String(i + 1).padStart(2, '0')}`)];
		while (celdas.length % 7) celdas.push(null);
		return Array.from({ length: celdas.length / 7 }, (_, i) => celdas.slice(i * 7, i * 7 + 7));
	});

	const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
	const fecha = (f: string | null) => (f ? f.split('-').reverse().join('/') : '—');

	let busqueda = $state('');
	function buscar(e: SubmitEvent) {
		e.preventDefault();
		goto(`/rrhh/bonos/solicitudes${busqueda.trim() ? `?q=${encodeURIComponent(busqueda.trim())}` : ''}`);
	}

	const ACCIONES = [
		{ href: '/rrhh/bonos/nuevo', icono: 'fa-file-circle-plus', titulo: 'Crear Nuevo Bono / Incentivo', texto: 'Registra un bono o incentivo para un colaborador.' },
		{ href: '/rrhh/bonos/programas', icono: 'fa-layer-group', titulo: 'Programas de Bonos', texto: 'Crea y administra los programas con su presupuesto.' },
		{ href: '/rrhh/bonos/aprobaciones', icono: 'fa-clipboard-check', titulo: 'Aprobar Solicitudes', texto: 'Revisa y aprueba las solicitudes pendientes.' },
		{ href: '/rrhh/bonos/reportes', icono: 'fa-file-excel', titulo: 'Generar Reporte de Bonos', texto: 'Exporta el resumen de bonos e incentivos.' }
	];
</script>

<svelte:head>
	<title>Bonos e Incentivos | Recursos Humanos - Construni ERP</title>
</svelte:head>

{#snippet avatar(p: PersonalBono | null, clase = 'w-7 h-7')}
	<span class={`${clase} rounded-full bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center`}>
		{#if p?.foto_url}<img src={toDriveThumbnailUrl(p.foto_url, 64)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}<i class="fas fa-user text-[10px] text-slate-300"></i>{/if}
	</span>
{/snippet}
{#snippet persona(p: PersonalBono | null)}
	<span class="flex items-center gap-2 min-w-0">{@render avatar(p)}<span class="min-w-0"><span class="block font-semibold text-slate-800 truncate">{nombrePersona(p)}</span><span class="block text-[10px] text-slate-400 truncate">{p?.cargo ?? ''}</span></span></span>
{/snippet}
{#snippet cabecera(titulo: string, href = '', texto = 'Ver todos')}
	<div class="flex items-center justify-between gap-2 mb-3"><h3 class="text-sm font-bold text-slate-800">{titulo}</h3>{#if href}<a {href} class="text-xs text-blue-600 hover:underline whitespace-nowrap">{texto}</a>{/if}</div>
{/snippet}

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Bonos e Incentivos" subtitulo="Dashboard General">
		{#snippet acciones()}
			<form onsubmit={buscar} class="relative">
				<i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400"></i>
				<input bind:value={busqueda} placeholder="Buscar colaborador, programa, proyecto…" class="h-10 w-56 sm:w-64 rounded-xl border border-slate-200 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
			</form>
			<a href="/rrhh/bonos/nuevo" class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm"><i class="fas fa-plus"></i> Nuevo Bono / Incentivo</a>
		{/snippet}
	</Encabezado>

	{#if cargando}
		<div class="flex-1 flex items-center justify-center py-24 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando bonos…</span></div>
	{:else if sinMigracion}
		<div class="m-6 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">Falta aplicar la migración <b>20261218140000_rrhh_bonos.sql</b> en esta base de datos.</div>
	{:else}
		<div class="p-4 sm:p-6 flex flex-col gap-4">
			<!-- Tarjetas -->
			<div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
				<TarjetaKpi icono="fas fa-money-bill-wave" color="bg-emerald-50 text-emerald-600" titulo="Total a Pagar (Este mes)" valor={soles(k.total)} variacion={k.totalVar} />
				<TarjetaKpi icono="fas fa-users" color="bg-violet-50 text-violet-600" titulo="Colaboradores Beneficiados" valor={String(k.beneficiados)} variacion={k.beneficiadosVar} />
				<TarjetaKpi icono="fas fa-gift" color="bg-orange-50 text-orange-500" titulo="Bonos Aprobados" valor={String(k.aprobados)} variacion={k.aprobadosVar} />
				<TarjetaKpi icono="fas fa-clock" color="bg-blue-50 text-blue-600" titulo="Pendientes de Aprobación" valor={String(k.pendientes)} variacion={k.pendientesVar} textoVariacion="solicitudes vs. mes anterior" />
				<TarjetaKpi icono="fas fa-chart-column" color="bg-rose-50 text-rose-600" titulo="Programas Activos" valor={String(k.programas)} variacion={k.programasVar} unidadVariacion="" />
			</div>

			<!-- Distribución | Proyectos | Programas -->
			<div class="bd-fila1">
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera(`Distribución por Tipo de Bono · ${nombrePeriodoMes(mes)}`)}
					{#if distribucion.length}
						<div class="flex flex-wrap items-center gap-4">
							<Dona segmentos={distribucion.map((d) => ({ valor: d.monto, color: d.color }))} centro={soles(totalMes)} subtitulo="Total" size={150} />
							<ul class="flex-1 min-w-[12rem] flex flex-col gap-2 text-xs">
								{#each distribucion as d}
									<li class="grid grid-cols-[auto_minmax(0,1fr)_2.5rem_auto] items-center gap-2"><span class="w-2.5 h-2.5 rounded-full" style:background-color={d.color}></span><span class="text-slate-700 truncate">{d.label}</span><span class="text-slate-500 text-right">{d.pct}%</span><span class="font-semibold text-slate-800 text-right tabular-nums">{soles(d.monto)}</span></li>
								{/each}
							</ul>
						</div>
					{:else}<p class="py-10 text-center text-xs text-slate-400">Sin bonos otorgados este mes.</p>{/if}
				</section>

				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Bonos por Proyecto / Obra', '/rrhh/bonos/reportes', 'Ver todos')}
					{#if porProyecto.length}
						<ul class="flex flex-col gap-3 text-xs">
							{#each porProyecto as p}
								<li class="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] items-center gap-2">
									<span class="font-semibold text-slate-700 truncate" title={nombreCentro(p.muestra.centro)}>{nombreCentro(p.muestra.centro)}</span>
									<span class="h-2 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full rounded-full bg-blue-600" style:width={`${(p.monto / maxProyecto) * 100}%`}></span></span>
									<span class="font-semibold text-slate-800 tabular-nums">{soles(p.monto)}</span>
								</li>
							{/each}
						</ul>
					{:else}<p class="py-10 text-center text-xs text-slate-400">Sin bonos por proyecto este mes.</p>{/if}
				</section>

				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Programas de Bonos Activos', '/rrhh/bonos/programas')}
					<div class="overflow-x-auto">
						<table class="w-full text-xs">
							<thead><tr class="text-left text-[10px] uppercase text-slate-400 [&_th]:font-semibold [&_th]:pb-2 [&_th]:pr-2"><th>Programa</th><th>Tipo</th><th>Periodo</th><th class="text-right">Presupuesto</th><th>Avance</th></tr></thead>
							<tbody>
								{#each programasActivos as p}
									{@const e = ejecucionPrograma(p, vivos)}
									<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:pr-2">
										<td class="font-semibold text-slate-700">{p.nombre}</td>
										<td class="text-slate-500 whitespace-nowrap">{TIPO_CORTO[p.tipo]}</td>
										<td class="text-slate-500 whitespace-nowrap">{periodoPrograma(p)}</td>
										<td class="text-right tabular-nums whitespace-nowrap">{soles(p.presupuesto)}</td>
										<td class="whitespace-nowrap">{#if e.avance != null}<span class="flex items-center gap-1.5"><span class="w-12 h-1.5 rounded-full bg-slate-100 overflow-hidden"><span class={`block h-full ${e.avance > 100 ? 'bg-rose-500' : e.avance >= 75 ? 'bg-emerald-500' : 'bg-amber-400'}`} style:width={`${Math.min(100, e.avance)}%`}></span></span><span class="text-slate-600">{e.avance}%</span></span>{:else}—{/if}</td>
									</tr>
								{:else}
									<tr><td colspan="5" class="py-8 text-center text-slate-400">Sin programas activos. <a href="/rrhh/bonos/programas" class="text-blue-600 hover:underline">Crea uno</a>.</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
				</section>
			</div>

			<!-- Pendientes | Calendario -->
			<div class="bd-fila2">
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Bonos Pendientes de Aprobación', '/rrhh/bonos/solicitudes?estado=pendiente')}
					<div class="overflow-x-auto">
						<table class="w-full text-xs min-w-[44rem]">
							<thead><tr class="text-left text-[10px] uppercase text-slate-400 [&_th]:font-semibold [&_th]:pb-2 [&_th]:pr-2"><th>Colaborador</th><th>Proyecto / Área</th><th>Programa</th><th class="text-right">Monto</th><th>Fecha Solicitud</th><th>Solicitado por</th><th class="text-center">Acción</th></tr></thead>
							<tbody>
								{#each pendientes as b}
									<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:pr-2">
										<td>{@render persona(b.personal)}</td>
										<td class="text-slate-600">{nombreCentro(b.centro)}</td>
										<td class="text-slate-600">{b.programa?.nombre ?? TIPO_CORTO[b.tipo]}</td>
										<td class="text-right font-semibold tabular-nums whitespace-nowrap">{soles(b.monto)}</td>
										<td class="text-slate-500 whitespace-nowrap">{fecha(b.fecha_solicitud)}</td>
										<td class="text-slate-500">{b.solicitado_por ?? '—'}</td>
										<td class="text-center">
											{#if puedeAprobar}<a href={`/rrhh/bonos/aprobaciones?id=${b.id_bono}`} class="inline-flex px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100">Revisar</a>
											{:else}<span class={`inline-flex text-[10px] font-semibold px-2 py-0.5 rounded-full border ${ESTADOS_BONO.pendiente.clase}`}>Pendiente</span>{/if}
										</td>
									</tr>
								{:else}
									<tr><td colspan="7" class="py-8 text-center text-slate-400">No hay bonos pendientes de aprobación.</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
				</section>

				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 flex flex-col gap-2">
					<h3 class="text-sm font-bold text-slate-800">Calendario de Pagos Programados</h3>
					<div class="flex items-center justify-between">
						<button type="button" onclick={() => (mesCal = sumarMesesPeriodo(mesCal, -1))} class="w-7 h-7 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Mes anterior"><i class="fas fa-chevron-left text-xs"></i></button>
						<span class="text-sm font-semibold text-slate-700">{MESES_LARGOS[Number(mesCal.slice(5, 7)) - 1]} {mesCal.slice(0, 4)}</span>
						<button type="button" onclick={() => (mesCal = sumarMesesPeriodo(mesCal, 1))} class="w-7 h-7 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Mes siguiente"><i class="fas fa-chevron-right text-xs"></i></button>
					</div>
					<div class="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-400">{#each ['LU', 'MA', 'MI', 'JU', 'VI', 'SÁ', 'DO'] as d}<span>{d}</span>{/each}</div>
					{#each semanasCal as semana}
						<div class="grid grid-cols-7 gap-1 text-center">
							{#each semana as f}
								{#if !f}<span></span>
								{:else}
									{@const tipos = [...(marcas.get(f) ?? [])]}
									{@const principal = tipos[0] ? COLOR_CAL[tipos[0]] : null}
									<span title={tipos.map((t) => COLOR_CAL[t].texto).join(', ')} class={`h-7 rounded-full flex items-center justify-center text-[11px] ${principal ? `${principal.celda} font-bold` : 'text-slate-600'} ${f === hoy ? 'ring-2 ring-blue-400' : ''}`}>{Number(f.slice(8))}</span>
								{/if}
							{/each}
						</div>
					{/each}
					<div class="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-500 pt-1">
						{#each Object.values(COLOR_CAL) as c}<span class="flex items-center gap-1"><span class={`w-2 h-2 rounded-full ${c.punto}`}></span>{c.texto}</span>{/each}
					</div>
				</section>
			</div>

			<!-- Pagos | Top | Acciones -->
			<div class="bd-fila3">
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Historial de Pagos Recientes', '/rrhh/bonos/pagos')}
					<div class="overflow-x-auto">
						<table class="w-full text-xs min-w-[34rem]">
							<thead><tr class="text-left text-[10px] uppercase text-slate-400 [&_th]:font-semibold [&_th]:pb-2 [&_th]:pr-2"><th>Colaborador</th><th>Programa</th><th>Proyecto</th><th class="text-right">Monto</th><th>Fecha Pago</th><th>Estado</th></tr></thead>
							<tbody>
								{#each pagosRecientes as b}
									<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:pr-2">
										<td><span class="flex items-center gap-2">{@render avatar(b.personal, 'w-6 h-6')}<span class="font-semibold text-slate-700 truncate">{nombrePersona(b.personal)}</span></span></td>
										<td class="text-slate-600">{b.programa?.nombre ?? TIPO_CORTO[b.tipo]}</td>
										<td class="text-slate-600">{nombreCentro(b.centro)}</td>
										<td class="text-right font-semibold tabular-nums whitespace-nowrap">{soles(b.monto)}</td>
										<td class="text-slate-500 whitespace-nowrap">{fecha(b.fecha_pago)}</td>
										<td><span class={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${ESTADOS_BONO.pagado.clase}`}>Pagado</span></td>
									</tr>
								{:else}
									<tr><td colspan="6" class="py-8 text-center text-slate-400">Aún no hay pagos registrados.</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
				</section>

				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera(`Top Colaboradores por Bonos (Este mes)`, '/rrhh/bonos/reportes', 'Ver ranking')}
					<ol class="flex flex-col gap-2.5 text-xs">
						{#each top as t, i}
							<li class="flex items-center gap-2.5">
								<span class={`w-5 text-center font-bold ${i === 0 ? 'text-amber-500' : 'text-slate-400'}`}>{i + 1}</span>
								<span class="flex-1 min-w-0">{@render persona(t.muestra.personal)}</span>
								<span class="font-semibold text-slate-800 tabular-nums whitespace-nowrap">{soles(t.monto)}</span>
							</li>
						{:else}
							<li class="py-8 text-center text-slate-400">Sin bonos otorgados este mes.</li>
						{/each}
					</ol>
				</section>

				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Acciones Rápidas')}
					<ul class="flex flex-col gap-2">
						{#each ACCIONES as a}
							<li>
								<a href={a.href} class="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-slate-50">
									<span class="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><i class={`fas ${a.icono} text-sm`}></i></span>
									<span class="min-w-0"><span class="block text-xs font-bold text-slate-800">{a.titulo}</span><span class="block text-[10px] text-slate-500">{a.texto}</span></span>
								</a>
							</li>
						{/each}
					</ul>
				</section>
			</div>

			<p class="rounded-xl bg-blue-50/70 border border-blue-100 px-4 py-2 text-xs text-blue-800"><i class="fas fa-circle-info mr-1"></i>Los montos mostrados incluyen impuestos de ley y están expresados en Soles (S/).</p>
		</div>
	{/if}
</div>

<style>
	/* Filas del diseño con CSS propio: una columna en celular; desde 1024 px como la imagen. */
	.bd-fila1,
	.bd-fila2,
	.bd-fila3 {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		align-items: stretch;
	}
	@media (min-width: 768px) {
		.bd-fila1,
		.bd-fila3 {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (min-width: 1024px) {
		.bd-fila2 {
			grid-template-columns: minmax(0, 2.2fr) minmax(16rem, 1fr);
		}
	}
	@media (min-width: 1280px) {
		.bd-fila1 {
			grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, 1.35fr);
		}
		.bd-fila3 {
			grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 1fr);
		}
	}
</style>
