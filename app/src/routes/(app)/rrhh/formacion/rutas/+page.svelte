<script lang="ts">
	/** Recursos Humanos → Formación → Rutas de capacitación. */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getObrasParaHuellero } from '$lib/modules/asistencia/services/huelleros.service';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import BotonEliminados from '$lib/modules/rrhh/components/formacion/BotonEliminados.svelte';
	import BajaModales, { type AccionBaja } from '$lib/modules/rrhh/components/formacion/BajaModales.svelte';
	import { BTN, BTN_AZUL, ICONO, IN, SEL, TARJETA } from '$lib/modules/rrhh/components/formacion/estilos';
	import {
		AREAS_FORMACION, ESTADOS_RUTA, INSIGNIA, contiene, darDeBajaRuta, eliminarPermanente, getAsignaciones, getCursos, getRutas, horasTexto, porcentaje, promedio, publicoTexto, restaurarRuta, totalesRuta,
		type Asignacion, type Curso, type Ruta
	} from '$lib/modules/rrhh/services/formacion.service';

	let cargando = $state(true);
	let fallo = $state('');
	let rutas = $state.raw<Ruta[]>([]);
	let cursos = $state.raw<Map<number, Curso>>(new Map());
	let asignaciones = $state.raw<Asignacion[]>([]);
	let sedes = $state.raw<Map<string, string>>(new Map());
	async function cargar() {
		try {
			const [r, c, a, s] = await Promise.all([getRutas(supabase), getCursos(supabase), getAsignaciones(supabase), getObrasParaHuellero(supabase)]);
			rutas = r;
			cursos = new Map(c.map((x) => [x.id_curso, x]));
			asignaciones = a.filter((x) => x.estado === 'activa');
			sedes = new Map(s.map((x) => [x.value, x.label]));
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	let verEliminados = $state(false);
	let f = $state({ q: '', area: '', estado: '' });
	const vigentes = $derived(rutas.filter((r) => r.estado !== 'baja'));
	const lista = $derived(
		(verEliminados ? rutas.filter((r) => r.estado === 'baja') : vigentes.filter((r) => (!f.q || contiene(r.nombre, f.q)) && (!f.area || (f.area === 'todas' ? !r.area : r.area === f.area)) && (!f.estado || r.estado === f.estado))).map((r) => {
			const as = asignaciones.filter((a) => a.id_ruta === r.id_ruta);
			return { r, t: totalesRuta(r.etapas, cursos), n: new Set(as.map((a) => a.id_personal)).size, pct: promedio(as.map(porcentaje)) };
		})
	);
	let accion = $state.raw<AccionBaja | null>(null);
	const rotulo = (r: Ruta) => `la ruta «${r.nombre}»`;
	const empleados = (n: number) => (n ? `${n} ${n === 1 ? 'empleado asignado' : 'empleados asignados'}` : 'Sin empleados asignados');
</script>

<Marco titulo={verEliminados ? 'Rutas eliminadas' : 'Rutas de capacitación'} subtitulo={verEliminados ? 'Solo administradores: restaurar o eliminar permanentemente' : 'Cursos ordenados en etapas, con plazo y público objetivo'} {cargando} {fallo} onReintentar={cargar}>
	{#snippet acciones()}
		<BotonEliminados bind:ver={verEliminados} />
		{#if !verEliminados}<button type="button" onclick={() => goto('/rrhh/formacion/rutas/editar')} class={BTN_AZUL}><i class="fas fa-plus"></i> Nueva ruta</button>{/if}
	{/snippet}

	{#if !verEliminados}
		<div class={`${TARJETA} p-3 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_13rem_12rem] gap-3`}>
			<div class="relative">
				<i class="fas fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none"></i>
				<input class={IN} style="padding-left: 2.5rem" bind:value={f.q} placeholder="Buscar ruta" aria-label="Buscar ruta" />
			</div>
			<SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Área: cualquiera' }, { value: 'todas', label: 'Para todas las áreas' }, ...AREAS_FORMACION]} value={f.area} onchange={(v) => (f.area = v)} />
			<SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Estado: todos' }, { value: 'publicada', label: 'Publicada' }, { value: 'borrador', label: 'Borrador' }]} value={f.estado} onchange={(v) => (f.estado = v)} />
		</div>
		<p class="text-xs text-slate-500">El avance de cada tarjeta es el promedio de cumplimiento de los empleados asignados.</p>
	{/if}

	<div class="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
		{#each lista as { r, t, n, pct } (r.id_ruta)}
			<article class={`${TARJETA} p-4 flex flex-col gap-3`}>
				<div class="flex items-start justify-between gap-2">
					<div class="min-w-0">
						<h2 class="font-bold text-slate-800 leading-tight break-words">{r.nombre}</h2>
						<p class="text-xs text-slate-500 mt-0.5">{publicoTexto(r, sedes.get(String(r.id_centro_costo)))}</p>
					</div>
					<span class={`${INSIGNIA} ${ESTADOS_RUTA[r.estado].clase}`}>{ESTADOS_RUTA[r.estado].texto}</span>
				</div>
				<dl class="grid grid-cols-3 gap-2 text-center bg-slate-50 rounded-xl py-2">
					{#each [['Cursos', t.etapas], ['Duración', horasTexto(t.horas)], ['Plazo', `${r.plazo_dias} ${r.plazo_dias === 1 ? 'día' : 'días'}`]] as [k, v]}
						<div><dt class="text-[11px] text-slate-500">{k}</dt><dd class="text-sm font-bold text-slate-800">{v}</dd></div>
					{/each}
				</dl>
				<div class="flex items-center justify-between gap-2 text-xs mt-auto">
					<span class="text-slate-600"><i class="fas fa-users text-slate-400 mr-1"></i>{empleados(n)}</span>
					<span class={`font-semibold ${r.obligatoria ? 'text-blue-700' : 'text-slate-500'}`}>{r.obligatoria ? 'Obligatoria' : 'Opcional'}</span>
				</div>
				<div class="flex items-center gap-3">
					<div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={pct ?? 0} aria-valuemin="0" aria-valuemax="100" aria-label="Avance promedio"><div class="h-full bg-blue-600 rounded-full" style={`width:${pct ?? 0}%`}></div></div>
					<span class="text-xs font-bold text-slate-700 w-9 text-right tabular-nums">{pct == null ? '—' : `${pct}%`}</span>
				</div>
				{#if verEliminados}
					<div class="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
						<button type="button" onclick={() => (accion = { tipo: 'restaurar', rotulo: rotulo(r), ejecutar: () => restaurarRuta(supabase, r) })} class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100">Restaurar</button>
						<button type="button" onclick={() => (accion = { tipo: 'eliminar', rotulo: rotulo(r), ejecutar: () => eliminarPermanente(supabase, 'formacion_ruta', r.id_ruta) })} class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100">Eliminar permanentemente</button>
					</div>
				{:else}
					<div class="flex items-center gap-2 border-t border-slate-100 pt-3">
						<a href={`/rrhh/formacion/rutas/editar?id=${r.id_ruta}`} class={`${BTN} !h-9 !px-2 flex-1`}>Editar</a>
						{#if r.estado === 'publicada'}
							<a href={`/rrhh/formacion/asignaciones?ruta=${r.id_ruta}`} class={`${BTN} !h-9 !px-2 flex-1`}>Asignar</a>
							<a href={`/rrhh/formacion/seguimiento?ruta=${r.id_ruta}`} class={`${BTN} !h-9 !px-2 flex-1`}>Seguimiento</a>
						{/if}
						<button type="button" onclick={() => (accion = { tipo: 'baja', rotulo: rotulo(r), detalle: n ? 'Quienes ya la tienen asignada la siguen llevando.' : '', ejecutar: () => darDeBajaRuta(supabase, r) })} class={`${ICONO} hover:bg-rose-50 hover:text-rose-600 shrink-0`} title="Dar de baja" aria-label={`Dar de baja ${r.nombre}`}><i class="fas fa-trash-can"></i></button>
					</div>
				{/if}
			</article>
		{:else}
			<div class={`${TARJETA} col-span-full py-12 px-4 text-center text-sm text-slate-400`}>
				{verEliminados ? 'No hay rutas eliminadas.' : vigentes.length ? 'Ninguna ruta coincide con los filtros.' : 'Aún no hay rutas. Crea la primera con «Nueva ruta»; necesitas al menos un curso activo en el catálogo.'}
			</div>
		{/each}
	</div>
</Marco>

<BajaModales bind:accion onListo={cargar} />
