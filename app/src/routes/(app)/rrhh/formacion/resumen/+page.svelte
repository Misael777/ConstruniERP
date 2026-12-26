<script lang="ts">
	/**
	 * Recursos Humanos → Formación y Desarrollo → «Resumen»: de un vistazo, cómo va el trabajador con sus cursos
	 * (avance, el curso para continuar, actividades del mes y horarios de estudio). Los mismos datos de «Mis cursos».
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import SinFicha from '$lib/modules/rrhh/components/formacion/SinFicha.svelte';
	import VerCursosDe from '$lib/modules/rrhh/components/formacion/VerCursosDe.svelte';
	import { supabase } from '$lib/supabaseClient';
	import { describeError } from '$lib/shared/describeError';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import ImagenPersonaje from '$lib/modules/rrhh/components/formacion/ImagenPersonaje.svelte';
	import { TARJETA } from '$lib/modules/rrhh/components/formacion/estilos';
	import { INSIGNIA } from '$lib/modules/rrhh/services/formacion.service';
	import { DIAS, ESTADOS_MIO, FRECUENCIAS, armarActividades, enMes, estadoMio, fechaMes, getMisCursos, SinFichaError, opcionesMes, progreso, type CursoMio } from '$lib/modules/rrhh/services/formacionMisCursos.service';

	const hoy = hoyLima();
	const MESES = opcionesMes(hoy);
	let mes = $state(hoy.slice(0, 7));
	let cargando = $state(true);
	let fallo = $state('');
	let cursos = $state.raw<CursoMio[]>([]);
	// De quién (solo con ver_rrhh_formacion): null = los propios. sinFicha: el usuario no tiene ficha de Personal enlazada.
	const puedeVerOtros = hasPermiso('ver_rrhh_formacion');
	let persona = $state<number | null>(puedeVerOtros ? Number(page.url.searchParams.get('persona')) || null : null);
	let sinFicha = $state(false);

	async function cargar() {
		try {
			cursos = await getMisCursos(supabase, persona);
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

	function verDe(id: number | null) {
		if (id === persona) return;
		persona = id;
		const u = new URL(page.url);
		if (id) u.searchParams.set('persona', String(id));
		else u.searchParams.delete('persona');
		void goto(u, { replaceState: true, noScroll: true, keepFocus: true });
		cargando = true;
		void cargar();
	}

	const filas = $derived(cursos.map((c) => { const acts = armarActividades(c); const p = progreso(c, acts); return { c, acts, p, estado: estadoMio(c, p.pct, hoy) }; }));
	const kpis = $derived({
		asignados: filas.length,
		enCurso: filas.filter((f) => f.estado === 'en_curso').length,
		completados: filas.filter((f) => f.estado === 'completado').length,
		avance: filas.length ? Math.round(filas.reduce((s, f) => s + f.p.pct, 0) / filas.length) : 0
	});
	// Para continuar: el curso en marcha (o por iniciar) con más avance.
	const continuar = $derived(filas.filter((f) => f.estado === 'en_curso' || f.estado === 'por_iniciar').sort((a, b) => b.p.pct - a.p.pct || a.c.fecha_limite.localeCompare(b.c.fecha_limite))[0] ?? null);
	const proximas = $derived(
		filas
			.filter((f) => f.estado !== 'completado')
			.flatMap((f) => f.acts.filter((a) => !a.hecha && (a.fecha_programada || a.fecha_limite) && enMes(a, mes)).map((a) => ({ a, curso: f.c })))
			.sort((x, y) => (x.a.fecha_programada ?? x.a.fecha_limite ?? '').localeCompare(y.a.fecha_programada ?? y.a.fecha_limite ?? ''))
	);
	const semana = $derived(
		DIAS.map((d) => ({
			dia: d.label,
			bloques: filas
				.filter((f) => f.estado !== 'completado')
				.flatMap((f) => f.c.horarios.filter((h) => String(h.dia) === d.value).map((h) => ({ ...h, curso: f.c.curso.nombre })))
				.sort((a, b) => a.desde.localeCompare(b.desde))
		})).filter((d) => d.bloques.length)
	);
	const frec = (v: string) => FRECUENCIAS.find((f) => f.value === v)?.label ?? v;
	const KPIS = [
		{ k: 'asignados', texto: 'Cursos asignados', icono: 'fa-layer-group', clase: 'bg-blue-50 text-blue-600' },
		{ k: 'enCurso', texto: 'En curso', icono: 'fa-circle-play', clase: 'bg-emerald-50 text-emerald-600' },
		{ k: 'completados', texto: 'Completados', icono: 'fa-circle-check', clase: 'bg-sky-50 text-sky-600' },
		{ k: 'avance', texto: 'Avance general', icono: 'fa-chart-line', clase: 'bg-orange-50 text-orange-600', sufijo: '%' }
	] as const;
</script>

<Marco titulo="Formación y Desarrollo" icono="fa-graduation-cap" subtitulo="Aprende, mejora y crece. Cada pequeño hábito te acerca a grandes metas." {cargando} {fallo} onReintentar={cargar}>
	{#snippet acciones()}
		{#if puedeVerOtros}<VerCursosDe value={persona} onchange={verDe} conPropios={!sinFicha} />{/if}
		<div class="w-48"><SelectConSaldo claseBoton="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 bg-white focus:ring-2 focus:ring-blue-200" options={MESES} value={mes} onchange={(v) => (mes = v)} /></div>
	{/snippet}
	{#if sinFicha && persona == null}
		<SinFicha onElegir={verDe} />
	{:else}
	<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
		{#each KPIS as t}
			<div class={`${TARJETA} p-4 flex items-center gap-3`}>
				<span class={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${t.clase}`}><i class={`fas ${t.icono}`}></i></span>
				<div class="min-w-0">
					<p class="text-2xl font-bold text-slate-800 leading-none">{kpis[t.k]}{'sufijo' in t ? t.sufijo : ''}</p>
					<p class="text-xs text-slate-500 mt-1">{t.texto}</p>
				</div>
			</div>
		{/each}
	</div>

	{#if !cursos.length}
		<section class={`${TARJETA} px-6 py-14 text-center flex flex-col items-center gap-3`}>
			<i class="fas fa-graduation-cap text-4xl text-blue-200"></i>
			<p class="font-semibold text-slate-700">{persona ? 'Este trabajador no tiene cursos asignados' : 'Aún no tienes cursos asignados'}</p>
			<p class="text-sm text-slate-500 max-w-md">Cuando CONSTRUNI te asigne una ruta de capacitación, aquí verás tu avance.</p>
		</section>
	{:else}
		<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-4 items-start">
			<div class="flex flex-col gap-4 min-w-0">
				{#if continuar}
					{@const e = ESTADOS_MIO[continuar.estado]}
					<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-3`}>
						<h2 class="text-base font-bold text-slate-800 flex items-center gap-2"><i class="fas fa-circle-play text-blue-600"></i>Continúa aprendiendo</h2>
						<div class="flex flex-col sm:flex-row gap-4">
							<div class="w-full sm:w-44 h-36 sm:h-28 shrink-0 rounded-xl overflow-hidden bg-gradient-to-br from-blue-50 to-sky-100 flex items-center justify-center">
								{#if continuar.c.curso.imagen}<ImagenPersonaje url={continuar.c.curso.imagen} nombre={`Foto de ${continuar.c.curso.nombre}`} clase="w-full h-full object-cover" />{:else}<i class="fas fa-graduation-cap text-4xl text-blue-200"></i>{/if}
							</div>
							<div class="flex-1 min-w-0 flex flex-col gap-2">
								<h3 class="font-bold text-slate-800 leading-snug">{continuar.c.curso.nombre}</h3>
								<span class={`${INSIGNIA} self-start ${e.clase}`}><i class={`fas ${e.icono} mr-1.5`}></i>{e.texto}</span>
								<p class="text-sm text-slate-700"><span class="font-semibold">{continuar.p.total ? `${continuar.p.hechos} de ${continuar.p.total} módulos` : 'Avance'}</span> · <span class="font-bold">{continuar.p.pct}%</span> <span class="text-xs text-slate-500">· Vence {fechaMes(continuar.c.fecha_limite, true)}</span></p>
								<div class="h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full bg-emerald-500" style={`width: ${continuar.p.pct}%`}></div></div>
								<a href={`/rrhh/formacion/mis-cursos?curso=${continuar.c.id_avance}${persona ? `&persona=${persona}` : ''}`} class="self-start h-9 px-3 rounded-lg bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm"><i class="far fa-calendar"></i>Organizar</a>
							</div>
						</div>
					</section>
				{/if}

				<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-3`}>
					<h2 class="text-base font-bold text-slate-800 flex items-center gap-2"><i class="fas fa-layer-group text-blue-600"></i>Avance por curso</h2>
					{#each filas as f (f.c.id_avance)}
						{@const e = ESTADOS_MIO[f.estado]}
						<a href={`/rrhh/formacion/mis-cursos?curso=${f.c.id_avance}${persona ? `&persona=${persona}` : ''}`} class="flex flex-col gap-1.5 rounded-xl px-2 py-2 -mx-2 hover:bg-slate-50">
							<div class="flex items-center justify-between gap-2">
								<span class="text-sm font-semibold text-slate-700 min-w-0 break-words">{f.c.curso.nombre}</span>
								<span class={`${INSIGNIA} ${e.clase}`}>{e.texto}</span>
							</div>
							<div class="flex items-center gap-2">
								<div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full bg-emerald-500" style={`width: ${f.p.pct}%`}></div></div>
								<span class="text-xs font-bold text-slate-600 w-10 text-right">{f.p.pct}%</span>
							</div>
						</a>
					{/each}
				</section>
			</div>

			<div class="flex flex-col gap-4 min-w-0">
				<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-3`}>
					<div class="flex items-center justify-between gap-2">
						<h2 class="text-base font-bold text-slate-800 flex items-center gap-2"><i class="fas fa-list-check text-blue-600"></i>Actividades del mes</h2>
						<a href="/rrhh/formacion/mis-actividades" class="text-xs font-semibold text-blue-600 hover:underline">Ver todas</a>
					</div>
					{#each proximas.slice(0, 8) as { a, curso }}
						{@const vencida = !!a.fecha_limite && a.fecha_limite < hoy}
						<div class="flex items-start gap-3 py-1">
							<span class={`w-12 shrink-0 rounded-lg text-center py-1 text-xs font-bold ${vencida ? 'bg-rose-50 text-rose-700' : 'bg-blue-50 text-blue-700'}`}>{fechaMes(a.fecha_programada ?? a.fecha_limite)}</span>
							<div class="min-w-0 flex-1">
								<p class="text-sm text-slate-700 break-words">{a.etiqueta}</p>
								<p class="text-xs text-slate-500 break-words">{curso.curso.nombre}{#if a.fecha_limite} · <span class={vencida ? 'text-rose-600 font-semibold' : 'text-orange-600'}><i class="fas fa-flag mr-0.5"></i>{fechaMes(a.fecha_limite)}</span>{/if}</p>
							</div>
						</div>
					{:else}
						<p class="text-sm text-slate-500">No tienes actividades con fecha en este mes. Prográmalas en «Mis cursos» → Organizar.</p>
					{/each}
				</section>

				<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-3`}>
					<h2 class="text-base font-bold text-slate-800 flex items-center gap-2"><i class="far fa-clock text-blue-600"></i>Mis horarios de estudio</h2>
					{#each semana as d}
						<div class="flex items-start gap-3">
							<span class="w-20 shrink-0 text-sm font-semibold text-slate-700">{d.dia}</span>
							<div class="flex-1 min-w-0 flex flex-col gap-1">
								{#each d.bloques as b}
									<p class="text-sm text-slate-600 break-words"><span class="font-semibold text-slate-800">{b.desde}–{b.hasta}</span> · {b.curso} <span class="text-xs text-slate-400">({frec(b.frecuencia)})</span></p>
								{/each}
							</div>
						</div>
					{:else}
						<p class="text-sm text-slate-500">Aún no defines horarios. Hazlo en «Mis cursos» → Organizar.</p>
					{/each}
				</section>
			</div>
		</div>
	{/if}
	{/if}
</Marco>
