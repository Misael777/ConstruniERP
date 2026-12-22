<script lang="ts">
	/**
	 * Recursos Humanos → Evaluaciones → Nueva Evaluación (diseño de la clienta, 17/12/2026): asistente de 6 pasos.
	 * ?tipo=mensual|semestral  → evaluación nueva de ese tipo.
	 * ?id=N                    → continuar un borrador u observada, o ver una enviada/aprobada (solo lectura). Quien tiene
	 *                            aprobar_evaluaciones revisa la enviada (Aprobar / Observar) en el paso 6.
	 * "Guardar y continuar" guarda en cada paso (queda como borrador) y avanza.
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, permisosState } from '$lib/stores/permisos.svelte';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import InputConLista from '$lib/shared/components/InputConLista.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import { OPCIONES_CARGO, getPersonal, getUsuariosErp, hoyLima, etiqueta, VINCULOS, vinculoDe, TODOS_REGIMENES, type Personal } from '$lib/modules/personal/services/personal.service';
	import {
		AREAS_EVALUACION,
		ESCALA,
		ESTADOS_EVALUACION,
		ESTADOS_KPI,
		ESTADOS_MEJORA,
		GUIA_ESTRELLAS,
		PESO_COMPETENCIAS,
		PESO_KPIS,
		PRIORIDADES,
		RECURSOS_MEJORA,
		TIPOS_EVALUACION,
		antiguedad,
		cumplimientoKpi,
		enviarARevision,
		esKpiAsistencia,
		estadoKpi,
		evaluacionNueva,
		getAsistenciaPeriodo,
		getCentrosEvaluacion,
		getCompetencias,
		getEvaluacion,
		getEvaluacionAnterior,
		getKpis,
		guardarEvaluacion,
		nivelDe,
		nombrePeriodo,
		opcionesPeriodo,
		periodoDe,
		ponderadoKpi,
		promedioCompetencias,
		puntajeSugeridoKpi,
		rangoPeriodo,
		recalcular,
		revisarEvaluacion,
		siguienteSugerida,
		sumaCompetencias,
		validarPaso,
		type AccionMejora,
		type AsistenciaPeriodo,
		type CentroEvaluacion,
		type Evaluacion,
		type EvaluacionLista,
		type TipoEvaluacion
	} from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';
	import Estrellas from '$lib/modules/evaluaciones/components/Estrellas.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';

	const hoy = hoyLima();
	const PASOS = [
		{ n: 1, titulo: 'Datos Generales', sub: 'Información básica' },
		{ n: 2, titulo: 'Competencias', sub: 'Técnicas y Blandas' },
		{ n: 3, titulo: 'KPIs e Indicadores', sub: 'Resultados del periodo' },
		{ n: 4, titulo: 'Evaluación Final', sub: 'Resumen y Observaciones' },
		{ n: 5, titulo: 'Plan de Mejora', sub: 'Acciones y Seguimiento' },
		{ n: 6, titulo: 'Revisión y Envío', sub: 'Confirmar evaluación' }
	];

	let cargando = $state(true);
	let guardando = $state(false);
	let personal = $state<Personal[]>([]);
	let centros = $state<CentroEvaluacion[]>([]);
	let usuarios = $state<{ value: string; label: string }[]>([]);
	let ev = $state<Evaluacion>(evaluacionNueva('mensual', hoy, [], []));
	let paso = $state(1);
	let anterior = $state<EvaluacionLista | null>(null);
	let confirmarEnvio = $state(false);
	let comentarioRevision = $state('');
	let revisando = $state(false);

	const puedeAprobar = $derived(hasPermiso('aprobar_evaluaciones'));
	/** Enviada o aprobada: solo lectura (RR. HH. la revisa en el paso 6). */
	const bloqueado = $derived(ev.estado === 'en_revision' || ev.estado === 'aprobada');
	const colaborador = $derived(personal.find((p) => p.id_personal === ev.id_personal) ?? null);
	const nombreUsuario = (id: number | null) => (id == null ? '' : (usuarios.find((u) => u.value === String(id))?.label.split(' · ')[0] ?? ''));
	const centro = $derived(centros.find((c) => c.id_centro_costo === ev.id_centro_costo) ?? null);
	const puntajes = $derived(recalcular(ev));
	const nivelFinal = $derived(nivelDe(puntajes.puntaje_final));

	onMount(async () => {
		try {
			const [p, c, u, comp, k] = await Promise.all([getPersonal(supabase), getCentrosEvaluacion(supabase), getUsuariosErp(supabase), getCompetencias(supabase, true), getKpis(supabase, true)]);
			personal = p;
			centros = c;
			usuarios = u;
			const id = Number(page.url.searchParams.get('id'));
			if (id) {
				const guardada = await getEvaluacion(supabase, id);
				const { personal: _p, centro_costo: _c, evaluador: _e, ...resto } = guardada;
				ev = resto;
				paso = ev.estado === 'en_revision' || ev.estado === 'aprobada' ? 6 : Math.min(ev.paso, 6);
				comentarioRevision = ev.comentario_revision ?? '';
			} else {
				const tipo: TipoEvaluacion = page.url.searchParams.get('tipo') === 'semestral' ? 'semestral' : 'mensual';
				ev = evaluacionNueva(tipo, hoy, comp, k);
				ev.id_evaluador = permisosState.empleadoId;
				const idPersonal = Number(page.url.searchParams.get('personal'));
				if (idPersonal) elegirColaborador(String(idPersonal));
				const periodo = page.url.searchParams.get('periodo');
				if (periodo) elegirPeriodo(periodo);
			}
			await cargarAnterior();
		} catch (err) {
			toast.error(`No se pudo abrir la evaluación. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	});

	async function cargarAnterior() {
		anterior = ev.id_personal ? await getEvaluacionAnterior(supabase, ev.id_personal, ev.tipo, ev.periodo).catch(() => null) : null;
	}

	// ── Paso 1 ──
	const opcionesColaborador = $derived(
		personal.map((p) => ({ value: String(p.id_personal), label: `${[p.nombres, p.apellidos].filter(Boolean).join(' ') || p.nombre || `Código ${p.pin}`}`, detalle: [p.cargo, `Código ${p.pin}`].filter(Boolean).join(' · '), grupo: p.centro_costo?.nombre ?? 'Sin obra o área' }))
	);
	const opcionesCentro = $derived(centros.map((c) => ({ value: String(c.id_centro_costo), label: `${c.codigo} · ${c.nombre}`, grupo: c.area })).sort((a, b) => a.grupo.localeCompare(b.grupo)));
	const opcionesPeriodoEv = $derived.by(() => {
		const ops = opcionesPeriodo(ev.tipo, hoy);
		return ops.some((o) => o.value === ev.periodo) ? ops : [{ value: ev.periodo, label: nombrePeriodo(ev.tipo, ev.periodo) }, ...ops];
	});

	function elegirColaborador(v: string) {
		ev.id_personal = v ? Number(v) : null;
		const p = personal.find((x) => x.id_personal === ev.id_personal);
		if (p) {
			ev.puesto = p.cargo ?? ev.puesto;
			if (p.id_centro_costo) ev.id_centro_costo = p.id_centro_costo;
			ev.area = centros.find((c) => c.id_centro_costo === p.id_centro_costo)?.area ?? ev.area ?? 'Corporativo';
			if (p.id_jefe_inmediato) ev.id_evaluador = p.id_jefe_inmediato;
		}
		cargarAnterior();
	}
	function elegirCentro(v: string) {
		ev.id_centro_costo = v ? Number(v) : null;
		const c = centros.find((x) => x.id_centro_costo === ev.id_centro_costo);
		if (c) ev.area = c.area;
	}
	function elegirPeriodo(v: string) {
		ev.periodo = v;
		const r = rangoPeriodo(ev.tipo, v);
		ev.periodo_inicio = r.inicio;
		ev.periodo_fin = r.fin;
		cargarAnterior();
	}
	function elegirTipo(v: string) {
		ev.tipo = v as TipoEvaluacion;
		elegirPeriodo(periodoDe(ev.tipo, ev.fecha_evaluacion || hoy));
		ev.siguiente_evaluacion = siguienteSugerida(ev.tipo, ev.fecha_evaluacion || hoy);
	}
	let nuevoObjetivo = $state('');
	function agregarObjetivo() {
		if (!nuevoObjetivo.trim()) return;
		ev.objetivos = [...ev.objetivos, nuevoObjetivo.trim()];
		nuevoObjetivo = '';
	}

	// ── Paso 3 ──
	function ponerResultado(i: number, valor: string) {
		const n = valor === '' ? null : Number(valor);
		ev.kpis[i].resultado = n == null || Number.isNaN(n) ? null : n;
		ev.kpis[i].puntaje = puntajeSugeridoKpi(ev.kpis[i]);
	}
	function ponerPuntaje(i: number, valor: string) {
		const n = valor === '' ? null : Number(valor);
		ev.kpis[i].puntaje = n == null || Number.isNaN(n) ? null : Math.min(100, Math.max(0, n));
	}
	/** Asistencia real del periodo: se ofrece como sugerencia para el indicador, no se escribe sola. */
	let asistencia = $state<AsistenciaPeriodo | null>(null);
	$effect(() => {
		const p = paso === 3 && !bloqueado ? colaborador : null;
		const [inicio, fin] = [ev.periodo_inicio, ev.periodo_fin];
		asistencia = null;
		if (!p) return;
		let vigente = true;
		getAsistenciaPeriodo(supabase, p, inicio, fin, hoy)
			.then((a) => vigente && (asistencia = a))
			.catch(() => {});
		return () => (vigente = false);
	});
	const conteoKpi = $derived.by(() => {
		const c = { cumplido: 0, parcial: 0, no_cumplido: 0 };
		for (const k of ev.kpis) {
			const e = estadoKpi(k);
			if (e) c[e]++;
		}
		return c;
	});
	const totalPeso = $derived(ev.kpis.reduce((t, k) => t + k.peso, 0));

	// ── Paso 5 ──
	function agregarAccion() {
		const a: AccionMejora = { area: '', prioridad: 'media', objetivo: '', acciones: '', responsable: nombreUsuario(ev.id_evaluador), fecha_inicio: hoy, fecha_limite: null, recurso: 'Capacitación', estado: 'pendiente' };
		ev.plan_mejora = [...ev.plan_mejora, a];
	}
	/** Responsable de una mejora: trabajadores de Personal y usuarios del ERP (se guarda el nombre). */
	const responsables = $derived.by(() => {
		const m = new Map<string, { value: string; label: string; detalle?: string }>();
		for (const p of personal) {
			const n = ([p.nombres, p.apellidos].filter(Boolean).join(' ') || p.nombre || '').trim();
			if (n && !m.has(n)) m.set(n, { value: n, label: n, detalle: p.cargo ?? undefined });
		}
		for (const u of usuarios) {
			const n = u.label.split(' · ')[0].trim();
			if (n && !m.has(n)) m.set(n, { value: n, label: n, detalle: 'Usuario del ERP' });
		}
		return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, 'es'));
	});
	/** La lista con el valor ya guardado, aunque esa persona no esté en ella. */
	const conActual = (lista: { value: string; label: string; detalle?: string }[], actual: string) =>
		actual && !lista.some((x) => x.value === actual) ? [{ value: actual, label: actual }, ...lista] : lista;
	const conteoPrioridad = $derived({
		alta: ev.plan_mejora.filter((a) => a.prioridad === 'alta' && a.estado !== 'completado').length,
		media: ev.plan_mejora.filter((a) => a.prioridad === 'media' && a.estado !== 'completado').length,
		baja: ev.plan_mejora.filter((a) => a.prioridad === 'baja' && a.estado !== 'completado').length,
		completado: ev.plan_mejora.filter((a) => a.estado === 'completado').length
	});
	const avancePlan = $derived(ev.plan_mejora.length ? Math.round((conteoPrioridad.completado / ev.plan_mejora.length) * 100) : 0);

	// ── Navegación y guardado ──
	function cancelar() {
		goto('/rrhh/evaluaciones');
	}
	async function guardar(siguiente: number | null) {
		const faltan = validarPaso(ev, paso);
		if (faltan.length) {
			toast.error(faltan.join(' '));
			return;
		}
		guardando = true;
		try {
			const nuevo = !ev.id_evaluacion;
			if (siguiente) ev.paso = Math.max(ev.paso, siguiente);
			if (nuevo) ev.historial = [...ev.historial, { evento: 'Evaluación creada', usuario: permisosState.userName || 'Usuario', fecha: new Date().toISOString() }];
			const id = await guardarEvaluacion(supabase, $state.snapshot(ev) as Evaluacion, permisosState.userName || null);
			ev.id_evaluacion = id;
			if (nuevo) goto(`/rrhh/evaluaciones/nueva?id=${id}`, { replaceState: true, keepFocus: true, noScroll: true });
			if (siguiente) {
				paso = siguiente;
				window.scrollTo?.({ top: 0 });
			} else toast.success('Evaluación guardada como borrador.');
		} catch (err) {
			if (!ev.id_evaluacion) ev.historial = ev.historial.filter((h) => h.evento !== 'Evaluación creada');
			toast.error(`No se pudo guardar la evaluación. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
	function irAPaso(n: number) {
		if (bloqueado || n <= ev.paso) paso = n;
	}
	async function enviar() {
		for (const n of [1, 2, 3, 5]) {
			const faltan = validarPaso(ev, n);
			if (faltan.length) {
				toast.error(`Paso ${n}: ${faltan.join(' ')}`);
				paso = n;
				return;
			}
		}
		guardando = true;
		try {
			ev.id_evaluacion = await enviarARevision(supabase, $state.snapshot(ev) as Evaluacion, permisosState.userName || null);
			toast.success('Evaluación enviada a revisión de RR. HH.');
			goto('/rrhh/evaluaciones/pendientes');
		} catch (err) {
			toast.error(`No se pudo enviar la evaluación. ${describeError(err)}`);
		} finally {
			guardando = false;
			confirmarEnvio = false;
		}
	}
	async function revisar(decision: 'aprobada' | 'observada') {
		if (decision === 'observada' && !comentarioRevision.trim()) {
			toast.error('Escribe qué debe corregir el evaluador.');
			return;
		}
		revisando = true;
		try {
			await revisarEvaluacion(supabase, $state.snapshot(ev) as Evaluacion, decision, comentarioRevision, permisosState.userName || null);
			toast.success(decision === 'aprobada' ? 'Evaluación aprobada.' : 'Evaluación observada: vuelve al evaluador.');
			goto('/rrhh/evaluaciones/pendientes');
		} catch (err) {
			toast.error(`No se pudo registrar la revisión. ${describeError(err)}`);
		} finally {
			revisando = false;
		}
	}

	const fecha = (f: string | null | undefined) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');
	const fechaHora = (f: string) => new Date(f).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
	const nombreColab = $derived(colaborador ? [colaborador.nombres, colaborador.apellidos].filter(Boolean).join(' ') || colaborador.nombre || '' : '');
	const input = 'w-full h-10 rounded-lg border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:bg-slate-50 disabled:text-slate-600';
	const etiquetaCampo = 'text-xs font-semibold text-slate-600';
</script>

<svelte:head>
	<title>Nueva Evaluación | Recursos Humanos - Construni ERP</title>
</svelte:head>

{#snippet tarjeta(titulo: string, cuerpo: import('svelte').Snippet, extra?: import('svelte').Snippet)}
	<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
		<div class="flex flex-wrap items-center justify-between gap-2"><h2 class="text-sm font-bold text-slate-800">{titulo}</h2>{#if extra}{@render extra()}{/if}</div>
		{@render cuerpo()}
	</section>
{/snippet}

{#snippet escala()}
	<div class="flex flex-col gap-2">
		{#each ESCALA as n}
			<div class="flex items-start gap-2">
				<Estrellas valor={n.estrellas} tamano="text-xs" />
				<div class="min-w-0"><div class="text-xs font-semibold" style:color={n.color}>{n.texto} ({n.rango})</div><div class="text-[11px] text-slate-500">{n.descripcion}</div></div>
			</div>
		{/each}
	</div>
{/snippet}

{#snippet bloqueFinal()}
	<!-- Evaluación Final: en el diseño va debajo de los KPIs (paso 3) y también se repasa en el paso 4. -->
		<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
			{#snippet final()}
				<p class="text-xs text-slate-500 -mt-2">El resultado final se calcula en base a las Competencias ({PESO_COMPETENCIAS * 100}%) y KPIs ({PESO_KPIS * 100}%).</p>
				<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
					<div class="rounded-xl border border-slate-100 p-3 flex flex-col gap-2">
						<span class="text-xs font-bold text-slate-700">Distribución de la Evaluación</span>
						<div class="flex items-center gap-3">
							<Dona segmentos={[{ valor: (puntajes.puntaje_competencias ?? 0) * PESO_COMPETENCIAS, color: '#16a34a' }, { valor: (puntajes.puntaje_kpis ?? 0) * PESO_KPIS, color: '#2563eb' }]} centro={puntajes.puntaje_final?.toFixed(1) ?? '—'} subtitulo="Puntaje Final (0 - 100)" size={120} />
							<div class="flex flex-col gap-2 text-xs">
								<div><span class="flex items-center gap-1.5 text-slate-600"><span class="w-2.5 h-2.5 rounded-full bg-green-600"></span>Competencias <b class="ml-1">{PESO_COMPETENCIAS * 100}%</b></span><span class="ml-4 inline-block mt-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">{puntajes.puntaje_competencias?.toFixed(1) ?? '—'}</span> <span class="text-slate-400">Puntaje obtenido</span></div>
								<div><span class="flex items-center gap-1.5 text-slate-600"><span class="w-2.5 h-2.5 rounded-full bg-blue-600"></span>KPIs e Indicadores <b class="ml-1">{PESO_KPIS * 100}%</b></span><span class="ml-4 inline-block mt-1 px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-bold">{puntajes.puntaje_kpis?.toFixed(1) ?? '—'}</span> <span class="text-slate-400">Puntaje obtenido</span></div>
							</div>
						</div>
					</div>
					<div class="rounded-xl border border-slate-100 p-3 flex flex-col items-center justify-center gap-1 text-center">
						<span class="text-xs font-bold text-slate-700">Resultado Final</span>
						<span class="text-4xl font-extrabold" style:color={nivelFinal?.color ?? '#334155'}>{puntajes.puntaje_final?.toFixed(1) ?? '—'}<span class="text-base text-slate-400">/100</span></span>
						{#if nivelFinal}<span class={`text-xs font-bold px-3 py-0.5 rounded-full border ${nivelFinal.clase}`}>{nivelFinal.texto}</span><Estrellas valor={nivelFinal.estrellas} tamano="text-lg" /><span class="text-[11px] text-slate-500">{nivelFinal.descripcion}</span>{/if}
					</div>
					<div class="rounded-xl border border-slate-100 p-3 flex flex-col gap-2">
						<span class="text-xs font-bold text-slate-700">Escala de Evaluación</span>
						{#each ESCALA as n}
							<div class={`grid grid-cols-[3.5rem_4.5rem_minmax(0,1fr)] items-center gap-2 text-[11px] rounded px-1 ${nivelFinal?.nivel === n.nivel ? 'bg-slate-50 font-semibold' : ''}`}><span class="text-slate-500">{n.rango}</span><span style:color={n.color}>{n.texto}</span><Estrellas valor={n.estrellas} tamano="text-[10px]" /></div>
						{/each}
					</div>
				</div>
				<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
					<label class="flex flex-col gap-1"><span class="text-xs font-bold text-slate-700">Notas del Evaluador</span><textarea bind:value={ev.notas_evaluador} rows="4" maxlength="1000" class="rounded-lg border border-slate-200 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" placeholder="Resumen del desempeño del colaborador…"></textarea></label>
					<label class="flex flex-col gap-1"><span class="text-xs font-bold text-slate-700"><i class="fas fa-circle-check text-emerald-600"></i> Fortalezas Destacadas</span><textarea bind:value={ev.fortalezas} rows="4" maxlength="1000" class="rounded-lg border border-slate-200 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" placeholder="Una fortaleza por línea…"></textarea></label>
					<label class="flex flex-col gap-1"><span class="text-xs font-bold text-slate-700"><i class="fas fa-circle-exclamation text-amber-500"></i> Aspectos a Mejorar</span><textarea bind:value={ev.aspectos_mejora} rows="4" maxlength="1000" class="rounded-lg border border-slate-200 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" placeholder="Un aspecto por línea…"></textarea></label>
				</div>
			{/snippet}
			{@render tarjeta('Evaluación Final', final)}
			{#snippet infoAdicional()}
				<dl class="flex flex-col gap-3 text-xs">
					{#each [['fa-user', 'Colaborador', nombreColab || '—', ev.puesto ?? ''], ['fa-user-tie', 'Evaluador', nombreUsuario(ev.id_evaluador) || '—', ''], ['fa-calendar', 'Fecha de Evaluación', fecha(ev.fecha_evaluacion), ''], ['fa-calendar-plus', 'Próxima Evaluación', fecha(ev.siguiente_evaluacion), '']] as [ic, t, v, s]}
						<div class="flex gap-2"><i class={`fas ${ic} w-4 text-slate-400 mt-0.5`}></i><div><dt class="text-slate-500">{t}</dt><dd class="font-semibold text-slate-800">{v}</dd>{#if s}<dd class="text-slate-500">{s}</dd>{/if}</div></div>
					{/each}
				</dl>
			{/snippet}
			{@render tarjeta('Información Adicional', infoAdicional)}
		</div>
{/snippet}

{#snippet bloqueRevision()}
	<!-- Revisión, aprobación y envío: en el diseño va debajo del Plan de Mejora (paso 5); el paso 6 lo repite. -->
		<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
			<div class="flex flex-col gap-4 min-w-0">
				{#snippet revision()}
					<p class="text-xs text-slate-500 -mt-2">Revisa el plan de mejora y añade tus comentarios antes de enviar la evaluación.</p>
					<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
						<label class="flex flex-col gap-1"><span class="text-xs font-bold text-slate-700">Comentarios del Evaluador</span><textarea bind:value={ev.comentario_evaluador} disabled={bloqueado} rows="6" maxlength="500" class="rounded-lg border border-slate-200 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" placeholder="Comentario general para el colaborador…"></textarea><span class="text-[10px] text-slate-400 text-right">{(ev.comentario_evaluador ?? '').length} / 500</span></label>
						<label class="flex flex-col gap-1"><span class="text-xs font-bold text-slate-700">Comentarios del Colaborador <span class="font-normal text-slate-400">(Opcional)</span></span><textarea bind:value={ev.comentario_colaborador} disabled={bloqueado} rows="6" maxlength="500" class="rounded-lg border border-slate-200 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" placeholder="Escribe tus comentarios sobre la evaluación y el plan de mejora…"></textarea><span class="text-[10px] text-slate-400 text-right">{(ev.comentario_colaborador ?? '').length} / 500</span></label>
						<div class="flex flex-col gap-2">
							<span class="text-xs font-bold text-slate-700">Historial de Revisiones</span>
							<ol class="flex flex-col gap-2 border-l-2 border-slate-100 pl-3">
								{#each ev.historial as h}
									<li class="relative text-xs"><span class="absolute -left-[17px] top-1 w-2.5 h-2.5 rounded-full bg-emerald-500"></span><div class="font-semibold text-slate-700">{h.evento}</div><div class="text-slate-400">{h.usuario} · {fechaHora(h.fecha)}</div></li>
								{:else}
									<li class="text-xs text-slate-400">Se registrará al guardar.</li>
								{/each}
								{#if ev.estado === 'borrador' || ev.estado === 'observada'}<li class="relative text-xs"><span class="absolute -left-[17px] top-1 w-2.5 h-2.5 rounded-full border-2 border-slate-300 bg-white"></span><div class="font-semibold text-slate-500">Pendiente de revisión RR. HH.</div><div class="text-slate-400">En espera</div></li>{/if}
							</ol>
						</div>
					</div>
				{/snippet}
				{@render tarjeta('Revisión y Aprobación', revision)}

				<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
						<h2 class="text-sm font-bold text-slate-800">Próximos pasos</h2>
						<div class="flex flex-col sm:flex-row items-stretch gap-2 text-xs">
							{#each [['1', 'Revisión RR. HH.', 'El equipo de RR. HH. revisará la evaluación y el plan de mejora.'], ['2', 'Aprobación', 'Una vez aprobada, la evaluación quedará registrada en el historial del colaborador.'], ['3', 'Seguimiento', 'Se dará seguimiento al cumplimiento del plan de mejora definido.']] as [n, t, d], i}
								<div class="flex-1 rounded-xl border border-slate-100 p-2"><div class="flex items-center gap-2 font-bold text-blue-700"><span class="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-[11px]">{n}</span>{t}</div><p class="text-slate-500 mt-1">{d}</p></div>
								{#if i < 2}<i class="fas fa-arrow-right self-center text-slate-300 hidden sm:block"></i>{/if}
							{/each}
						</div>
					</div>
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
						{#if ev.estado === 'en_revision' && puedeAprobar}
							<h2 class="text-sm font-bold text-slate-800">Revisión de RR. HH.</h2>
							<textarea bind:value={comentarioRevision} rows="3" class="rounded-lg border border-slate-200 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" placeholder="Comentario de la revisión (obligatorio para observar)…"></textarea>
							<div class="flex flex-wrap gap-2">
								<button type="button" disabled={revisando} onclick={() => revisar('aprobada')} class="flex-1 h-10 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60"><i class="fas fa-check"></i> Aprobar</button>
								<button type="button" disabled={revisando} onclick={() => revisar('observada')} class="flex-1 h-10 rounded-xl bg-amber-500 text-white text-sm font-semibold hover:bg-amber-600 disabled:opacity-60"><i class="fas fa-rotate-left"></i> Observar</button>
							</div>
						{:else if bloqueado}
							<h2 class="text-sm font-bold text-slate-800">Estado de la evaluación</h2>
							<span class={`self-start text-sm font-semibold px-3 py-1 rounded-full border ${ESTADOS_EVALUACION[ev.estado].clase}`}>{ESTADOS_EVALUACION[ev.estado].texto}</span>
							{#if ev.comentario_revision}<p class="text-xs text-slate-600"><b>Comentario de RR. HH.:</b> {ev.comentario_revision}</p>{/if}
						{:else}
							<h2 class="text-sm font-bold text-slate-800">Enviar Evaluación</h2>
							<p class="text-xs text-slate-500">Envía la evaluación a RR. HH. para su revisión y aprobación final.</p>
							<button type="button" disabled={guardando} onclick={() => (confirmarEnvio = true)} class="h-11 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-60 flex items-center justify-center gap-2"><i class="fas fa-paper-plane"></i> Enviar a Revisión</button>
							<p class="text-[11px] text-slate-400">Al enviar, no podrás editar la evaluación (salvo que RR. HH. la observe).</p>
						{/if}
					</div>
				</div>
			</div>
			<div class="flex flex-col gap-4 min-w-0">
				{#snippet infoEnvio()}
					<dl class="flex flex-col gap-2 text-xs">
						{#each [['Evaluador', nombreUsuario(ev.id_evaluador) || '—'], ['Colaborador', `${nombreColab || '—'}${ev.puesto ? ` · ${ev.puesto}` : ''}`], ['Fecha de Evaluación', fecha(ev.fecha_evaluacion)], ['Tipo de Evaluación', TIPOS_EVALUACION.find((t) => t.value === ev.tipo)?.label ?? ''], ['Periodo Evaluado', nombrePeriodo(ev.tipo, ev.periodo)], ['Competencias', puntajes.puntaje_competencias?.toFixed(1) ?? '—'], ['KPIs', puntajes.puntaje_kpis?.toFixed(1) ?? '—']] as [t, v]}
							<div class="flex justify-between gap-3"><dt class="text-slate-500">{t}</dt><dd class="text-right font-medium text-slate-800">{v}</dd></div>
						{/each}
						<div class="flex justify-between gap-3 border-t border-slate-100 pt-2"><dt class="font-semibold text-slate-700">Resultado Final</dt><dd class="text-right font-extrabold" style:color={nivelFinal?.color}>{puntajes.puntaje_final?.toFixed(1) ?? '—'} {nivelFinal ? `· ${nivelFinal.texto}` : ''}</dd></div>
					</dl>
					{#if !bloqueado}
						{@const listos = [1, 2, 3, 5].every((n) => !validarPaso(ev, n).length)}
						<div class={`rounded-lg px-3 py-2 text-xs ${listos ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}><i class={`fas ${listos ? 'fa-circle-check' : 'fa-triangle-exclamation'}`}></i> {listos ? 'La evaluación está lista para ser enviada a RR. HH. para su revisión.' : 'Faltan datos en algún paso antes de enviar.'}</div>
					{/if}
				{/snippet}
				{@render tarjeta('Información de Envío', infoEnvio)}
			</div>
		</div>
{/snippet}

{#snippet botonesAccion(posicion: 'arriba' | 'abajo')}
	<div class="flex flex-wrap items-center justify-end gap-2">
		<button type="button" onclick={cancelar} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50">Cancelar</button>
		{#if paso > 1}<button type="button" onclick={() => (paso -= 1)} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50">Atrás</button>{/if}
		{#if !bloqueado}
			{#if paso < 6}
				<button type="button" onclick={() => guardar(paso + 1)} disabled={guardando} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-60 flex items-center gap-2">
					{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if} Guardar y continuar <i class="fas fa-chevron-right text-xs"></i>
				</button>
			{:else if posicion === 'arriba'}
				<button type="button" onclick={() => guardar(null)} disabled={guardando} class="h-10 px-4 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-sm font-semibold hover:bg-blue-100 disabled:opacity-60">Guardar borrador</button>
			{/if}
		{:else if paso < 6}
			<button type="button" onclick={() => (paso += 1)} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 flex items-center gap-2">Siguiente <i class="fas fa-chevron-right text-xs"></i></button>
		{/if}
	</div>
{/snippet}

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<div class="flex-shrink-0 px-4 sm:px-6 py-4 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-3">
		<div class="min-w-0">
			<h1 class="font-bold text-slate-800 text-2xl leading-tight">{ev.id_evaluacion ? (bloqueado ? 'Evaluación' : 'Editar Evaluación') : 'Nueva Evaluación'}</h1>
			<p class="text-sm text-slate-500">
				<a href="/rrhh/evaluaciones" class="hover:underline">Evaluaciones de Desempeño</a> › {ev.id_evaluacion ? `${nombreColab || 'Evaluación'} · ${nombrePeriodo(ev.tipo, ev.periodo)}` : 'Nueva Evaluación'}
				{#if ev.id_evaluacion}<span class={`ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${ESTADOS_EVALUACION[ev.estado].clase}`}>{ESTADOS_EVALUACION[ev.estado].texto}</span>{/if}
			</p>
		</div>
		{#if !cargando}{@render botonesAccion('arriba')}{/if}
	</div>

	{#if cargando}
		<div class="flex-1 flex items-center justify-center py-24 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando…</span></div>
	{:else}
		<div class="p-4 sm:p-6 flex flex-col gap-4">
			<!-- Pasos -->
			<nav class="bg-white border border-slate-100 rounded-2xl shadow-sm px-3 py-3 overflow-x-auto" aria-label="Pasos de la evaluación">
				<ol class="flex items-center gap-2 min-w-[760px]">
					{#each PASOS as p, i}
						{@const hecho = p.n < paso || (bloqueado && p.n !== paso) || (p.n < ev.paso && p.n !== paso)}
						{@const actual = p.n === paso}
						<li class="flex items-center gap-2 flex-1 min-w-0">
							<button type="button" onclick={() => irAPaso(p.n)} disabled={!bloqueado && p.n > ev.paso} class="flex items-center gap-2 min-w-0 text-left disabled:cursor-default">
								<span class={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-sm font-bold border-2 ${actual ? 'bg-blue-600 border-blue-600 text-white' : hecho ? 'bg-emerald-500 border-emerald-500 text-white' : 'bg-white border-slate-200 text-slate-400'}`}>
									{#if hecho && !actual}<i class="fas fa-check text-xs"></i>{:else}{p.n}{/if}
								</span>
								<span class="min-w-0"><span class={`block text-xs font-semibold truncate ${actual ? 'text-blue-700' : 'text-slate-700'}`}>{p.titulo}</span><span class="block text-[10px] text-slate-400 truncate">{hecho && !actual ? 'Completado' : actual ? 'En progreso' : 'Pendiente'}</span></span>
							</button>
							{#if i < PASOS.length - 1}<span class="flex-1 h-px bg-slate-200 min-w-[12px]"></span>{/if}
						</li>
					{/each}
				</ol>
			</nav>

			{#if ev.estado === 'observada' && ev.comentario_revision}
				<div class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex gap-2"><i class="fas fa-triangle-exclamation mt-0.5"></i><span><b>Observada por RR. HH.:</b> {ev.comentario_revision}</span></div>
			{/if}
			{#if bloqueado}
				<div class="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-800 flex gap-2"><i class="fas fa-lock mt-0.5"></i><span>Esta evaluación está {ESTADOS_EVALUACION[ev.estado].texto.toLowerCase()}: solo lectura.{ev.estado === 'en_revision' && puedeAprobar ? ' Revísala en el paso 6 para aprobarla u observarla.' : ''}</span></div>
			{/if}

			<!-- Solo lectura si ya se envió; en el paso 6 cada campo se bloquea por separado (RR. HH. escribe su revisión ahí). -->
			<fieldset disabled={bloqueado && paso !== 6} class="contents">
				{#if paso === 1}
					<!-- Como en el diseño: datos (con los objetivos dentro) | información, escala y tipos; lado a lado desde 1024 px. -->
					<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
						<div class="flex flex-col gap-4 min-w-0">
							{#snippet datosGenerales()}
								<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
									<div class="flex flex-col gap-1 min-w-0">
										<span class={etiquetaCampo}>Colaborador *</span>
										{#if colaborador}
											<div class="flex items-center gap-3 rounded-xl border border-slate-200 p-2">
												<span class="w-12 h-12 rounded-full bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
													{#if colaborador.foto_url}<img src={toDriveThumbnailUrl(colaborador.foto_url, 100)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}<i class="fas fa-user text-slate-300"></i>{/if}
												</span>
												<div class="min-w-0 flex-1"><div class="text-sm font-bold text-slate-800 truncate">{nombreColab}</div><div class="text-[11px] text-slate-500 truncate">{colaborador.cargo ?? 'Sin cargo'}</div><div class="text-[11px] text-slate-400">Código {colaborador.pin}</div></div>
												{#if !bloqueado && !ev.id_evaluacion}<button type="button" onclick={() => elegirColaborador('')} class="text-slate-400 hover:text-rose-500 p-1" aria-label="Cambiar colaborador"><i class="fas fa-xmark"></i></button>{/if}
											</div>
										{:else}
											<SelectConSaldo value="" options={opcionesColaborador} placeholder="Busca al colaborador…" encabezadoNombre="Colaborador" onchange={elegirColaborador} />
										{/if}
									</div>
									<label class="flex flex-col gap-1"><span class={etiquetaCampo}>Puesto</span><InputConLista bind:value={() => ev.puesto ?? '', (v) => (ev.puesto = v)} opciones={OPCIONES_CARGO} maxlength={120} class={input} placeholder="Cargo del colaborador" ariaLabel="Puesto" /></label>
									<div class="flex flex-col gap-1"><span class={etiquetaCampo}>Área</span><SelectConSaldo value={ev.area ?? ''} options={AREAS_EVALUACION.map((a) => ({ value: a, label: a }))} placeholder="Elige el área" onchange={(v) => (ev.area = v)} disabled={bloqueado} /></div>
									<div class="flex flex-col gap-1 min-w-0"><span class={etiquetaCampo}>Proyecto / Obra</span><SelectConSaldo value={ev.id_centro_costo ? String(ev.id_centro_costo) : ''} options={opcionesCentro} placeholder="Elige el proyecto u obra" encabezadoNombre="Proyecto / Obra" onchange={elegirCentro} disabled={bloqueado} /></div>
									<div class="flex flex-col gap-1"><span class={etiquetaCampo}>Periodo de Evaluación</span><SelectConSaldo value={ev.periodo} options={opcionesPeriodoEv} onchange={elegirPeriodo} disabled={bloqueado || !!ev.id_evaluacion} /></div>
									<div class="flex flex-col gap-1"><span class={etiquetaCampo}>Tipo de Evaluación</span><SelectConSaldo value={ev.tipo} options={TIPOS_EVALUACION.map((t) => ({ value: t.value, label: t.label }))} onchange={elegirTipo} disabled={bloqueado || !!ev.id_evaluacion} /></div>
									<div class="flex flex-col gap-1 min-w-0"><span class={etiquetaCampo}>Evaluador (Jefe Directo) *</span><SelectConSaldo value={ev.id_evaluador ? String(ev.id_evaluador) : ''} options={usuarios} placeholder="Elige al evaluador" encabezadoNombre="Evaluador" onchange={(v) => (ev.id_evaluador = v ? Number(v) : null)} disabled={bloqueado} /></div>
									<label class="flex flex-col gap-1"><span class={etiquetaCampo}>Fecha de Evaluación *</span><input type="date" bind:value={ev.fecha_evaluacion} onchange={() => (ev.siguiente_evaluacion = siguienteSugerida(ev.tipo, ev.fecha_evaluacion))} class={input} /></label>
									<label class="flex flex-col gap-1"><span class={etiquetaCampo}>Siguiente Evaluación</span><input type="date" bind:value={ev.siguiente_evaluacion} class={input} /></label>
									<div class="flex flex-col gap-1 md:col-span-2">
										<span class={etiquetaCampo}>Duración del periodo evaluado</span>
										<div class="flex items-center gap-2"><input type="date" bind:value={ev.periodo_inicio} class={input} aria-label="Desde" /><span class="text-slate-400">–</span><input type="date" bind:value={ev.periodo_fin} class={input} aria-label="Hasta" /></div>
									</div>
									<div class="flex flex-col gap-1">
										<span class={etiquetaCampo}>Evaluación anterior{anterior ? ` (${nombrePeriodo(anterior.tipo, anterior.periodo)})` : ''}</span>
										<div class="h-10 flex items-center gap-3">
											{#if anterior?.puntaje_final != null}
												<span class={`text-sm font-bold px-2.5 py-1 rounded-lg border ${nivelDe(anterior.puntaje_final)?.clase}`}>{Math.round(anterior.puntaje_final)}%</span>
											{:else}<span class="text-sm text-slate-400">Sin evaluación anterior</span>{/if}
											{#if ev.id_personal}<a href={`/rrhh/evaluaciones/historial?personal=${ev.id_personal}`} class="text-xs text-blue-600 hover:underline">Ver historial</a>{/if}
										</div>
									</div>
								</div>
								<div class="rounded-xl border border-slate-100 bg-slate-50/40 p-3 flex flex-col gap-2">
									<h3 class="text-sm font-bold text-slate-800">Objetivos del Periodo</h3>
									{@render objetivos()}
								</div>
							{/snippet}
							{@render tarjeta('Datos Generales de la Evaluación', datosGenerales)}

							{#snippet objetivos()}
								<div class="rounded-xl border border-slate-100 bg-white divide-y divide-slate-100">
									{#each ev.objetivos as _, i}
										<div class="flex items-center gap-3 px-3 py-2">
											<i class="fas fa-grip-vertical text-slate-300 text-xs"></i>
											<span class="text-xs text-slate-400 w-4">{i + 1}</span>
											<input bind:value={ev.objetivos[i]} class="flex-1 min-w-0 text-sm bg-transparent focus:outline-none" aria-label={`Objetivo ${i + 1}`} />
											<button type="button" onclick={() => (ev.objetivos = ev.objetivos.filter((_, j) => j !== i))} class="text-slate-300 hover:text-rose-500" aria-label="Quitar objetivo"><i class="fas fa-trash-can text-xs"></i></button>
										</div>
									{:else}
										<p class="px-3 py-3 text-xs text-slate-400">Agrega los objetivos que se evaluarán en este periodo.</p>
									{/each}
								</div>
								{#if !bloqueado}
									<form class="flex gap-2" onsubmit={(e) => { e.preventDefault(); agregarObjetivo(); }}>
										<input bind:value={nuevoObjetivo} placeholder="Escribe un objetivo y presiona Agregar" class={input} />
										<button type="submit" class="h-10 px-3 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-sm font-semibold whitespace-nowrap hover:bg-blue-100"><i class="fas fa-plus"></i> Agregar</button>
									</form>
								{/if}
							{/snippet}
						</div>

						<div class="flex flex-col gap-4 min-w-0">
							{#snippet infoColab()}
								{#if colaborador}
									<dl class="flex flex-col gap-2 text-xs">
										{#each [
											['fa-calendar', 'Fecha de Ingreso', fecha(colaborador.fecha_ingreso)],
											['fa-hourglass-half', 'Antigüedad', antiguedad(colaborador.fecha_ingreso, hoy)],
											['fa-file-contract', 'Tipo de contrato', etiqueta(TODOS_REGIMENES, colaborador.regimen) || etiqueta(VINCULOS, vinculoDe(colaborador)) || '—'],
											['fa-clock', 'Jornada', colaborador.horario?.nombre ?? '—'],
											['fa-user-tie', 'Supervisor inmediato', nombreUsuario(colaborador.id_jefe_inmediato ?? null) || '—']
										] as [ic, t, v]}
											<div class="flex items-center gap-2"><i class={`fas ${ic} w-4 text-slate-400`}></i><dt class="flex-1 text-slate-500">{t}</dt><dd class="text-right text-slate-800 font-medium">{v}</dd></div>
										{/each}
									</dl>
								{:else}
									<p class="text-xs text-slate-400">Elige un colaborador para ver su información.</p>
								{/if}
							{/snippet}
							{@render tarjeta('Información del Colaborador', infoColab)}
							{@render tarjeta('Escala de Evaluación', escala)}
							{#snippet tiposEv()}
								{#each TIPOS_EVALUACION as t}
									<div class={`rounded-xl border p-3 flex gap-3 ${t.value === 'mensual' ? 'bg-emerald-50/60 border-emerald-100' : 'bg-violet-50/60 border-violet-100'} ${ev.tipo === t.value ? 'ring-2 ring-blue-300' : ''}`}>
										<i class={`fas ${t.value === 'mensual' ? 'fa-calendar-check text-emerald-600' : 'fa-calendar-days text-violet-600'} mt-0.5`}></i>
										<div><div class="text-xs font-bold text-slate-800">{t.label}</div><div class="text-[11px] text-slate-500">{t.descripcion}</div></div>
									</div>
								{/each}
							{/snippet}
							{@render tarjeta('Tipos de Evaluación', tiposEv)}
						</div>
					</div>
					<div class="rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-2 flex flex-wrap items-center justify-between gap-2">
						<span class="text-sm text-blue-800"><i class="fas fa-circle-info"></i> Completa los datos generales para continuar con la evaluación.</span>
						{@render botonesAccion('abajo')}
					</div>
				{:else if paso === 2}
					<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
						{#snippet competencias()}
							<p class="text-xs text-slate-500 -mt-2">Evalúe el desempeño del colaborador según las competencias requeridas para su puesto y proyecto.</p>
							{#each [{ tipo: 'tecnica', t: 'Competencias Técnicas' }, { tipo: 'blanda', t: 'Competencias Blandas' }] as g}
								<div class="flex flex-col">
									<h3 class="text-sm font-bold text-slate-800 mb-1.5">{g.t}</h3>
									<div class="rounded-lg border border-slate-100 overflow-hidden [&>div:last-child]:border-b-0">
									<div class="hidden md:grid grid-cols-[13rem_minmax(0,1fr)_12rem_2rem] gap-3 px-3 py-2 bg-slate-50 border-b border-slate-100 text-[11px] font-semibold text-slate-500"><span>Competencia</span><span>Descripción</span><span>Calificación</span><span></span></div>
									{#each ev.competencias as c, i (c.id_competencia)}
										{#if c.tipo === g.tipo}
											<div class="grid grid-cols-1 md:grid-cols-[13rem_minmax(0,1fr)_12rem_2rem] gap-x-3 gap-y-1 items-center px-3 py-2 border-b border-slate-100">
												<span class="flex items-center gap-2 text-sm font-medium text-slate-800"><i class={`fas ${c.icono ?? 'fa-circle-check'} text-blue-600 w-4 text-center`}></i>{c.nombre}</span>
												<span class="text-xs text-slate-500">{c.descripcion ?? ''}</span>
												<span class="flex items-center gap-2"><Estrellas valor={c.calificacion} onchange={bloqueado ? undefined : (v) => (ev.competencias[i].calificacion = v)} tamano="text-lg" etiqueta={c.nombre} /><span class="text-xs font-semibold text-slate-600 w-8 text-center border border-slate-200 rounded px-1">{c.calificacion ? c.calificacion.toFixed(1) : '—'}</span></span>
												<details class="relative">
													<summary class={`list-none cursor-pointer p-1 ${c.comentario ? 'text-blue-600' : 'text-slate-400 hover:text-blue-600'}`} title="Comentario"><i class="fas fa-comment-dots"></i></summary>
													<textarea bind:value={ev.competencias[i].comentario} rows="3" placeholder="Comentario sobre esta competencia…" class="absolute right-0 z-10 mt-1 w-64 rounded-lg border border-slate-200 bg-white p-2 text-xs shadow-lg focus:outline-none focus:ring-2 focus:ring-blue-200"></textarea>
												</details>
											</div>
										{/if}
									{/each}
									</div>
								</div>
							{/each}
							<div class="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800"><i class="fas fa-circle-info"></i> Califica cada competencia de 1 a 5 estrellas, donde 1 es Deficiente y 5 es Excelente.</div>
						{/snippet}
						{@render tarjeta('Competencias', competencias)}

						<div class="flex flex-col gap-4 min-w-0">
							{#snippet resumenComp()}
								{@const t = sumaCompetencias(ev.competencias, 'tecnica')}
								{@const b = sumaCompetencias(ev.competencias, 'blanda')}
								{@const pt = promedioCompetencias(ev.competencias, 'tecnica')}
								{@const pb = promedioCompetencias(ev.competencias, 'blanda')}
								{@const pg = promedioCompetencias(ev.competencias)}
								<div class="flex items-center gap-4">
									<Dona segmentos={[{ valor: t.suma, color: '#16a34a' }, { valor: b.suma, color: '#2563eb' }, { valor: t.maximo + b.maximo - t.suma - b.suma, color: '#e2e8f0' }]} centro={pg != null ? pg.toFixed(1) : '—'} subtitulo="Promedio General" size={130} />
									<div class="flex flex-col gap-2 text-xs">
										<div><span class="flex items-center gap-1.5 text-slate-600"><span class="w-2.5 h-2.5 rounded-full bg-green-600"></span>Técnicas <b class="text-slate-800 ml-1">{pt?.toFixed(1) ?? '—'}</b></span><span class="text-slate-400 ml-4">({t.suma} / {t.maximo})</span></div>
										<div><span class="flex items-center gap-1.5 text-slate-600"><span class="w-2.5 h-2.5 rounded-full bg-blue-600"></span>Blandas <b class="text-slate-800 ml-1">{pb?.toFixed(1) ?? '—'}</b></span><span class="text-slate-400 ml-4">({b.suma} / {b.maximo})</span></div>
									</div>
								</div>
							{/snippet}
							{@render tarjeta('Resumen de Competencias', resumenComp)}
							{#snippet guia()}
								<div class="flex flex-col gap-2">
									{#each GUIA_ESTRELLAS as g}
										<div class="flex items-start gap-2"><Estrellas valor={g.estrellas} tamano="text-xs" /><div><div class="text-xs font-semibold text-slate-700">{g.texto}</div><div class="text-[11px] text-slate-500">{g.descripcion}</div></div></div>
									{/each}
								</div>
							{/snippet}
							{@render tarjeta('Guía de Calificación', guia)}
							{#snippet comentarios()}
								<textarea bind:value={ev.comentarios_competencias} maxlength="500" rows="4" placeholder="Escriba aquí sus observaciones…" class="w-full rounded-lg border border-slate-200 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200"></textarea>
								<span class="text-[10px] text-slate-400 text-right -mt-2">{(ev.comentarios_competencias ?? '').length} / 500</span>
							{/snippet}
							{@render tarjeta('Comentarios Adicionales', comentarios)}
						</div>
					</div>
					{@render botonesAccion('abajo')}
				{:else if paso === 3}
					<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
						{#snippet kpis()}
							<p class="text-xs text-slate-500 -mt-2">Evalúe los resultados alcanzados por el colaborador según los indicadores definidos para su puesto y proyecto.</p>
							<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
								{#each [['Proyecto / Obra', centro ? `${centro.codigo} · ${centro.nombre}` : '—'], ['Área', ev.area ?? '—'], ['Periodo de Evaluación', nombrePeriodo(ev.tipo, ev.periodo)], ['Tipo de Evaluación', TIPOS_EVALUACION.find((t) => t.value === ev.tipo)?.label ?? '']] as [t, v]}
									<div class="flex flex-col gap-1 min-w-0"><span class={etiquetaCampo}>{t}</span><span class="h-10 flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700 truncate">{v}</span></div>
								{/each}
							</div>
							<div class="overflow-x-auto">
								<table class="w-full text-sm min-w-[860px]">
									<thead class="bg-slate-50 text-[11px] text-slate-500 [&_th]:font-semibold [&_th]:px-2 [&_th]:py-2 [&_th]:text-left"><tr><th class="w-6">#</th><th>Indicador / KPI</th><th>Descripción</th><th>Meta</th><th>Resultado</th><th>Cumplimiento</th><th>Puntaje (0-100)</th><th>Peso</th><th>Puntaje Ponderado</th></tr></thead>
									<tbody>
										{#each ev.kpis as k, i (k.id_kpi)}
											{@const c = cumplimientoKpi(k)}
											{@const e = estadoKpi(k)}
											<tr class="border-b border-slate-100">
												<td class="px-2 py-2 text-slate-400">{i + 1}</td>
												<td class="px-2 py-2 font-medium text-slate-800">{k.nombre}</td>
												<td class="px-2 py-2 text-xs text-slate-500">
													{k.descripcion ?? ''}
													{#if asistencia && esKpiAsistencia(k)}
														<div class="mt-1 text-[11px] text-slate-600">
															Según Asistencia: {asistencia.asistidos} de {asistencia.laborables} días ({asistencia.pct}%), {asistencia.tardanzas} tardanza{asistencia.tardanzas === 1 ? '' : 's'}.
															{#if k.resultado !== asistencia.pct}<button type="button" onclick={() => ponerResultado(i, String(asistencia!.pct))} class="font-semibold text-blue-600 hover:underline">Usar {asistencia.pct}%</button>{/if}
														</div>
													{/if}
												</td>
												<td class="px-2 py-2 text-slate-700">{k.meta}%</td>
												<td class="px-2 py-2"><span class="flex items-center gap-1"><input type="number" min="0" step="1" value={k.resultado ?? ''} oninput={(ev2) => ponerResultado(i, (ev2.currentTarget as HTMLInputElement).value)} class="w-16 h-8 rounded border border-slate-200 px-2 text-sm text-right focus:outline-none focus:ring-2 focus:ring-blue-200" aria-label={`Resultado ${k.nombre}`} />%</span></td>
												<td class="px-2 py-2"><span class="flex items-center gap-2"><span class="w-20 h-2 rounded-full bg-slate-100 overflow-hidden"><span class={`block h-full ${e ? ESTADOS_KPI[e].barra : ''}`} style:width={`${Math.min(100, c ?? 0)}%`}></span></span><span class="text-xs text-slate-600">{c != null ? `${c}%` : '—'}</span></span></td>
												<td class="px-2 py-2"><input type="number" min="0" max="100" value={k.puntaje ?? ''} oninput={(ev2) => ponerPuntaje(i, (ev2.currentTarget as HTMLInputElement).value)} class="w-16 h-8 rounded border border-slate-200 px-2 text-sm text-right focus:outline-none focus:ring-2 focus:ring-blue-200" aria-label={`Puntaje ${k.nombre}`} /></td>
												<td class="px-2 py-2 text-slate-700">{k.peso}%</td>
												<td class="px-2 py-2 font-semibold text-slate-800">{k.puntaje != null ? ponderadoKpi(k).toFixed(1) : '—'}</td>
											</tr>
										{/each}
										<tr class="bg-slate-50 font-bold text-slate-800"><td></td><td class="px-2 py-2" colspan="6">Total</td><td class={`px-2 py-2 ${totalPeso !== 100 ? 'text-amber-600' : ''}`}>{totalPeso}%</td><td class="px-2 py-2">{puntajes.puntaje_kpis?.toFixed(1) ?? '—'} / 100</td></tr>
									</tbody>
								</table>
							</div>
							{#if totalPeso !== 100}<p class="text-xs text-amber-700"><i class="fas fa-triangle-exclamation"></i> Los pesos suman {totalPeso}% (deberían sumar 100%): el puntaje se reparte entre los pesos registrados. Ajústalos en Objetivos (KPIs).</p>{/if}
						{/snippet}
						{@render tarjeta('KPIs e Indicadores del Periodo', kpis)}
						{#snippet resumenKpi()}
							<div class="flex flex-col items-center gap-3">
								<Dona segmentos={(['cumplido', 'parcial', 'no_cumplido'] as const).map((e) => ({ valor: conteoKpi[e], color: ESTADOS_KPI[e].color }))} centro={puntajes.puntaje_kpis?.toFixed(1) ?? '—'} subtitulo="Puntaje Total (0 - 100)" size={150} />
								<div class="w-full flex flex-col gap-1.5 text-xs">
									{#each ['cumplido', 'parcial', 'no_cumplido'] as const as e}
										<div class="flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-full" style:background-color={ESTADOS_KPI[e].color}></span><span class="flex-1 text-slate-600">{ESTADOS_KPI[e].texto} <span class="text-slate-400">({conteoKpi[e]} indicador{conteoKpi[e] === 1 ? '' : 'es'})</span></span><b class="text-slate-800">{ev.kpis.length ? Math.round((conteoKpi[e] / ev.kpis.length) * 100) : 0}%</b></div>
									{/each}
								</div>
								<div class="w-full flex items-center justify-between border-t border-slate-100 pt-2 text-sm"><span class="text-slate-600">Puntaje Ponderado Total</span><b class="text-emerald-700">{puntajes.puntaje_kpis?.toFixed(1) ?? '—'} / 100</b></div>
							</div>
						{/snippet}
						{@render tarjeta('Resumen de KPIs', resumenKpi)}
					</div>
					{@render bloqueFinal()}
					{@render botonesAccion('abajo')}
				{:else if paso === 4}
					{@render bloqueFinal()}
					{@render botonesAccion('abajo')}
				{:else if paso === 5}
					<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
						{#snippet plan()}
							<p class="text-xs text-slate-500 -mt-2">Define las acciones necesarias para fortalecer el desempeño del colaborador.</p>
							{#if ev.id_personal}
								<p class="rounded-lg bg-violet-50 border border-violet-100 px-3 py-2 text-[11px] text-violet-900"><i class="fas fa-lightbulb mr-1 text-violet-600"></i>Estas acciones (y los KPIs bajo su meta) aparecen como sugerencias en el <a href={`/rrhh/personal?ficha=${ev.id_personal}&seccion=plan`} class="font-semibold underline">plan de mejora de la ficha del trabajador</a>, donde se les pone indicador, meta y responsable, y se registra su avance.</p>
							{/if}
							<h3 class="text-xs font-bold text-slate-700">Objetivos de Desarrollo</h3>
							<div class="overflow-x-auto">
								<table class="w-full text-xs min-w-[980px]">
									<thead class="bg-slate-50 text-slate-500 [&_th]:font-semibold [&_th]:px-2 [&_th]:py-2 [&_th]:text-left"><tr><th class="w-6">#</th><th>Área de Mejora</th><th>Prioridad</th><th>Objetivo de Desarrollo</th><th>Acciones / Actividades</th><th>Responsable</th><th>Fecha Inicio</th><th>Fecha Límite</th><th>Recurso</th><th>Estado</th><th></th></tr></thead>
									<tbody>
										{#each ev.plan_mejora as a, i}
											<tr class="border-b border-slate-100 align-top">
												<td class="px-2 py-2 text-slate-400">{i + 1}</td>
												<td class="px-2 py-2"><input bind:value={ev.plan_mejora[i].area} class="w-32 h-8 rounded border border-slate-200 px-2" placeholder="Ej. Gestión de tiempo" /></td>
												<td class="px-2 py-2"><select bind:value={ev.plan_mejora[i].prioridad} class={`h-8 rounded border px-1 font-semibold ${PRIORIDADES[a.prioridad].clase}`}>{#each Object.entries(PRIORIDADES) as [v, p]}<option value={v}>{p.texto}</option>{/each}</select></td>
												<td class="px-2 py-2"><textarea bind:value={ev.plan_mejora[i].objetivo} rows="2" class="w-44 rounded border border-slate-200 px-2 py-1" placeholder="Qué debe lograr"></textarea></td>
												<td class="px-2 py-2"><textarea bind:value={ev.plan_mejora[i].acciones} rows="2" class="w-44 rounded border border-slate-200 px-2 py-1" placeholder="Una acción por línea"></textarea></td>
												<td class="px-2 py-2"><div class="w-40"><SelectConSaldo options={conActual(responsables, a.responsable)} value={a.responsable} onchange={(v) => (ev.plan_mejora[i].responsable = v)} disabled={bloqueado} placeholder="Elige a la persona" encabezadoNombre="Responsable" claseBoton="h-8 w-full rounded border border-slate-200 bg-white px-2 text-xs flex items-center gap-1 text-left" /></div></td>
												<td class="px-2 py-2"><input type="date" bind:value={ev.plan_mejora[i].fecha_inicio} class="h-8 rounded border border-slate-200 px-1" /></td>
												<td class="px-2 py-2"><input type="date" bind:value={ev.plan_mejora[i].fecha_limite} class="h-8 rounded border border-slate-200 px-1" /></td>
												<td class="px-2 py-2"><select bind:value={ev.plan_mejora[i].recurso} class="h-8 rounded border border-slate-200 px-1">{#each RECURSOS_MEJORA as r}<option value={r}>{r}</option>{/each}</select></td>
												<td class="px-2 py-2"><select bind:value={ev.plan_mejora[i].estado} class={`h-8 rounded border px-1 font-semibold ${ESTADOS_MEJORA[a.estado].clase}`}>{#each Object.entries(ESTADOS_MEJORA) as [v, s]}<option value={v}>{s.texto}</option>{/each}</select></td>
												<td class="px-2 py-2"><button type="button" onclick={() => (ev.plan_mejora = ev.plan_mejora.filter((_, j) => j !== i))} class="text-slate-300 hover:text-rose-500 p-1" aria-label="Quitar objetivo"><i class="fas fa-trash-can"></i></button></td>
											</tr>
										{:else}
											<tr><td colspan="11" class="px-2 py-4 text-center text-slate-400">Sin objetivos de desarrollo. Agrega el primero (opcional).</td></tr>
										{/each}
									</tbody>
								</table>
							</div>
							{#if !bloqueado}<button type="button" onclick={agregarAccion} class="self-start h-9 px-3 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100"><i class="fas fa-plus"></i> Agregar nuevo objetivo</button>{/if}
						{/snippet}
						{@render tarjeta('Plan de Mejora', plan)}
						{#snippet resumenPlan()}
							<div class="flex items-center gap-3">
								<Dona segmentos={[{ valor: conteoPrioridad.alta, color: PRIORIDADES.alta.color }, { valor: conteoPrioridad.media, color: PRIORIDADES.media.color }, { valor: conteoPrioridad.baja, color: PRIORIDADES.baja.color }, { valor: conteoPrioridad.completado, color: '#16a34a' }]} centro={String(ev.plan_mejora.length)} subtitulo="Objetivos" size={110} />
								<div class="flex flex-col gap-1.5 text-xs flex-1">
									{#each [['Alta Prioridad', conteoPrioridad.alta, PRIORIDADES.alta.color], ['Media Prioridad', conteoPrioridad.media, PRIORIDADES.media.color], ['Baja Prioridad', conteoPrioridad.baja, PRIORIDADES.baja.color], ['Completados', conteoPrioridad.completado, '#16a34a']] as [t, n, c]}
										<div class="flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-full" style:background-color={String(c)}></span><span class="flex-1 text-slate-600">{t}</span><b>{n}</b><span class="text-slate-400 w-10 text-right">({ev.plan_mejora.length ? Math.round((Number(n) / ev.plan_mejora.length) * 100) : 0}%)</span></div>
									{/each}
								</div>
							</div>
							<div class="border-t border-slate-100 pt-2 flex flex-col gap-1">
								<span class="text-xs font-semibold text-slate-700">Estado General del Plan</span>
								<div class="flex items-center gap-2"><span class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full bg-emerald-500" style:width={`${avancePlan}%`}></span></span><span class="text-xs font-semibold text-slate-600">{avancePlan}%</span></div>
								<span class="text-[11px] text-slate-500">{!ev.plan_mejora.length ? 'Sin objetivos' : avancePlan === 100 ? 'Completado' : 'En progreso'}</span>
							</div>
						{/snippet}
						{@render tarjeta('Resumen del Plan de Mejora', resumenPlan)}
					</div>
					<!-- Ya enviada: RR. HH. la revisa en el paso 6 (aquí todo está en solo lectura). -->
					{#if !bloqueado}{@render bloqueRevision()}{/if}
					{@render botonesAccion('abajo')}
				{:else}
					{@render bloqueRevision()}
					{@render botonesAccion('abajo')}
				{/if}
			</fieldset>

			<AccesosRapidos />
		</div>
	{/if}
</div>

<ConfirmModal
	open={confirmarEnvio}
	title="Enviar a revisión"
	message={`Se enviará la evaluación de ${nombreColab || 'este colaborador'} (${nombrePeriodo(ev.tipo, ev.periodo)}) a RR. HH. Ya no podrás editarla, salvo que RR. HH. la observe.`}
	confirmLabel="Enviar a Revisión"
	onConfirm={enviar}
	onClose={() => (confirmarEnvio = false)}
/>
