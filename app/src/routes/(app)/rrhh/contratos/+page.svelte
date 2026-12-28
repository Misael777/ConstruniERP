<script lang="ts">
	/**
	 * Recursos Humanos → Contratos (diseño de la clienta, 18/12/2026): contratos de los empleados, con sus vencimientos.
	 * Misma tabla que la ficha de Personal (personal_contrato); los estados se calculan en contratos.service.ts.
	 * ?estado=por_vencer abre con ese filtro.
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { isAdmin, permisosState } from '$lib/stores/permisos.svelte';
	import { verifyAdminCredentials } from '$lib/shared/adminAuth';
	import { abrirEnlaceExterno } from '$lib/shared/enlaceExterno';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import AdminConfirmModal from '$lib/shared/components/AdminConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getPersonal, hoyLima, type Personal } from '$lib/modules/personal/services/personal.service';
	import { subirArchivoPersonal } from '$lib/modules/personal/services/personalDocumentos.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import CampoArchivo from '$lib/modules/rrhh/components/subcontratistas/CampoArchivo.svelte';
	import DetalleContrato from '$lib/modules/rrhh/components/contratos/DetalleContrato.svelte';
	import { getCentrosInfo, type CentroInfo } from '$lib/modules/rrhh/services/resumenPersonal.service';
	import { exportarContratosXLSX } from '$lib/modules/rrhh/services/contratosExcel';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import { EMPRESA_NOMBRE } from '$lib/shared/empresaConstantes';
	import {
		ESTADOS_CONTRATO,
		TIPOS_CONTRATO,
		armarFilas,
		darDeBajaContrato,
		eliminarContratoPermanente,
		etiquetaTipo,
		filtrarContratos,
		firmarContrato,
		getContratos,
		kpisContratos,
		nombreEmpleado,
		restaurarContrato,
		textoEstado,
		type Contrato,
		type EstadoContrato,
		type FilaContrato
	} from '$lib/modules/rrhh/services/contratos.service';

	const hoy = hoyLima();
	const esAdmin = isAdmin();
	const POR_PAGINA = 25;
	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';
	const ICONO = 'w-8 h-8 rounded-lg text-slate-500 inline-flex items-center justify-center';

	let cargando = $state(true);
	let fallo = $state('');
	let contratos = $state.raw<Contrato[]>([]);
	let personal = $state.raw<Personal[]>([]);
	let centros = $state.raw<Map<number, CentroInfo>>(new Map());

	async function cargar() {
		try {
			const [c, p] = await Promise.all([getContratos(supabase), getPersonal(supabase)]);
			centros = await getCentrosInfo(supabase, p.map((x) => x.id_centro_costo).filter((x): x is number => !!x));
			contratos = c;
			personal = p;
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
			toast.error(`No se pudieron cargar los contratos. ${fallo}`);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	// ── Lista ──
	let verEliminados = $state(false);
	let q = $state('');
	let fTipo = $state('');
	const estadoInicial = page.url.searchParams.get('estado') ?? '';
	let fEstado = $state(estadoInicial in ESTADOS_CONTRATO ? estadoInicial : '');
	let fArea = $state('');
	// Ticket #200 (diseño de Romina): pestañas Todos / Vigentes / Por vencer / Vencidos / En renovación, filtro por cargo y
	// por vigencia (contratos que se cruzan con el rango elegido).
	let fRenovacion = $state(false);
	let fCargo = $state('');
	let fDesde = $state('');
	let fHasta = $state('');
	let pagina = $state(1);

	const todas = $derived(armarFilas(contratos, personal, centros, hoy));
	const filas = $derived(todas.filter((f) => f.c.estado !== 'baja'));
	const kpis = $derived(kpisContratos(filas));
	const registrados = $derived(filas.length - kpis.borradores);
	const lista = $derived(
		verEliminados
			? todas.filter((f) => f.c.estado === 'baja')
			: filtrarContratos(filas, { q, tipo: fTipo, estado: fEstado, area: fArea }).filter(
					(f) =>
						(!fRenovacion || !!f.renovacionPendiente) &&
						(!fCargo || f.cargo === fCargo) &&
						(!fDesde || !f.c.fecha_fin || f.c.fecha_fin >= fDesde) &&
						(!fHasta || !f.c.fecha_inicio || f.c.fecha_inicio <= fHasta)
				)
	);
	const cargosLista = $derived([...new Set(filas.map((f) => f.cargo).filter(Boolean))].sort((a, b) => a.localeCompare(b)));
	const enRenovacion = $derived(filas.filter((f) => !!f.renovacionPendiente).length);
	type Pestana = 'todos' | 'vigente' | 'por_vencer' | 'vencido' | 'renovacion';
	const pestana = $derived<Pestana>(fRenovacion ? 'renovacion' : fEstado === 'vigente' || fEstado === 'por_vencer' || fEstado === 'vencido' ? fEstado : fEstado ? ('' as Pestana) : 'todos');
	function elegirPestana(t: Pestana) {
		fRenovacion = t === 'renovacion';
		fEstado = t === 'todos' || t === 'renovacion' ? '' : t;
	}
	const PESTANAS: { id: Pestana; texto: string }[] = [
		{ id: 'todos', texto: 'Todos' },
		{ id: 'vigente', texto: 'Vigentes' },
		{ id: 'por_vencer', texto: 'Por vencer' },
		{ id: 'vencido', texto: 'Vencidos' },
		{ id: 'renovacion', texto: 'En renovación' }
	];
	const pct = (n: number) => (registrados ? Math.round((n / registrados) * 100) : 0);
	/** Duración del contrato en meses (o días si es menos de un mes). */
	function duracion(f: FilaContrato): string {
		if (!f.c.fecha_inicio || !f.c.fecha_fin) return '—';
		const [a1, m1, d1] = f.c.fecha_inicio.split('-').map(Number);
		const [a2, m2, d2] = f.c.fecha_fin.split('-').map(Number);
		const meses = Math.round((a2 - a1) * 12 + (m2 - m1) + (d2 + 1 - d1) / 30);
		if (meses >= 1) return `${meses} ${meses === 1 ? 'mes' : 'meses'}`;
		const dias = Math.round((Date.parse(`${f.c.fecha_fin}T00:00:00Z`) - Date.parse(`${f.c.fecha_inicio}T00:00:00Z`)) / 86_400_000) + 1;
		return `${dias} ${dias === 1 ? 'día' : 'días'}`;
	}
	const iniciales = (p: Personal) => nombreEmpleado(p).split(/\s+/).slice(0, 2).map((x) => x[0] ?? '').join('').toUpperCase();
	const paginas = $derived(Math.max(1, Math.ceil(lista.length / POR_PAGINA)));
	const actual = $derived(Math.min(pagina, paginas));
	const visibles = $derived(lista.slice((actual - 1) * POR_PAGINA, actual * POR_PAGINA));
	$effect(() => {
		void [q, fTipo, fEstado, fArea, fRenovacion, fCargo, fDesde, fHasta, verEliminados];
		pagina = 1;
	});
	const hayFiltros = $derived(!!(q || fTipo || fEstado || fArea || fRenovacion || fCargo || fDesde || fHasta));
	function limpiar() {
		q = fTipo = fEstado = fArea = fCargo = fDesde = fHasta = '';
		fRenovacion = false;
	}

	const opcionesTipo = $derived([{ value: '', label: 'Todos' }, ...TIPOS_CONTRATO, ...(filas.some((f) => !f.tipo) ? [{ value: 'sin', label: 'Sin definir' }] : [])]);
	const opcionesEstado = [{ value: '', label: 'Todos' }, ...(Object.keys(ESTADOS_CONTRATO) as EstadoContrato[]).map((e) => ({ value: e, label: ESTADOS_CONTRATO[e].texto }))];
	const opcionesArea = [{ value: '', label: 'Todas' }, ...['Obra', 'Consultoría', 'Corporativo'].map((a) => ({ value: a, label: a }))];
	const tarjetas = $derived([
		{ pestana: 'todos' as Pestana, titulo: 'Contratos registrados', detalle: kpis.porFirmar ? `${kpis.porFirmar} por firmar` : '', valor: registrados, icono: 'fa-users', color: 'bg-orange-50 text-orange-500' },
		{ pestana: 'vigente' as Pestana, titulo: 'Vigentes', detalle: '', valor: kpis.vigentes, icono: 'fa-circle-check', color: 'bg-emerald-50 text-emerald-600' },
		{ pestana: 'por_vencer' as Pestana, titulo: 'Por vencer', detalle: '(≤ 30 días)', valor: kpis.porVencer, icono: 'fa-clock', color: 'bg-amber-50 text-amber-500' },
		{ pestana: 'vencido' as Pestana, titulo: kpis.vencidos === 1 ? 'Vencido' : 'Vencidos', detalle: '', valor: kpis.vencidos, icono: 'fa-calendar-xmark', color: 'bg-rose-50 text-rose-600' },
		{ pestana: 'renovacion' as Pestana, titulo: 'En renovación', detalle: '', valor: enRenovacion, icono: 'fa-arrows-rotate', color: 'bg-violet-50 text-violet-600' }
	]);
	const fecha = (f: string | null) => (f ? f.split('-').reverse().join('/') : '—');

	let exportando = $state(false);
	async function exportar() {
		exportando = true;
		try {
			await exportarContratosXLSX(lista, `Contratos_${hoy}.xlsx`);
		} catch (err) {
			toast.error(`No se pudo exportar. ${describeError(err)}`);
		} finally {
			exportando = false;
		}
	}
	async function abrirDocumento(url: string) {
		try {
			await abrirEnlaceExterno(url);
		} catch (err) {
			toast.error(`No se pudo abrir el documento. ${describeError(err)}`);
		}
	}

	// Nuevo, editar, continuar borrador y renovar: /rrhh/contratos/nuevo
	const editar = (f: FilaContrato) => goto(`/rrhh/contratos/nuevo?id=${f.c.id_contrato}`);
	const renovar = (f: FilaContrato) => goto(`/rrhh/contratos/nuevo?renovar=${f.c.id_contrato}`);
	let guardando = $state(false);
	let subiendo = $state(false);

	// ── Firmar ──
	let firma = $state<{ f: FilaContrato | null; fecha: string; archivo: string | null }>({ f: null, fecha: hoy, archivo: null });
	const abrirFirma = (f: FilaContrato) => (firma = { f, fecha: hoy, archivo: f.c.archivo_url });
	async function guardarFirma() {
		if (!firma.f) return;
		if (subiendo) return toast.error('Espera a que termine de subir el archivo.');
		if (!firma.fecha) return toast.error('Ingresa la fecha de firma.');
		guardando = true;
		try {
			await firmarContrato(supabase, firma.f.c.id_contrato, firma.fecha, firma.archivo);
			toast.success('Contrato firmado.');
			firma.f = null;
			await cargar();
		} catch (err) {
			toast.error(`No se pudo registrar la firma. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	let detalle = $state.raw<FilaContrato | null>(null);

	// ── Baja / restaurar / eliminar ──
	let confirmar = $state.raw<{ titulo: string; mensaje: string; boton: string; peligro: boolean; accion: () => Promise<void> } | null>(null);
	async function ejecutar() {
		if (!confirmar) return;
		try {
			await confirmar.accion();
			confirmar = null;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	const rotulo = (f: FilaContrato) => `el contrato ${f.c.numero ?? 'sin número'} de ${nombreEmpleado(f.p)}`;
	const darDeBaja = (f: FilaContrato) =>
		(confirmar = {
			titulo: 'Dar de baja el contrato',
			mensaje: `Se ocultará ${rotulo(f)}, también en su ficha de Personal y en las alertas. Un administrador puede restaurarlo.`,
			boton: 'Dar de baja',
			peligro: true,
			accion: async () => {
				await darDeBajaContrato(supabase, f.c.id_contrato);
				toast.success('Contrato dado de baja.');
			}
		});
	const restaurar = (f: FilaContrato) =>
		(confirmar = {
			titulo: 'Restaurar contrato',
			mensaje: `Volverá a la lista ${rotulo(f)}.`,
			boton: 'Restaurar',
			peligro: false,
			accion: async () => {
				await restaurarContrato(supabase, f.c.id_contrato);
				toast.success('Contrato restaurado.');
			}
		});

	let porEliminar = $state.raw<FilaContrato | null>(null);
	async function eliminar(email: string, password: string) {
		if (!porEliminar) return;
		const v = await verifyAdminCredentials(email, password);
		if (!v.success) return void toast.error(v.message);
		try {
			await eliminarContratoPermanente(supabase, porEliminar.c.id_contrato);
			porEliminar = null;
			toast.success('Contrato eliminado permanentemente.');
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
</script>

<svelte:head>
	<title>Contratos | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado
		titulo={verEliminados ? 'Contratos eliminados' : 'Contratos de Empleados'}
		subtitulo={verEliminados ? 'Solo administradores: restaurar o eliminar permanentemente' : `Gestión de contratos del personal propio de ${EMPRESA_NOMBRE}${kpis.borradores ? ` · ${kpis.borradores} ${kpis.borradores === 1 ? 'borrador' : 'borradores'}` : ''}`}
		icono="fa-users"
	>
		{#snippet acciones()}
			{#if !verEliminados}
				<div class="relative">
					<i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none"></i>
					<input bind:value={q} placeholder="Buscar empleado, DNI, cargo o área…" aria-label="Buscar empleado, DNI, cargo o área" class="h-10 w-64 max-w-full rounded-xl border border-slate-200 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
				</div>
			{/if}
			{#if esAdmin}
				<button type="button" onclick={() => (verEliminados = !verEliminados)} class={`h-10 px-3 rounded-xl border text-sm font-semibold flex items-center gap-2 ${verEliminados ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
					<i class={`fas ${verEliminados ? 'fa-arrow-left' : 'fa-trash-can-arrow-up'}`}></i>{verEliminados ? 'Volver' : 'Ver eliminados'}
				</button>
			{/if}
			{#if !verEliminados}
				<button type="button" onclick={exportar} disabled={exportando || !lista.length} class="h-10 px-4 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold flex items-center gap-2 hover:bg-slate-50 disabled:opacity-50"><i class={`fas ${exportando ? 'fa-spinner fa-spin' : 'fa-download'}`}></i> Exportar</button>
				<button type="button" onclick={() => goto('/rrhh/contratos/nuevo')} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm disabled:opacity-50"><i class="fas fa-plus"></i> Nuevo contrato</button>
			{/if}
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		{#if !verEliminados}
			<div class="flex flex-wrap gap-2" role="tablist" aria-label="Estado del contrato">
				{#each PESTANAS as t (t.id)}
					<button type="button" role="tab" aria-selected={pestana === t.id} onclick={() => elegirPestana(t.id)} class={`px-5 py-2 rounded-xl text-sm font-semibold transition-colors ${pestana === t.id ? 'bg-orange-500 text-white shadow' : 'bg-white border border-slate-100 text-slate-700 hover:bg-slate-50 shadow-sm'}`}>{t.texto}</button>
				{/each}
			</div>

			<div class="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
				{#each tarjetas as k}
					<button
						type="button"
						onclick={() => elegirPestana(pestana === k.pestana ? 'todos' : k.pestana)}
						aria-pressed={pestana === k.pestana}
						title={pestana === k.pestana ? 'Quitar el filtro' : `Ver solo: ${k.titulo}`}
						class={`text-left bg-white border rounded-2xl shadow-sm p-4 flex items-center gap-3 min-w-0 transition-colors ${pestana === k.pestana && k.pestana !== 'todos' ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-100 hover:border-slate-300'}`}
					>
						<span class={`w-12 h-12 rounded-full hidden sm:flex items-center justify-center shrink-0 ${k.color}`}><i class={`fas ${k.icono} text-xl`}></i></span>
						<span class="min-w-0">
							<span class="block text-2xl font-extrabold leading-tight text-slate-800">{cargando ? '…' : k.valor}</span>
							<span class="block text-sm text-slate-700 leading-tight">{k.titulo}</span>
							{#if k.detalle}<span class="block text-xs text-slate-500">{k.detalle}</span>{/if}
						</span>
					</button>
				{/each}
			</div>

			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-3 grid grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.4fr)] gap-3">
				<div class={LB}>Área:<SelectConSaldo options={opcionesArea} value={fArea} onchange={(v) => (fArea = v)} /></div>
				<div class={LB}>Cargo:<SelectConSaldo options={[{ value: '', label: 'Todos' }, ...cargosLista.map((c) => ({ value: c, label: c }))]} value={fCargo} onchange={(v) => (fCargo = v)} /></div>
				<div class={LB}>Tipo de contrato:<SelectConSaldo options={opcionesTipo} value={fTipo} onchange={(v) => (fTipo = v)} /></div>
				<div class={LB}>Estado:<SelectConSaldo options={opcionesEstado} value={fEstado} onchange={(v) => { fEstado = v; fRenovacion = false; }} /></div>
				<div class={`${LB} col-span-2 lg:col-span-1`}>Vigencia entre:
					<div class="flex items-center gap-2"><input type="date" bind:value={fDesde} aria-label="Vigencia desde" class={IN} /><span class="text-slate-400 font-normal">a</span><input type="date" bind:value={fHasta} aria-label="Vigencia hasta" class={IN} /></div>
				</div>
			</div>
		{/if}

		<section class="bg-white border border-slate-100 rounded-2xl shadow-sm min-w-0 overflow-hidden">
			{#if cargando}
				<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
			{:else if fallo}
				<div class="py-12 px-4 flex flex-col items-center gap-3 text-center text-sm text-slate-500">
					<span>No se pudieron cargar los contratos. {fallo}</span>
					<button type="button" onclick={cargar} class="h-9 px-4 rounded-xl border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50">Reintentar</button>
				</div>
			{:else}
				{#if !verEliminados}
					<div class="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100">
						<h2 class="flex items-center gap-2 text-base font-bold text-slate-800"><i class="far fa-file-lines text-slate-600"></i> Listado de Contratos</h2>
						{#if hayFiltros}<button type="button" onclick={limpiar} class="text-xs font-semibold text-blue-600 hover:underline">Quitar filtros</button>{/if}
					</div>
				{/if}
				<div class="overflow-x-auto">
					<table class="w-full text-sm min-w-[68rem]">
						<thead>
							<tr class="text-left text-xs text-slate-600 bg-slate-50 [&_th]:font-semibold [&_th]:py-3 [&_th]:px-3"><th class="w-10">#</th><th>Empleado</th><th>Cargo</th><th>Área</th><th>Tipo de contrato</th><th>Inicio</th><th>Vencimiento</th><th>Duración</th><th>Estado</th><th class="text-right">Acciones</th></tr>
						</thead>
						<tbody>
							{#each visibles as f, i (f.c.id_contrato)}
								<tr class="border-t border-slate-100 hover:bg-slate-50/60 [&_td]:py-3 [&_td]:px-3">
									<td class="text-slate-500">{(actual - 1) * POR_PAGINA + i + 1}</td>
									<td>
										<div class="flex items-center gap-2.5">
											{#if f.p.foto_url}
												<img src={toDriveThumbnailUrl(f.p.foto_url)} alt="" class="w-9 h-9 rounded-full object-cover bg-slate-100" referrerpolicy="no-referrer" />
											{:else}
												<span class="w-9 h-9 rounded-full bg-slate-200 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0">{iniciales(f.p)}</span>
											{/if}
											<span class="min-w-0"><span class="block font-semibold text-slate-800">{nombreEmpleado(f.p)}</span>{#if f.p.numero_documento}<span class="block text-[11px] text-slate-500">{f.p.tipo_documento ?? 'DNI'}: {f.p.numero_documento}</span>{/if}</span>
										</div>
									</td>
									<td class="text-slate-700">{f.cargo || 'Sin cargo'}</td>
									<td class="text-slate-700">{f.area}</td>
									<td class="text-slate-700 whitespace-nowrap">{etiquetaTipo(f.tipo)}</td>
									<td class="text-slate-700 whitespace-nowrap tabular-nums">{fecha(f.c.fecha_inicio)}</td>
									<td class="whitespace-nowrap tabular-nums"><span class={f.estado === 'vencido' || f.estado === 'por_vencer' ? 'px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 font-semibold' : 'text-slate-700'}>{fecha(f.c.fecha_fin)}</span></td>
									<td class="text-slate-700 whitespace-nowrap">{duracion(f)}</td>
									<td>
										<span class={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${ESTADOS_CONTRATO[f.estado].clase}`}>{textoEstado(f)}</span>
										{#if f.renovacionPendiente}<div class="text-[11px] text-blue-600 mt-1">Renovación por firmar</div>{/if}
									</td>
									<td class="text-right whitespace-nowrap">
										{#if verEliminados}
											<button type="button" onclick={() => restaurar(f)} class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100">Restaurar</button>
											<button type="button" onclick={() => (porEliminar = f)} class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 ml-1">Eliminar permanentemente</button>
										{:else}
											{#if (f.estado === 'por_vencer' || f.estado === 'vencido') && !f.renovacionPendiente}
												<button type="button" onclick={() => renovar(f)} class={`${ICONO} hover:bg-amber-50 hover:text-amber-600`} title="Renovar" aria-label="Renovar"><i class="fas fa-rotate"></i></button>
											{:else if f.estado === 'por_firmar'}
												<button type="button" onclick={() => abrirFirma(f)} class={`${ICONO} hover:bg-blue-50 hover:text-blue-600`} title="Registrar firma" aria-label="Registrar firma"><i class="fas fa-signature"></i></button>
											{/if}
											<button type="button" onclick={() => (detalle = f)} class={`${ICONO} hover:bg-blue-50 hover:text-blue-600`} title="Ver detalle" aria-label="Ver detalle"><i class="fas fa-eye"></i></button>
											<button type="button" onclick={() => editar(f)} class={`${ICONO} hover:bg-blue-50 hover:text-blue-600`} title={f.estado === 'borrador' ? 'Continuar borrador' : 'Editar'} aria-label={f.estado === 'borrador' ? 'Continuar borrador' : 'Editar'}><i class="fas fa-pen"></i></button>
											<button
												type="button"
												onclick={() => f.c.archivo_url && abrirDocumento(f.c.archivo_url)}
												disabled={!f.c.archivo_url}
												class={`${ICONO} hover:bg-blue-50 hover:text-blue-600 disabled:opacity-30`}
												title={f.c.archivo_url ? 'Abrir documento' : 'Sin documento adjunto'}
												aria-label={f.c.archivo_url ? 'Abrir documento' : 'Sin documento adjunto'}><i class="fas fa-file-lines"></i></button
											>
											<button type="button" onclick={() => darDeBaja(f)} class={`${ICONO} hover:bg-rose-50 hover:text-rose-600`} title="Dar de baja" aria-label="Dar de baja"><i class="fas fa-trash-can"></i></button>
										{/if}
									</td>
								</tr>
							{:else}
								<tr>
									<td colspan="10" class="text-center text-slate-400">
										<div class="py-10 flex flex-col items-center gap-3">
											{#if verEliminados}
												No hay contratos eliminados.
											{:else if hayFiltros}
												<span>Ningún contrato coincide con la búsqueda.</span>
												<button type="button" onclick={limpiar} class="text-sm font-semibold text-blue-600 hover:underline">Quitar filtros</button>
											{:else}
												Aún no hay contratos. Registra el primero con «Nuevo contrato».
											{/if}
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				{#if paginas > 1}
					<div class="flex items-center justify-between gap-3 px-4 py-3 border-t border-slate-100 text-sm text-slate-600">
						<span>Mostrando {(actual - 1) * POR_PAGINA + 1} a {Math.min(actual * POR_PAGINA, lista.length)} de {lista.length} contratos</span>
						<div class="flex items-center gap-1">
							<button type="button" onclick={() => (pagina = actual - 1)} disabled={actual === 1} class="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40" aria-label="Página anterior"><i class="fas fa-chevron-left"></i></button>
							{#each Array.from({ length: paginas }, (_, k) => k + 1) as n}
								<button type="button" onclick={() => (pagina = n)} class={`w-9 h-9 rounded-lg text-sm font-semibold ${n === actual ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{n}</button>
							{/each}
							<button type="button" onclick={() => (pagina = actual + 1)} disabled={actual === paginas} class="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40" aria-label="Página siguiente"><i class="fas fa-chevron-right"></i></button>
						</div>
					</div>
				{/if}
			{/if}
		</section>

		{#if !verEliminados && !cargando && !fallo}
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-[auto_1fr]">
				<div class="bg-slate-900 text-white px-6 py-4 flex items-center gap-3"><i class="fas fa-chart-column text-2xl"></i><span class="font-semibold leading-tight">Resumen<br />de Contratos</span></div>
				<div class="grid grid-cols-2 lg:grid-cols-4 divide-x divide-slate-100">
					{#each [{ n: registrados, t: 'Total de contratos', d: '', i: 'fa-users', c: 'bg-orange-50 text-orange-500' }, { n: kpis.vigentes, t: 'Vigentes', d: `(${pct(kpis.vigentes)}%)`, i: 'fa-circle-check', c: 'bg-emerald-50 text-emerald-600' }, { n: kpis.porVencer, t: 'Por vencer', d: `(${pct(kpis.porVencer)}%)`, i: 'fa-clock', c: 'bg-amber-50 text-amber-500' }, { n: kpis.vencidos, t: kpis.vencidos === 1 ? 'Vencido' : 'Vencidos', d: `(${pct(kpis.vencidos)}%)`, i: 'fa-calendar-xmark', c: 'bg-rose-50 text-rose-600' }] as r}
						<div class="px-4 py-3 flex items-center gap-3">
							<span class={`w-11 h-11 rounded-full flex items-center justify-center ${r.c}`}><i class={`fas ${r.i} text-lg`}></i></span>
							<span><span class="block text-2xl font-extrabold text-slate-800 leading-none">{r.n}</span><span class="block text-sm text-slate-700">{r.t}</span>{#if r.d}<span class="block text-xs text-slate-500">{r.d}</span>{/if}</span>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</div>
</div>

<ModalBase open={!!firma.f} titulo="Registrar firma" icono="fa-signature" ancho="max-w-md" {guardando} textoGuardar="Marcar como firmado" onClose={() => (firma.f = null)} onGuardar={guardarFirma}>
	{#if firma.f}
		<p class="text-sm text-slate-600">Contrato {firma.f.c.numero ?? 'sin número'} de <strong>{nombreEmpleado(firma.f.p)}</strong>.</p>
		<label class={LB}>Fecha de firma *<input class={IN} type="date" bind:value={firma.fecha} /></label>
		<div class={LB}>
			<span>Documento firmado</span>
			<CampoArchivo bind:url={firma.archivo} subir={(a) => subirArchivoPersonal(a, firma.f?.p.numero_documento ?? '', 'contrato')} onSubiendo={(v) => (subiendo = v)} />
		</div>
	{/if}
</ModalBase>

<DetalleContrato fila={detalle} {filas} onVer={(f) => (detalle = f)} onAbrir={abrirDocumento} onClose={() => (detalle = null)} />

<ConfirmModal open={!!confirmar} title={confirmar?.titulo ?? ''} message={confirmar?.mensaje ?? ''} confirmLabel={confirmar?.boton ?? 'Confirmar'} danger={confirmar?.peligro ?? true} onConfirm={ejecutar} onClose={() => (confirmar = null)} />
<AdminConfirmModal
	open={!!porEliminar}
	title="Eliminar contrato permanentemente"
	message={porEliminar ? `Se borrará ${rotulo(porEliminar)}. No se puede deshacer. Ingresa el correo y la contraseña de un administrador.` : ''}
	confirmLabel="Eliminar permanentemente"
	onConfirm={eliminar}
	onClose={() => (porEliminar = null)}
/>
