<script lang="ts">
	/**
	 * Evaluaciones → Pendientes (ticket #204, diseño de Romina 26/12/2026): solo los trabajadores que en su ficha tienen
	 * evaluación periódica, con la fecha en que vence la siguiente (última evaluación de la ficha o su ingreso + la
	 * periodicidad) y su alerta: próximo a vencer (días de aviso de la periodicidad) o vencida.
	 * «Evaluar» abre la ficha en «Cargo y remuneración» con la evaluación del cargo vigente (ticket #203).
	 * ?ver=vencer abre «Próximas a vencer».
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import { EMPRESA_NOMBRE } from '$lib/shared/empresaConstantes';
	import { getPersonal, hoyLima, type Personal } from '$lib/modules/personal/services/personal.service';
	import { getCentrosInfo, areaDeCentro, nombreDeCentro, type AreaPersonal, type CentroInfo } from '$lib/modules/rrhh/services/resumenPersonal.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';
	import {
		ESTADOS_PENDIENTE,
		PERIODICIDADES,
		getEvaluacionesHechas,
		infoPeriodicidad,
		pendienteDe,
		textoPeriodo,
		type EstadoPendiente,
		type Pendiente,
		type Periodicidad
	} from '$lib/modules/evaluaciones/services/evaluacionPeriodica.service';

	type PersonalEv = Personal & { evaluacion_periodica?: boolean; evaluacion_periodicidad?: Periodicidad | null; evaluacion_fecha_limite?: string | null };
	type Fila = { p: PersonalEv; d: Pendiente; area: AreaPersonal; lugar: string };

	const hoy = hoyLima();
	type Pestana = 'todos' | Periodicidad | 'vencer';
	let pestana = $state<Pestana>(page.url.searchParams.get('ver') === 'vencer' ? 'vencer' : 'todos');
	let cargando = $state(true);
	let sinMigracion = $state(false);
	let filas = $state<Fila[]>([]);
	let busqueda = $state('');
	let fArea = $state('');
	let fLugar = $state('');
	let fCargo = $state('');
	let fEstado = $state('');
	let pagina = $state(1);
	const POR_PAGINA = 10;
	const puedeAbrirFicha = $derived(hasPermiso('ver_rrhh_personal'));

	onMount(async () => {
		try {
			const [personal, hechas] = await Promise.all([getPersonal(supabase) as Promise<PersonalEv[]>, getEvaluacionesHechas(supabase)]);
			sinMigracion = personal.length > 0 && !('evaluacion_periodica' in personal[0]);
			const vigentes = personal.filter((p) => p.evaluacion_periodica && p.evaluacion_periodicidad && (!p.fecha_cese || p.fecha_cese >= hoy));
			const centros: Map<number, CentroInfo> = await getCentrosInfo(supabase, vigentes.map((p) => p.id_centro_costo).filter((x): x is number => !!x));
			filas = vigentes
				.map((p) => {
					const d = pendienteDe({ id_personal: p.id_personal, evaluacion_periodicidad: p.evaluacion_periodicidad!, evaluacion_fecha_limite: p.evaluacion_fecha_limite ?? null, fecha_ingreso: p.fecha_ingreso ?? null }, hechas, hoy);
					const c = p.id_centro_costo ? centros.get(p.id_centro_costo) : null;
					return d ? { p, d, area: areaDeCentro(c), lugar: c ? nombreDeCentro(c) : 'Corporativo' } : null;
				})
				.filter((x): x is Fila => !!x)
				.sort((a, b) => (a.d.vence ?? '9999').localeCompare(b.d.vence ?? '9999'));
		} catch (err) {
			toast.error(`No se pudieron cargar las evaluaciones pendientes. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	});

	const sinTilde = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
	const nombreP = (p: Personal) => [p.nombres, p.apellidos].filter(Boolean).join(' ') || p.nombre || `Código ${p.pin}`;
	const iniciales = (p: Personal) => nombreP(p).split(/\s+/).slice(0, 2).map((x) => x[0] ?? '').join('').toUpperCase();
	const fecha = (f: string | null) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : 'Sin fecha');
	const porVencer = (f: Fila) => f.d.estado === 'proximo' || f.d.estado === 'vencida';

	const filtradas = $derived(
		filas.filter(
			(f) =>
				(!fArea || f.area === fArea) &&
				(!fLugar || f.lugar === fLugar) &&
				(!fCargo || (f.p.cargo ?? '') === fCargo) &&
				(!fEstado || f.d.estado === fEstado) &&
				(!busqueda.trim() || sinTilde(`${nombreP(f.p)} ${f.p.numero_documento ?? ''} ${f.p.cargo ?? ''} ${f.lugar}`).includes(sinTilde(busqueda.trim())))
		)
	);
	const lista = $derived(pestana === 'todos' ? filtradas : pestana === 'vencer' ? filtradas.filter(porVencer) : filtradas.filter((f) => f.d.periodicidad === pestana));
	const totalPaginas = $derived(Math.max(1, Math.ceil(lista.length / POR_PAGINA)));
	const visibles = $derived(lista.slice((Math.min(pagina, totalPaginas) - 1) * POR_PAGINA, Math.min(pagina, totalPaginas) * POR_PAGINA));
	$effect(() => {
		void pestana; void fArea; void fLugar; void fCargo; void fEstado; void busqueda;
		pagina = 1;
	});

	const PESTANAS = $derived([
		{ id: 'todos' as Pestana, texto: 'Todos', n: filtradas.length },
		...PERIODICIDADES.map((x) => ({ id: x.value as Pestana, texto: x.label, n: filtradas.filter((f) => f.d.periodicidad === x.value).length })),
		{ id: 'vencer' as Pestana, texto: 'Próximas a vencer', n: filtradas.filter(porVencer).length }
	]);
	const opcionesDe = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
	const lugares = $derived(opcionesDe(filas.map((f) => f.lugar)));
	const cargos = $derived(opcionesDe(filas.map((f) => f.p.cargo ?? '')));
	const cuenta = (e: EstadoPendiente) => filtradas.filter((f) => f.d.estado === e).length;
	const pct = (n: number) => (filtradas.length ? Math.round((n / filtradas.length) * 100) : 0);
	const RESUMEN = $derived([
		{ n: filtradas.length, texto: 'Por evaluar', detalle: '(Total pendiente)', icono: 'fa-calendar-days', clase: 'bg-blue-50 text-blue-600' },
		{ n: cuenta('pendiente'), texto: 'Al día', detalle: `(${pct(cuenta('pendiente'))}%)`, icono: 'fa-circle-check', clase: 'bg-emerald-50 text-emerald-600' },
		{ n: cuenta('proximo'), texto: 'Próximas a vencer', detalle: '(dentro del aviso)', icono: 'fa-triangle-exclamation', clase: 'bg-amber-50 text-amber-600' },
		{ n: cuenta('vencida'), texto: 'Vencidas', detalle: `(${pct(cuenta('vencida'))}%)`, icono: 'fa-calendar-xmark', clase: 'bg-rose-50 text-rose-600' }
	]);
	const enlaceEvaluar = (f: Fila) => `/rrhh/personal?ficha=${f.p.id_personal}&seccion=cargo&evaluar=1`;
	const claseVence = (f: Fila) =>
		f.d.estado === 'vencida' || f.d.dias === 0 ? 'bg-rose-50 text-rose-700 border border-rose-200 rounded-full px-2 py-0.5 font-semibold' : 'text-slate-700';
	const textoVence = (f: Fila) => (f.d.dias === 0 ? `Hoy (${fecha(f.d.vence)})` : f.d.estado === 'vencida' ? `Vencido (${fecha(f.d.vence)})` : fecha(f.d.vence));
	const selectClase = 'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-200';
</script>

<svelte:head>
	<title>Evaluaciones pendientes | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Evaluaciones Pendientes" subtitulo="Evaluaciones de desempeño por programar y próximas a vencer" icono="fa-users">
		{#snippet acciones()}
			<span class="hidden xl:flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600"><span class="text-slate-400">Empresa:</span> {EMPRESA_NOMBRE}</span>
			<div class="relative">
				<i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400"></i>
				<input bind:value={busqueda} placeholder="Buscar colaborador, DNI u obra…" class="h-10 w-60 max-w-full rounded-xl border border-slate-200 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
			</div>
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-1.5 flex gap-1 overflow-x-auto" role="tablist" aria-label="Periodicidad">
			{#each PESTANAS as t (t.id)}
				<button type="button" role="tab" aria-selected={pestana === t.id} onclick={() => (pestana = t.id)} class={`shrink-0 px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-colors ${pestana === t.id ? 'bg-orange-500 text-white shadow' : 'text-slate-700 hover:bg-slate-50'}`}>
					{t.texto} ({cargando ? '…' : t.n})
				</button>
			{/each}
		</div>

		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">Área:
				<select bind:value={fArea} class={selectClase}><option value="">Todas</option><option>Obra</option><option>Consultoría</option><option>Corporativo</option></select>
			</label>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">Proyecto / Obra:
				<select bind:value={fLugar} class={selectClase}><option value="">Todos</option>{#each lugares as l}<option>{l}</option>{/each}</select>
			</label>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">Cargo:
				<select bind:value={fCargo} class={selectClase}><option value="">Todos</option>{#each cargos as c}<option>{c}</option>{/each}</select>
			</label>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">Estado:
				<select bind:value={fEstado} class={selectClase}><option value="">Todos</option><option value="pendiente">Pendiente</option><option value="proximo">Próximo a vencer</option><option value="vencida">Vencida</option></select>
			</label>
		</div>

		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
			<h2 class="px-4 py-3 flex items-center gap-2 text-base font-bold text-slate-800 border-b border-slate-100"><i class="far fa-calendar text-slate-600"></i> Colaboradores sin evaluación registrada</h2>
			{#if cargando}
				<div class="flex items-center justify-center py-16 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando…</span></div>
			{:else if sinMigracion}
				<p class="py-12 px-4 text-center text-sm text-amber-700">Falta actualizar la base de datos (migración «evaluación periódica» del 28/12/2026). Pide al administrador del sistema que la aplique.</p>
			{:else if !lista.length}
				<p class="py-12 px-4 text-center text-sm text-slate-400">
					{filas.length ? 'No hay colaboradores con estos filtros.' : 'Nadie tiene evaluación periódica todavía. Se indica en la ficha del trabajador → Cargo y remuneración → Evaluación periódica.'}
				</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-sm min-w-[64rem]">
						<thead class="bg-slate-50 text-xs text-slate-600 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-2 [&_th]:text-left">
							<tr><th class="w-10">#</th><th>Colaborador</th><th>Cargo</th><th>Obra / Proyecto / Área</th><th>Tipo</th><th>Periodo / Frecuencia</th><th>Vence el</th><th>Estado</th><th class="text-right">Acciones</th></tr>
						</thead>
						<tbody>
							{#each visibles as f, i (f.p.id_personal)}
								{@const tipo = infoPeriodicidad(f.d.periodicidad)}
								{@const est = ESTADOS_PENDIENTE[f.d.estado]}
								<tr class="border-b border-slate-100 hover:bg-slate-50/60">
									<td class="px-3 py-2 text-slate-500">{(Math.min(pagina, totalPaginas) - 1) * POR_PAGINA + i + 1}</td>
									<td class="px-3 py-2">
										<div class="flex items-center gap-2.5">
											{#if f.p.foto_url}
												<img src={toDriveThumbnailUrl(f.p.foto_url)} alt="" class="w-9 h-9 rounded-full object-cover bg-slate-100" referrerpolicy="no-referrer" />
											{:else}
												<span class="w-9 h-9 rounded-full bg-slate-200 text-slate-600 text-xs font-bold flex items-center justify-center">{iniciales(f.p)}</span>
											{/if}
											<span class="min-w-0"><span class="block font-semibold text-slate-800 truncate">{nombreP(f.p)}</span>{#if f.p.numero_documento}<span class="block text-[11px] text-slate-500">{f.p.tipo_documento ?? 'DNI'}: {f.p.numero_documento}</span>{/if}</span>
										</div>
									</td>
									<td class="px-3 py-2 text-slate-700">{f.p.cargo || '—'}</td>
									<td class="px-3 py-2 text-slate-700">{f.lugar}</td>
									<td class="px-3 py-2"><span class={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-lg border ${tipo?.clase ?? ''}`}><i class="far fa-calendar"></i> {tipo?.label}</span></td>
									<td class="px-3 py-2 text-slate-700 whitespace-nowrap">{textoPeriodo(f.d)}</td>
									<td class="px-3 py-2 whitespace-nowrap"><span class={claseVence(f)}>{textoVence(f)}</span></td>
									<td class="px-3 py-2"><span class={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${est.clase}`}><i class={`fas ${est.icono}`}></i> {est.texto}</span></td>
									<td class="px-3 py-2 text-right">
										{#if puedeAbrirFicha}
											<a href={enlaceEvaluar(f)} class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"><i class="fas fa-clipboard-check"></i> Evaluar</a>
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
					<span>Mostrando {(Math.min(pagina, totalPaginas) - 1) * POR_PAGINA + 1} a {Math.min(Math.min(pagina, totalPaginas) * POR_PAGINA, lista.length)} de {lista.length} colaboradores</span>
					{#if totalPaginas > 1}
						<div class="flex items-center gap-1">
							<button type="button" aria-label="Página anterior" disabled={pagina <= 1} onclick={() => (pagina -= 1)} class="w-9 h-9 rounded-lg border border-slate-200 disabled:opacity-40"><i class="fas fa-chevron-left text-xs"></i></button>
							{#each Array.from({ length: totalPaginas }, (_, k) => k + 1) as n}
								<button type="button" onclick={() => (pagina = n)} class={`w-9 h-9 rounded-lg text-sm font-semibold ${n === pagina ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{n}</button>
							{/each}
							<button type="button" aria-label="Página siguiente" disabled={pagina >= totalPaginas} onclick={() => (pagina += 1)} class="w-9 h-9 rounded-lg border border-slate-200 disabled:opacity-40"><i class="fas fa-chevron-right text-xs"></i></button>
						</div>
					{/if}
				</div>
			{/if}
		</div>

		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-[auto_1fr]">
			<div class="bg-slate-900 text-white px-6 py-4 flex items-center gap-3"><i class="fas fa-chart-column text-2xl"></i><span class="font-semibold leading-tight">Resumen<br />Pendientes</span></div>
			<div class="grid grid-cols-2 lg:grid-cols-4 divide-x divide-slate-100">
				{#each RESUMEN as r}
					<div class="px-4 py-3 flex items-center gap-3">
						<span class={`w-11 h-11 rounded-full flex items-center justify-center ${r.clase}`}><i class={`fas ${r.icono} text-lg`}></i></span>
						<span><span class="block text-2xl font-extrabold text-slate-800 leading-none">{cargando ? '…' : r.n}</span><span class="block text-sm text-slate-700">{r.texto}</span><span class="block text-xs text-slate-500">{r.detalle}</span></span>
					</div>
				{/each}
			</div>
		</div>

		<AccesosRapidos />
	</div>
</div>
