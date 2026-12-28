<script lang="ts">
	/**
	 * Recursos Humanos → Dashboard General (diseño de la clienta, 17/12/2026). Todo con datos reales del ERP
	 * (ver dashboardRrhh.service.ts): Personal, sus contratos, la remuneración vigente, Evaluaciones y Anuncios.
	 * Las variaciones se comparan con el cierre del mes anterior.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { describeError } from '$lib/shared/describeError';
	import { EMPRESA_NOMBRE } from '$lib/shared/empresaConstantes';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import { getPersonal, hoyLima, nombreCompleto, etiquetaCategoria, vinculoDe, type Personal } from '$lib/modules/personal/services/personal.service';
	import { ESCALA, getEvaluaciones, nivelDe, nombreColaborador, nombrePeriodo, periodoDe, type EvaluacionLista } from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import { getAnuncios, type Anuncio } from '$lib/modules/anuncios/services/anuncios.service';
	import {
		activoEn,
		contratosPorVencer,
		contratosVigentesEn,
		diasEntre,
		distribucionPlanilla,
		finMesAnterior,
		getContratosPersonal,
		montoMensual,
		r2,
		subcontratistasEn,
		variacion,
		type ContratoPersonal
	} from '$lib/modules/rrhh/services/dashboardRrhh.service';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';
	import TarjetaKpi from '$lib/modules/evaluaciones/components/TarjetaKpi.svelte';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';

	const hoy = hoyLima();
	const cierreAnterior = finMesAnterior(hoy);
	const mesActual = periodoDe('mensual', hoy);
	const semActual = periodoDe('semestral', hoy);

	let cargando = $state(true);
	let personal = $state<Personal[]>([]);
	let contratos = $state<ContratoPersonal[]>([]);
	let evaluaciones = $state<EvaluacionLista[]>([]);
	let anuncios = $state<Anuncio[]>([]);

	onMount(async () => {
		// Cada fuente por separado: si una falla (p. ej. sin permiso), el resto del tablero se muestra igual.
		const [p, c, e, a] = await Promise.allSettled([
			getPersonal(supabase),
			getContratosPersonal(supabase),
			getEvaluaciones(supabase, { desdePeriodo: `${Number(hoy.slice(0, 4)) - 1}-01` }),
			getAnuncios(supabase, true)
		]);
		if (p.status === 'fulfilled') personal = p.value;
		if (c.status === 'fulfilled') contratos = c.value;
		if (e.status === 'fulfilled') evaluaciones = e.value;
		if (a.status === 'fulfilled') anuncios = a.value;
		const fallos = [p, c, e, a].filter((r): r is PromiseRejectedResult => r.status === 'rejected');
		if (fallos.length) toast.error(`Parte del tablero no se pudo cargar. ${describeError(fallos[0].reason)}`);
		cargando = false;
	});

	const fmtSoles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	const fmtFecha = (f: string) => f.split('-').reverse().join('/');
	const iniciales = (n: string) =>
		n
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((x) => x[0]!.toUpperCase())
			.join('') || '?';
	const porId = $derived(new Map(personal.map((p) => [p.id_personal, p])));

	// ── Tarjetas superiores (hoy vs. cierre del mes anterior) ──
	const kpis = $derived.by(() => {
		const activos = personal.filter((p) => activoEn(p, hoy));
		const activosAnt = personal.filter((p) => activoEn(p, cierreAnterior));
		const subs = subcontratistasEn(personal, hoy).size;
		const subsAnt = subcontratistasEn(personal, cierreAnterior).size;
		const vig = contratosVigentesEn(contratos, personal, hoy).length;
		const vigAnt = contratosVigentesEn(contratos, personal, cierreAnterior).length;
		const venc = contratosPorVencer(contratos, personal, hoy).length;
		const vencAnt = contratosPorVencer(contratos, personal, cierreAnterior).length;
		// Planilla: solo el personal propio (al subcontratista le paga su empresa).
		const planilla = r2(activos.filter((p) => vinculoDe(p) !== 'subcontratista').reduce((t, p) => t + montoMensual(p), 0));
		const planillaAnt = r2(activosAnt.filter((p) => vinculoDe(p) !== 'subcontratista').reduce((t, p) => t + montoMensual(p), 0));
		return {
			activos: activos.length,
			activosVar: variacion(activos.length, activosAnt.length),
			subs,
			subsVar: variacion(subs, subsAnt),
			vig,
			vigVar: variacion(vig, vigAnt),
			venc,
			vencVar: variacion(venc, vencAnt),
			planilla,
			planillaVar: variacion(planilla, planillaAnt)
		};
	});

	// ── Contratos por vencer (30 días) ──
	const porVencer = $derived(
		contratosPorVencer(contratos, personal, hoy).map((c) => {
			const p = porId.get(c.id_personal);
			return { c, p, dias: diasEntre(hoy, c.fecha_fin!), sub: p ? vinculoDe(p) === 'subcontratista' : false };
		})
	);
	const claseDias = (d: number) => (d <= 7 ? 'bg-rose-50 text-rose-700 border-rose-200' : d <= 15 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200');

	// ── Evaluaciones de desempeño (mes actual) ──
	const realizada = (e: EvaluacionLista) => e.estado === 'en_revision' || e.estado === 'aprobada';
	const resumenEval = $derived.by(() => {
		const activos = personal.filter((p) => activoEn(p, hoy));
		const mes = evaluaciones.filter((e) => e.tipo === 'mensual' && e.periodo === mesActual && realizada(e));
		const sem = evaluaciones.filter((e) => e.tipo === 'semestral' && e.periodo === semActual && realizada(e));
		const evaluadosMes = new Set(mes.map((e) => e.id_personal));
		const subsActivos = activos.filter((p) => vinculoDe(p) === 'subcontratista');
		return {
			total: mes.length,
			niveles: ESCALA.map((n) => ({ ...n, cantidad: mes.filter((e) => nivelDe(e.puntaje_final)?.nivel === n.nivel).length })),
			pendMes: Math.max(0, activos.length - evaluadosMes.size),
			pendSem: Math.max(0, activos.length - new Set(sem.map((e) => e.id_personal)).size),
			pendSubs: subsActivos.filter((p) => !evaluadosMes.has(p.id_personal)).length
		};
	});

	// ── Desempeño en obra: subcontratistas con mejor promedio (últimos 12 meses), por especialidad ──
	const rankingSubs = $derived.by(() => {
		const empresas = subcontratistasEn(personal, hoy);
		const notas = new Map<number, number[]>();
		for (const e of evaluaciones) {
			const idp = e.id_personal;
			if (realizada(e) && e.puntaje_final != null && idp != null) notas.set(idp, [...(notas.get(idp) ?? []), e.puntaje_final]);
		}
		return [...empresas.values()]
			.map((emp) => {
				const todas = emp.trabajadores.flatMap((t) => notas.get(t.id_personal) ?? []);
				const cats = new Map<string, number>();
				for (const t of emp.trabajadores) {
					const c = etiquetaCategoria(t.categoria) || t.cargo || '';
					if (c) cats.set(c, (cats.get(c) ?? 0) + 1);
				}
				const especialidad = [...cats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Sin especialidad';
				return { nombre: emp.nombre, especialidad, trabajadores: emp.trabajadores.length, promedio: todas.length ? Math.round(todas.reduce((t, n) => t + n, 0) / todas.length) : null };
			})
			.filter((x) => x.promedio != null)
			.sort((a, b) => b.promedio! - a.promedio!)
			.slice(0, 3);
	});

	// ── Bonos e incentivos (último mes con evaluaciones realizadas) ──
	const reconocimientos = $derived.by(() => {
		const mensuales = evaluaciones.filter((e) => e.tipo === 'mensual' && realizada(e) && e.puntaje_final != null);
		const periodo = mensuales.some((e) => e.periodo === mesActual) ? mesActual : [...new Set(mensuales.map((e) => e.periodo))].sort().at(-1);
		const delMes = mensuales.filter((e) => e.periodo === periodo);
		const mejor = [...delMes].sort((a, b) => b.puntaje_final! - a.puntaje_final!)[0] ?? null;
		const meta = [...delMes].filter((e) => e.puntaje_kpis != null).sort((a, b) => b.puntaje_kpis! - a.puntaje_kpis!)[0] ?? null;
		return { periodo: periodo ? nombrePeriodo('mensual', periodo) : '', mejor, meta };
	});

	// ── Distribución de planilla (personal propio activo) ──
	const planillaGrupos = $derived(distribucionPlanilla(personal.filter((p) => activoEn(p, hoy) && vinculoDe(p) !== 'subcontratista')));

	// ── Buscador de colaboradores ──
	let busqueda = $state('');
	const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
	const resultados = $derived.by(() => {
		const q = sinTildes(busqueda.trim());
		if (q.length < 2) return [];
		return personal.filter((p) => sinTildes(`${nombreCompleto(p)} ${p.cargo ?? ''} ${p.numero_documento ?? ''}`).includes(q)).slice(0, 8);
	});

	let menuNuevo = $state(false);

	const ACCESOS = [
		{ href: '/rrhh/personal', icono: 'fa-user-plus', texto: 'Nuevo Colaborador' },
		{ href: '/rrhh/evaluaciones?nueva=1', icono: 'fa-clipboard-check', texto: 'Nueva Evaluación' },
		{ href: '/rrhh/asistencia', icono: 'fa-calendar-check', texto: 'Asistencia' },
		{ href: '/rrhh/horarios', icono: 'fa-clock', texto: 'Horarios' },
		{ href: '/rrhh/evaluaciones/pendientes', icono: 'fa-hourglass-half', texto: 'Evaluaciones Pendientes' },
		{ href: '/rrhh/evaluaciones#ranking', icono: 'fa-ranking-star', texto: 'Ranking' },
		{ href: '/rrhh/evaluaciones/reportes', icono: 'fa-file-export', texto: 'Reportes' },
		{ href: '/dashboard', icono: 'fa-bullhorn', texto: 'Anuncios' }
	];
</script>

<svelte:head>
	<title>Dashboard | Recursos Humanos - Construni ERP</title>
</svelte:head>

{#snippet avatar(nombre: string, foto: string | null | undefined, tam = 'w-8 h-8')}
	<span class={`${tam} rounded-full bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center text-[10px] font-bold text-slate-500`}>
		{#if foto}<img src={toDriveThumbnailUrl(foto, 80)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}{iniciales(nombre)}{/if}
	</span>
{/snippet}

{#snippet titulo(texto: string, icono: string, href?: string)}
	<div class="flex items-center justify-between gap-2 mb-3">
		<h3 class="text-sm font-bold text-slate-800 flex items-center gap-2"><i class={`fas ${icono} text-blue-600`}></i>{texto}</h3>
		{#if href}<a {href} class="text-xs font-semibold text-blue-600 hover:underline shrink-0">Ver todo</a>{/if}
	</div>
{/snippet}

{#snippet vacio(texto: string)}
	<div class="py-8 text-center text-xs text-slate-400">{texto}</div>
{/snippet}

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Recursos Humanos" subtitulo="Dashboard General">
		{#snippet acciones()}
			<span class="hidden lg:flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600"><span class="text-slate-400">Empresa:</span> {EMPRESA_NOMBRE}</span>
			<div class="relative">
				<i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400"></i>
				<input bind:value={busqueda} placeholder="Buscar colaborador…" class="h-10 w-56 sm:w-64 rounded-xl border border-slate-200 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
				{#if resultados.length}
					<div class="absolute right-0 top-11 z-30 w-72 bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-80 overflow-y-auto">
						{#each resultados as p}
							<a href="/rrhh/personal" class="flex items-center gap-2 px-3 py-2 hover:bg-blue-50">
								{@render avatar(nombreCompleto(p), p.foto_url)}
								<span class="min-w-0"><span class="block text-sm text-slate-700 truncate">{nombreCompleto(p)}</span><span class="block text-[11px] text-slate-400 truncate">{p.cargo || 'Sin cargo'}</span></span>
							</a>
						{/each}
					</div>
				{/if}
			</div>
			<div class="relative">
				<button type="button" onclick={() => (menuNuevo = !menuNuevo)} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm">
					<i class="fas fa-plus"></i> Nuevo <i class="fas fa-chevron-down text-[10px]"></i>
				</button>
				{#if menuNuevo}
					<button type="button" class="fixed inset-0 z-20 cursor-default" aria-label="Cerrar menú" onclick={() => (menuNuevo = false)}></button>
					<div class="absolute right-0 top-11 z-30 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
						<a href="/rrhh/personal" class="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-blue-50"><i class="fas fa-user-plus w-4 text-blue-600"></i>Nuevo colaborador</a>
						<a href="/rrhh/evaluaciones?nueva=1" class="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-blue-50"><i class="fas fa-clipboard-check w-4 text-blue-600"></i>Nueva evaluación</a>
						<a href="/dashboard" class="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-blue-50"><i class="fas fa-bullhorn w-4 text-blue-600"></i>Nuevo anuncio</a>
					</div>
				{/if}
			</div>
		{/snippet}
	</Encabezado>

	{#if cargando}
		<div class="flex-1 flex items-center justify-center py-24 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando el tablero…</span></div>
	{:else}
		<div class="p-4 sm:p-6 flex flex-col gap-4">
			<!-- Tarjetas -->
			<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3">
				<TarjetaKpi icono="fas fa-users" color="bg-blue-50 text-blue-600" titulo="Colaboradores Activos" valor={String(kpis.activos)} detalle="Personal propio y de subcontratistas" variacion={kpis.activosVar} />
				<TarjetaKpi icono="fas fa-people-carry-box" color="bg-emerald-50 text-emerald-600" titulo="Subcontratistas" valor={String(kpis.subs)} detalle="Empresas con personal activo" variacion={kpis.subsVar} />
				<TarjetaKpi icono="fas fa-file-signature" color="bg-violet-50 text-violet-600" titulo="Contratos Vigentes" valor={String(kpis.vig)} detalle="Del personal activo" variacion={kpis.vigVar} />
				<TarjetaKpi icono="fas fa-calendar-xmark" color="bg-orange-50 text-orange-500" titulo="Contratos por Vencer" valor={String(kpis.venc)} detalle="En los próximos 30 días" variacion={kpis.vencVar} claseValor="text-orange-600" />
				<TarjetaKpi icono="fas fa-money-bill-wave" color="bg-indigo-50 text-indigo-600" titulo="Planilla Mensual" valor={fmtSoles(kpis.planilla)} detalle="Total a pagar (estimado)" variacion={kpis.planillaVar} />
			</div>

			<div class="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
				<!-- Contratos por vencer -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render titulo('Contratos por Vencer', 'fa-file-contract', hasPermiso('ver_rrhh_contratos') ? '/rrhh/contratos?estado=por_vencer' : '/rrhh/personal')}
					{#if porVencer.length}
						<div class="overflow-x-auto">
							<table class="w-full text-xs">
								<thead>
									<tr class="text-left text-slate-400 [&_th]:font-semibold [&_th]:pb-2 [&_th]:whitespace-nowrap">
										<th>Colaborador</th><th>Tipo</th><th>Vence el</th><th class="text-right">Días</th>
									</tr>
								</thead>
								<tbody>
									{#each porVencer.slice(0, 6) as v}
										<tr class="border-t border-slate-100">
											<td class="py-2 pr-2">
												<div class="flex items-center gap-2 min-w-0">
													{@render avatar(v.p ? nombreCompleto(v.p) : '?', v.p?.foto_url)}
													<div class="min-w-0"><div class="font-semibold text-slate-700 truncate max-w-[150px]">{v.p ? nombreCompleto(v.p) : 'Sin ficha'}</div><div class="text-[10px] text-slate-400 truncate max-w-[150px]">{v.p?.cargo || 'Sin cargo'}</div></div>
												</div>
											</td>
											<td class="py-2 pr-2 whitespace-nowrap"><span class={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${v.sub ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>{v.sub ? 'Subcontratista' : 'Personal'}</span></td>
											<td class="py-2 pr-2 whitespace-nowrap text-slate-600">{fmtFecha(v.c.fecha_fin!)}</td>
											<td class="py-2 text-right"><span class={`px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${claseDias(v.dias)}`}>{v.dias === 0 ? 'Hoy' : `${v.dias} días`}</span></td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{:else}
						{@render vacio('Ningún contrato vence en los próximos 30 días.')}
					{/if}
				</div>

				<!-- Evaluaciones de desempeño -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 flex flex-col">
					{@render titulo(`Evaluaciones de Desempeño - ${nombrePeriodo('mensual', mesActual)}`, 'fa-chart-pie', '/rrhh/evaluaciones')}
					<div class="flex flex-col sm:flex-row items-center gap-4">
						<Dona segmentos={resumenEval.niveles.map((n) => ({ valor: n.cantidad, color: n.color }))} centro={String(resumenEval.total)} subtitulo="Evaluaciones realizadas" size={140} />
						<div class="flex-1 w-full flex flex-col gap-2 text-sm">
							{#each resumenEval.niveles as n}
								<div class="flex items-center gap-2">
									<span class="w-2.5 h-2.5 rounded-full shrink-0" style:background-color={n.color}></span>
									<span class="flex-1 text-slate-600">{n.texto} <span class="text-slate-400 text-xs">({n.rango})</span></span>
									<b class="text-slate-800">{n.cantidad}</b>
									<span class="text-xs text-slate-400 w-10 text-right">({resumenEval.total ? Math.round((n.cantidad / resumenEval.total) * 100) : 0}%)</span>
								</div>
							{/each}
						</div>
					</div>
					<div class="grid grid-cols-3 gap-2 mt-auto pt-4">
						{#each [
							{ v: resumenEval.pendMes, t: 'Mensuales pendientes', c: 'text-amber-600', href: '/rrhh/evaluaciones/pendientes' },
							{ v: resumenEval.pendSem, t: 'Semestrales pendientes', c: 'text-violet-600', href: '/rrhh/evaluaciones/pendientes' },
							{ v: resumenEval.pendSubs, t: 'Subcontratistas pendientes', c: 'text-emerald-600', href: '/rrhh/evaluaciones/pendientes' }
						] as m}
							<a href={m.href} class="rounded-xl border border-slate-100 px-2 py-2 text-center hover:bg-slate-50">
								<div class={`text-lg font-extrabold leading-none ${m.c}`}>{m.v}</div>
								<div class="text-[10px] text-slate-500 leading-tight mt-1">{m.t}</div>
							</a>
						{/each}
					</div>
				</div>

				<!-- Desempeño en obra - subcontratistas -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render titulo('Desempeño en Obra - Subcontratistas', 'fa-helmet-safety', '/rrhh/evaluaciones#ranking')}
					{#if rankingSubs.length}
						<div class="flex flex-col gap-3">
							{#each rankingSubs as s, i}
								{@const nivel = nivelDe(s.promedio)}
								<div class="flex items-center gap-3 rounded-xl border border-slate-100 px-3 py-2">
									<span class={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${i === 0 ? 'bg-amber-100 text-amber-700' : i === 1 ? 'bg-slate-200 text-slate-700' : 'bg-orange-100 text-orange-700'}`}>{i + 1}</span>
									<div class="min-w-0 flex-1">
										<div class="text-sm font-semibold text-slate-700 truncate">{s.nombre}</div>
										<div class="text-[11px] text-slate-400 truncate">{s.especialidad} · {s.trabajadores} trabajador{s.trabajadores === 1 ? '' : 'es'}</div>
										<div class="h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden"><div class="h-full rounded-full" style:width={`${s.promedio}%`} style:background-color={nivel?.color ?? '#94a3b8'}></div></div>
									</div>
									<div class="text-right shrink-0"><div class="text-base font-extrabold text-slate-800">{s.promedio}%</div><div class="text-[10px] text-slate-400">{nivel?.texto ?? ''}</div></div>
								</div>
							{/each}
						</div>
					{:else}
						{@render vacio('Aún no hay evaluaciones del personal de subcontratistas.')}
					{/if}
				</div>
			</div>

			<div class="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
				<!-- Bonos e incentivos -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render titulo(`Bonos e Incentivos${reconocimientos.periodo ? ` - ${reconocimientos.periodo}` : ''}`, 'fa-gift', '/rrhh/bonos')}
					<div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2 gap-3">
						{#each [
							{ e: reconocimientos.mejor, t: 'Profesional del Mes', i: 'fa-trophy', c: 'from-amber-50 to-white border-amber-100 text-amber-600', v: reconocimientos.mejor?.puntaje_final },
							{ e: reconocimientos.meta, t: 'Cumplimiento de Meta', i: 'fa-bullseye', c: 'from-emerald-50 to-white border-emerald-100 text-emerald-600', v: reconocimientos.meta?.puntaje_kpis }
						] as r}
							<div class={`rounded-xl border bg-gradient-to-br p-3 flex flex-col items-center text-center gap-1 ${r.c}`}>
								<div class="text-xs font-bold flex items-center gap-1.5"><i class={`fas ${r.i}`}></i>{r.t}</div>
								{#if r.e}
									{@render avatar(nombreColaborador(r.e.personal), r.e.personal?.foto_url, 'w-12 h-12')}
									<div class="text-sm font-semibold text-slate-700 leading-tight">{nombreColaborador(r.e.personal)}</div>
									<div class="text-[11px] text-slate-400">{r.e.personal?.cargo || 'Sin cargo'}</div>
									<div class="text-lg font-extrabold">{Math.round(r.v ?? 0)}%</div>
								{:else}
									<div class="text-xs text-slate-400 py-4">Sin evaluaciones realizadas</div>
								{/if}
							</div>
						{/each}
					</div>
				</div>

				<!-- Distribución de planilla -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render titulo('Distribución de Planilla', 'fa-chart-pie')}
					<div class="flex flex-col sm:flex-row items-center gap-4">
						<Dona segmentos={planillaGrupos.map((g) => ({ valor: g.monto, color: g.color }))} centro={fmtSoles(kpis.planilla).replace('S/ ', '')} subtitulo="S/ al mes" size={150} claseCentro="text-slate-800 !text-sm" />
						<div class="flex-1 w-full flex flex-col gap-2 text-sm">
							{#each planillaGrupos as g}
								<div class="flex items-center gap-2">
									<span class="w-2.5 h-2.5 rounded-full shrink-0" style:background-color={g.color}></span>
									<span class="flex-1 text-slate-600 truncate">{g.texto}</span>
									<b class="text-slate-800 whitespace-nowrap text-xs">{fmtSoles(g.monto)}</b>
									<span class="text-xs text-slate-400 w-10 text-right">{g.pct}%</span>
								</div>
							{/each}
						</div>
					</div>
					<p class="text-[10px] text-slate-400 mt-3">Estimado con la remuneración vigente del personal propio activo (sin subcontratistas).</p>
				</div>

				<!-- Anuncios -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render titulo('Anuncios y Comunicados', 'fa-bullhorn', '/dashboard')}
					{#if anuncios.length}
						{@const destacado = anuncios[0]}
						<div class="rounded-xl border border-slate-100 overflow-hidden mb-3">
							{#if destacado.imagen_url}
								<div class="h-28 bg-slate-100 flex items-center justify-center overflow-hidden"><img src={toDriveThumbnailUrl(destacado.imagen_url, 800)} alt={destacado.titulo} referrerpolicy="no-referrer" class="w-full h-full object-cover" /></div>
							{/if}
							<div class="p-3">
								<div class="text-sm font-semibold text-slate-700">{destacado.titulo}</div>
								{#if destacado.contenido}<p class="text-xs text-slate-500 line-clamp-2 mt-0.5">{destacado.contenido}</p>{/if}
								<div class="text-[10px] text-slate-400 mt-1">{fmtFecha(destacado.fecha_publicacion.slice(0, 10))}</div>
							</div>
						</div>
						<div class="flex flex-col divide-y divide-slate-100">
							{#each anuncios.slice(1, 4) as a}
								<div class="py-2 flex items-start gap-2">
									<i class="fas fa-circle text-[6px] text-blue-500 mt-1.5"></i>
									<div class="min-w-0 flex-1"><div class="text-xs font-semibold text-slate-700 truncate">{a.titulo}</div><div class="text-[10px] text-slate-400">{fmtFecha(a.fecha_publicacion.slice(0, 10))}</div></div>
								</div>
							{/each}
						</div>
					{:else}
						{@render vacio('No hay anuncios publicados.')}
					{/if}
				</div>
			</div>

			<!-- Accesos rápidos -->
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-4 py-3">
				<div class="text-sm font-bold text-slate-800 mb-2">Accesos Rápidos</div>
				<div class="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2">
					{#each ACCESOS as a}
						<a href={a.href} class="flex items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs text-slate-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-100 transition-colors">
							<i class={`fas ${a.icono} text-blue-600`}></i><span class="leading-tight">{a.texto}</span>
						</a>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</div>
