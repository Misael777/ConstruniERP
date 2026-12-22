<script lang="ts">
	/** Recursos Humanos → Desempeño → Datos por completar: cargo, horario, jefe inmediato y grupo de cada trabajador. Se guarda al elegir. */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { CARGOS_POR_AREA, cargoActual, getCargosHistorial, getPersonal, getUsuariosErp, guardarCargosHistorial, hoyLima, type Personal } from '$lib/modules/personal/services/personal.service';
	import { getHorarios } from '$lib/modules/personal/services/horarios.service';
	import { getJefesTodos, guardarJefes } from '$lib/modules/asistencia/services/responsables.service';
	import { cargoDe } from '$lib/modules/rrhh/services/resumenPersonal.service';
	import { contiene, nombreEmpleado } from '$lib/modules/rrhh/services/formacion.service';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import Kpis from '$lib/modules/rrhh/components/formacion/Kpis.svelte';
	import Paginador from '$lib/modules/rrhh/components/formacion/Paginador.svelte';
	import { IN, SEL, TARJETA, TH, TR } from '$lib/modules/rrhh/components/formacion/estilos';
	import { pestanasDesempeno } from '$lib/modules/rrhh/components/desempeno/pestanas';
	import { FALTANTES, GRUPOS, ORDEN_GRUPOS, faltantesDe, grupoSugerido, type Faltante, type Grupo } from '$lib/modules/rrhh/services/desempeno.service';

	const hoy = hoyLima();
	const POR_PAGINA = 20;
	let cargando = $state(true);
	let fallo = $state('');
	let personal = $state.raw<Personal[]>([]);
	let jefes = $state.raw<Record<number, number[]>>({});
	let horarios = $state.raw<{ value: string; label: string }[]>([]);
	let usuarios = $state.raw<{ value: string; label: string }[]>([]);
	async function cargar() {
		try {
			const [p, j, h, u] = await Promise.all([getPersonal(supabase), getJefesTodos(supabase), getHorarios(supabase), getUsuariosErp(supabase)]);
			personal = p.filter((x) => !x.fecha_cese || x.fecha_cese >= hoy);
			jefes = j;
			horarios = h.map((x) => ({ value: String(x.id_horario), label: x.nombre }));
			usuarios = u.map((x) => ({ value: x.value, label: x.label.split(' · ')[0] }));
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	let filtro = $state<'' | 'todos' | Faltante>('');
	let q = $state('');
	let pagina = $state(1);
	$effect(() => {
		void [filtro, q];
		pagina = 1;
	});
	const jefesDe = (p: Personal) => (jefes[p.id_personal]?.length ? jefes[p.id_personal] : p.id_jefe_inmediato ? [p.id_jefe_inmediato] : []);
	const filas = $derived(personal.map((p) => ({ p, nombre: nombreEmpleado(p), faltan: faltantesDe(p, jefesDe(p)), jefes: jefesDe(p) })));
	/** Los que se acaban de completar siguen a la vista hasta cambiar el filtro, para no mover la fila bajo el dedo. */
	let tocados = $state.raw(new Set<number>());
	const lista = $derived(
		filas.filter((x) => (filtro === 'todos' || tocados.has(x.p.id_personal) || (filtro ? x.faltan.includes(filtro) : x.faltan.length > 0)) && (!q || contiene(`${x.nombre} ${x.p.numero_documento ?? ''} ${x.p.cargo ?? ''}`, q)))
	);
	const visibles = $derived.by(() => {
		const n = Math.min(pagina, Math.max(1, Math.ceil(lista.length / POR_PAGINA)));
		return lista.slice((n - 1) * POR_PAGINA, n * POR_PAGINA);
	});
	const cuenta = (k: Faltante) => filas.filter((x) => x.faltan.includes(k)).length;
	const tarjetas = $derived([
		{ titulo: 'Fichas completas', valor: filas.filter((x) => !x.faltan.length).length, detalle: `de ${filas.length}`, icono: 'fa-circle-check', color: 'bg-emerald-50 text-emerald-600' },
		{ titulo: FALTANTES.cargo, valor: cuenta('cargo'), detalle: 'define su grupo', icono: 'fa-id-badge', color: 'bg-amber-50 text-amber-600' },
		{ titulo: FALTANTES.horario, valor: cuenta('horario'), detalle: 'sin nota de asistencia', icono: 'fa-clock', color: 'bg-amber-50 text-amber-600' },
		{ titulo: FALTANTES.jefe, valor: cuenta('jefe'), detalle: 'solo evalúa RR. HH.', icono: 'fa-user-tie', color: 'bg-amber-50 text-amber-600' }
	]);

	const puedeEditar = $derived(hasPermiso('ver_rrhh_personal'));
	const puedeHorario = $derived(hasPermiso('ver_rrhh_horarios') || hasPermiso('ver_rrhh_personal'));
	const cargos = CARGOS_POR_AREA.flatMap((a) => a.grupos.flatMap((g) => g.cargos.map((c) => ({ value: c, label: c, grupo: `${a.area} · ${g.grupo}` }))));

	let ocupado = $state<number | null>(null);
	/** `extra` va primero: si falla, la ficha no queda a medias. */
	async function guardar(p: Personal, cambio: Partial<Personal>, extra?: () => Promise<void>) {
		if (ocupado) return;
		ocupado = p.id_personal;
		try {
			await extra?.();
			const { data, error } = await supabase.from('personal').update({ ...cambio, updated_at: new Date().toISOString() }).eq('id_personal', p.id_personal).select('id_personal');
			if (error) throw error;
			if (!data?.length) throw new Error('No tienes permiso para cambiar esta ficha.');
			personal = personal.map((x) => (x.id_personal === p.id_personal ? { ...x, ...cambio } : x));
			tocados = new Set([...tocados, p.id_personal]);
			toast.success(`Guardado: ${nombreEmpleado(p)}.`);
		} catch (err) {
			toast.error(`No se pudo guardar. ${describeError(err)}`);
			await cargar();
		} finally {
			ocupado = null;
		}
	}
	/** El cargo vive en el historial de cargos de la ficha: aquí solo se pone el primero; cambiarlo se hace en la ficha. */
	const ponerCargo = (p: Personal, cargo: string) =>
		guardar(p, { cargo }, async () => {
			const tramos = await getCargosHistorial(supabase, p.id_personal);
			if (cargoActual(tramos) !== cargo) await guardarCargosHistorial(supabase, p.id_personal, [...tramos, { cargo, fecha_inicio: tramos.length ? hoy : (p.fecha_ingreso ?? hoy), fecha_fin: null, observacion: null }]);
		});
	const ponerJefe = (p: Personal, id: number) =>
		guardar(p, { id_jefe_inmediato: id }, async () => {
			await guardarJefes(supabase, p.id_personal, [id]);
			jefes = { ...jefes, [p.id_personal]: [id] };
		});
	const nombreUsuario = (id: number) => usuarios.find((u) => u.value === String(id))?.label ?? `Usuario ${id}`;
</script>

<Marco modulo="Desempeño" pestanas={pestanasDesempeno(hasPermiso('aprobar_evaluaciones'))} titulo="Datos por completar" subtitulo="Lo que cada ficha necesita para poder evaluar" {cargando} {fallo} onReintentar={cargar}>
	<Kpis lista={tarjetas} />
	<section class={`${TARJETA} overflow-hidden`}>
		<div class="p-4 flex flex-wrap items-center justify-between gap-3">
			<div class="w-full sm:w-64"><SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Con datos por completar' }, ...Object.entries(FALTANTES).map(([value, label]) => ({ value, label })), { value: 'todos', label: 'Todos los trabajadores' }]} value={filtro} onchange={(v) => { filtro = v as typeof filtro; tocados = new Set(); }} /></div>
			<div class="relative w-full sm:w-72">
				<i class="fas fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none"></i>
				<input class={IN} style="padding-left: 2.5rem" bind:value={q} placeholder="Buscar trabajador" aria-label="Buscar trabajador" />
			</div>
		</div>
		<div class="overflow-x-auto">
			<table class="w-full text-sm min-w-[58rem] table-fixed [&_td]:px-3 [&_th]:px-3">
				<thead><tr class={TH}><th class="w-[22%]">Trabajador</th><th>Cargo</th><th>Horario</th><th>Jefe inmediato</th><th>Grupo de evaluación</th></tr></thead>
				<tbody>
					{#each visibles as x (x.p.id_personal)}
						<tr class={`${TR} ${ocupado === x.p.id_personal ? 'opacity-50 pointer-events-none' : ''}`}>
							<td><div class="font-semibold text-slate-800 break-words">{x.nombre}</div><div class="text-xs text-slate-500">{x.p.numero_documento ?? 'Sin documento'}</div></td>
							<td>{#if cargoDe(x.p) || !puedeEditar}<span class="text-slate-700">{cargoDe(x.p) || FALTANTES.cargo}</span>{:else}<SelectConSaldo claseBoton={SEL} options={cargos} placeholder={FALTANTES.cargo} value="" onchange={(v) => v && ponerCargo(x.p, v)} />{/if}</td>
							<td>{#if puedeHorario}<SelectConSaldo claseBoton={SEL} options={horarios} placeholder={FALTANTES.horario} value={x.p.id_horario ? String(x.p.id_horario) : ''} onchange={(v) => v && Number(v) !== x.p.id_horario && guardar(x.p, { id_horario: Number(v) })} />{:else}<span class="text-slate-700">{x.p.horario?.nombre ?? FALTANTES.horario}</span>{/if}</td>
							<td>{#if x.jefes.length || !puedeEditar}<span class="text-slate-700">{x.jefes.map(nombreUsuario).join(', ') || FALTANTES.jefe}</span>{:else}<SelectConSaldo claseBoton={SEL} options={usuarios.filter((u) => u.value !== String(x.p.id_empleado))} placeholder={FALTANTES.jefe} value="" onchange={(v) => v && ponerJefe(x.p, Number(v))} />{/if}</td>
							<td>{#if puedeEditar}<SelectConSaldo claseBoton={SEL} options={[{ value: '', label: `${GRUPOS[grupoSugerido(x.p)]} (automático)` }, ...ORDEN_GRUPOS.map((g) => ({ value: g, label: GRUPOS[g] }))]} value={x.p.grupo_desempeno ?? ''} onchange={(v) => (v || null) !== (x.p.grupo_desempeno ?? null) && guardar(x.p, { grupo_desempeno: (v || null) as Grupo | null })} />{:else}<span class="text-slate-700">{GRUPOS[x.p.grupo_desempeno ?? grupoSugerido(x.p)]}</span>{/if}</td>
						</tr>
					{:else}
						<tr><td colspan="5" class="py-10 text-center text-slate-400">{q ? 'Ningún trabajador coincide con la búsqueda.' : 'No hay datos por completar.'}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		<Paginador bind:pagina total={lista.length} porPagina={POR_PAGINA} nombre={lista.length === 1 ? 'trabajador' : 'trabajadores'} />
	</section>
	<p class="text-xs text-slate-500">Cada dato se guarda al elegirlo. Para cambiar un cargo o un jefe que ya está puesto, usa la ficha en <a href="/rrhh/personal" class="text-blue-600 font-semibold hover:underline">Listado de Personal</a>.</p>
</Marco>
