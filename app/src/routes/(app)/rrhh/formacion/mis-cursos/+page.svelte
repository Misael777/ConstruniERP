<script lang="ts">
	/**
	 * Recursos Humanos → Formación y Desarrollo → «Mis cursos» (diseño de la clienta, 22/12/2026): los cursos que
	 * CONSTRUNI asignó al usuario (su ficha de Personal) y, a la derecha, «Organizar curso»: horarios por día,
	 * actividades pendientes con fechas y materiales. ?curso=ID_AVANCE abre ese curso. Con ver_rrhh_formacion,
	 * ?persona=ID_PERSONAL muestra los de ese trabajador (y permite organizarlos por él).
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { interceptarEnlaceExterno } from '$lib/shared/enlaceExterno';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import ImagenPersonaje from '$lib/modules/rrhh/components/formacion/ImagenPersonaje.svelte';
	import EditarCursoModal from '$lib/modules/rrhh/components/formacion/EditarCursoModal.svelte';
	import FechaChip from '$lib/modules/rrhh/components/formacion/FechaChip.svelte';
	import SinFicha from '$lib/modules/rrhh/components/formacion/SinFicha.svelte';
	import VerCursosDe from '$lib/modules/rrhh/components/formacion/VerCursosDe.svelte';
	import { BTN_AZUL, TARJETA } from '$lib/modules/rrhh/components/formacion/estilos';
	import { INSIGNIA, MODALIDADES_CURSO, etiquetaDe } from '$lib/modules/rrhh/services/formacion.service';
	import {
		DIAS, ESTADOS_MIO, FRECUENCIAS, MAX_ACTIVIDADES, MAX_HORARIOS, actividadPropia, armarActividades, enMes, estadoMio, fechaMes, getMisCursos, guardarPlanificacion, horarioNuevo, opcionesMes, progreso,
		SinFichaError, type Actividad, type CursoMio, type Frecuencia, type Horario
	} from '$lib/modules/rrhh/services/formacionMisCursos.service';

	const hoy = hoyLima();
	const puedeEditarCurso = hasPermiso('ver_rrhh_formacion');
	let cargando = $state(true);
	let fallo = $state('');
	let cursos = $state.raw<CursoMio[]>([]);
	let elegido = $state<number | null>(Number(page.url.searchParams.get('curso')) || null);
	// De quién son los cursos: null = los propios. sinFicha: el usuario no tiene ficha de Personal enlazada.
	let persona = $state<number | null>(puedeEditarCurso ? Number(page.url.searchParams.get('persona')) || null : null);
	let sinFicha = $state(false);
	let personaPendiente = $state<number | null | undefined>(undefined); // cambio de trabajador con cambios sin guardar

	// Planificación del curso elegido (copia editable).
	let horarios = $state<Horario[]>([]);
	let actividades = $state<Actividad[]>([]);
	let inicial = '';
	let guardando = $state(false);
	let cambiarA = $state<number | null>(null); // curso al que se quiere pasar con cambios sin guardar
	let editarCurso = $state<number | null>(null);
	let panel = $state<HTMLElement>();
	// Selector de mes del encabezado: filtra las actividades por su fecha programada o límite.
	const MESES = opcionesMes(hoy);
	let mes = $state(hoy.slice(0, 7));
	let verHechas = $state(false);
	const SEL = 'h-9 w-full rounded-lg border border-slate-200 px-2.5 text-sm font-normal bg-white focus:ring-2 focus:ring-blue-200';
	const HORA = 'h-9 w-full min-w-0 rounded-lg border border-slate-200 px-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const visibles = $derived(actividades.map((a, i) => ({ a, i })).filter(({ a }) => (verHechas || !a.hecha_antes) && enMes(a, mes)));
	const hechasOcultas = $derived(actividades.filter((a) => a.hecha_antes).length);
	const otrosMeses = $derived(actividades.filter((a) => (verHechas || !a.hecha_antes) && !enMes(a, mes)).length);

	const actual = $derived(cursos.find((c) => c.id_avance === elegido) ?? null);
	const estadoPlan = () => JSON.stringify({ horarios, actividades });
	const hayCambios = () => !!actual && estadoPlan() !== inicial;

	async function cargar() {
		try {
			cursos = await getMisCursos(supabase, persona);
			if (!cursos.some((c) => c.id_avance === elegido)) elegido = cursos[0]?.id_avance ?? null;
			abrirPlan();
			fallo = '';
		} catch (err) {
			if (err instanceof SinFichaError) {
				sinFicha = true;
				cursos = [];
				fallo = '';
			} else fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	function verDe(id: number | null, confirmado = false) {
		if (id === persona) return;
		if (!confirmado && hayCambios()) return void (personaPendiente = id);
		persona = id;
		elegido = null;
		const u = new URL(page.url);
		u.searchParams.delete('curso');
		if (id) u.searchParams.set('persona', String(id));
		else u.searchParams.delete('persona');
		void goto(u, { replaceState: true, noScroll: true, keepFocus: true });
		cargando = true;
		void cargar();
	}

	function abrirPlan() {
		const c = cursos.find((x) => x.id_avance === elegido);
		horarios = c ? c.horarios.map((h) => ({ ...h })) : [];
		actividades = c ? armarActividades(c) : [];
		inicial = estadoPlan();
		verHechas = false;
	}
	function organizar(id: number) {
		if (id !== elegido && hayCambios()) return void (cambiarA = id);
		elegido = id;
		abrirPlan();
		if (window.matchMedia('(max-width: 1023px)').matches) panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	async function guardar() {
		if (!actual) return;
		guardando = true;
		try {
			await guardarPlanificacion(supabase, actual.id_avance, $state.snapshot(horarios), $state.snapshot(actividades));
			toast.success('Planificación guardada.');
			await cargar();
		} catch (err) {
			toast.error(`No se pudo guardar la planificación. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	const pctDe = (c: CursoMio) => progreso(c, c.id_avance === elegido ? actividades : armarActividades(c));
	const tonoLimite = (a: Actividad) => (a.hecha ? 'apagada' : a.fecha_limite && a.fecha_limite < hoy ? 'vencida' : 'limite');
	const esVideo = (u: string, n: string) => /youtu\.?be|vimeo|\.(mp4|mov|webm|avi|mkv)(\?|$)/i.test(`${u} ${n}`);
	const esPdf = (u: string, n: string) => /\.pdf(\?|$)/i.test(n) || /\.pdf(\?|$)/i.test(u);
	const materiales = $derived.by(() => {
		if (!actual) return [];
		const l = actual.curso.materiales.map((m) => ({ ...m, icono: esVideo(m.url, m.nombre) ? 'fa-circle-play' : esPdf(m.url, m.nombre) ? 'fa-file-pdf' : 'fa-paperclip' }));
		if (actual.curso.enlace) l.unshift({ nombre: esVideo(actual.curso.enlace, '') ? 'Video del curso' : 'Enlace del curso', url: actual.curso.enlace, icono: esVideo(actual.curso.enlace, '') ? 'fa-circle-play' : 'fa-link' });
		return l;
	});
</script>

<Marco titulo="Formación y Desarrollo" icono="fa-graduation-cap" subtitulo="Aprende, mejora y crece. Cada pequeño hábito te acerca a grandes metas." {cargando} {fallo} onReintentar={cargar}>
	{#snippet acciones()}
		{#if puedeEditarCurso}<VerCursosDe value={persona} onchange={(id) => verDe(id)} conPropios={!sinFicha} />{/if}
		<div class="w-48"><SelectConSaldo claseBoton="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 bg-white focus:ring-2 focus:ring-blue-200" options={MESES} value={mes} onchange={(v) => (mes = v)} /></div>
	{/snippet}
	{#if sinFicha && persona == null}
		<SinFicha onElegir={(id) => verDe(id)} />
	{:else if !cursos.length}
		<section class={`${TARJETA} px-6 py-14 text-center flex flex-col items-center gap-3`}>
			<i class="fas fa-graduation-cap text-4xl text-blue-200"></i>
			<p class="font-semibold text-slate-700">{persona ? 'Este trabajador no tiene cursos asignados' : 'Aún no tienes cursos asignados'}</p>
			<p class="text-sm text-slate-500 max-w-md">Cuando CONSTRUNI te asigne una ruta de capacitación, sus cursos aparecerán aquí para que los organices.</p>
		</section>
	{:else}
		<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-4 items-start">
			<!-- Cursos asignados -->
			<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-3`}>
				<h2 class="text-lg font-bold text-slate-800 flex items-center gap-2.5"><i class="fas fa-layer-group text-blue-600"></i>Cursos asignados por CONSTRUNI</h2>
				{#each cursos as c (c.id_avance)}
					{@const p = pctDe(c)}
					{@const e = ESTADOS_MIO[estadoMio(c, p.pct, hoy)]}
					<article class={`rounded-2xl border p-3 flex flex-col sm:flex-row gap-3 sm:gap-4 transition-colors ${c.id_avance === elegido ? 'border-blue-400 ring-1 ring-blue-200 bg-white shadow-sm' : 'border-slate-200 bg-white'}`}>
						<div class="w-full sm:w-44 h-40 sm:h-32 shrink-0 rounded-xl overflow-hidden bg-gradient-to-br from-blue-50 to-sky-100 flex items-center justify-center">
							{#if c.curso.imagen}<ImagenPersonaje url={c.curso.imagen} nombre={`Foto de ${c.curso.nombre}`} clase="w-full h-full object-cover" />{:else}<i class="fas fa-graduation-cap text-4xl text-blue-200"></i>{/if}
						</div>
						<div class="flex-1 min-w-0 flex flex-col gap-2">
							<h3 class="font-bold text-slate-800 leading-snug">{c.curso.nombre}</h3>
							<span class={`${INSIGNIA} self-start ${e.clase}`}><i class={`fas ${e.icono} mr-1.5`}></i>{e.texto}</span>
							<div class="flex items-center justify-between gap-2 flex-wrap">
								<div class="flex items-center gap-x-3 gap-y-1 flex-wrap text-xs text-slate-600">
									<span class="flex items-center gap-1.5"><i class="fas fa-laptop text-slate-400"></i>{etiquetaDe(MODALIDADES_CURSO, c.curso.modalidad)}</span>
									<span class="flex items-center gap-1.5 rounded-md bg-blue-50 text-blue-700 px-2 py-0.5 font-medium"><i class="far fa-calendar"></i>Vence {fechaMes(c.fecha_limite, true)}</span>
								</div>
								<div class="flex items-center gap-2 ml-auto">
									<button type="button" onclick={() => organizar(c.id_avance)} class="h-9 px-3 rounded-lg bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm" aria-label={`Organizar ${c.curso.nombre}`}><i class="far fa-calendar"></i>Organizar</button>
									{#if puedeEditarCurso}
										<button type="button" onclick={() => (editarCurso = c.curso.id_curso)} class="h-9 w-9 rounded-lg border border-blue-200 text-blue-600 hover:bg-blue-50" aria-label={`Editar el curso ${c.curso.nombre}`} title="Editar curso"><i class="fas fa-pen"></i></button>
									{/if}
								</div>
							</div>
							<div>
								<p class="text-sm text-slate-700"><span class="font-semibold">{p.total ? `${p.hechos} de ${p.total} módulos` : 'Avance'}</span> · <span class="font-bold">{p.pct}%</span></p>
								<div class="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full bg-emerald-500 transition-all" style={`width: ${p.pct}%`}></div></div>
							</div>
						</div>
					</article>
				{/each}
			</section>

			<!-- Organizar curso -->
			<section bind:this={panel} class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-4 scroll-mt-4`} aria-label="Organizar curso">
				<div class="flex items-start gap-3">
					<span class="w-10 h-10 shrink-0 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center"><i class="far fa-calendar text-lg"></i></span>
					<div class="min-w-0">
						<h2 class="text-lg font-bold text-slate-800 leading-tight">Organizar curso</h2>
						{#if actual}<p class="text-sm font-semibold text-blue-700 flex items-center gap-2 mt-1"><i class="fas fa-circle-play"></i><span class="break-words">{actual.curso.nombre}</span></p>{/if}
					</div>
				</div>
				{#if actual}
					{#if actual.bloqueada}
						<p class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800"><i class="fas fa-lock mr-1"></i>Este curso se habilita al aprobar el anterior de la ruta. Ya puedes planificarlo, pero aún no marcar actividades como hechas.</p>
					{/if}

					<!-- Horarios -->
					<div class="flex flex-col gap-2">
						<h3 class="text-sm font-bold text-slate-800">Horarios por día</h3>
						<div class="rounded-xl border border-slate-200 overflow-hidden">
							<div class="hidden sm:grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_7rem_7rem_2rem] gap-2 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
								<span>Día</span><span>Frecuencia</span><span>Desde</span><span>Hasta</span><span></span>
							</div>
							{#each horarios as h, i}
								<div class="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_7rem_7rem_2rem] gap-2 items-center px-3 py-2 border-t border-slate-100 first:border-t-0 sm:first:border-t">
									<SelectConSaldo claseBoton={SEL} options={DIAS} value={String(h.dia)} onchange={(v) => (h.dia = Number(v))} />
									<SelectConSaldo claseBoton={SEL} options={FRECUENCIAS} value={h.frecuencia} onchange={(v) => (h.frecuencia = v as Frecuencia)} />
									<input type="time" bind:value={h.desde} aria-label="Desde" class={HORA} />
									<div class="flex items-center gap-2 sm:contents">
										<input type="time" bind:value={h.hasta} aria-label="Hasta" class={HORA} />
										<button type="button" onclick={() => horarios.splice(i, 1)} class="w-8 h-8 shrink-0 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Quitar el horario ${i + 1}`}><i class="fas fa-xmark"></i></button>
									</div>
								</div>
							{:else}
								<p class="px-3 py-3 text-xs text-slate-500 border-t border-slate-100 sm:first:border-t">Aún no tienes horarios. Elige qué días y a qué hora avanzarás con el curso.</p>
							{/each}
						</div>
						<button type="button" disabled={horarios.length >= MAX_HORARIOS} onclick={() => horarios.push(horarioNuevo(((horarios.at(-1)?.dia ?? 0) % 7) + 1))} class="self-start h-8 px-1 rounded-lg text-sm font-semibold text-blue-600 hover:underline disabled:opacity-40 flex items-center gap-2"><i class="fas fa-plus"></i>Añadir horario</button>
					</div>

					<!-- Actividades pendientes -->
					<div class="flex flex-col gap-2">
						<div class="flex items-center justify-between gap-2 flex-wrap">
							<h3 class="text-sm font-bold text-slate-800">Actividades pendientes</h3>
							{#if hechasOcultas}
								<button type="button" onclick={() => (verHechas = !verHechas)} class="text-xs font-semibold text-slate-500 hover:text-blue-600">{verHechas ? 'Ocultar hechas' : `Ver hechas (${hechasOcultas})`}</button>
							{/if}
						</div>
						<div class="rounded-xl border border-slate-200 overflow-hidden">
							<div class="hidden sm:grid grid-cols-[1.25rem_minmax(0,1fr)_7.5rem_7.5rem_2rem] gap-2 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
								<span></span><span>Actividad</span><span>Fecha programada</span><span>Fecha límite</span><span></span>
							</div>
							{#each visibles as { a, i } (i)}
								<div class={`grid grid-cols-[1.25rem_minmax(0,1fr)_2rem] sm:grid-cols-[1.25rem_minmax(0,1fr)_7.5rem_7.5rem_2rem] gap-x-2 gap-y-1.5 items-center px-3 py-2 border-t border-slate-100 first:border-t-0 sm:first:border-t ${a.hecha ? 'bg-slate-50/60' : ''}`}>
									<input type="checkbox" bind:checked={a.hecha} disabled={actual.bloqueada && !a.hecha} class="w-4 h-4 accent-emerald-600" aria-label={`Marcar «${a.etiqueta || a.titulo || 'actividad'}» como hecha`} />
									{#if a.id_leccion != null}
										<span class={`text-sm text-slate-700 min-w-0 break-words ${a.hecha ? 'line-through text-slate-400' : ''}`}>{a.etiqueta}</span>
									{:else}
										<input bind:value={a.titulo} oninput={() => (a.etiqueta = a.titulo)} maxlength="150" placeholder="Nombre de la actividad" aria-label="Nombre de la actividad" class="h-8 w-full min-w-0 rounded-lg border border-slate-200 px-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200" />
									{/if}
									<div class="col-start-2 row-start-2 sm:row-start-auto sm:col-start-auto flex sm:contents gap-2">
										<FechaChip etiqueta="Fecha programada" value={a.fecha_programada} onchange={(v) => (a.fecha_programada = v)} tono={a.hecha ? 'apagada' : 'programada'} />
										<FechaChip etiqueta="Fecha límite" value={a.fecha_limite} onchange={(v) => (a.fecha_limite = v)} tono={tonoLimite(a)} max={actual.fecha_limite} />
									</div>
									{#if a.id_leccion == null}
										<button type="button" onclick={() => actividades.splice(i, 1)} class="row-start-1 col-start-3 sm:row-start-auto sm:col-start-auto w-8 h-8 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Quitar la actividad ${a.titulo || i + 1}`}><i class="fas fa-xmark"></i></button>
									{:else}
										<span class="row-start-1 col-start-3 sm:row-start-auto sm:col-start-auto"></span>
									{/if}
								</div>
							{:else}
								<p class="px-3 py-3 text-xs text-slate-500 border-t border-slate-100 sm:first:border-t">{actividades.length ? '¡Al día! No tienes actividades pendientes en este mes.' : 'Este curso no tiene lecciones registradas. Agrega tus propias actividades.'}</p>
							{/each}
						</div>
						<div class="flex items-center justify-between gap-2 flex-wrap">
							<button type="button" disabled={actividades.length >= MAX_ACTIVIDADES} onclick={() => actividades.push(actividadPropia())} class="h-8 px-1 rounded-lg text-sm font-semibold text-blue-600 hover:underline disabled:opacity-40 flex items-center gap-2"><i class="fas fa-plus"></i>Añadir actividad</button>
							{#if otrosMeses}
								<button type="button" onclick={() => (mes = '')} class="text-xs text-slate-500 hover:text-blue-600">{otrosMeses} en otros meses · <span class="font-semibold">Ver todas</span></button>
							{/if}
						</div>
						<p class="text-[11px] text-slate-400">Fecha límite del curso: {fechaMes(actual.fecha_limite, true)}.</p>
					</div>

					<!-- Materiales -->
					<div class="flex items-center gap-x-3 gap-y-2 flex-wrap border-t border-slate-100 pt-4">
						<h3 class="text-sm font-bold text-slate-800 mr-2">Materiales</h3>
						{#each materiales as m, k}
							{#if k}<span class="text-slate-300" aria-hidden="true">|</span>{/if}
							<a href={m.url} target="_blank" rel="noopener noreferrer" onclick={(ev) => interceptarEnlaceExterno(ev, m.url)} class="text-sm font-medium text-blue-600 hover:underline flex items-center gap-1.5 min-w-0"><i class={`fas ${m.icono}`}></i><span class="truncate max-w-[14rem]">{m.nombre}</span></a>
						{:else}
							<span class="text-xs text-slate-500">Este curso no tiene materiales.</span>
						{/each}
					</div>

					<button type="button" onclick={() => !guardando && void guardar()} disabled={guardando} class={`${BTN_AZUL} h-12 text-base rounded-xl`}>{#if guardando}<i class="fas fa-spinner fa-spin"></i>{:else}<i class="far fa-calendar-check"></i>{/if}Guardar planificación</button>
				{:else}
					<p class="text-sm text-slate-500">Elige un curso con «Organizar».</p>
				{/if}
			</section>
		</div>
	{/if}
</Marco>

<ConfirmModal
	open={cambiarA != null}
	title="Cambios sin guardar"
	message="Tienes cambios sin guardar en la planificación de este curso. ¿Descartarlos y abrir el otro curso?"
	confirmLabel="Descartar"
	onConfirm={() => { elegido = cambiarA; cambiarA = null; abrirPlan(); }}
	onClose={() => (cambiarA = null)}
/>

<ConfirmModal
	open={personaPendiente !== undefined}
	title="Cambios sin guardar"
	message="Tienes cambios sin guardar en la planificación de este curso. ¿Descartarlos y ver los cursos de otra persona?"
	confirmLabel="Descartar"
	onConfirm={() => { const id = personaPendiente ?? null; personaPendiente = undefined; verDe(id, true); }}
	onClose={() => (personaPendiente = undefined)}
/>

{#if editarCurso != null}
	<EditarCursoModal idCurso={editarCurso} onClose={() => (editarCurso = null)} onGuardado={() => void cargar()} />
{/if}
