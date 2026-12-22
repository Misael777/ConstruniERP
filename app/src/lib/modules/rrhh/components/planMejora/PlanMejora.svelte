<script lang="ts">
	/**
	 * Ficha del trabajador → Plan de mejora (diseño de la clienta, 22/12/2026). Un plan por mes: "Definición del plan"
	 * (objetivos, sugerencias de Evaluaciones y Desempeño, revisión y aprobación) y "Seguimiento y avance"
	 * (avance por objetivo, registro de mediciones con evidencia e historial). La base valida permisos y reglas.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { isAdmin } from '$lib/stores/permisos.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import BajaModales, { type AccionBaja } from '$lib/modules/rrhh/components/formacion/BajaModales.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import ObjetivoModal from './ObjetivoModal.svelte';
	import MedicionModal from './MedicionModal.svelte';
	import {
		ESTADOS_OBJETIVO,
		ESTADOS_PLAN,
		ORIGENES,
		PRIORIDADES,
		TOPE_OBJETIVOS,
		avanceGeneral,
		avanceObjetivo,
		cambiarEstadoPlan,
		comentarPlan,
		conUnidad,
		continuarObjetivos,
		eliminarPlanPermanente,
		estadoObjetivo,
		faltantesEnvio,
		fechaCorta,
		fechaLarga,
		getIndicadores,
		getPlanesTrabajador,
		getResponsables,
		getSugerencias,
		guardarPlan,
		historialObjetivo,
		iconoObjetivo,
		nombrePeriodo,
		objetivoVacio,
		periodoDe,
		proximaRevision,
		quitarMedicion,
		sumarMeses,
		textoPlazo,
		ultimaMedicion,
		valorActual,
		type EventoPlan,
		type Medicion,
		type Objetivo,
		type PersonaPlan,
		type Plan,
		type Sugerencia
	} from '$lib/modules/rrhh/services/planMejora.service';

	let {
		idPersonal,
		nombre,
		documento,
		periodoInicial = null,
		sucio = $bindable(false)
	}: {
		idPersonal: number;
		nombre: string;
		documento: string;
		periodoInicial?: string | null;
		/** Hay objetivos sin guardar (la ficha avisa antes de cerrarse). */
		sucio?: boolean;
	} = $props();

	const hoy = hoyLima();
	const BTN = 'h-10 px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-50 disabled:opacity-50';
	const BTN_NARANJA = 'h-10 px-4 rounded-xl bg-orange-500 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-orange-600 shadow-sm shadow-orange-500/20 disabled:opacity-50';
	const BTN_AZUL = 'h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-blue-700 shadow-sm disabled:opacity-50';
	const TARJETA = 'bg-white border border-slate-200 rounded-2xl min-w-0';

	let cargando = $state(true);
	let error = $state('');
	let planes = $state<Plan[]>([]);
	let eliminados = $state<Plan[]>([]);
	let verEliminados = $state(false);
	let responsables = $state<PersonaPlan[]>([]);
	let indicadores = $state<{ nombre: string; unidad: string; detalle: string }[]>([]);
	let sugerencias = $state<Sugerencia[]>([]);
	let puedeEditar = $state(false);
	let puedeAprobar = $state(false);
	let miPersonal = $state<number | null>(null);
	// svelte-ignore state_referenced_locally
	let periodo = $state(periodoInicial && /^\d{4}-\d{2}$/.test(periodoInicial) ? periodoInicial : periodoDe(hoy));
	let tab = $state<'definicion' | 'seguimiento'>('definicion');

	/** Objetivos en edición (copia local) y su versión guardada, para saber si hay cambios. */
	let objs = $state<Objetivo[]>([]);
	let base = $state('[]');
	/** Plan nuevo de este mes que aún no se guarda. */
	let creando = $state(false);
	const plan = $derived(planes.find((p) => p.periodo === periodo) ?? null);
	const haySinGuardar = $derived(JSON.stringify(objs) !== base || (creando && !plan));
	$effect(() => {
		sucio = haySinGuardar;
	});
	const editable = $derived(puedeEditar && (creando ? !plan : !!plan && (plan.estado === 'borrador' || plan.estado === 'observado')));
	const estadoVisible = $derived(plan?.estado ?? (creando ? 'borrador' : null));

	async function cargar() {
		error = '';
		try {
			const [p, ed, ap, yo] = await Promise.all([
				getPlanesTrabajador(supabase, idPersonal),
				supabase.rpc('fn_plan_mejora_puede_editar', { p_personal: idPersonal }),
				supabase.rpc('fn_plan_mejora_puede_aprobar', { p_personal: idPersonal }),
				supabase.rpc('fn_plan_mejora_mi_personal')
			]);
			planes = p;
			puedeEditar = !!ed.data;
			puedeAprobar = !!ap.data;
			miPersonal = (yo.data as number | null) ?? null;
			if (verEliminados) eliminados = await getPlanesTrabajador(supabase, idPersonal, true);
			reiniciarObjs();
		} catch (err) {
			error = describeError(err);
		} finally {
			cargando = false;
		}
	}
	onMount(async () => {
		await cargar();
		try {
			[responsables, indicadores] = await Promise.all([getResponsables(supabase), getIndicadores(supabase)]);
			sugerencias = await getSugerencias(supabase, idPersonal, responsables);
		} catch (err) {
			toast.error(`No se pudieron cargar las listas del plan. ${describeError(err)}`);
		}
	});
	function reiniciarObjs() {
		const p = planes.find((x) => x.periodo === periodo);
		objs = p ? structuredClone($state.snapshot(p.objetivos)) as Objetivo[] : [];
		base = JSON.stringify(objs);
		creando = false;
		if (!seleccionado || !objs.some((o) => o.id_objetivo === seleccionado)) seleccionado = objs[0]?.id_objetivo ?? null;
	}

	// ── Periodo ──
	const opcionesPeriodo = $derived.by(() => {
		const actual = periodoDe(hoy);
		const meses = new Set<string>([...planes.map((p) => p.periodo), periodo]);
		for (let i = -6; i <= 3; i++) meses.add(sumarMeses(actual, i));
		return [...meses].sort((a, b) => b.localeCompare(a)).map((m) => {
			const p = planes.find((x) => x.periodo === m);
			return { value: m, label: nombrePeriodo(m), detalle: p ? `${ESTADOS_PLAN[p.estado].texto} · ${p.objetivos.length} objetivos` : 'Sin plan' };
		});
	});
	let cambioPendiente = $state<string | null>(null);
	function elegirPeriodo(v: string) {
		if (v === periodo) return;
		if (haySinGuardar) return void (cambioPendiente = v);
		periodo = v;
		reiniciarObjs();
	}
	/** Plan anterior más reciente con objetivos sin cumplir, para continuarlos en este mes. */
	const anterior = $derived(planes.filter((p) => p.periodo < periodo).sort((a, b) => b.periodo.localeCompare(a.periodo))[0] ?? null);
	const pendientesAnterior = $derived(anterior ? continuarObjetivos(anterior, periodo) : []);
	function crear(continuar: boolean) {
		creando = true;
		objs = continuar ? pendientesAnterior : [];
		base = '[]';
	}

	// ── Objetivos ──
	let modalObj = $state<{ objetivo: Objetivo; nuevo: boolean; indice: number | null; soloLectura: boolean } | null>(null);
	function agregar(desde?: Sugerencia) {
		if (objs.length >= TOPE_OBJETIVOS) return void toast.error(`Un plan admite como máximo ${TOPE_OBJETIVOS} objetivos.`);
		const o: Objetivo = { ...objetivoVacio(periodo), ...(desde?.objetivo ?? {}), mediciones: [] };
		if (desde) {
			o.origen = desde.origen;
			o.origen_clave = desde.clave;
		}
		modalObj = { objetivo: o, nuevo: true, indice: null, soloLectura: false };
	}
	const abrir = (i: number) => (modalObj = { objetivo: objs[i], nuevo: false, indice: i, soloLectura: !editable });
	function objetivoListo(o: Objetivo) {
		if (!modalObj) return;
		if (modalObj.indice == null) objs = [...objs, o];
		else objs = objs.map((x, i) => (i === modalObj!.indice ? o : x));
		modalObj = null;
	}
	let porQuitar = $state<number | null>(null);
	function quitarObjetivo() {
		if (porQuitar == null) return;
		objs = objs.filter((_, i) => i !== porQuitar);
		porQuitar = null;
	}
	/** Sugerencias que aún no están en el plan (ni en otro plan vigente del trabajador). */
	const usadas = $derived(new Set([...objs, ...planes.flatMap((p) => p.objetivos)].map((o) => o.origen_clave).filter(Boolean)));
	const sugerenciasLibres = $derived(sugerencias.filter((s) => !usadas.has(s.clave)));
	let verSugerencias = $state(false);
	let menuObj = $state<number | null>(null);

	// ── Guardar / enviar / revisar ──
	let guardando = $state(false);
	async function guardar(enviar: boolean) {
		if (enviar) {
			const f = faltantesEnvio(objs);
			if (f.length) return void toast.error(`Para enviar falta: ${f.join('; ')}.`);
		}
		guardando = true;
		try {
			const id = await guardarPlan(supabase, plan?.id_plan ?? null, idPersonal, periodo, objs);
			if (enviar) await cambiarEstadoPlan(supabase, id, 'enviar');
			toast.success(enviar ? 'Plan enviado a revisión.' : 'Borrador guardado.');
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
			await cargar().catch(() => {});
		} finally {
			guardando = false;
		}
	}
	function descartar() {
		reiniciarObjs();
	}
	async function aprobar() {
		if (!plan) return;
		guardando = true;
		try {
			await cambiarEstadoPlan(supabase, plan.id_plan, 'aprobar');
			toast.success('Plan aprobado. Ya se puede registrar el avance.');
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
	const TEXTO_ACCION = {
		observar: { titulo: 'Observar el plan', boton: 'Observar', ayuda: 'Escribe qué hay que corregir. El plan vuelve a quien lo preparó.', obligatorio: true, ok: 'Plan observado.' },
		reabrir: { titulo: 'Reabrir el plan', boton: 'Reabrir', ayuda: 'El plan vuelve a borrador para cambiar sus objetivos. Los avances registrados se conservan. Escribe el motivo.', obligatorio: true, ok: 'Plan reabierto.' },
		cerrar: { titulo: 'Cerrar el plan', boton: 'Cerrar plan', ayuda: 'Ya no se registran avances. Puedes dejar un comentario final (opcional).', obligatorio: false, ok: 'Plan cerrado.' }
	} as const;
	let conComentario = $state<{ accion: keyof typeof TEXTO_ACCION; texto: string } | null>(null);
	async function confirmarAccion() {
		if (!plan || !conComentario) return;
		const t = TEXTO_ACCION[conComentario.accion];
		if (t.obligatorio && !conComentario.texto.trim()) return void toast.error('Escribe el comentario.');
		guardando = true;
		try {
			await cambiarEstadoPlan(supabase, plan.id_plan, conComentario.accion, conComentario.texto);
			toast.success(t.ok);
			conComentario = null;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
	let comentario = $state('');
	async function comentar() {
		if (!plan || !comentario.trim()) return;
		try {
			await comentarPlan(supabase, plan.id_plan, comentario);
			comentario = '';
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	let verRevision = $state(false);
	let menuPlan = $state(false);
	let accionBaja = $state<AccionBaja | null>(null);
	function darDeBaja() {
		if (!plan) return;
		const p = plan;
		menuPlan = false;
		accionBaja = { tipo: 'baja', rotulo: `el plan de mejora de ${nombrePeriodo(p.periodo)}`, ejecutar: () => cambiarEstadoPlan(supabase, p.id_plan, 'baja') };
	}
	async function alternarEliminados() {
		verEliminados = !verEliminados;
		if (verEliminados) {
			try {
				eliminados = await getPlanesTrabajador(supabase, idPersonal, true);
			} catch (err) {
				toast.error(describeError(err));
			}
		}
	}

	const EVENTOS: Record<EventoPlan['tipo'], { texto: string; icono: string; clase: string }> = {
		creado: { texto: 'Plan creado', icono: 'fa-plus', clase: 'bg-slate-100 text-slate-500' },
		enviado: { texto: 'Enviado a revisión', icono: 'fa-paper-plane', clase: 'bg-blue-50 text-blue-600' },
		aprobado: { texto: 'Aprobado', icono: 'fa-check', clase: 'bg-emerald-50 text-emerald-600' },
		observado: { texto: 'Observado', icono: 'fa-rotate-left', clase: 'bg-rose-50 text-rose-600' },
		reabierto: { texto: 'Reabierto', icono: 'fa-lock-open', clase: 'bg-amber-50 text-amber-600' },
		cerrado: { texto: 'Cerrado', icono: 'fa-flag-checkered', clase: 'bg-slate-100 text-slate-600' },
		baja: { texto: 'Dado de baja', icono: 'fa-trash-can', clase: 'bg-slate-100 text-slate-500' },
		restaurado: { texto: 'Restaurado', icono: 'fa-rotate', clase: 'bg-slate-100 text-slate-600' },
		comentario: { texto: 'Comentario', icono: 'fa-comment', clase: 'bg-violet-50 text-violet-600' }
	};
	const textoRevision = $derived.by(() => {
		if (!plan || creando) return { texto: 'Pendiente de envío', clase: 'bg-orange-50 text-orange-700 border-orange-200' };
		if (plan.estado === 'borrador') return { texto: 'Pendiente de envío', clase: 'bg-orange-50 text-orange-700 border-orange-200' };
		if (plan.estado === 'en_revision') return { texto: 'En revisión de RR. HH.', clase: ESTADOS_PLAN.en_revision.clase };
		if (plan.estado === 'observado') return { texto: 'Observado: corregir y reenviar', clase: ESTADOS_PLAN.observado.clase };
		return { texto: `${ESTADOS_PLAN[plan.estado].texto}${plan.aprobado_por ? ` por ${plan.aprobado_por}` : ''}`, clase: ESTADOS_PLAN[plan.estado].clase };
	});
	const cuando = (t: string) => new Date(t).toLocaleString('es-PE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

	// ── Seguimiento ──
	let seleccionado = $state<number | null>(null);
	const objetivoSel = $derived(objs.find((o) => o.id_objetivo === seleccionado) ?? null);
	const estados = $derived(objs.map((o) => estadoObjetivo(o, hoy)));
	const resumen = $derived({
		avance: avanceGeneral(objs),
		progreso: estados.filter((e) => e === 'en_progreso').length,
		riesgo: estados.filter((e) => e === 'en_riesgo' || e === 'vencido').length,
		cumplidos: estados.filter((e) => e === 'cumplido').length,
		corte: objs.flatMap((o) => o.mediciones.map((m) => m.fecha)).sort().at(-1) ?? null
	});
	const seguimientoActivo = $derived(plan?.estado === 'aprobado');
	const puedeMedir = (o: Objetivo) => seguimientoActivo && !!o.id_objetivo && (puedeEditar || (miPersonal != null && o.id_responsable === miPersonal));
	let medir = $state<Objetivo | null>(null);
	let medicionPorQuitar = $state<Medicion | null>(null);
	async function quitarAvance() {
		if (!medicionPorQuitar) return;
		try {
			await quitarMedicion(supabase, medicionPorQuitar.id_medicion);
			toast.success('Avance quitado.');
			medicionPorQuitar = null;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}

	const persona = (id: number | null) => responsables.find((r) => r.id_personal === id) ?? null;
	const iniciales = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]?.toUpperCase()).join('');
</script>

{#snippet avatar(id: number | null, tam = 'w-9 h-9')}
	{@const p = persona(id)}
	{#if p?.foto_url}
		<img src={p.foto_url} alt="" class={`${tam} rounded-full object-cover shrink-0 border border-slate-200`} />
	{:else}
		<span class={`${tam} rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center shrink-0`}>{p ? iniciales(p.nombre) : '?'}</span>
	{/if}
{/snippet}

{#snippet insignia(e: { texto: string; clase: string })}
	<span class={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${e.clase}`}>{e.texto}</span>
{/snippet}

{#snippet barra(valor: number, color: string)}
	<div class="h-2 rounded-full bg-slate-100 overflow-hidden"><div class={`h-full rounded-full ${color}`} style:width={`${valor}%`}></div></div>
{/snippet}

<div class="flex flex-col gap-4 min-w-0">
	<!-- Encabezado: título, estado, mes -->
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-center gap-2 min-w-0">
			<h3 class="text-xl font-bold text-slate-800">Plan de mejora</h3>
			{#if estadoVisible && !verEliminados}{@render insignia(ESTADOS_PLAN[estadoVisible])}{/if}
		</div>
		<div class="flex items-center gap-2">
			{#if isAdmin()}
				<button type="button" onclick={alternarEliminados} class={`h-10 px-3 rounded-xl border text-xs font-semibold ${verEliminados ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}>
					<i class={`fas ${verEliminados ? 'fa-arrow-left' : 'fa-trash-can'} mr-1`}></i>{verEliminados ? 'Volver' : 'Ver eliminados'}
				</button>
			{/if}
			{#if !verEliminados}
				<div class="w-48"><SelectConSaldo options={opcionesPeriodo} value={periodo} onchange={elegirPeriodo} encabezadoNombre="Mes" /></div>
				{#if plan && (puedeEditar || puedeAprobar)}
					<div class="relative">
						<button type="button" onclick={() => (menuPlan = !menuPlan)} class="w-10 h-10 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50" aria-label="Más acciones del plan"><i class="fas fa-ellipsis-vertical"></i></button>
						{#if menuPlan}
							<div class="absolute right-0 top-11 z-20 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-sm">
								{#if puedeAprobar && plan.estado === 'aprobado'}<button type="button" onclick={() => { menuPlan = false; conComentario = { accion: 'cerrar', texto: '' }; }} class="w-full text-left px-3 py-2 hover:bg-slate-50"><i class="fas fa-flag-checkered w-5 text-slate-500"></i>Cerrar plan</button>{/if}
								{#if puedeAprobar && (plan.estado === 'aprobado' || plan.estado === 'cerrado')}<button type="button" onclick={() => { menuPlan = false; conComentario = { accion: 'reabrir', texto: '' }; }} class="w-full text-left px-3 py-2 hover:bg-slate-50"><i class="fas fa-lock-open w-5 text-slate-500"></i>Reabrir para editar</button>{/if}
								{#if puedeEditar}<button type="button" onclick={darDeBaja} class="w-full text-left px-3 py-2 hover:bg-rose-50 text-rose-600"><i class="fas fa-trash-can w-5"></i>Dar de baja el plan</button>{/if}
							</div>
						{/if}
					</div>
				{/if}
			{/if}
		</div>
	</div>

	{#if cargando}
		<div class="py-16 text-center text-slate-400"><i class="fas fa-spinner fa-spin mr-2"></i>Cargando plan de mejora…</div>
	{:else if error}
		<div class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">No se pudo cargar el plan de mejora. {error}</div>
	{:else if verEliminados}
		<!-- Planes dados de baja (solo administrador) -->
		<div class={`${TARJETA} p-4 flex flex-col gap-2`}>
			<div class="flex items-center gap-2"><h4 class="font-bold text-slate-800">Planes eliminados</h4><span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">Solo administradores</span></div>
			{#each eliminados as p (p.id_plan)}
				<div class="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
					<span class="flex-1 min-w-0 text-sm"><b>{nombrePeriodo(p.periodo)}</b> · {p.objetivos.length} objetivos · estaba {ESTADOS_PLAN[p.estado_previo ?? 'borrador'].texto.toLowerCase()}</span>
					<button type="button" onclick={() => (accionBaja = { tipo: 'restaurar', rotulo: `el plan de ${nombrePeriodo(p.periodo)}`, ejecutar: () => cambiarEstadoPlan(supabase, p.id_plan, 'restaurar') })} class="h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"><i class="fas fa-rotate mr-1"></i>Restaurar</button>
					<button type="button" onclick={() => (accionBaja = { tipo: 'eliminar', rotulo: `el plan de ${nombrePeriodo(p.periodo)}`, detalle: 'Se borran sus objetivos, avances e historial.', ejecutar: () => eliminarPlanPermanente(supabase, p.id_plan) })} class="h-8 px-3 rounded-lg border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50"><i class="fas fa-trash-can mr-1"></i>Eliminar permanentemente</button>
				</div>
			{:else}
				<p class="text-sm text-slate-400 py-4 text-center">No hay planes eliminados.</p>
			{/each}
		</div>
	{:else if !plan && !creando}
		<!-- Sin plan este mes -->
		<div class="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 flex flex-col items-center text-center gap-3">
			<span class="w-12 h-12 rounded-2xl bg-orange-50 text-orange-500 flex items-center justify-center text-xl"><i class="fas fa-bullseye"></i></span>
			<h4 class="font-bold text-slate-800">No hay plan de mejora para {nombrePeriodo(periodo)}</h4>
			{#if puedeEditar}
				<p class="text-sm text-slate-500 max-w-md">Define objetivos medibles, su responsable y su plazo. RR. HH. lo revisa y, una vez aprobado, se registra el avance.</p>
				<div class="flex flex-wrap justify-center gap-2">
					<button type="button" onclick={() => crear(false)} class={BTN_NARANJA}><i class="fas fa-plus"></i>Crear plan</button>
					{#if pendientesAnterior.length && anterior}
						<button type="button" onclick={() => crear(true)} class={BTN}><i class="fas fa-forward"></i>Continuar {pendientesAnterior.length} pendiente{pendientesAnterior.length === 1 ? '' : 's'} de {nombrePeriodo(anterior.periodo)}</button>
					{/if}
				</div>
			{:else}
				<p class="text-sm text-slate-500 max-w-md">Lo prepara el jefe inmediato o RR. HH.</p>
			{/if}
		</div>
	{:else}
		<!-- Pestañas -->
		<div class="flex gap-6 border-b border-slate-200 text-sm">
			{#each [['definicion', 'Definición del plan'], ['seguimiento', 'Seguimiento y avance']] as [v, t]}
				<button type="button" onclick={() => (tab = v as typeof tab)} class={`pb-2 -mb-px border-b-2 font-semibold ${tab === v ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>{t}</button>
			{/each}
		</div>

		{#if tab === 'definicion'}
			{#if plan?.estado === 'observado'}
				{@const obs = [...plan.eventos].reverse().find((e) => e.tipo === 'observado')}
				<div class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><i class="fas fa-rotate-left mr-1"></i><b>Observado por RR. HH.:</b> {obs?.comentario ?? ''}</div>
			{/if}
			<div class="flex flex-wrap items-center justify-between gap-2">
				<h4 class="text-lg font-bold text-slate-800 flex items-center gap-2">Objetivos de desarrollo <span class="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">{objs.length}</span></h4>
				{#if editable}<button type="button" onclick={() => agregar()} class={BTN_AZUL}><i class="fas fa-plus"></i>Agregar objetivo</button>{/if}
			</div>

			{#if editable && sugerenciasLibres.length}
				<div class="rounded-xl border border-violet-200 bg-violet-50/50">
					<button type="button" onclick={() => (verSugerencias = !verSugerencias)} class="w-full flex items-center gap-2 px-4 py-2.5 text-left text-sm">
						<i class="fas fa-lightbulb text-violet-600"></i>
						<span class="flex-1 font-semibold text-violet-900">Sugerencias de las evaluaciones ({sugerenciasLibres.length})</span>
						<i class={`fas ${verSugerencias ? 'fa-chevron-up' : 'fa-chevron-down'} text-xs text-violet-500`}></i>
					</button>
					{#if verSugerencias}
						<ul class="px-4 pb-3 flex flex-col gap-1.5">
							{#each sugerenciasLibres as s (s.clave)}
								<li class="flex items-center gap-2 rounded-lg bg-white border border-violet-100 px-3 py-2">
									<span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">{s.titulo}</span><span class="block text-[11px] text-slate-500 truncate">{s.detalle}</span></span>
									<button type="button" onclick={() => agregar(s)} class="h-8 px-3 rounded-lg border border-violet-200 text-xs font-semibold text-violet-700 hover:bg-violet-50 shrink-0"><i class="fas fa-plus mr-1"></i>Agregar</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			{/if}

			<div class="flex flex-col gap-3">
				{#each objs as o, i (o.id_objetivo ?? `n${i}`)}
					<div class={`${TARJETA} p-3 sm:p-4 grid grid-cols-1 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 md:items-center`}>
						<button type="button" onclick={() => abrir(i)} class="flex items-start gap-3 text-left min-w-0">
							<span class="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><i class={`fas ${iconoObjetivo(o)} text-lg`}></i></span>
							<span class="min-w-0">
								<span class="block font-bold text-slate-800 leading-tight">{o.objetivo}</span>
								<span class="inline-flex mt-1">{@render insignia({ texto: `Prioridad: ${PRIORIDADES[o.prioridad].texto}`, clase: PRIORIDADES[o.prioridad].clase })}</span>
								{#if o.accion}<span class="block text-xs text-slate-600 mt-1 line-clamp-2"><b>Acción:</b> {o.accion}</span>{/if}
								{#if o.origen !== 'manual'}<span class="block text-[10px] text-violet-600 mt-0.5"><i class="fas fa-link mr-1"></i>{ORIGENES[o.origen]}</span>{/if}
							</span>
						</button>
						<div class="text-sm md:border-l md:border-slate-100 md:pl-4 min-w-0">
							<div class="text-slate-600"><b class="font-semibold text-slate-700">Al inicio:</b> {conUnidad(o.valor_inicial, o.unidad)}</div>
							<div class="font-bold text-blue-700">Meta: {conUnidad(o.meta, o.unidad)}</div>
							<div class="text-[11px] text-slate-400 truncate" title={o.indicador}>{o.indicador}</div>
						</div>
						<div class="flex items-center gap-2.5 md:border-l md:border-slate-100 md:pl-4 min-w-0">
							{@render avatar(o.id_responsable)}
							<div class="min-w-0">
								<div class="text-[10px] text-slate-400">Responsable del seguimiento</div>
								<div class="text-sm font-semibold text-slate-800 truncate">{persona(o.id_responsable)?.nombre ?? 'Sin responsable'}</div>
								<div class="text-[11px] text-slate-500">Plazo: {textoPlazo(o.fecha_inicio, o.fecha_limite)}</div>
							</div>
						</div>
						<div class="relative justify-self-end">
							{#if editable}
								<button type="button" onclick={() => (menuObj = menuObj === i ? null : i)} class="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Acciones del objetivo"><i class="fas fa-ellipsis"></i></button>
								{#if menuObj === i}
									<div class="absolute right-0 top-9 z-20 w-44 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-sm">
										<button type="button" onclick={() => { menuObj = null; abrir(i); }} class="w-full text-left px-3 py-2 hover:bg-slate-50"><i class="fas fa-pen w-5 text-slate-500"></i>Editar</button>
										<button type="button" disabled={o.mediciones.length > 0} title={o.mediciones.length ? 'Tiene avances registrados' : ''} onclick={() => { menuObj = null; porQuitar = i; }} class="w-full text-left px-3 py-2 hover:bg-rose-50 text-rose-600 disabled:opacity-40"><i class="fas fa-trash-can w-5"></i>Quitar</button>
									</div>
								{/if}
							{/if}
						</div>
					</div>
				{:else}
					<p class="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-400">{editable ? 'Sin objetivos. Usa «Agregar objetivo» o una sugerencia.' : 'Sin objetivos.'}</p>
				{/each}
			</div>

			<!-- Revisión y aprobación -->
			<div class={TARJETA}>
				<button type="button" onclick={() => (verRevision = !verRevision)} class="w-full flex items-center gap-3 px-4 py-3 text-left">
					<span class="w-9 h-9 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center shrink-0"><i class="fas fa-file-signature"></i></span>
					<span class="flex-1 min-w-0"><span class="block text-sm font-bold text-slate-800">Revisión y aprobación</span><span class="block text-[11px] text-slate-500">Comentarios e historial.</span></span>
					{@render insignia(textoRevision)}
					<i class={`fas ${verRevision ? 'fa-chevron-up' : 'fa-chevron-down'} text-xs text-slate-400`}></i>
				</button>
				{#if verRevision}
					<div class="border-t border-slate-100 px-4 py-3 flex flex-col gap-3">
						{#if plan}
							<ol class="flex flex-col gap-2">
								{#each plan.eventos as e (e.id_evento)}
									<li class="flex items-start gap-2.5 text-xs">
										<span class={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${EVENTOS[e.tipo].clase}`}><i class={`fas ${EVENTOS[e.tipo].icono} text-[10px]`}></i></span>
										<span class="min-w-0"><b class="text-slate-700">{EVENTOS[e.tipo].texto}</b> · {e.usuario ?? '—'} · <span class="text-slate-400">{cuando(e.created_at)}</span>{#if e.comentario}<span class="block text-slate-600 mt-0.5">{e.comentario}</span>{/if}</span>
									</li>
								{/each}
							</ol>
							<div class="flex gap-2">
								<input class="h-10 flex-1 min-w-0 rounded-xl border border-slate-200 px-3 text-sm" bind:value={comentario} maxlength="1000" placeholder="Escribe un comentario…" onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), comentar())} />
								<button type="button" onclick={comentar} disabled={!comentario.trim()} class={BTN}><i class="fas fa-comment"></i><span class="hidden sm:inline">Comentar</span></button>
							</div>
							{#if puedeAprobar && plan.estado === 'en_revision'}
								<div class="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
									<button type="button" onclick={() => (conComentario = { accion: 'observar', texto: '' })} disabled={guardando} class={BTN}><i class="fas fa-rotate-left text-rose-500"></i>Observar</button>
									<button type="button" onclick={aprobar} disabled={guardando} class="h-10 px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700 disabled:opacity-50"><i class="fas fa-check"></i>Aprobar plan</button>
								</div>
							{/if}
						{:else}
							<p class="text-xs text-slate-500">El historial empieza al guardar el plan.</p>
						{/if}
					</div>
				{/if}
			</div>

			{#if editable || (puedeAprobar && plan?.estado === 'en_revision')}
				<div class="sticky bottom-0 -mx-4 sm:-mx-6 -mb-4 sm:-mb-6 px-4 sm:px-6 py-3 bg-white border-t border-slate-100 flex flex-wrap items-center justify-end gap-2 z-10">
					{#if editable}
						<button type="button" onclick={descartar} disabled={guardando || !haySinGuardar} class={BTN}>Cancelar</button>
						<button type="button" onclick={() => guardar(false)} disabled={guardando} class={BTN}>{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if}Guardar borrador</button>
						<button type="button" onclick={() => guardar(true)} disabled={guardando || !objs.length} class={BTN_NARANJA}><i class="fas fa-paper-plane"></i>{plan?.estado === 'observado' ? 'Reenviar a revisión' : 'Enviar a revisión'}</button>
					{:else}
						<span class="text-xs text-slate-500 mr-auto">Revisa los objetivos y decide.</span>
						<button type="button" onclick={() => (verRevision = true)} class={BTN}><i class="fas fa-file-signature"></i>Ir a la revisión</button>
					{/if}
				</div>
			{/if}
		{:else}
			<!-- Seguimiento y avance -->
			{#if !seguimientoActivo}
				<div class="rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm text-blue-900"><i class="fas fa-circle-info mr-1 text-blue-600"></i>
					{plan?.estado === 'cerrado' ? 'El plan está cerrado: el avance queda como se registró.' : 'El avance se registra cuando RR. HH. aprueba el plan.'}
				</div>
			{/if}
			<div class={`${TARJETA} p-4 flex flex-col gap-2`}>
				<div class="flex flex-wrap items-center gap-x-6 gap-y-2">
					<div class="text-sm font-bold text-slate-800">Avance general <span class="text-blue-700">{resumen.avance}%</span></div>
					<div class="text-xs text-slate-600"><b>{objs.length} objetivos</b> · <span class="text-blue-700">{resumen.progreso} en progreso</span> · <span class="text-amber-700">{resumen.riesgo} en riesgo</span>{#if resumen.cumplidos} · <span class="text-emerald-700">{resumen.cumplidos} cumplidos</span>{/if}</div>
					<div class="text-xs text-slate-500 sm:ml-auto"><i class="fas fa-calendar mr-1"></i>{resumen.corte ? `Corte al ${fechaLarga(resumen.corte)}` : 'Sin avances registrados'}</div>
				</div>
				{@render barra(resumen.avance, 'bg-blue-600')}
			</div>

			<div class="flex flex-col gap-3">
				{#each objs as o, i (o.id_objetivo ?? `n${i}`)}
					{@const est = estados[i]}
					{@const av = avanceObjetivo(o)}
					<div
						role="button"
						tabindex="0"
						onclick={() => (seleccionado = o.id_objetivo ?? null)}
						onkeydown={(e) => e.key === 'Enter' && (seleccionado = o.id_objetivo ?? null)}
						class={`${TARJETA} p-3 sm:p-4 grid grid-cols-1 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_auto] gap-3 md:items-center cursor-pointer ${seleccionado === o.id_objetivo ? 'ring-2 ring-blue-300 border-blue-300' : ''}`}
					>
						<div class="flex items-start gap-3 min-w-0">
							<span class="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><i class={`fas ${iconoObjetivo(o)} text-lg`}></i></span>
							<div class="min-w-0">
								<div class="font-bold text-slate-800 leading-tight">{o.objetivo}</div>
								<div class="flex items-center gap-2 mt-1">{@render avatar(o.id_responsable, 'w-7 h-7')}<span class="min-w-0"><span class="block text-[10px] text-slate-400">Responsable del seguimiento</span><span class="block text-xs font-semibold text-slate-700 truncate">{persona(o.id_responsable)?.nombre ?? '—'}</span></span></div>
							</div>
						</div>
						<div class="min-w-0">
							<div class="text-[11px] text-slate-500 truncate mb-1" title={o.indicador}>{o.indicador}</div>
							<div class="grid grid-cols-3 text-center text-xs">
								<div><div class="text-slate-400">Al inicio</div><div class="font-bold text-slate-700 tabular-nums">{conUnidad(o.valor_inicial, o.unidad === '%' ? '%' : '')}</div></div>
								<div class="border-x border-slate-100"><div class="text-slate-400">Actual</div><div class="font-bold text-blue-700 tabular-nums">{conUnidad(valorActual(o), o.unidad === '%' ? '%' : '')}</div></div>
								<div><div class="text-slate-400">Meta</div><div class="font-bold text-slate-700 tabular-nums">{conUnidad(o.meta, o.unidad === '%' ? '%' : '')}</div></div>
							</div>
						</div>
						<div class="min-w-0 flex flex-col gap-1">
							<div class="flex items-center justify-between text-xs"><span class="text-slate-500">Avance</span><b class="tabular-nums">{av}%</b></div>
							{@render barra(av, ESTADOS_OBJETIVO[est].barra)}
							<span class="self-start">{@render insignia(ESTADOS_OBJETIVO[est])}</span>
						</div>
						<div class="justify-self-end">
							{#if puedeMedir(o)}
								<button type="button" onclick={(e) => { e.stopPropagation(); medir = o; }} class="h-9 px-3 rounded-xl border border-blue-200 text-blue-700 text-xs font-semibold hover:bg-blue-50 whitespace-nowrap"><i class="fas fa-plus mr-1"></i>Registrar</button>
							{/if}
						</div>
					</div>
				{:else}
					<p class="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-400">Sin objetivos.</p>
				{/each}
			</div>

			{#if objetivoSel}
				{@const puntos = historialObjetivo(objetivoSel)}
				{@const prox = proximaRevision(objetivoSel)}
				<div class={`${TARJETA} p-4 flex flex-col gap-3`}>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h4 class="text-sm font-bold text-slate-800">Historial · {objetivoSel.indicador}</h4>
						<span class={`text-xs ${avanceObjetivo(objetivoSel) < 100 && prox < hoy ? 'text-amber-700 font-semibold' : 'text-slate-500'}`}><i class="fas fa-calendar mr-1"></i>{avanceObjetivo(objetivoSel) >= 100 ? 'Meta alcanzada' : prox < hoy ? `Revisión atrasada desde el ${fechaLarga(prox)}` : `Próxima revisión: ${fechaLarga(prox)}`}</span>
					</div>
					<div class="overflow-x-auto">
						<ol class="flex items-start gap-0 min-w-max pb-1">
							{#each puntos as h, k (h.fecha + k)}
								{@const ultimo = k === puntos.length - 1}
								<li class="flex items-start">
									<div class="flex flex-col items-center w-36">
										<span class={`w-4 h-4 rounded-full border-2 ${ultimo ? 'bg-blue-600 border-blue-600' : 'bg-white border-blue-400'}`}></span>
										<div class={`mt-2 w-32 rounded-xl border px-2 py-2 text-center ${ultimo ? 'border-blue-300 bg-blue-50' : 'border-slate-200 bg-white'}`}>
											<div class="text-[11px] text-slate-500">{fechaCorta(h.fecha)}</div>
											<div class="text-xs font-bold text-slate-800 leading-tight">{conUnidad(h.valor, objetivoSel.unidad)}</div>
											<div class="text-[11px] text-blue-700 font-semibold">{h.avance}%</div>
											{#if h.medicion?.evidencia_url}<a href={h.medicion.evidencia_url} target="_blank" rel="noopener noreferrer" class="text-[11px] text-blue-600 hover:underline"><i class="fas fa-file-pdf mr-0.5"></i>Ver PDF</a>{/if}
											{#if h.medicion?.comentario}<div class="text-[10px] text-slate-500 line-clamp-2" title={h.medicion.comentario}>{h.medicion.comentario}</div>{/if}
											{#if h.medicion && puedeMedir(objetivoSel)}<button type="button" onclick={() => (medicionPorQuitar = h.medicion)} class="text-[10px] text-slate-400 hover:text-rose-600"><i class="fas fa-xmark mr-0.5"></i>Quitar</button>{/if}
											{#if !h.medicion}<div class="text-[10px] text-slate-400">Al inicio</div>{/if}
										</div>
									</div>
									{#if !ultimo}<span class="h-0.5 w-6 bg-blue-200 mt-2"></span>{/if}
								</li>
							{/each}
						</ol>
					</div>
					{#if ultimaMedicion(objetivoSel)}<p class="text-[10px] text-slate-400">Última medición por {ultimaMedicion(objetivoSel)?.usuario ?? '—'}.</p>{/if}
				</div>
			{/if}
		{/if}
	{/if}
</div>

<ObjetivoModal
	inicial={modalObj ? { objetivo: modalObj.objetivo, nuevo: modalObj.nuevo } : null}
	{nombre}
	{responsables}
	{indicadores}
	soloLectura={modalObj?.soloLectura ?? false}
	onGuardar={objetivoListo}
	onClose={() => (modalObj = null)}
/>
<MedicionModal objetivo={medir} {hoy} {documento} onListo={async () => { medir = null; await cargar(); }} onClose={() => (medir = null)} />
<ModalBase open={!!conComentario} titulo={conComentario ? TEXTO_ACCION[conComentario.accion].titulo : ''} icono="fa-file-signature" ancho="max-w-md" {guardando} textoGuardar={conComentario ? TEXTO_ACCION[conComentario.accion].boton : ''} onClose={() => (conComentario = null)} onGuardar={confirmarAccion}>
	{#if conComentario}
		<p class="text-sm text-slate-600">{TEXTO_ACCION[conComentario.accion].ayuda}</p>
		<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="3" maxlength="1000" bind:value={conComentario.texto} placeholder={TEXTO_ACCION[conComentario.accion].obligatorio ? 'Obligatorio' : 'Opcional'}></textarea>
	{/if}
</ModalBase>
<ConfirmModal open={porQuitar != null} title="Quitar objetivo" message={porQuitar != null ? `Se quitará «${objs[porQuitar]?.objetivo}» del plan. El cambio se guarda al pulsar «Guardar borrador».` : ''} confirmLabel="Quitar" danger onConfirm={quitarObjetivo} onClose={() => (porQuitar = null)} />
<ConfirmModal open={!!medicionPorQuitar} title="Quitar avance" message={medicionPorQuitar ? `Se quitará el avance del ${medicionPorQuitar.fecha.split('-').reverse().join('/')}.` : ''} confirmLabel="Quitar" danger onConfirm={quitarAvance} onClose={() => (medicionPorQuitar = null)} />
<ConfirmModal
	open={!!cambioPendiente}
	title="Cambios sin guardar"
	message="Hay cambios en los objetivos que no se guardaron. ¿Cambiar de mes y descartarlos?"
	confirmLabel="Descartar y cambiar"
	danger
	onConfirm={() => { periodo = cambioPendiente!; cambioPendiente = null; reiniciarObjs(); }}
	onClose={() => (cambioPendiente = null)}
/>
<BajaModales bind:accion={accionBaja} onListo={cargar} />
