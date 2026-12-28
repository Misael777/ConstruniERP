<script lang="ts">
	/**
	 * Evaluaciones → Planes de mejora (tickets #201 y #205, diseño de Romina 26/12/2026): seguimiento de los planes de
	 * mejora del personal. El plan se prepara y se sigue en la ficha del trabajador (sección Plan de mejora); aquí se
	 * listan todos con su avance, estado y plazo. Pestañas: Todos, En proceso (borrador, en revisión u observado),
	 * Aprobados (en seguimiento, sin objetivos en riesgo), En riesgo (aprobados con algún objetivo en riesgo o vencido)
	 * y Cerrados. ?ver=revision|riesgo|todos se mantiene para los enlaces antiguos.
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import { EMPRESA_NOMBRE } from '$lib/shared/empresaConstantes';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import { getCentrosInfo, areaDeCentro, nombreDeCentro, type AreaPersonal, type CentroInfo } from '$lib/modules/rrhh/services/resumenPersonal.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';
	import NuevaEvaluacionModal from '$lib/modules/evaluaciones/components/NuevaEvaluacionModal.svelte';
	import { ESTADOS_PLAN, avanceGeneral, estadoObjetivo, getPlanesLista, nombrePeriodo, nombrePersona, type PlanLista } from '$lib/modules/rrhh/services/planMejora.service';

	const hoy = hoyLima();
	type Grupo = 'proceso' | 'aprobado' | 'riesgo' | 'cerrado';
	type Pestana = 'todos' | Grupo;
	const VER = page.url.searchParams.get('ver');
	let pestana = $state<Pestana>(VER === 'revision' ? 'proceso' : VER === 'riesgo' ? 'riesgo' : 'todos');
	let cargando = $state(true);
	let planes = $state<PlanLista[]>([]);
	let centros = $state<Map<number, CentroInfo>>(new Map());
	let busqueda = $state('');
	let fArea = $state('');
	let fCargo = $state('');
	let fLugar = $state('');
	let fEstado = $state('');
	let fPeriodo = $state('');
	let pagina = $state(1);
	let nuevoAbierto = $state(false);
	const POR_PAGINA = 10;
	const puedeAbrirFicha = $derived(hasPermiso('ver_rrhh_personal'));

	onMount(async () => {
		try {
			planes = await getPlanesLista(supabase);
			centros = await getCentrosInfo(supabase, planes.map((p) => p.personal?.id_centro_costo).filter((x): x is number => !!x));
		} catch (err) {
			toast.error(`No se pudieron cargar los planes de mejora. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	});

	const sinTilde = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
	const fecha = (f: string | null) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');
	const filas = $derived(
		planes.map((p) => {
			const riesgo = p.objetivos.map((o) => estadoObjetivo(o, hoy)).filter((e) => e === 'en_riesgo' || e === 'vencido').length;
			const grupo: Grupo = p.estado === 'cerrado' ? 'cerrado' : p.estado === 'aprobado' ? (riesgo ? 'riesgo' : 'aprobado') : 'proceso';
			const c = p.personal?.id_centro_costo ? centros.get(p.personal.id_centro_costo) : null;
			const inicios = p.objetivos.map((o) => o.fecha_inicio).filter(Boolean).sort();
			const fines = p.objetivos.map((o) => o.fecha_limite).filter(Boolean).sort();
			return {
				p,
				grupo,
				riesgo,
				avance: avanceGeneral(p.objetivos),
				area: areaDeCentro(c) as AreaPersonal,
				lugar: c ? nombreDeCentro(c) : 'Corporativo',
				inicio: inicios[0] ?? null,
				fin: fines.at(-1) ?? null
			};
		})
	);
	type Fila = (typeof filas)[number];
	const filtradas = $derived(
		filas.filter(
			(f) =>
				(!fArea || f.area === fArea) &&
				(!fCargo || (f.p.personal?.cargo ?? '') === fCargo) &&
				(!fLugar || f.lugar === fLugar) &&
				(!fEstado || f.p.estado === fEstado) &&
				(!fPeriodo || f.p.periodo === fPeriodo) &&
				(!busqueda.trim() || sinTilde(`${nombrePersona(f.p.personal)} ${f.p.personal?.cargo ?? ''} ${f.p.objetivos.map((o) => o.objetivo).join(' ')}`).includes(sinTilde(busqueda.trim())))
		)
	);
	const lista = $derived(pestana === 'todos' ? filtradas : filtradas.filter((f) => f.grupo === pestana));
	const totalPaginas = $derived(Math.max(1, Math.ceil(lista.length / POR_PAGINA)));
	const pag = $derived(Math.min(pagina, totalPaginas));
	const visibles = $derived(lista.slice((pag - 1) * POR_PAGINA, pag * POR_PAGINA));
	$effect(() => {
		void pestana; void fArea; void fCargo; void fLugar; void fEstado; void fPeriodo; void busqueda;
		pagina = 1;
	});

	const cuenta = (g: Grupo) => filtradas.filter((f) => f.grupo === g).length;
	const pct = (n: number) => (filtradas.length ? Math.round((n / filtradas.length) * 100) : 0);
	const PESTANAS: { id: Pestana; texto: string }[] = [
		{ id: 'todos', texto: 'Todos' },
		{ id: 'proceso', texto: 'En proceso' },
		{ id: 'aprobado', texto: 'Aprobados' },
		{ id: 'riesgo', texto: 'En riesgo' },
		{ id: 'cerrado', texto: 'Cerrados' }
	];
	const RESUMEN = $derived([
		{ n: cuenta('aprobado'), texto: 'Aprobados', icono: 'fa-circle-check', clase: 'bg-emerald-50 text-emerald-600' },
		{ n: cuenta('proceso'), texto: 'En proceso', icono: 'fa-arrows-rotate', clase: 'bg-blue-50 text-blue-600' },
		{ n: cuenta('riesgo'), texto: 'En riesgo', icono: 'fa-triangle-exclamation', clase: 'bg-orange-50 text-orange-600' }
	]);
	const opcionesDe = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
	const cargos = $derived(opcionesDe(filas.map((f) => f.p.personal?.cargo ?? '')));
	const lugares = $derived(opcionesDe(filas.map((f) => f.lugar)));
	const periodos = $derived([...new Set(filas.map((f) => f.p.periodo))].sort().reverse());
	const iniciales = (f: Fila) => nombrePersona(f.p.personal).split(/\s+/).slice(0, 2).map((x) => x[0] ?? '').join('').toUpperCase();
	const insignia = (f: Fila) =>
		f.grupo === 'riesgo'
			? { texto: 'En riesgo', clase: 'bg-orange-50 text-orange-700 border-orange-200', icono: 'fa-triangle-exclamation' }
			: f.grupo === 'aprobado'
				? { texto: 'Aprobado', clase: ESTADOS_PLAN.aprobado.clase, icono: 'fa-circle-check' }
				: f.grupo === 'cerrado'
					? { texto: 'Cerrado', clase: ESTADOS_PLAN.cerrado.clase, icono: 'fa-lock' }
					: { texto: ESTADOS_PLAN[f.p.estado].texto, clase: 'bg-blue-50 text-blue-700 border-blue-200', icono: 'fa-arrows-rotate' };
	const enlace = (p: PlanLista) => `/rrhh/personal?ficha=${p.id_personal}&seccion=plan&periodo=${p.periodo}`;
	const selectClase = 'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-200';
</script>

<svelte:head>
	<title>Planes de mejora | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Planes de Mejora" subtitulo="Seguimiento de planes de mejora del personal y subcontratistas" icono="fa-bullseye">
		{#snippet acciones()}
			<span class="hidden xl:flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600"><span class="text-slate-400">Empresa:</span> {EMPRESA_NOMBRE}</span>
			<div class="relative">
				<i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400"></i>
				<input bind:value={busqueda} placeholder="Buscar colaborador o plan de mejora…" class="h-10 w-64 max-w-full rounded-xl border border-slate-200 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
			</div>
			{#if puedeAbrirFicha}
				<button type="button" onclick={() => (nuevoAbierto = true)} class="h-10 px-4 rounded-xl bg-orange-500 text-white text-sm font-semibold flex items-center gap-2 hover:bg-orange-600 shadow-sm"><i class="fas fa-plus"></i> Nuevo Plan de Mejora</button>
			{/if}
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class="flex flex-wrap gap-2" role="tablist" aria-label="Estado del plan">
			{#each PESTANAS as t (t.id)}
				<button type="button" role="tab" aria-selected={pestana === t.id} onclick={() => (pestana = t.id)} class={`px-5 py-2 rounded-xl text-sm font-semibold transition-colors ${pestana === t.id ? 'bg-orange-500 text-white shadow' : 'bg-white border border-slate-100 text-slate-700 hover:bg-slate-50 shadow-sm'}`}>{t.texto}</button>
			{/each}
		</div>

		<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden flex">
				<div class="bg-slate-900 text-white px-4 flex items-center gap-2"><i class="fas fa-chart-column text-xl"></i><span class="text-sm leading-tight">Resumen<br /><b>Planes de Mejora</b></span></div>
				<div class="px-4 py-3 flex items-center gap-3">
					<span class="w-11 h-11 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center"><i class="fas fa-clipboard-list text-lg"></i></span>
					<span><span class="block text-2xl font-extrabold text-slate-800 leading-none">{cargando ? '…' : filtradas.length}</span><span class="text-sm text-slate-700">Planes registrados</span></span>
				</div>
			</div>
			{#each RESUMEN as r}
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-4 py-3 flex items-center gap-3">
					<span class={`w-12 h-12 rounded-full flex items-center justify-center ${r.clase}`}><i class={`fas ${r.icono} text-xl`}></i></span>
					<span><span class="block text-2xl font-extrabold text-slate-800 leading-none">{cargando ? '…' : r.n}</span><span class="block text-sm text-slate-700">{r.texto}</span><span class="block text-xs text-slate-500">({pct(r.n)}%)</span></span>
				</div>
			{/each}
		</div>

		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 grid grid-cols-2 lg:grid-cols-5 gap-3">
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">Área:
				<select bind:value={fArea} class={selectClase}><option value="">Todas</option><option>Obra</option><option>Consultoría</option><option>Corporativo</option></select>
			</label>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">Cargo:
				<select bind:value={fCargo} class={selectClase}><option value="">Todos</option>{#each cargos as c}<option>{c}</option>{/each}</select>
			</label>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">Proyecto / Obra:
				<select bind:value={fLugar} class={selectClase}><option value="">Todos</option>{#each lugares as l}<option>{l}</option>{/each}</select>
			</label>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">Estado:
				<select bind:value={fEstado} class={selectClase}><option value="">Todos</option>{#each Object.entries(ESTADOS_PLAN).filter(([k]) => k !== 'baja') as [k, v]}<option value={k}>{v.texto}</option>{/each}</select>
			</label>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">Periodo:
				<select bind:value={fPeriodo} class={selectClase}><option value="">Todos</option>{#each periodos as p}<option value={p}>{nombrePeriodo(p)}</option>{/each}</select>
			</label>
		</div>

		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
			{#if cargando}
				<div class="flex items-center justify-center py-16 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando…</span></div>
			{:else if !lista.length}
				<p class="py-12 text-center text-sm text-slate-400">No hay planes de mejora aquí. Se crean desde la ficha del trabajador → Plan de mejora (o con «Nuevo Plan de Mejora»).</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-sm min-w-[64rem]">
						<thead class="bg-slate-50 text-xs text-slate-600 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left">
							<tr><th class="w-10">#</th><th>Colaborador</th><th>Cargo</th><th>Plan de Mejora (Objetivo)</th><th>Avance</th><th>Estado</th><th>Inicio</th><th>Fin</th><th class="text-right">Acciones</th></tr>
						</thead>
						<tbody>
							{#each visibles as f, i (f.p.id_plan)}
								{@const ins = insignia(f)}
								<tr class="border-b border-slate-100 hover:bg-slate-50/60">
									<td class="px-3 py-2.5 text-slate-500">{(pag - 1) * POR_PAGINA + i + 1}</td>
									<td class="px-3 py-2.5">
										<div class="flex items-center gap-2.5">
											{#if f.p.personal?.foto_url}
												<img src={toDriveThumbnailUrl(f.p.personal.foto_url)} alt="" class="w-9 h-9 rounded-full object-cover bg-slate-100" referrerpolicy="no-referrer" />
											{:else}
												<span class="w-9 h-9 rounded-full bg-slate-200 text-slate-600 text-xs font-bold flex items-center justify-center">{iniciales(f)}</span>
											{/if}
											<span class="min-w-0"><span class="block font-semibold text-slate-800 truncate">{nombrePersona(f.p.personal)}</span><span class="block text-[11px] text-slate-500">Área: {f.area}</span></span>
										</div>
									</td>
									<td class="px-3 py-2.5 text-slate-700">{f.p.personal?.cargo || '—'}</td>
									<td class="px-3 py-2.5 text-slate-700">
										<div class="max-w-[18rem] truncate" title={f.p.objetivos.map((o) => o.objetivo).join(' · ')}>{f.p.objetivos[0]?.objetivo ?? 'Sin objetivos'}{#if f.p.objetivos.length > 1}<span class="text-slate-400"> +{f.p.objetivos.length - 1}</span>{/if}</div>
										<div class="text-[11px] text-slate-400">{nombrePeriodo(f.p.periodo)}</div>
									</td>
									<td class="px-3 py-2.5 w-44">
										<div class="flex items-center gap-2"><div class="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden"><div class={`h-full ${f.grupo === 'riesgo' ? 'bg-orange-400' : 'bg-blue-600'}`} style:width={`${f.avance}%`}></div></div><span class="text-sm font-bold tabular-nums w-10 text-right">{f.avance}%</span></div>
									</td>
									<td class="px-3 py-2.5"><span class={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full border whitespace-nowrap ${ins.clase}`}><i class={`fas ${ins.icono}`}></i> {ins.texto}</span></td>
									<td class="px-3 py-2.5 text-slate-700 tabular-nums">{fecha(f.inicio)}</td>
									<td class="px-3 py-2.5 text-slate-700 tabular-nums">{fecha(f.fin)}</td>
									<td class="px-3 py-2.5 text-right">
										{#if puedeAbrirFicha}
											<a href={enlace(f.p)} title={f.p.estado === 'en_revision' && hasPermiso('aprobar_evaluaciones') ? 'Revisar en la ficha' : 'Abrir en la ficha'} class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-blue-200 text-blue-700 text-xs font-semibold hover:bg-blue-50 whitespace-nowrap"><i class="fas fa-arrow-up-right-from-square"></i> {f.p.estado === 'en_revision' && hasPermiso('aprobar_evaluaciones') ? 'Revisar' : 'Abrir'}</a>
										{:else}
											<span class="text-[11px] text-slate-400" title="Necesitas acceso a Personal para abrir la ficha">Sin acceso a la ficha</span>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div class="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
					<span>Mostrando {(pag - 1) * POR_PAGINA + 1} a {Math.min(pag * POR_PAGINA, lista.length)} de {lista.length} planes de mejora</span>
					{#if totalPaginas > 1}
						<div class="flex items-center gap-1">
							<button type="button" aria-label="Página anterior" disabled={pag <= 1} onclick={() => (pagina = pag - 1)} class="w-9 h-9 rounded-lg border border-slate-200 disabled:opacity-40"><i class="fas fa-chevron-left text-xs"></i></button>
							{#each Array.from({ length: totalPaginas }, (_, k) => k + 1) as n}
								<button type="button" onclick={() => (pagina = n)} class={`w-9 h-9 rounded-lg text-sm font-semibold ${n === pag ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{n}</button>
							{/each}
							<button type="button" aria-label="Página siguiente" disabled={pag >= totalPaginas} onclick={() => (pagina = pag + 1)} class="w-9 h-9 rounded-lg border border-slate-200 disabled:opacity-40"><i class="fas fa-chevron-right text-xs"></i></button>
						</div>
					{/if}
				</div>
			{/if}
		</div>

		<AccesosRapidos />
	</div>
</div>

<NuevaEvaluacionModal open={nuevoAbierto} modo="plan" onClose={() => (nuevoAbierto = false)} />
