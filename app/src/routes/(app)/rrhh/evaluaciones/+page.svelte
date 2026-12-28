<script lang="ts">
	/**
	 * Recursos Humanos → Evaluaciones → Dashboard (diseño de la clienta, 17/12/2026). Todo sale de rrhh_evaluacion y del
	 * personal activo: "programadas" = trabajadores activos (a cada uno le toca una evaluación por periodo); "realizadas" =
	 * enviadas a revisión o aprobadas (los borradores todavía no cuentan).
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { EMPRESA_NOMBRE } from '$lib/shared/empresaConstantes';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getPersonal, hoyLima, type Personal } from '$lib/modules/personal/services/personal.service';
	import {
		ESCALA,
		ESTADOS_MEJORA,
		MESES_CORTOS,
		TIPOS_EVALUACION,
		getEvaluaciones,
		nivelDe,
		nombreColaborador,
		nombrePeriodo,
		nombreProyecto,
		opcionesPeriodo,
		periodoAnterior,
		periodoDe,
		sumarMeses,
		type EvaluacionLista,
		type TipoEvaluacion
	} from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';
	import TarjetaKpi from '$lib/modules/evaluaciones/components/TarjetaKpi.svelte';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import NuevaEvaluacionModal from '$lib/modules/evaluaciones/components/NuevaEvaluacionModal.svelte';
	import { page as paginaActual } from '$app/state';
	// Ticket #203: «Nueva evaluación» solo aquí (acceso directo). ?nueva=1 la abre (enlaces del dashboard de RR. HH.).
	let nuevaAbierta = $state(paginaActual.url.searchParams.get('nueva') === '1');
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';
	import { ESTADOS_OBJETIVO, estadoObjetivo, getPlanesLista, iconoObjetivo, nombrePersona, type PlanLista } from '$lib/modules/rrhh/services/planMejora.service';

	const hoy = hoyLima();
	let cargando = $state(true);
	let personal = $state<Personal[]>([]);
	let evaluaciones = $state<EvaluacionLista[]>([]);
	let planes = $state<PlanLista[]>([]);

	onMount(async () => {
		try {
			const desde = `${Number(hoy.slice(0, 4)) - 1}-01`;
			[personal, evaluaciones] = await Promise.all([getPersonal(supabase), getEvaluaciones(supabase, { desdePeriodo: desde })]);
			// Planes de mejora (fichas de Personal): si no se pueden leer, el cuadro muestra las acciones de las evaluaciones.
			void getPlanesLista(supabase).then((p) => (planes = p)).catch(() => {});
		} catch (err) {
			toast.error(`No se pudieron cargar las evaluaciones. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	});

	// ── Filtros ──
	let tab = $state<TipoEvaluacion>('mensual');
	let periodoMensual = $state(periodoDe('mensual', hoy));
	let periodoSemestral = $state(periodoDe('semestral', hoy));
	let fProyecto = $state('');
	let fArea = $state('');
	let fEvaluador = $state('');
	// Se aplican con el botón "Aplicar" (como en el diseño).
	let aplicados = $state({ proyecto: '', area: '', evaluador: '' });
	function aplicar() {
		aplicados = { proyecto: fProyecto, area: fArea, evaluador: fEvaluador };
	}
	const opcionesPeriodoTab = $derived(opcionesPeriodo(tab, hoy));
	const opcionesProyecto = $derived([
		{ value: '', label: 'Todos' },
		...[...new Map(evaluaciones.filter((e) => e.id_centro_costo).map((e) => [String(e.id_centro_costo), nombreProyecto(e.centro_costo)])).entries()]
			.sort((a, b) => a[1].localeCompare(b[1], 'es'))
			.map(([value, label]) => ({ value, label }))
	]);
	const opcionesArea = $derived([{ value: '', label: 'Todas' }, ...[...new Set(evaluaciones.map((e) => e.area).filter((a): a is string => !!a))].sort().map((a) => ({ value: a, label: a }))]);
	const opcionesEvaluador = $derived([
		{ value: '', label: 'Todos' },
		...[...new Map(evaluaciones.filter((e) => e.id_evaluador).map((e) => [String(e.id_evaluador), e.evaluador?.nombre ?? 'Evaluador'])).entries()]
			.sort((a, b) => a[1].localeCompare(b[1], 'es'))
			.map(([value, label]) => ({ value, label }))
	]);
	const pasaFiltros = (e: EvaluacionLista) =>
		(!aplicados.proyecto || String(e.id_centro_costo) === aplicados.proyecto) &&
		(!aplicados.area || e.area === aplicados.area) &&
		(!aplicados.evaluador || String(e.id_evaluador) === aplicados.evaluador);

	const realizada = (e: EvaluacionLista) => e.estado === 'en_revision' || e.estado === 'aprobada';
	const programadas = $derived(personal.length);
	const delPeriodo = (tipo: TipoEvaluacion, periodo: string, filtrar = false) => evaluaciones.filter((e) => e.tipo === tipo && e.periodo === periodo && (!filtrar || pasaFiltros(e)));
	const promedio = (lista: EvaluacionLista[]) => {
		const con = lista.filter((e) => realizada(e) && e.puntaje_final != null);
		return con.length ? Math.round((con.reduce((t, e) => t + e.puntaje_final!, 0) / con.length) * 10) / 10 : null;
	};
	const variacionPct = (actual: number, anterior: number) => (anterior ? ((actual - anterior) / anterior) * 100 : null);

	// ── Tarjetas superiores (periodo actual, sin filtros) ──
	const mesActual = periodoDe('mensual', hoy);
	const semActual = periodoDe('semestral', hoy);
	const kpis = $derived.by(() => {
		const mes = delPeriodo('mensual', mesActual).filter(realizada);
		const mesAnt = delPeriodo('mensual', periodoAnterior('mensual', mesActual)).filter(realizada);
		const sem = delPeriodo('semestral', semActual).filter(realizada);
		const semAnt = delPeriodo('semestral', periodoAnterior('semestral', semActual)).filter(realizada);
		const pendientes = Math.max(0, programadas - mes.length);
		const pendientesAnt = Math.max(0, programadas - mesAnt.length);
		const pMes = promedio(mes);
		const pMesAnt = promedio(mesAnt);
		const pSem = promedio(sem);
		const pSemAnt = promedio(semAnt);
		// Colaboradores con al menos una evaluación realizada en el semestre actual.
		const inicioSem = semActual.endsWith('S1') ? `${semActual.slice(0, 4)}-01` : `${semActual.slice(0, 4)}-07`;
		const evaluados = new Set(evaluaciones.filter((e) => realizada(e) && e.fecha_evaluacion.slice(0, 7) >= inicioSem).map((e) => e.id_personal)).size;
		return {
			mes: mes.length,
			mesVar: variacionPct(mes.length, mesAnt.length),
			pendientes,
			pendientesVar: variacionPct(pendientes, pendientesAnt),
			sem: sem.length,
			semVar: variacionPct(sem.length, semAnt.length),
			pMes,
			pMesVar: pMes != null && pMesAnt != null ? pMes - pMesAnt : null,
			pSem,
			pSemVar: pSem != null && pSemAnt != null ? pSem - pSemAnt : null,
			evaluados,
			pctEvaluados: programadas ? Math.round((evaluados / programadas) * 100) : 0
		};
	});

	// ── Donas (periodo elegido, con filtros) ──
	function resumenPeriodo(tipo: TipoEvaluacion, periodo: string) {
		const lista = delPeriodo(tipo, periodo, true);
		const hechas = lista.filter(realizada);
		const niveles = ESCALA.map((n) => ({ ...n, cantidad: hechas.filter((e) => nivelDe(e.puntaje_final)?.nivel === n.nivel).length }));
		return {
			titulo: `${tipo === 'mensual' ? 'Evaluación Mensual' : 'Evaluación Semestral (Cada 6 Meses)'} - ${nombrePeriodo(tipo, periodo)}`,
			enProceso: periodo === periodoDe(tipo, hoy),
			promedio: promedio(lista),
			niveles,
			total: hechas.length,
			completadas: lista.filter((e) => e.estado === 'aprobada').length,
			pendientes: Math.max(0, programadas - hechas.length),
			revision: lista.filter((e) => e.estado === 'en_revision').length,
			observadas: lista.filter((e) => e.estado === 'observada').length
		};
	}
	const resMensual = $derived(resumenPeriodo('mensual', periodoMensual));
	const resSemestral = $derived(resumenPeriodo('semestral', periodoSemestral));

	// ── Promedio por área y Top 5 (mensual elegido, con filtros) ──
	const mensualFiltrado = $derived(delPeriodo('mensual', periodoMensual, true).filter((e) => realizada(e) && e.puntaje_final != null));
	const porArea = $derived(
		[...new Set(mensualFiltrado.map((e) => e.area || 'Sin área'))]
			.map((area) => ({ area, promedio: promedio(mensualFiltrado.filter((e) => (e.area || 'Sin área') === area))! }))
			.sort((a, b) => b.promedio - a.promedio)
	);
	// Ticket #202: el ranking ya no es un submódulo; el ranking completo se despliega aquí y se suma el ranking por proyecto.
	let rankingCompleto = $state(false);
	const rankingMensual = $derived([...mensualFiltrado].sort((a, b) => b.puntaje_final! - a.puntaje_final!));
	const top5 = $derived(rankingCompleto ? rankingMensual : rankingMensual.slice(0, 5));
	const porProyecto = $derived(
		[...new Set(mensualFiltrado.map((e) => nombreProyecto(e.centro_costo)))]
			.map((p) => {
				const l = mensualFiltrado.filter((e) => nombreProyecto(e.centro_costo) === p);
				return { proyecto: p, n: l.length, promedio: promedio(l)! };
			})
			.sort((a, b) => b.promedio - a.promedio)
	);

	// ── Próximas evaluaciones: la siguiente fecha de la última evaluación de cada trabajador y tipo ──
	const proximas = $derived.by(() => {
		const ultima = new Map<string, EvaluacionLista>();
		for (const e of evaluaciones) {
			const k = `${e.id_personal}-${e.tipo}`;
			const previa = ultima.get(k);
			if (!previa || e.periodo > previa.periodo) ultima.set(k, e);
		}
		return [...ultima.values()]
			.filter((e) => e.siguiente_evaluacion && e.siguiente_evaluacion >= hoy)
			.sort((a, b) => a.siguiente_evaluacion!.localeCompare(b.siguiente_evaluacion!))
			.slice(0, 5);
	});
	const diasHasta = (f: string) => Math.round((Date.parse(`${f}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000);

	// ── Calendario ──
	let mesCal = $state(hoy.slice(0, 7));
	const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
	const marcasCal = $derived.by(() => {
		const m = new Map<string, Set<string>>();
		const poner = (f: string | null | undefined, tipo: string) => {
			if (!f || !f.startsWith(mesCal)) return;
			m.set(f, (m.get(f) ?? new Set()).add(tipo));
		};
		for (const e of evaluaciones) {
			if (e.estado === 'borrador') poner(e.fecha_evaluacion, 'pendiente');
			else if (e.estado === 'en_revision') poner(e.fecha_evaluacion, 'revision');
			else poner(e.fecha_evaluacion, e.tipo);
			if (e.siguiente_evaluacion && e.siguiente_evaluacion >= hoy) poner(e.siguiente_evaluacion, e.tipo);
		}
		return m;
	});
	const COLOR_CAL: Record<string, { punto: string; texto: string; celda: string }> = {
		mensual: { punto: 'bg-emerald-500', texto: 'Mensual', celda: 'bg-emerald-50 text-emerald-700' },
		semestral: { punto: 'bg-blue-500', texto: '6 Meses', celda: 'bg-blue-50 text-blue-700' },
		pendiente: { punto: 'bg-amber-500', texto: 'Pendiente', celda: 'bg-amber-50 text-amber-700' },
		revision: { punto: 'bg-violet-500', texto: 'Revisión', celda: 'bg-violet-50 text-violet-700' }
	};
	const semanasCal = $derived.by(() => {
		const [a, m] = mesCal.split('-').map(Number);
		const primero = new Date(Date.UTC(a, m - 1, 1));
		const dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
		const offset = (primero.getUTCDay() + 6) % 7;
		const celdas: (string | null)[] = [...Array(offset).fill(null), ...Array.from({ length: dias }, (_, i) => `${mesCal}-${String(i + 1).padStart(2, '0')}`)];
		while (celdas.length % 7) celdas.push(null);
		return Array.from({ length: celdas.length / 7 }, (_, i) => celdas.slice(i * 7, i * 7 + 7));
	});
	const moverMes = (n: number) => (mesCal = sumarMeses(`${mesCal}-01`, n).slice(0, 7));

	// ── Historial (últimos 6 meses) y comparativo ──
	const ultimosMeses = $derived(Array.from({ length: 6 }, (_, i) => sumarMeses(`${mesActual}-01`, i - 5).slice(0, 7)));
	const serieMensual = $derived(ultimosMeses.map((m) => promedio(delPeriodo('mensual', m))));
	/** Semestrales por el mes en que se evaluaron. */
	const serieSemestral = $derived(ultimosMeses.map((m) => promedio(evaluaciones.filter((e) => e.tipo === 'semestral' && e.fecha_evaluacion.startsWith(m)))));
	const etiquetaMes = (ym: string) => `${MESES_CORTOS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
	const W = 320;
	const H = 130;
	const xDe = (i: number) => 28 + (i * (W - 40)) / 5;
	const yDe = (v: number) => 12 + ((100 - v) * (H - 34)) / 100;
	const lineaMensual = $derived(
		serieMensual
			.map((v, i) => (v == null ? null : `${xDe(i)},${yDe(v)}`))
			.filter(Boolean)
			.join(' ')
	);

	// ── Plan de mejora: objetivos de los planes aprobados sin cumplir (primero los en riesgo o vencidos) ──
	const objetivosPlan = $derived(
		planes
			.filter((p) => p.estado === 'aprobado')
			.flatMap((p) => p.objetivos.map((o) => ({ o, p, estado: estadoObjetivo(o, hoy) })))
			.filter((x) => x.estado !== 'cumplido')
			.sort((a, b) => Number(b.estado === 'en_riesgo' || b.estado === 'vencido') - Number(a.estado === 'en_riesgo' || a.estado === 'vencido') || a.o.fecha_limite.localeCompare(b.o.fecha_limite))
			.slice(0, 4)
	);
	// Sin planes aprobados: acciones abiertas de las evaluaciones más recientes (como antes).
	const planMejora = $derived(
		evaluaciones
			.flatMap((e) => e.plan_mejora.map((a) => ({ ...a, colaborador: nombreColaborador(e.personal) })))
			.filter((a) => a.estado !== 'completado')
			.sort((a, b) => (a.fecha_limite ?? '9999').localeCompare(b.fecha_limite ?? '9999'))
			.slice(0, 4)
	);

	const fechaCorta = (f: string | null | undefined) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');
	const iniciales = (n: string) =>
		n
			.split(' ')
			.filter(Boolean)
			.slice(0, 2)
			.map((x) => x[0])
			.join('')
			.toUpperCase();
	let busqueda = $state('');
	function buscar(e: SubmitEvent) {
		e.preventDefault();
		goto(`/rrhh/evaluaciones/historial${busqueda.trim() ? `?q=${encodeURIComponent(busqueda.trim())}` : ''}`);
	}
</script>

<svelte:head>
	<title>Evaluaciones de Desempeño | Recursos Humanos - Construni ERP</title>
</svelte:head>

{#snippet avatar(p: EvaluacionLista['personal'], tam = 'w-8 h-8')}
	<span class={`${tam} rounded-full bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center text-[10px] font-bold text-slate-500`}>
		{#if p?.foto_url}<img src={toDriveThumbnailUrl(p.foto_url, 80)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}{iniciales(nombreColaborador(p))}{/if}
	</span>
{/snippet}

{#snippet tarjetaDona(r: ReturnType<typeof resumenPeriodo>)}
	<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
		<div class="flex flex-wrap items-center gap-2">
			<h3 class="text-sm font-bold text-slate-800">{r.titulo}</h3>
			<span class={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${r.enProceso ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>{r.enProceso ? 'En proceso' : 'Cerrado'}</span>
		</div>
		<div class="flex flex-col sm:flex-row items-center gap-4">
			<Dona segmentos={r.niveles.map((n) => ({ valor: n.cantidad, color: n.color }))} centro={r.promedio != null ? `${Math.round(r.promedio)}%` : '—'} subtitulo="Promedio" size={140} />
			<div class="flex-1 w-full flex flex-col gap-2 text-sm">
				{#each r.niveles as n}
					<div class="flex items-center gap-2">
						<span class="w-2.5 h-2.5 rounded-full shrink-0" style:background-color={n.color}></span>
						<span class="flex-1 text-slate-600">{n.texto} <span class="text-slate-400">({n.rango})</span></span>
						<b class="text-slate-800 w-6 text-right">{n.cantidad}</b>
						<span class="text-xs text-slate-400 w-12 text-right">({r.total ? Math.round((n.cantidad / r.total) * 100) : 0}%)</span>
					</div>
				{/each}
			</div>
		</div>
		<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
			{#each [
				{ i: 'fa-clipboard-check', c: 'text-blue-600', v: r.completadas, t: 'Evaluaciones completadas' },
				{ i: 'fa-hourglass-half', c: 'text-amber-600', v: r.pendientes, t: 'Pendientes' },
				{ i: 'fa-user-clock', c: 'text-violet-600', v: r.revision, t: 'En revisión' },
				{ i: 'fa-comment-dots', c: 'text-rose-500', v: r.observadas, t: 'Observadas' }
			] as m}
				<div class="rounded-xl border border-slate-100 px-2 py-2 flex items-center gap-2">
					<i class={`fas ${m.i} ${m.c}`}></i>
					<div class="min-w-0"><div class="text-base font-bold text-slate-800 leading-none">{m.v}</div><div class="text-[10px] text-slate-500 leading-tight">{m.t}</div></div>
				</div>
			{/each}
		</div>
	</div>
{/snippet}

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Evaluaciones de Desempeño" subtitulo="Dashboard General">
		{#snippet acciones()}
			<span class="hidden lg:flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600"><span class="text-slate-400">Empresa:</span> {EMPRESA_NOMBRE}</span>
			<form onsubmit={buscar} class="relative">
				<i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400"></i>
				<input bind:value={busqueda} placeholder="Buscar colaborador, proyecto, evaluador…" class="h-10 w-56 sm:w-64 rounded-xl border border-slate-200 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
			</form>
			<button type="button" onclick={() => (nuevaAbierta = true)} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm"><i class="fas fa-plus"></i> Nueva Evaluación</button>
		{/snippet}
	</Encabezado>

	{#if cargando}
		<div class="flex-1 flex items-center justify-center py-24 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando evaluaciones…</span></div>
	{:else}
		<div class="p-4 sm:p-6 flex flex-col gap-4">
			<!-- Tarjetas -->
			<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
				<TarjetaKpi icono="fas fa-clipboard-check" color="bg-blue-50 text-blue-600" titulo="Evaluaciones este mes" valor={String(kpis.mes)} detalle={`de ${programadas} programadas`} variacion={kpis.mesVar} />
				<TarjetaKpi icono="fas fa-clock" color="bg-orange-50 text-orange-500" titulo="Pendientes este mes" valor={String(kpis.pendientes)} detalle={`de ${programadas} programadas`} variacion={kpis.pendientesVar} />
				<TarjetaKpi icono="fas fa-chart-pie" color="bg-emerald-50 text-emerald-600" titulo="Evaluaciones 6M realizadas" valor={String(kpis.sem)} detalle={`de ${programadas} programadas`} variacion={kpis.semVar} textoVariacion="vs. semestre anterior" />
				<TarjetaKpi icono="fas fa-star" color="bg-indigo-50 text-indigo-600" titulo="Promedio general (Mensual)" valor={kpis.pMes != null ? `${Math.round(kpis.pMes)}%` : '—'} detalle={kpis.pMes != null ? `Desempeño ${nivelDe(kpis.pMes)?.texto.toLowerCase()}` : 'Sin evaluaciones'} variacion={kpis.pMesVar} unidadVariacion=" pts" />
				<TarjetaKpi icono="fas fa-chart-line" color="bg-violet-50 text-violet-600" titulo="Promedio general (6 Meses)" valor={kpis.pSem != null ? `${Math.round(kpis.pSem)}%` : '—'} detalle={kpis.pSem != null ? `Desempeño ${nivelDe(kpis.pSem)?.texto.toLowerCase()}` : 'Sin evaluaciones'} variacion={kpis.pSemVar} unidadVariacion=" pts" textoVariacion="vs. semestre anterior" />
				<TarjetaKpi icono="fas fa-users" color="bg-purple-50 text-purple-600" titulo="Colaboradores evaluados" valor={String(kpis.evaluados)} detalle={`de ${programadas} colaboradores`} textoVariacion={`${kpis.pctEvaluados}% del total`} />
			</div>

			<div class="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
				<div class="flex flex-col gap-4 min-w-0">
					<!-- Pestañas y filtros -->
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
						<div class="flex gap-6 border-b border-slate-200" role="tablist">
							{#each TIPOS_EVALUACION as t}
								<button type="button" role="tab" aria-selected={tab === t.value} onclick={() => (tab = t.value)} class={`px-2 pb-2 text-sm font-semibold border-b-2 -mb-px ${tab === t.value ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
									{t.value === 'mensual' ? 'Evaluación Mensual' : 'Evaluación Semestral (Cada 6 Meses)'}
								</button>
							{/each}
						</div>
						<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] gap-3 items-end">
							<div class="flex flex-col gap-1 min-w-0">
								<span class="text-xs font-semibold text-slate-600">Periodo ({tab === 'mensual' ? 'Mensual' : 'Semestral'})</span>
								{#if tab === 'mensual'}
									<SelectConSaldo value={periodoMensual} options={opcionesPeriodoTab} onchange={(v) => (periodoMensual = v)} />
								{:else}
									<SelectConSaldo value={periodoSemestral} options={opcionesPeriodoTab} onchange={(v) => (periodoSemestral = v)} />
								{/if}
							</div>
							<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Proyecto / Obra</span><SelectConSaldo value={fProyecto} options={opcionesProyecto} onchange={(v) => (fProyecto = v)} /></div>
							<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Área</span><SelectConSaldo value={fArea} options={opcionesArea} onchange={(v) => (fArea = v)} /></div>
							<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600">Evaluador</span><SelectConSaldo value={fEvaluador} options={opcionesEvaluador} onchange={(v) => (fEvaluador = v)} /></div>
							<button type="button" onclick={aplicar} class="h-[38px] px-4 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-sm font-semibold hover:bg-blue-100 flex items-center gap-2">Aplicar <i class="fas fa-filter text-xs"></i></button>
						</div>
					</div>

					<!-- Donas -->
					<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
						{@render tarjetaDona(resMensual)}
						{@render tarjetaDona(resSemestral)}
					</div>

					<!-- Promedio por área + Top 5 -->
					<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] 2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,2fr)] gap-4">
						<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
							<div class="flex items-center justify-between"><h3 class="text-sm font-bold text-slate-800">Promedio por Área (Mensual)</h3><a href="/rrhh/evaluaciones/reportes" class="text-xs text-blue-600 hover:underline">Ver reporte</a></div>
							{#if !porArea.length}
								<p class="text-xs text-slate-400 py-6 text-center">Sin evaluaciones realizadas en {nombrePeriodo('mensual', periodoMensual)}.</p>
							{:else}
								{#each porArea as a}
									<div class="grid grid-cols-[6.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs">
										<span class="text-slate-600 truncate">{a.area}</span>
										<span class="h-2.5 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full rounded-full bg-blue-600" style:width={`${a.promedio}%`}></span></span>
										<span class="text-right font-semibold text-slate-700">{Math.round(a.promedio)}%</span>
									</div>
								{/each}
							{/if}
						</div>
						<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-2 min-w-0">
							<div class="flex items-center justify-between"><h3 class="text-sm font-bold text-slate-800">{rankingCompleto ? 'Ranking de Colaboradores (Mensual)' : 'Top 5 Colaboradores (Evaluación Mensual)'}</h3>{#if rankingMensual.length > 5}<button type="button" onclick={() => (rankingCompleto = !rankingCompleto)} class="text-xs text-blue-600 hover:underline">{rankingCompleto ? 'Ver solo top 5' : 'Ver ranking completo'}</button>{/if}</div>
							{#if !top5.length}
								<p class="text-xs text-slate-400 py-6 text-center">Todavía no hay evaluaciones con puntaje en este periodo.</p>
							{:else}
								<div class="overflow-x-auto">
									<table class="w-full text-xs">
										<thead class="text-slate-500 [&_th]:font-semibold [&_th]:py-1.5 [&_th]:text-left"><tr><th class="w-6">#</th><th>Colaborador</th><th>Área</th><th>Proyecto</th><th class="!text-right">Puntaje</th></tr></thead>
										<tbody>
											{#each top5 as e, i (e.id_evaluacion)}
												{@const n = nivelDe(e.puntaje_final)}
												<tr class="border-t border-slate-100">
													<td class="py-1.5 text-slate-500">{i + 1}</td>
													<td class="py-1.5"><a href={`/rrhh/evaluaciones/nueva?id=${e.id_evaluacion}`} class="flex items-center gap-2 font-medium text-slate-800 hover:text-blue-700">{@render avatar(e.personal, 'w-6 h-6')}<span class="truncate">{nombreColaborador(e.personal)}</span></a></td>
													<td class="py-1.5 text-slate-600">{e.area ?? '—'}</td>
													<td class="py-1.5 text-slate-600 truncate max-w-[160px]">{nombreProyecto(e.centro_costo)}</td>
													<td class="py-1.5 text-right"><span class={`font-bold px-1.5 py-0.5 rounded border ${n?.clase ?? ''}`}>{Math.round(e.puntaje_final!)} /100</span></td>
												</tr>
											{/each}
										</tbody>
									</table>
								</div>
							{/if}
						</div>
						<!-- Ticket #202: ranking por proyecto (antes en el submódulo Ranking). -->
						<div id="ranking" class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0 lg:col-span-2 2xl:col-span-1">
							<h3 class="text-sm font-bold text-slate-800">Ranking por Proyecto (Mensual)</h3>
							{#each porProyecto as p, i (p.proyecto)}
								<div class="flex flex-col gap-1">
									<div class="flex items-center justify-between gap-2 text-xs"><span class="font-medium text-slate-700 truncate" title={p.proyecto}><span class="text-slate-400 mr-1">{i + 1}°</span>{p.proyecto}</span><span class="text-slate-500 whitespace-nowrap">{p.n} eval. · <b class="text-slate-800">{p.promedio.toFixed(1)}</b></span></div>
									<span class="h-2.5 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full rounded-full" style:width={`${p.promedio}%`} style:background-color={nivelDe(p.promedio)?.color}></span></span>
								</div>
							{:else}
								<p class="text-xs text-slate-400 py-6 text-center">Sin evaluaciones realizadas en {nombrePeriodo('mensual', periodoMensual)}.</p>
							{/each}
						</div>
					</div>
				</div>

				<!-- Columna derecha -->
				<div class="flex flex-col gap-4 min-w-0">
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-2">
						<div class="flex items-center justify-between"><h3 class="text-sm font-bold text-slate-800">Próximas Evaluaciones</h3><a href="/rrhh/evaluaciones/pendientes" class="text-xs text-blue-600 hover:underline">Ver todas</a></div>
						{#if !proximas.length}
							<p class="text-xs text-slate-400 py-4 text-center">No hay evaluaciones programadas.</p>
						{:else}
							{#each proximas as e (e.id_evaluacion)}
								{@const d = diasHasta(e.siguiente_evaluacion!)}
								<div class="flex items-center gap-2 py-1.5 border-t border-slate-100 first:border-t-0">
									{@render avatar(e.personal)}
									<div class="flex-1 min-w-0"><div class="text-xs font-semibold text-slate-800 truncate">{nombreColaborador(e.personal)}</div><div class="text-[10px] text-slate-500 truncate">{e.puesto ?? e.personal?.cargo ?? ''}</div></div>
									<span class={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${e.tipo === 'mensual' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-blue-50 text-blue-700 border-blue-200'}`}>{e.tipo === 'mensual' ? 'Mensual' : '6 Meses'}</span>
									<div class="text-right"><div class="text-[11px] text-slate-700">{fechaCorta(e.siguiente_evaluacion)}</div><div class="text-[10px] text-slate-400">{d === 0 ? 'hoy' : `${d} día${d === 1 ? '' : 's'}`}</div></div>
								</div>
							{/each}
						{/if}
					</div>

					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-2">
						<h3 class="text-sm font-bold text-slate-800">Calendario de Evaluaciones</h3>
						<div class="flex items-center justify-between">
							<button type="button" onclick={() => moverMes(-1)} class="w-7 h-7 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Mes anterior"><i class="fas fa-chevron-left text-xs"></i></button>
							<span class="text-sm font-semibold text-slate-700 capitalize">{MESES_LARGOS[Number(mesCal.slice(5, 7)) - 1]} {mesCal.slice(0, 4)}</span>
							<button type="button" onclick={() => moverMes(1)} class="w-7 h-7 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Mes siguiente"><i class="fas fa-chevron-right text-xs"></i></button>
						</div>
						<div class="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-400">{#each ['LU', 'MA', 'MI', 'JU', 'VI', 'SÁ', 'DO'] as d}<span>{d}</span>{/each}</div>
						{#each semanasCal as semana}
							<div class="grid grid-cols-7 gap-1 text-center">
								{#each semana as f}
									{#if !f}<span></span>
									{:else}
										{@const tipos = [...(marcasCal.get(f) ?? [])]}
										{@const principal = tipos[0] ? COLOR_CAL[tipos[0]] : null}
										<span title={tipos.map((t) => COLOR_CAL[t].texto).join(', ')} class={`h-7 rounded-full flex items-center justify-center text-[11px] ${principal ? `${principal.celda} font-bold` : 'text-slate-600'} ${f === hoy ? 'ring-2 ring-blue-400' : ''}`}>{Number(f.slice(8))}</span>
									{/if}
								{/each}
							</div>
						{/each}
						<div class="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-500 pt-1">
							{#each Object.values(COLOR_CAL) as c}<span class="flex items-center gap-1"><span class={`w-2 h-2 rounded-full ${c.punto}`}></span>{c.texto}</span>{/each}
						</div>
					</div>
				</div>
			</div>

			<!-- Fila inferior -->
			<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-2">
					<div class="flex items-center justify-between">
						<h3 class="text-sm font-bold text-slate-800">Historial de Evaluaciones</h3>
						<span class="flex gap-3 text-[10px] text-slate-500"><span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-emerald-500"></span>Mensual</span><span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-blue-500"></span>Cada 6 meses</span></span>
					</div>
					<svg viewBox={`0 0 ${W} ${H}`} class="w-full h-auto">
						{#each [0, 25, 50, 75, 100] as v}
							<line x1="28" x2={W - 8} y1={yDe(v)} y2={yDe(v)} stroke="#f1f5f9" />
							<text x="22" y={yDe(v) + 3} text-anchor="end" font-size="8" fill="#94a3b8">{v}%</text>
						{/each}
						{#if lineaMensual}<polyline points={lineaMensual} fill="none" stroke="#10b981" stroke-width="2" />{/if}
						{#each serieMensual as v, i}
							{#if v != null}<circle cx={xDe(i)} cy={yDe(v)} r="3" fill="#10b981" /><text x={xDe(i)} y={yDe(v) - 6} text-anchor="middle" font-size="8" fill="#047857">{Math.round(v)}%</text>{/if}
						{/each}
						{#each serieSemestral as v, i}
							{#if v != null}<rect x={xDe(i) - 3.5} y={yDe(v) - 3.5} width="7" height="7" fill="#3b82f6" /><text x={xDe(i)} y={yDe(v) + 14} text-anchor="middle" font-size="8" fill="#1d4ed8">{Math.round(v)}%</text>{/if}
						{/each}
						{#each ultimosMeses as m, i}<text x={xDe(i)} y={H - 4} text-anchor="middle" font-size="8" fill="#64748b">{etiquetaMes(m)}</text>{/each}
					</svg>
				</div>

				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-2">
					<div class="flex items-center justify-between"><h3 class="text-sm font-bold text-slate-800">Comparativo Mensual vs. Semestral</h3><a href="/rrhh/evaluaciones/reportes" class="text-xs text-blue-600 hover:underline">Ver análisis</a></div>
					<svg viewBox={`0 0 ${W} ${H}`} class="w-full h-auto">
						{#each [0, 25, 50, 75, 100] as v}
							<line x1="28" x2={W - 8} y1={yDe(v)} y2={yDe(v)} stroke="#f1f5f9" />
							<text x="22" y={yDe(v) + 3} text-anchor="end" font-size="8" fill="#94a3b8">{v}%</text>
						{/each}
						{#each ultimosMeses as m, i}
							{@const vm = serieMensual[i]}
							{@const vs = serieSemestral[i]}
							{#if vm != null}<rect x={xDe(i) - 10} y={yDe(vm)} width="9" height={yDe(0) - yDe(vm)} rx="1.5" fill="#16a34a" />{/if}
							{#if vs != null}<rect x={xDe(i) + 1} y={yDe(vs)} width="9" height={yDe(0) - yDe(vs)} rx="1.5" fill="#3b82f6" />{/if}
							{#if vm == null && vs == null}<rect x={xDe(i) - 10} y={yDe(100)} width="20" height={yDe(0) - yDe(100)} rx="1.5" fill="none" stroke="#e2e8f0" stroke-dasharray="3 2" />{/if}
							<text x={xDe(i)} y={H - 4} text-anchor="middle" font-size="8" fill="#64748b">{etiquetaMes(m)}</text>
						{/each}
					</svg>
					<span class="flex gap-3 text-[10px] text-slate-500 justify-center"><span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-green-600"></span>Mensual</span><span class="flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-blue-500"></span>6 Meses</span></span>
				</div>

				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-2">
					<div class="flex items-center justify-between"><h3 class="text-sm font-bold text-slate-800">Plan de Mejora</h3><a href="/rrhh/evaluaciones/planes" class="text-xs text-blue-600 hover:underline">Ver todos</a></div>
					{#if objetivosPlan.length}
						{#each objetivosPlan as x (x.o.id_objetivo)}
							<a href={`/rrhh/personal?ficha=${x.p.id_personal}&seccion=plan&periodo=${x.p.periodo}`} class="flex items-center gap-2 py-1.5 border-t border-slate-100 first:border-t-0 hover:bg-slate-50 rounded">
								<span class="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><i class={`fas ${iconoObjetivo(x.o)} text-xs`}></i></span>
								<div class="flex-1 min-w-0"><div class="text-xs font-semibold text-slate-800 truncate">{x.o.objetivo}</div><div class="text-[10px] text-slate-400 truncate">{nombrePersona(x.p.personal)}</div></div>
								<span class="text-[10px] text-slate-500 whitespace-nowrap">Antes de: {fechaCorta(x.o.fecha_limite)}</span>
								<span class={`text-[10px] font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap ${ESTADOS_OBJETIVO[x.estado].clase}`}>{ESTADOS_OBJETIVO[x.estado].texto}</span>
							</a>
						{/each}
					{:else if !planMejora.length}
						<p class="text-xs text-slate-400 py-6 text-center">No hay acciones de mejora abiertas.</p>
					{:else}
						{#each planMejora as a}
							<div class="flex items-center gap-2 py-1.5 border-t border-slate-100 first:border-t-0">
								<span class="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><i class="fas fa-graduation-cap text-xs"></i></span>
								<div class="flex-1 min-w-0"><div class="text-xs font-semibold text-slate-800 truncate">{a.objetivo || a.area}</div><div class="text-[10px] text-slate-400 truncate">{a.colaborador}</div></div>
								<span class="text-[10px] text-slate-500 whitespace-nowrap">Antes de: {fechaCorta(a.fecha_limite)}</span>
								<span class={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${ESTADOS_MEJORA[a.estado].clase}`}>{ESTADOS_MEJORA[a.estado].texto}</span>
							</div>
						{/each}
					{/if}
				</div>
			</div>

			<AccesosRapidos />
		</div>
	{/if}
</div>

<NuevaEvaluacionModal open={nuevaAbierta} onClose={() => (nuevaAbierta = false)} />
