<script lang="ts">
	/**
	 * Evaluaciones → Planes de mejora: todos los planes vigentes que el usuario puede ver (de las fichas de Personal),
	 * con su estado, avance y objetivos en riesgo. "Abrir" lleva a la ficha del trabajador, sección Plan de mejora.
	 * ?ver=revision muestra los que esperan la revisión de RR. HH.
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';
	import {
		ESTADOS_PLAN,
		avanceGeneral,
		estadoObjetivo,
		getPlanesLista,
		nombrePeriodo,
		nombrePersona,
		proximaRevision,
		fechaLarga,
		type PlanLista
	} from '$lib/modules/rrhh/services/planMejora.service';

	const hoy = hoyLima();
	type Vista = 'activos' | 'revision' | 'riesgo' | 'todos';
	const VER = page.url.searchParams.get('ver');
	let vista = $state<Vista>(VER === 'revision' || VER === 'riesgo' || VER === 'todos' ? VER : 'activos');
	let cargando = $state(true);
	let planes = $state<PlanLista[]>([]);
	let busqueda = $state('');
	const puedeAbrirFicha = $derived(hasPermiso('ver_rrhh_personal'));

	onMount(async () => {
		try {
			planes = await getPlanesLista(supabase);
		} catch (err) {
			toast.error(`No se pudieron cargar los planes de mejora. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	});

	const sinTilde = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
	const filas = $derived(
		planes.map((p) => {
			const estados = p.objetivos.map((o) => estadoObjetivo(o, hoy));
			const proxima = p.estado === 'aprobado' ? p.objetivos.filter((o) => estadoObjetivo(o, hoy) !== 'cumplido').map((o) => proximaRevision(o)).sort()[0] ?? null : null;
			return { p, avance: avanceGeneral(p.objetivos), riesgo: estados.filter((e) => e === 'en_riesgo' || e === 'vencido').length, proxima };
		})
	);
	const conteo = $derived({
		activos: filas.filter((f) => f.p.estado !== 'cerrado').length,
		revision: filas.filter((f) => f.p.estado === 'en_revision').length,
		riesgo: filas.filter((f) => f.p.estado === 'aprobado' && f.riesgo > 0).length,
		todos: filas.length
	});
	const lista = $derived(
		filas
			.filter((f) => (vista === 'activos' ? f.p.estado !== 'cerrado' : vista === 'revision' ? f.p.estado === 'en_revision' : vista === 'riesgo' ? f.p.estado === 'aprobado' && f.riesgo > 0 : true))
			.filter((f) => !busqueda.trim() || sinTilde(`${nombrePersona(f.p.personal)} ${f.p.personal?.cargo ?? ''} ${f.p.objetivos.map((o) => o.objetivo).join(' ')}`).includes(sinTilde(busqueda.trim())))
	);
	const VISTAS = $derived([
		{ id: 'activos' as Vista, texto: 'Vigentes', n: conteo.activos, icono: 'fa-bullseye' },
		{ id: 'revision' as Vista, texto: 'En revisión RR. HH.', n: conteo.revision, icono: 'fa-user-check' },
		{ id: 'riesgo' as Vista, texto: 'Con objetivos en riesgo', n: conteo.riesgo, icono: 'fa-triangle-exclamation' },
		{ id: 'todos' as Vista, texto: 'Todos (incluye cerrados)', n: conteo.todos, icono: 'fa-list' }
	]);
	const enlace = (p: PlanLista) => `/rrhh/personal?ficha=${p.id_personal}&seccion=plan&periodo=${p.periodo}`;
</script>

<svelte:head>
	<title>Planes de mejora | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Planes de Mejora" subtitulo="Evaluaciones de Desempeño › Planes de mejora (se preparan en la ficha de cada trabajador)">
		{#snippet acciones()}
			<input bind:value={busqueda} placeholder="Buscar colaborador u objetivo…" class="h-10 w-64 max-w-full rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
			{#each VISTAS as v}
				<button type="button" onclick={() => (vista = v.id)} class={`rounded-2xl border p-4 text-left flex items-center gap-3 transition-colors ${vista === v.id ? 'bg-blue-600 border-blue-600 text-white shadow' : 'bg-white border-slate-100 text-slate-700 hover:bg-slate-50 shadow-sm'}`}>
					<i class={`fas ${v.icono} text-xl ${vista === v.id ? 'text-white' : 'text-blue-600'}`}></i>
					<span><span class="block text-2xl font-extrabold leading-none">{cargando ? '…' : v.n}</span><span class="text-xs">{v.texto}</span></span>
				</button>
			{/each}
		</div>

		{#if cargando}
			<div class="flex items-center justify-center py-16 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando…</span></div>
		{:else}
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
				{#if !lista.length}
					<p class="py-12 text-center text-sm text-slate-400">No hay planes de mejora aquí. Se crean desde Personal → ficha del trabajador → Plan de mejora.</p>
				{:else}
					<div class="overflow-x-auto">
						<table class="w-full text-sm min-w-[52rem]">
							<thead class="bg-slate-50 text-xs text-slate-500 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-2 [&_th]:text-left"><tr><th>Colaborador</th><th>Mes</th><th>Objetivos</th><th>Avance</th><th>En riesgo</th><th>Próxima revisión</th><th>Estado</th><th></th></tr></thead>
							<tbody>
								{#each lista as f (f.p.id_plan)}
									<tr class="border-b border-slate-100 hover:bg-slate-50/60">
										<td class="px-3 py-2"><div class="font-medium text-slate-800">{nombrePersona(f.p.personal)}</div><div class="text-[11px] text-slate-400">{f.p.personal?.cargo ?? ''}</div></td>
										<td class="px-3 py-2 text-slate-600 whitespace-nowrap">{nombrePeriodo(f.p.periodo)}</td>
										<td class="px-3 py-2 text-slate-600"><div class="max-w-[16rem] truncate" title={f.p.objetivos.map((o) => o.objetivo).join(' · ')}>{f.p.objetivos.length} · {f.p.objetivos.map((o) => o.objetivo).join(', ') || '—'}</div></td>
										<td class="px-3 py-2 w-32"><div class="flex items-center gap-2"><div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-blue-600" style:width={`${f.avance}%`}></div></div><span class="text-xs font-semibold tabular-nums">{f.avance}%</span></div></td>
										<td class="px-3 py-2">{#if f.riesgo}<span class="text-xs font-semibold px-2 py-0.5 rounded-full border bg-amber-50 text-amber-700 border-amber-200">{f.riesgo}</span>{:else}<span class="text-slate-300">—</span>{/if}</td>
										<td class={`px-3 py-2 whitespace-nowrap ${f.proxima && f.proxima < hoy ? 'text-amber-700 font-semibold' : 'text-slate-600'}`} title={f.proxima && f.proxima < hoy ? 'Revisión atrasada' : undefined}>{#if f.proxima && f.proxima < hoy}<i class="fas fa-clock mr-1"></i>{/if}{f.proxima ? fechaLarga(f.proxima) : '—'}</td>
										<td class="px-3 py-2"><span class={`text-[11px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${ESTADOS_PLAN[f.p.estado].clase}`}>{ESTADOS_PLAN[f.p.estado].texto}</span></td>
										<td class="px-3 py-2 text-right">
											{#if puedeAbrirFicha}
												<a href={enlace(f.p)} class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 whitespace-nowrap">{f.p.estado === 'en_revision' && hasPermiso('aprobar_evaluaciones') ? 'Revisar' : 'Abrir'}</a>
											{:else}
												<span class="text-[11px] text-slate-400" title="Necesitas acceso a Personal para abrir la ficha">Sin acceso a la ficha</span>
											{/if}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</div>
		{/if}

		<AccesosRapidos />
	</div>
</div>
