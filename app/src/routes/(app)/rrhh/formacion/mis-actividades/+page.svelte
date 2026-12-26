<script lang="ts">
	/**
	 * Recursos Humanos → Formación y Desarrollo → «Mis actividades»: todas las actividades de los cursos asignados al
	 * usuario en una sola lista, ordenadas por fecha límite. Marcar una como hecha guarda la planificación de su curso
	 * (fn_formacion_guardar_planificacion) y actualiza el avance. Las fechas y los horarios se editan en «Mis cursos».
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import SinFicha from '$lib/modules/rrhh/components/formacion/SinFicha.svelte';
	import VerCursosDe from '$lib/modules/rrhh/components/formacion/VerCursosDe.svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import { TARJETA } from '$lib/modules/rrhh/components/formacion/estilos';
	import { armarActividades, fechaMes, getMisCursos, SinFichaError, guardarPlanificacion, type CursoMio } from '$lib/modules/rrhh/services/formacionMisCursos.service';

	type Filtro = 'pendientes' | 'hechas' | 'todas';
	const FILTROS: { value: Filtro; label: string }[] = [
		{ value: 'pendientes', label: 'Pendientes' },
		{ value: 'hechas', label: 'Hechas' },
		{ value: 'todas', label: 'Todas' }
	];

	const hoy = hoyLima();
	let cargando = $state(true);
	let fallo = $state('');
	let cursos = $state.raw<CursoMio[]>([]);
	// De quién (solo con ver_rrhh_formacion): null = los propios. sinFicha: el usuario no tiene ficha de Personal enlazada.
	const puedeVerOtros = hasPermiso('ver_rrhh_formacion');
	let persona = $state<number | null>(puedeVerOtros ? Number(page.url.searchParams.get('persona')) || null : null);
	let sinFicha = $state(false);
	let filtro = $state<Filtro>('pendientes');
	let guardando = $state<string | null>(null); // clave de la fila que se está guardando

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

	const filas = $derived(
		cursos
			.filter((c) => c.resultado !== 'aprobado' || filtro !== 'pendientes')
			.flatMap((c) => armarActividades(c).map((a, i) => ({ curso: c, a, i, clave: `${c.id_avance}-${i}` })))
			.filter(({ a }) => (filtro === 'todas' ? true : filtro === 'hechas' ? a.hecha : !a.hecha))
			.sort((x, y) => (x.a.fecha_limite ?? '9999').localeCompare(y.a.fecha_limite ?? '9999') || (x.a.fecha_programada ?? '9999').localeCompare(y.a.fecha_programada ?? '9999') || x.curso.orden - y.curso.orden || x.i - y.i)
	);
	const pendientes = $derived(cursos.filter((c) => c.resultado !== 'aprobado').reduce((n, c) => n + armarActividades(c).filter((a) => !a.hecha).length, 0));

	async function marcar(c: CursoMio, i: number, hecha: boolean, clave: string) {
		guardando = clave;
		try {
			const actividades = armarActividades(c);
			actividades[i].hecha = hecha;
			await guardarPlanificacion(supabase, c.id_avance, c.horarios, actividades);
			toast.success(hecha ? 'Actividad marcada como hecha.' : 'Actividad marcada como pendiente.');
			await cargar();
		} catch (err) {
			toast.error(`No se pudo guardar. ${describeError(err)}`);
			cursos = [...cursos]; // devuelve la casilla a su estado real
		} finally {
			guardando = null;
		}
	}

	function aviso(f: string | null, hecha: boolean) {
		if (!f || hecha) return { clase: 'text-slate-500', texto: '' };
		if (f < hoy) return { clase: 'text-rose-600 font-semibold', texto: 'Vencida' };
		if (f === hoy) return { clase: 'text-orange-600 font-semibold', texto: 'Hoy' };
		return { clase: 'text-slate-500', texto: '' };
	}
</script>

<Marco titulo="Formación y Desarrollo" icono="fa-graduation-cap" subtitulo="Aprende, mejora y crece. Cada pequeño hábito te acerca a grandes metas." {cargando} {fallo} onReintentar={cargar}>
	{#snippet acciones()}
		{#if puedeVerOtros}<VerCursosDe value={persona} onchange={verDe} conPropios={!sinFicha} />{/if}
	{/snippet}
	{#if sinFicha && persona == null}
		<SinFicha onElegir={verDe} />
	{:else}
	<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-3`}>
		<div class="flex items-center justify-between gap-3 flex-wrap">
			<h2 class="text-base font-bold text-slate-800 flex items-center gap-2"><i class="fas fa-list-check text-blue-600"></i>Mis actividades
				{#if pendientes}<span class="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">{pendientes} pendiente{pendientes === 1 ? '' : 's'}</span>{/if}
			</h2>
			<div class="flex rounded-xl border border-slate-200 p-0.5 bg-slate-50" role="group" aria-label="Filtrar actividades">
				{#each FILTROS as f}
					<button type="button" onclick={() => (filtro = f.value)} aria-pressed={filtro === f.value} class={`h-8 px-3 rounded-lg text-sm font-semibold ${filtro === f.value ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{f.label}</button>
				{/each}
			</div>
		</div>

		{#if !cursos.length}
			<p class="py-10 text-center text-sm text-slate-500">{persona ? 'Este trabajador no tiene cursos asignados.' : 'Aún no tienes cursos asignados.'}</p>
		{:else}
			<ul class="flex flex-col divide-y divide-slate-100">
				{#each filas as { curso, a, i, clave } (clave)}
					{@const av = aviso(a.fecha_limite, a.hecha)}
					<li class="py-3 flex items-start gap-3">
						{#if guardando === clave}
							<i class="fas fa-spinner fa-spin text-blue-500 w-4 mt-1"></i>
						{:else}
							<input type="checkbox" checked={a.hecha} disabled={guardando != null || (curso.bloqueada && !a.hecha) || curso.resultado === 'aprobado'} onchange={(ev) => void marcar(curso, i, ev.currentTarget.checked, clave)} class="w-4 h-4 mt-1 accent-emerald-600 shrink-0" aria-label={`Marcar «${a.etiqueta}» como ${a.hecha ? 'pendiente' : 'hecha'}`} />
						{/if}
						<div class="flex-1 min-w-0">
							<p class={`text-sm text-slate-800 break-words ${a.hecha ? 'line-through text-slate-400' : ''}`}>{a.etiqueta}</p>
							<a href={`/rrhh/formacion/mis-cursos?curso=${curso.id_avance}${persona ? `&persona=${persona}` : ''}`} class="text-xs text-blue-600 hover:underline break-words">{curso.curso.nombre}</a>
							{#if curso.bloqueada}<span class="text-xs text-slate-400 ml-1"><i class="fas fa-lock mr-0.5"></i>bloqueado</span>{/if}
						</div>
						<div class="text-xs text-right shrink-0 flex flex-col gap-0.5">
							<span class="text-slate-500"><i class="far fa-calendar mr-1"></i>{fechaMes(a.fecha_programada)}</span>
							<span class={av.clase}><i class="fas fa-flag mr-1"></i>{fechaMes(a.fecha_limite)}{av.texto ? ` · ${av.texto}` : ''}</span>
						</div>
					</li>
				{:else}
					<li class="py-10 text-center text-sm text-slate-500">{filtro === 'hechas' ? 'Aún no marcas actividades como hechas.' : filtro === 'pendientes' ? '¡Al día! No tienes actividades pendientes.' : 'No hay actividades.'}</li>
				{/each}
			</ul>
			<p class="text-[11px] text-slate-400">Para cambiar fechas, horarios o agregar actividades, usa «Organizar» en <a href="/rrhh/formacion/mis-cursos" class="text-blue-600 hover:underline">Mis cursos</a>.</p>
		{/if}
	</section>
	{/if}
</Marco>
