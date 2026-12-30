<script lang="ts">
	/**
	 * Finanzas → Planificación Financiera → Deudas (Fase 1, diseño «Deudas» de Miro): deudas por centro de costo, bandeja
	 * para generar sus cuotas como Cuentas por Pagar, deudas por centro (saldo), próximos vencimientos y resumen.
	 * Las cuotas se pagan en Transacciones como cualquier Cuenta por Pagar.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, isAdmin, permisosState } from '$lib/stores/permisos.svelte';
	import { verifyAdminCredentials } from '$lib/shared/adminAuth';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import AdminConfirmModal from '$lib/shared/components/AdminConfirmModal.svelte';
	import FranjaResumen from '$lib/shared/components/FranjaResumen.svelte';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';
	import DeudaModal from '$lib/modules/planificacion/components/DeudaModal.svelte';
	import DeudaDetalleModal from '$lib/modules/planificacion/components/DeudaDetalleModal.svelte';
	import EstadoDeudaChip from '$lib/modules/planificacion/components/EstadoDeudaChip.svelte';
	import { AMBITOS, cortoAmbito, nombreAmbito, type Ambito } from '$lib/modules/planificacion/services/ambito';
	import {
		cuotaDelMes,
		enSoles,
		estadoVisible,
		proximaCuota,
		proximaSinGenerar,
		proximosVencimientos,
		resumenDeudas,
		saldoActual,
		type EstadoVisible
	} from '$lib/modules/planificacion/services/deudaCalculo';
	import {
		PRIORIDADES_DEUDA,
		TIPOS_DEUDA,
		darDeBajaDeuda,
		eliminarDeudaPermanente,
		generarCuotas,
		getDeudas,
		iconoTipoDeuda,
		nombreFrecuencia,
		nombreTipoDeuda,
		restaurarDeuda,
		type CuotaDeuda,
		type Deuda
	} from '$lib/modules/planificacion/services/deudas.service';
	import { diaMes, fecha, porcentaje, soles } from '$lib/modules/planificacion/services/formato';

	const hoy = hoyLima();
	const mes = hoy.slice(0, 7);
	const POR_PAGINA = 10;
	const COLOR: Record<Ambito | 'sin', string> = { obra: '#1e3a8a', corporativo: '#f97316', consultoria: '#f59e0b', sin: '#cbd5e1' };
	const CHIP: Record<Ambito | 'sin', string> = {
		corporativo: 'bg-green-50 text-green-700 border-green-200',
		obra: 'bg-blue-50 text-blue-700 border-blue-200',
		consultoria: 'bg-amber-50 text-amber-700 border-amber-200',
		sin: 'bg-slate-50 text-slate-500 border-slate-200'
	};

	const puedeVer = $derived(hasPermiso('ver_finanzas_planificacion'));
	const puedeEditar = $derived(hasPermiso('editar_finanzas_planificacion'));

	let cargando = $state(true);
	let sinMigracion = $state(false);
	let deudas = $state.raw<Deuda[]>([]);
	let cuotas = $state.raw<CuotaDeuda[]>([]);
	let verEliminados = $state(false);

	let fArea = $state<'todas' | Ambito | 'vencidas'>('todas');
	let fTipo = $state('');
	let fAcreedor = $state('');
	let fEstado = $state<'activas' | 'todas' | EstadoVisible>('activas');
	let busqueda = $state('');
	let pagina = $state(1);
	let seleccion = $state<number[]>([]);

	let editando = $state<Deuda | null | undefined>(undefined);
	let viendo = $state<Deuda | null>(null);
	let menu = $state<number | null>(null);
	let aBaja = $state<Deuda | null>(null);
	let aRestaurar = $state<Deuda | null>(null);
	let aEliminar = $state<Deuda | null>(null);
	let generando = $state(false);
	let confirmarBandeja = $state(false);

	async function cargar() {
		cargando = true;
		try {
			const r = await getDeudas(supabase, verEliminados);
			deudas = r.deudas;
			cuotas = r.cuotas;
			sinMigracion = r.sinMigracion;
			seleccion = seleccion.filter((id) => r.deudas.some((d) => d.id_deuda === id));
			if (viendo) viendo = r.deudas.find((d) => d.id_deuda === viendo!.id_deuda) ?? null;
		} catch (err) {
			toast.error(`No se pudieron cargar las deudas. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(() => {
		if (puedeVer) cargar();
		else cargando = false;
	});

	function toggleEliminados() {
		verEliminados = !verEliminados;
		seleccion = [];
		pagina = 1;
		cargar();
	}

	const estadoDe = (d: Deuda) => estadoVisible(d, cuotas, hoy);
	const activa = (d: Deuda) => d.activo && d.estado === 'activa';

	const conteo = $derived({
		todas: deudas.length,
		corporativo: deudas.filter((d) => d.ambito === 'corporativo').length,
		obra: deudas.filter((d) => d.ambito === 'obra').length,
		consultoria: deudas.filter((d) => d.ambito === 'consultoria').length,
		vencidas: deudas.filter((d) => estadoDe(d) === 'vencida').length
	});

	const filtradas = $derived.by(() => {
		const q = busqueda.trim().toLowerCase();
		return deudas.filter((d) => {
			const e = estadoDe(d);
			if (fArea === 'vencidas' ? e !== 'vencida' : fArea !== 'todas' && d.ambito !== fArea) return false;
			if (fTipo && d.tipo !== fTipo) return false;
			if (fAcreedor && String(d.id_proveedor) !== fAcreedor) return false;
			if (!verEliminados) {
				if (fEstado === 'activas' && !['activa', 'vencida'].includes(e)) return false;
				if (fEstado !== 'activas' && fEstado !== 'todas' && e !== fEstado) return false;
			}
			if (q && ![d.codigo, d.proveedor?.razon_social, d.destino, d.centro_costo?.codigo, d.centro_costo?.nombre, nombreTipoDeuda(d.tipo)].some((x) => (x ?? '').toLowerCase().includes(q)))
				return false;
			return true;
		});
	});
	const paginas = $derived(Math.max(1, Math.ceil(filtradas.length / POR_PAGINA)));
	const visibles = $derived(filtradas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA));
	$effect(() => {
		if (pagina > paginas) pagina = paginas;
	});

	const totalCuotaMes = $derived(filtradas.reduce((t, d) => t + cuotaDelMes(d, cuotas, mes), 0));
	const resumen = $derived(resumenDeudas(deudas, cuotas, hoy));
	const vencimientos = $derived(proximosVencimientos(deudas.filter(activa), cuotas, hoy, 30));

	const opcionesTipo = [{ value: '', label: 'Todos los tipos' }, ...TIPOS_DEUDA.map((t) => ({ value: t.valor, label: t.nombre }))];
	const opcionesAcreedor = $derived([
		{ value: '', label: 'Todos los acreedores' },
		...[...new Map(deudas.map((d) => [d.id_proveedor, d.proveedor?.razon_social ?? '—'])).entries()].map(([id, n]) => ({ value: String(id), label: n }))
	]);
	const opcionesEstado = [
		{ value: 'activas', label: 'Estado: Activas' },
		{ value: 'todas', label: 'Estado: Todas' },
		{ value: 'vencida', label: 'Vencidas' },
		{ value: 'pagada', label: 'Pagadas' },
		{ value: 'cancelada', label: 'Canceladas' },
		{ value: 'refinanciada', label: 'Refinanciadas' }
	];

	// ── Bandeja: la próxima cuota sin generar de cada deuda marcada ──
	const bandeja = $derived(
		seleccion
			.map((id) => deudas.find((d) => d.id_deuda === id))
			.filter((d): d is Deuda => !!d)
			.map((d) => ({ deuda: d, cuota: proximaSinGenerar(d, cuotas) }))
	);
	const totalBandeja = $derived(bandeja.reduce((t, b) => t + (b.cuota?.monto ?? 0), 0));
	const marcable = (d: Deuda) => puedeEditar && activa(d) && !!proximaSinGenerar(d, cuotas);
	function marcar(id: number, si: boolean) {
		seleccion = si ? [...new Set([...seleccion, id])] : seleccion.filter((x) => x !== id);
	}
	const marcablesVisibles = $derived(visibles.filter(marcable));
	const todasMarcadas = $derived(marcablesVisibles.length > 0 && marcablesVisibles.every((d) => seleccion.includes(d.id_deuda)));

	async function generarBandeja() {
		generando = true;
		let ok = 0;
		const fallos: string[] = [];
		try {
			for (const b of bandeja) {
				if (!b.cuota) continue;
				try {
					ok += await generarCuotas(supabase, b.deuda, cuotas, 'proxima', permisosState.userName || null);
				} catch (err) {
					fallos.push(`${b.deuda.codigo}: ${describeError(err)}`);
				}
			}
			if (ok) toast.success(`Se generaron ${ok} obligación(es) de pago en Cuentas por Pagar`);
			if (fallos.length) toast.error(`No se pudieron generar: ${fallos.join(' · ')}`);
			seleccion = [];
			await cargar();
		} finally {
			generando = false;
			confirmarBandeja = false;
		}
	}

	async function darDeBaja() {
		if (!aBaja) return;
		try {
			await darDeBajaDeuda(supabase, aBaja.id_deuda);
			toast.success(`Deuda ${aBaja.codigo} dada de baja`);
			aBaja = null;
			await cargar();
		} catch (err) {
			toast.error(`No se pudo dar de baja. ${describeError(err)}`);
		}
	}
	async function restaurar() {
		if (!aRestaurar) return;
		try {
			await restaurarDeuda(supabase, aRestaurar.id_deuda);
			toast.success(`Deuda ${aRestaurar.codigo} restaurada`);
			aRestaurar = null;
			await cargar();
		} catch (err) {
			toast.error(`No se pudo restaurar. ${describeError(err)}`);
		}
	}
	async function eliminar(email: string, password: string) {
		if (!aEliminar) return;
		const v = await verifyAdminCredentials(email, password);
		if (!v.success) throw new Error(v.message);
		await eliminarDeudaPermanente(supabase, aEliminar.id_deuda);
		toast.success(`Deuda ${aEliminar.codigo} eliminada`);
		aEliminar = null;
		await cargar();
	}

	const segmentos = $derived(
		(['obra', 'corporativo', 'consultoria', 'sin'] as const).map((k) => ({ valor: resumen.porAmbito[k].saldo, color: COLOR[k] }))
	);
	const logo = (d: Deuda) => (d.proveedor?.logo_url ? toDriveThumbnailUrl(d.proveedor.logo_url) : null);
	const prioridad = (p: string) => PRIORIDADES_DEUDA.find((x) => x.valor === p) ?? PRIORIDADES_DEUDA[1];
</script>

<svelte:window onclick={() => (menu = null)} />

{#if !puedeVer}
	<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-500">No tienes acceso a Planificación Financiera. Pide el permiso en IAM → Roles y Permisos.</div>
{:else}
	<div class="flex flex-col gap-4">
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-6 py-4 flex flex-wrap items-center gap-3">
			<div class="min-w-0 flex-1">
				<h1 class="text-2xl font-bold text-slate-800">{verEliminados ? 'Deudas eliminadas' : 'Deudas'}</h1>
				<p class="text-sm text-slate-500">
					{#if verEliminados}<span class="px-2 py-0.5 rounded-full bg-red-50 text-red-600 text-xs font-semibold">Solo administradores</span>{:else}Gestión de deudas y obligaciones por centro de costo{/if}
				</p>
			</div>
			{#if isAdmin()}
				<button type="button" onclick={toggleEliminados} class="px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50">
					<i class={`fas ${verEliminados ? 'fa-arrow-left' : 'fa-trash-can'} mr-1`}></i>{verEliminados ? 'Volver' : 'Ver eliminados'}
				</button>
			{/if}
			{#if puedeEditar && !verEliminados && !sinMigracion}
				<button type="button" onclick={() => (editando = null)} class="px-4 py-2 rounded-lg bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600"><i class="fas fa-plus mr-1"></i>Nueva Deuda</button>
			{/if}
		</div>

		{#if sinMigracion}
			<div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
				Falta crear las tablas de Deudas en la base de datos (migraciones <b>20261231100000_fin_planificacion_base.sql</b> y <b>20261231110000_fin_deuda.sql</b>). El resto del ERP funciona igual.
			</div>
		{:else}
			<!-- Lista -->
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
				<div class="flex flex-wrap items-center gap-2">
					{#each [
						{ k: 'todas', n: 'Todas', c: conteo.todas, cls: 'bg-blue-600 text-white', clsOff: 'text-blue-700 bg-blue-50' },
						{ k: 'corporativo', n: 'Corporativo', c: conteo.corporativo, cls: 'bg-green-600 text-white', clsOff: 'text-green-700 bg-green-50' },
						{ k: 'obra', n: 'Obras', c: conteo.obra, cls: 'bg-blue-800 text-white', clsOff: 'text-blue-800 bg-blue-50' },
						{ k: 'consultoria', n: 'Consultoría', c: conteo.consultoria, cls: 'bg-amber-500 text-white', clsOff: 'text-amber-700 bg-amber-50' },
						{ k: 'vencidas', n: 'Vencidas', c: conteo.vencidas, cls: 'bg-red-600 text-white', clsOff: 'text-red-600 bg-red-50' }
					] as b (b.k)}
						<button type="button" onclick={() => { fArea = b.k as typeof fArea; pagina = 1; }} class={`px-3 py-1.5 rounded-full text-sm font-semibold flex items-center gap-2 ${fArea === b.k ? b.cls : b.clsOff}`}>
							{b.n}<span class={`min-w-5 h-5 px-1 rounded-full text-[11px] flex items-center justify-center ${fArea === b.k ? 'bg-white/25' : 'bg-white'}`}>{b.c}</span>
						</button>
					{/each}
					<div class="flex-1"></div>
					<div class="w-44"><SelectConSaldo value={fTipo} options={opcionesTipo} onchange={(v) => { fTipo = v; pagina = 1; }} /></div>
					<div class="w-52"><SelectConSaldo value={fAcreedor} options={opcionesAcreedor} onchange={(v) => { fAcreedor = v; pagina = 1; }} /></div>
					{#if !verEliminados}<div class="w-40"><SelectConSaldo value={fEstado} options={opcionesEstado} onchange={(v) => { fEstado = v as typeof fEstado; pagina = 1; }} /></div>{/if}
					<div class="relative w-56">
						<input bind:value={busqueda} oninput={() => (pagina = 1)} placeholder="Buscar deuda…" class="w-full rounded-lg border border-slate-300 pl-3 pr-9 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
						<i class="fas fa-magnifying-glass absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
					</div>
				</div>

				<div class="overflow-x-auto">
					<table class="w-full text-sm">
						<thead>
							<tr class="text-left text-xs text-slate-500 border-b border-slate-100 bg-slate-50/60">
								<th class="px-2 py-2 w-8">
									{#if !verEliminados}
										<input type="checkbox" aria-label="Marcar todas para la bandeja" disabled={!marcablesVisibles.length} checked={todasMarcadas} onchange={(e) => marcablesVisibles.forEach((d) => marcar(d.id_deuda, e.currentTarget.checked))} />
									{/if}
								</th>
								<th class="px-2 py-2">Código</th><th class="px-2 py-2">Tipo de deuda</th><th class="px-2 py-2">Acreedor</th><th class="px-2 py-2">Centro de costo</th><th class="px-2 py-2">Proyecto / destino</th>
								<th class="px-2 py-2 text-right">Monto original</th><th class="px-2 py-2 text-right">Saldo actual</th><th class="px-2 py-2 text-right">Cuota / pago</th><th class="px-2 py-2">Frecuencia</th>
								<th class="px-2 py-2">Próx. venc.</th><th class="px-2 py-2">Estado</th><th class="px-2 py-2">Prioridad</th><th class="px-2 py-2 text-right">Acciones</th>
							</tr>
						</thead>
						<tbody>
							{#if cargando}
								<tr><td colspan="14" class="px-3 py-8 text-center text-slate-400">Cargando…</td></tr>
							{:else if !visibles.length}
								<tr><td colspan="14" class="px-3 py-8 text-center text-slate-400 italic">{deudas.length ? 'Ninguna deuda coincide con los filtros.' : verEliminados ? 'No hay deudas eliminadas.' : 'Aún no hay deudas registradas.'}</td></tr>
							{:else}
								{#each visibles as d (d.id_deuda)}
									{@const prox = proximaCuota(d, cuotas)}
									{@const p = prioridad(d.prioridad)}
									<tr class="border-b border-slate-50 hover:bg-slate-50/60">
										<td class="px-2 py-2">
											{#if !verEliminados}
												<input type="checkbox" aria-label={`Marcar ${d.codigo} para la bandeja`} disabled={!marcable(d)} checked={seleccion.includes(d.id_deuda)} onchange={(e) => marcar(d.id_deuda, e.currentTarget.checked)} />
											{/if}
										</td>
										<td class="px-2 py-2"><button type="button" class="font-semibold text-blue-700 hover:underline whitespace-nowrap" onclick={() => (viendo = d)}>{d.codigo}</button></td>
										<td class="px-2 py-2 whitespace-nowrap text-slate-700"><i class={`fas ${iconoTipoDeuda(d.tipo)} text-slate-400 w-5`}></i>{nombreTipoDeuda(d.tipo)}</td>
										<td class="px-2 py-2">
											<span class="flex items-center gap-2 min-w-0">
												{#if logo(d)}<img src={logo(d)} alt="" class="h-6 max-w-16 object-contain" />{/if}
												<span class="truncate max-w-40 font-medium text-slate-700" title={d.proveedor?.razon_social}>{d.proveedor?.razon_social ?? '—'}</span>
											</span>
										</td>
										<td class="px-2 py-2"><span class={`px-2 py-0.5 rounded-md border text-[11px] font-bold whitespace-nowrap ${CHIP[d.ambito ?? 'sin']}`} title={`${d.centro_costo?.codigo} ${d.centro_costo?.nombre} · ${nombreAmbito(d.ambito)}`}>{d.ambito === 'corporativo' ? cortoAmbito(d.ambito) : d.centro_costo?.codigo}</span></td>
										<td class="px-2 py-2 text-slate-600 max-w-44 truncate" title={d.destino ?? ''}>{d.destino || d.centro_costo?.nombre || '—'}</td>
										<td class="px-2 py-2 text-right tabular-nums whitespace-nowrap">{soles(enSoles(d, d.monto_original))}</td>
										<td class="px-2 py-2 text-right tabular-nums whitespace-nowrap font-semibold text-green-700">{soles(saldoActual(d, cuotas))}</td>
										<td class="px-2 py-2 text-right tabular-nums whitespace-nowrap">{soles(enSoles(d, d.cuota))}</td>
										<td class="px-2 py-2 whitespace-nowrap text-slate-600"><i class="far fa-calendar text-slate-400 mr-1"></i>{nombreFrecuencia(d.frecuencia)}</td>
										<td class={`px-2 py-2 whitespace-nowrap ${prox && prox.fecha < hoy ? 'text-red-600 font-semibold' : 'text-slate-600'}`}>{fecha(prox?.fecha)}</td>
										<td class="px-2 py-2"><EstadoDeudaChip estado={estadoDe(d)} /></td>
										<td class="px-2 py-2"><span class={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${p.clase}`}>{p.nombre}</span></td>
										<td class="px-2 py-2 text-right whitespace-nowrap">
											<button type="button" class="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={`Ver ${d.codigo}`} onclick={() => (viendo = d)}><i class="far fa-eye"></i></button>
											{#if verEliminados}
												<button type="button" class="px-2 py-1 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-50" onclick={() => (aRestaurar = d)}>Restaurar</button>
												<button type="button" class="px-2 py-1 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50" onclick={() => (aEliminar = d)}>Eliminar</button>
											{:else if puedeEditar}
												<span class="relative inline-block">
													<button type="button" class="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={`Más acciones de ${d.codigo}`} onclick={(e) => { e.stopPropagation(); menu = menu === d.id_deuda ? null : d.id_deuda; }}><i class="fas fa-ellipsis-vertical"></i></button>
													{#if menu === d.id_deuda}
														<div class="absolute right-0 top-9 z-20 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
															<button type="button" class="w-full px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left" onclick={() => (editando = d)}><i class="fas fa-pen w-5 text-slate-400"></i>Editar</button>
															<button type="button" class="w-full px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left" onclick={() => (viendo = d)}><i class="fas fa-list-ol w-5 text-slate-400"></i>Cuotas</button>
															<button type="button" class="w-full px-3 py-2 text-sm text-red-600 hover:bg-red-50 text-left" onclick={() => (aBaja = d)}><i class="fas fa-trash-can w-5"></i>Dar de baja</button>
														</div>
													{/if}
												</span>
											{/if}
										</td>
									</tr>
								{/each}
							{/if}
						</tbody>
					</table>
				</div>

				<div class="flex flex-wrap items-center gap-3 text-sm">
					<span class="text-slate-500">Mostrando {filtradas.length ? (pagina - 1) * POR_PAGINA + 1 : 0} a {Math.min(pagina * POR_PAGINA, filtradas.length)} de {filtradas.length} deudas</span>
					{#if paginas > 1}
						<span class="flex gap-1">
							<button type="button" disabled={pagina === 1} onclick={() => pagina--} class="w-8 h-8 rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Anterior"><i class="fas fa-chevron-left text-xs"></i></button>
							<span class="px-2 py-1 text-slate-600">{pagina} / {paginas}</span>
							<button type="button" disabled={pagina === paginas} onclick={() => pagina++} class="w-8 h-8 rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Siguiente"><i class="fas fa-chevron-right text-xs"></i></button>
						</span>
					{/if}
					<div class="flex-1"></div>
					{#if !verEliminados}
						<span class="font-bold text-blue-700">Total cuota del mes: <span class="text-lg tabular-nums">{soles(totalCuotaMes)}</span></span>
						<a href="/finanzas/cuentas-pagar/panoramas" class="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700">Ir a Programar Pagos <i class="fas fa-arrow-right ml-1"></i></a>
					{/if}
				</div>
			</div>

			{#if !verEliminados}
				<div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
					<!-- Bandeja -->
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
						<div class="flex items-center gap-2">
							<i class="far fa-calendar-check text-orange-500"></i>
							<h2 class="font-bold text-slate-800 flex-1 min-w-0">Bandeja de Programación de Pagos</h2>
							<span class="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-semibold whitespace-nowrap">Selección actual</span>
						</div>
						{#if !bandeja.length}
							<p class="text-sm text-slate-400 italic py-4">Marca deudas en la lista para programar su próxima cuota como Cuenta por Pagar.</p>
						{:else}
							<div class="overflow-x-auto">
								<table class="w-full text-xs">
									<thead><tr class="text-left text-slate-500 border-b border-slate-100"><th class="py-1.5">Concepto</th><th>Acreedor</th><th>Centro</th><th class="text-right">Monto a pagar</th><th>Vencimiento</th><th></th></tr></thead>
									<tbody>
										{#each bandeja as b (b.deuda.id_deuda)}
											<tr class="border-b border-slate-50">
												<td class="py-1.5 pr-2">{nombreTipoDeuda(b.deuda.tipo)} · {b.deuda.codigo}</td>
												<td class="pr-2 truncate max-w-28">{b.deuda.proveedor?.razon_social}</td>
												<td class="pr-2"><span class={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${CHIP[b.deuda.ambito ?? 'sin']}`}>{b.deuda.ambito === 'corporativo' ? 'CORP' : b.deuda.centro_costo?.codigo}</span></td>
												<td class="pr-2 text-right tabular-nums">{b.cuota ? soles(b.cuota.monto) : '—'}</td>
												<td class={`pr-2 ${b.cuota && b.cuota.fecha < hoy ? 'text-red-600 font-semibold' : ''}`}>{fecha(b.cuota?.fecha)}</td>
												<td><button type="button" class="text-red-500 hover:text-red-700" aria-label={`Quitar ${b.deuda.codigo}`} onclick={() => marcar(b.deuda.id_deuda, false)}><i class="far fa-trash-can"></i></button></td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{/if}
						<div class="mt-auto flex items-center gap-3 pt-2">
							<span class="text-sm font-semibold text-slate-600">Total a programar:</span>
							<span class="text-lg font-bold text-blue-700 tabular-nums">{soles(totalBandeja)}</span>
							<div class="flex-1"></div>
							<button type="button" disabled={!bandeja.length || generando} onclick={() => (confirmarBandeja = true)} class="px-3 py-2 rounded-lg bg-green-600 text-white text-xs font-semibold hover:bg-green-700 disabled:opacity-40">
								<i class="far fa-calendar-plus mr-1"></i>{generando ? 'Generando…' : 'Generar Obligaciones de Pago'}
							</button>
						</div>
					</div>

					<!-- Deudas por centro de costo -->
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
						<h2 class="font-bold text-slate-800"><i class="fas fa-chart-pie text-orange-500 mr-2"></i>Deudas por Centro de Costo <span class="font-normal text-slate-400 text-sm">(saldo actual)</span></h2>
						<div class="flex flex-col items-center gap-3">
							<Dona segmentos={segmentos} centro={soles(resumen.saldo)} subtitulo="Saldo pendiente" size={170} grosor={16} escalaCentro={0.1} />
							<div class="w-full flex flex-col gap-2 text-sm">
								{#each ['obra', 'corporativo', 'consultoria'] as const as k}
									<div class="flex items-center gap-2">
										<span class="w-2.5 h-2.5 rounded-full" style={`background:${COLOR[k]}`}></span>
										<span class="flex-1 text-slate-700 whitespace-nowrap">{nombreAmbito(k)} ({resumen.porAmbito[k].cantidad})</span>
										<span class="text-slate-500 w-10 text-right">{porcentaje(resumen.saldo ? resumen.porAmbito[k].saldo / resumen.saldo : 0)}</span>
										<span class="font-semibold tabular-nums whitespace-nowrap">{soles(resumen.porAmbito[k].saldo)}</span>
									</div>
								{/each}
								{#if resumen.porAmbito.sin.cantidad}
									<div class="flex items-center gap-2 text-slate-400"><span class="w-2.5 h-2.5 rounded-full" style={`background:${COLOR.sin}`}></span><span class="flex-1">Sin área ({resumen.porAmbito.sin.cantidad})</span><span class="tabular-nums">{soles(resumen.porAmbito.sin.saldo)}</span></div>
								{/if}
								<div class="mt-1 rounded-lg bg-slate-50 px-3 py-2 flex items-center justify-between font-bold text-slate-700"><span>Total saldo pendiente</span><span class="tabular-nums">{soles(resumen.saldo)}</span></div>
							</div>
						</div>
					</div>

					<!-- Próximos vencimientos -->
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
						<h2 class="font-bold text-slate-800"><i class="far fa-calendar text-orange-500 mr-2"></i>Próximos Vencimientos <span class="font-normal text-slate-400 text-sm">(30 días)</span></h2>
						{#if !vencimientos.length}
							<p class="text-sm text-slate-400 italic py-4">Ninguna cuota vence en los próximos 30 días.</p>
						{:else}
							<div class="flex flex-col gap-2 max-h-64 overflow-y-auto">
								{#each vencimientos.slice(0, 8) as v (`${v.deuda.id_deuda}-${v.fecha}`)}
									{@const dm = diaMes(v.fecha)}
									<button type="button" class="flex items-center gap-3 text-left rounded-lg hover:bg-slate-50 px-1 py-1" onclick={() => (viendo = v.deuda)}>
										<span class="w-12 h-12 rounded-lg border border-orange-200 bg-orange-50 flex flex-col items-center justify-center shrink-0"><b class="text-orange-600 leading-none">{dm.dia}</b><span class="text-[10px] text-orange-500">{dm.mes}</span></span>
										<span class="flex-1 min-w-0 text-sm"><span class="block font-medium text-slate-700 truncate">{nombreTipoDeuda(v.deuda.tipo)} · {v.deuda.proveedor?.razon_social}</span><span class="text-xs text-slate-400">{v.deuda.codigo}</span></span>
										<span class="text-right shrink-0"><b class="block text-sm tabular-nums text-slate-800">{soles(v.monto)}</b><span class={`text-[11px] px-1.5 rounded ${v.dias <= 7 ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-700'}`}>{v.dias === 0 ? 'Hoy' : `En ${v.dias} días`}</span></span>
									</button>
								{/each}
							</div>
						{/if}
					</div>
				</div>

				<FranjaResumen
					titulo="Resumen de Deudas"
					icono="fa-database"
					items={[
						{ icono: 'fa-credit-card', color: 'bg-blue-50 text-blue-600', valor: soles(resumen.total), texto: 'Total deuda empresa', detalle: `${resumen.activas} deuda(s) activa(s)` },
						{ icono: 'fa-coins', color: 'bg-orange-50 text-orange-500', valor: soles(resumen.cuotasMes), texto: 'Cuotas del mes', detalle: 'A pagar este mes' },
						{ icono: 'fa-hand-holding-dollar', color: 'bg-green-50 text-green-600', valor: soles(resumen.saldo), texto: 'Saldo pendiente', detalle: `${porcentaje(resumen.fraccionSaldo)} del monto original` },
						{ icono: 'fa-calendar-days', color: 'bg-amber-50 text-amber-600', valor: soles(resumen.proximos30), texto: 'Próximos vencimientos', detalle: 'En los próximos 30 días' },
						{ icono: 'fa-triangle-exclamation', color: 'bg-violet-50 text-violet-600', valor: soles(resumen.vencido), texto: 'Deudas vencidas', detalle: `${resumen.vencidas} deuda(s) con cuotas vencidas` }
					]}
				/>
			{/if}
		{/if}
	</div>
{/if}

{#if editando !== undefined}
	<DeudaModal deuda={editando} onClose={() => (editando = undefined)} onSaved={async () => { editando = undefined; await cargar(); }} />
{/if}
{#if viendo}
	<DeudaDetalleModal deuda={viendo} {cuotas} {hoy} puedeEditar={puedeEditar && !verEliminados} onClose={() => (viendo = null)} onCambio={cargar} />
{/if}

<ConfirmModal
	open={confirmarBandeja}
	title="Generar obligaciones de pago"
	message={`Se creará en Cuentas por Pagar la próxima cuota de ${bandeja.length} deuda(s), por ${soles(totalBandeja)} en total. Después se pagan en Transacciones.`}
	confirmLabel="Generar"
	onConfirm={generarBandeja}
	onClose={() => (confirmarBandeja = false)}
/>
<ConfirmModal
	open={!!aBaja}
	title="Dar de baja la deuda"
	message={`${aBaja?.codigo} dejará de verse en la lista y en los totales. Sus cuotas ya generadas siguen en Cuentas por Pagar. Un administrador puede restaurarla.`}
	confirmLabel="Dar de baja"
	danger
	onConfirm={darDeBaja}
	onClose={() => (aBaja = null)}
/>
<ConfirmModal
	open={!!aRestaurar}
	title="Restaurar la deuda"
	message={`${aRestaurar?.codigo} vuelve a la lista de deudas.`}
	confirmLabel="Restaurar"
	onConfirm={restaurar}
	onClose={() => (aRestaurar = null)}
/>
<AdminConfirmModal
	open={!!aEliminar}
	title="Eliminar la deuda definitivamente"
	message={`${aEliminar?.codigo} se borrará para siempre. Si tiene cuotas activas en Cuentas por Pagar no se podrá: dalas de baja allá primero.`}
	confirmLabel="Eliminar"
	onConfirm={eliminar}
	onClose={() => (aEliminar = null)}
/>
