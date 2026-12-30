<script lang="ts">
	/**
	 * Finanzas → Planificación Financiera → Inversiones programadas (Fase 3, diseño «Inversiones Programadas» de Miro):
	 * objetivos del año con sus pasos; los pagos de cada paso se generan como Cuentas por Pagar y se pagan en
	 * Transacciones. Avance = pagado / costo total; estado según pasos completados y pagos (inversionCalculo.ts).
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, isAdmin, permisosState } from '$lib/stores/permisos.svelte';
	import { verifyAdminCredentials } from '$lib/shared/adminAuth';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import AdminConfirmModal from '$lib/shared/components/AdminConfirmModal.svelte';
	import FranjaResumen from '$lib/shared/components/FranjaResumen.svelte';
	import InversionModal from '$lib/modules/planificacion/components/InversionModal.svelte';
	import {
		avance,
		costoTotal,
		estadoInversion,
		finalizada,
		pagadoInversion,
		pagadoPaso,
		pagosPorGenerar,
		pagosPrevistosMes,
		pendientesPaso,
		proximoPago,
		type EstadoInversion
	} from '$lib/modules/planificacion/services/inversionCalculo';
	import {
		AREAS_INVERSION,
		areaInversion,
		darDeBajaInversion,
		eliminarInversionPermanente,
		estadoInfo,
		generarPagosPaso,
		getInversiones,
		marcarPaso,
		nombreFrecuenciaPaso,
		restaurarInversion,
		type DatosInversiones,
		type Inversion,
		type Paso
	} from '$lib/modules/planificacion/services/inversiones.service';
	import { fecha, nombreMes, porcentaje, soles } from '$lib/modules/planificacion/services/formato';

	const hoy = hoyLima();
	const mes = hoy.slice(0, 7);
	const anioActual = Number(hoy.slice(0, 4));

	const puedeVer = $derived(hasPermiso('ver_finanzas_planificacion'));
	const puedeEditar = $derived(hasPermiso('editar_finanzas_planificacion'));

	let cargando = $state(true);
	let datos = $state.raw<DatosInversiones | null>(null);
	let verEliminados = $state(false);
	let anio = $state(anioActual);
	let fArea = $state('');
	let ocultarFinalizadas = $state(false);
	let busqueda = $state('');
	let abiertas = $state<Record<number, boolean>>({});
	let menu = $state<number | null>(null);

	async function cargar() {
		cargando = true;
		try {
			datos = await getInversiones(supabase, verEliminados);
		} catch (err) {
			toast.error(`No se pudieron cargar las inversiones. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(() => {
		if (puedeVer) cargar();
	});
	function toggleEliminados() {
		verEliminados = !verEliminados;
		cargar();
	}

	const pagos = $derived(datos?.pagos ?? []);
	const anios = $derived([...new Set([anioActual, anioActual + 1, ...(datos?.inversiones ?? []).map((i) => i.anio_plan)])].sort((a, b) => b - a));
	const delAnio = $derived((datos?.inversiones ?? []).filter((i) => verEliminados || i.anio_plan === anio));
	const filtradas = $derived(
		delAnio.filter((i) => {
			if (fArea && i.area_inversion !== fArea) return false;
			if (ocultarFinalizadas && !verEliminados && finalizada(estadoInversion(i, pagos))) return false;
			const q = busqueda.trim().toLowerCase();
			return !q || [i.codigo, i.objetivo, i.centro_costo?.codigo, i.centro_costo?.nombre, ...i.pasos.map((p) => `${p.descripcion} ${p.proveedor?.razon_social ?? ''} ${p.contrato_ref ?? ''}`)].some((x) => (x ?? '').toLowerCase().includes(q));
		})
	);

	// Totales del año (sin canceladas).
	const vigentes = $derived(delAnio.filter((i) => estadoInversion(i, pagos) !== 'cancelado'));
	const totalPlan = $derived(vigentes.reduce((t, i) => t + costoTotal(i), 0));
	const totalPagado = $derived(vigentes.reduce((t, i) => t + pagadoInversion(i, pagos), 0));
	const pagosMes = $derived(pagosPrevistosMes(datos?.inversiones ?? [], pagos, mes));
	const desembolsoMes = $derived((datos?.realizados ?? []).filter((r) => r.fecha_pago?.startsWith(mes)).reduce((t, r) => t + r.monto, 0));
	const conteo = $derived(
		vigentes.reduce((c, i) => ({ ...c, [estadoInversion(i, pagos)]: (c[estadoInversion(i, pagos)] ?? 0) + 1 }), {} as Partial<Record<EstadoInversion, number>>)
	);

	const proveedorDe = (i: Inversion) => {
		const n = [...new Set(i.pasos.map((p) => p.proveedor?.razon_social).filter(Boolean))];
		return n.length === 0 ? '—' : n.length === 1 ? n[0] : `${n.length} proveedores`;
	};
	const esEnlace = (s: string | null) => !!s && /^https?:\/\//i.test(s);
	const colorBarra = (e: EstadoInversion) => (e === 'completado' ? 'bg-green-500' : e === 'cancelado' ? 'bg-slate-300' : 'bg-blue-600');

	// ── Acciones ──────────────────────────────────────────────────────────────────────────────────────────────────
	let editando = $state<Inversion | null | undefined>(undefined);
	let aBaja = $state<Inversion | null>(null);
	let aRestaurar = $state<Inversion | null>(null);
	let aEliminar = $state<Inversion | null>(null);
	let aGenerar = $state<{ inv: Inversion; paso: Paso } | null>(null);
	let trabajando = $state(false);

	async function generar(inv: Inversion, paso: Paso, cuales: 'proximo' | 'todos') {
		trabajando = true;
		try {
			const n = await generarPagosPaso(supabase, inv, paso, pagos, cuales, permisosState.userName || null);
			toast.success(n ? `${n} pago(s) creado(s) en Cuentas por Pagar` : 'No hay pagos por generar');
			aGenerar = null;
			await cargar();
		} catch (err) {
			toast.error(`No se pudieron generar los pagos. ${describeError(err)}`);
		} finally {
			trabajando = false;
		}
	}
	async function alternarPaso(p: Paso, v: boolean) {
		try {
			await marcarPaso(supabase, p.id_paso, v);
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	async function confirmarBaja() {
		if (!aBaja) return;
		try {
			await darDeBajaInversion(supabase, aBaja.id_inversion);
			toast.success(`Inversión ${aBaja.codigo} dada de baja`);
			aBaja = null;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	async function confirmarRestaurar() {
		if (!aRestaurar) return;
		try {
			await restaurarInversion(supabase, aRestaurar.id_inversion);
			toast.success(`Inversión ${aRestaurar.codigo} restaurada`);
			aRestaurar = null;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	async function eliminar(email: string, password: string) {
		if (!aEliminar) return;
		const v = await verifyAdminCredentials(email, password);
		if (!v.success) throw new Error(v.message);
		await eliminarInversionPermanente(supabase, aEliminar, pagos);
		toast.success(`Inversión ${aEliminar.codigo} eliminada`);
		aEliminar = null;
		await cargar();
	}
</script>

<svelte:window onclick={() => (menu = null)} />

{#if !puedeVer}
	<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-500">No tienes acceso a Planificación Financiera. Pide el permiso en IAM → Roles y Permisos.</div>
{:else}
	<div class="flex flex-col gap-4">
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-6 py-4 flex flex-wrap items-center gap-3">
			<div class="min-w-0 flex-1">
				<h1 class="text-2xl font-bold text-slate-800">{verEliminados ? 'Inversiones eliminadas' : 'Inversiones Programadas'}</h1>
				<p class="text-sm text-slate-500">
					{#if verEliminados}<span class="px-2 py-0.5 rounded-full bg-red-50 text-red-600 text-xs font-semibold">Solo administradores</span>{:else}Objetivos de inversión del año, sus pasos y pagos{/if}
				</p>
			</div>
			{#if isAdmin()}
				<button type="button" onclick={toggleEliminados} class="px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50">
					<i class={`fas ${verEliminados ? 'fa-arrow-left' : 'fa-trash-can'} mr-1`}></i>{verEliminados ? 'Volver' : 'Ver eliminados'}
				</button>
			{/if}
			{#if !verEliminados}
				<a href="/finanzas/planificacion/proyecciones" class="px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50"><i class="fas fa-chart-area mr-1"></i>Ver plan anual</a>
			{/if}
			{#if puedeEditar && !verEliminados && datos && !datos.sinMigracion}
				<button type="button" onclick={() => (editando = null)} class="px-4 py-2 rounded-lg bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600"><i class="fas fa-plus mr-1"></i>Nueva inversión</button>
			{/if}
		</div>

		{#if cargando && !datos}
			<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-400">Cargando…</div>
		{:else if datos?.sinMigracion}
			<div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
				Falta crear las tablas de Inversiones en la base de datos (migración <b>20261231130000_fin_inversion.sql</b>). El resto del ERP funciona igual.
			</div>
		{:else if datos}
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
				<div class="flex flex-wrap items-center gap-2">
					{#if !verEliminados}
						<div class="flex gap-1">
							{#each anios as a (a)}
								<button type="button" onclick={() => (anio = a)} class={`px-3 py-1.5 rounded-full text-sm font-semibold ${anio === a ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-700'}`}>{a}</button>
							{/each}
						</div>
						<span class="text-xs text-slate-500 ml-2">
							{conteo.pendiente ?? 0} pendiente(s) · {conteo.en_proceso ?? 0} en proceso · {conteo.completado ?? 0} completada(s)
						</span>
					{/if}
					<div class="flex-1"></div>
					{#if !verEliminados}
						<label class="flex items-center gap-2 text-sm text-slate-600 mr-2">
							<input type="checkbox" bind:checked={ocultarFinalizadas} />Ocultar finalizadas
						</label>
					{/if}
					<div class="w-52"><SelectConSaldo value={fArea} options={[{ value: '', label: 'Todas las áreas' }, ...AREAS_INVERSION.map((a) => ({ value: a.valor, label: a.nombre, icono: `fas ${a.icono}` }))]} onchange={(v) => (fArea = v)} /></div>
					<div class="relative w-56">
						<input bind:value={busqueda} placeholder="Buscar inversión…" class="w-full rounded-lg border border-slate-300 pl-3 pr-9 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
						<i class="fas fa-magnifying-glass absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
					</div>
				</div>

				<div class="overflow-x-auto">
					<table class="w-full text-sm">
						<thead>
							<tr class="text-left text-xs text-slate-500 border-b border-slate-100 bg-slate-50/60">
								<th class="px-2 py-2 w-8"></th>
								<th class="px-2 py-2">Objetivo / paso</th>
								<th class="px-2 py-2">Área</th>
								<th class="px-2 py-2 text-right">Costo</th>
								<th class="px-2 py-2">Contrato</th>
								<th class="px-2 py-2">Proveedor</th>
								<th class="px-2 py-2">Forma de pago</th>
								<th class="px-2 py-2">Próx. pago</th>
								<th class="px-2 py-2 text-right">Monto próx.</th>
								<th class="px-2 py-2 w-36">Avance</th>
								<th class="px-2 py-2">Estado</th>
								<th class="px-2 py-2 w-24"></th>
							</tr>
						</thead>
						<tbody>
							{#each filtradas as inv (inv.id_inversion)}
								{@const est = estadoInversion(inv, pagos)}
								{@const prox = proximoPago(inv, pagos)}
								{@const av = avance(inv, pagos)}
								{@const area = areaInversion(inv.area_inversion)}
								<tr class="border-b border-slate-100 hover:bg-slate-50/60">
									<td class="px-2 py-2">
										<button type="button" class="w-7 h-7 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={`${abiertas[inv.id_inversion] ? 'Cerrar' : 'Abrir'} pasos de ${inv.codigo}`} onclick={() => (abiertas[inv.id_inversion] = !abiertas[inv.id_inversion])}>
											<i class={`fas ${abiertas[inv.id_inversion] ? 'fa-chevron-down' : 'fa-chevron-right'} text-xs`}></i>
										</button>
									</td>
									<td class="px-2 py-2 min-w-56">
										<span class="font-semibold text-slate-800">{inv.objetivo}</span>
										<span class="block text-[11px] text-slate-500">
											<span class="font-semibold text-blue-700">{inv.codigo}</span> · {inv.centro_costo?.codigo ?? ''} · {inv.pasos.filter((p) => p.completado).length}/{inv.pasos.length} pasos{inv.financiamiento === 'externo' ? ` · Financiada${inv.deuda ? ` con ${inv.deuda.codigo}` : ''}` : ''}{inv.fecha_limite ? ` · Límite ${fecha(inv.fecha_limite)}` : ''}
										</span>
									</td>
									<td class="px-2 py-2 whitespace-nowrap text-slate-700"><i class={`fas ${area.icono} text-slate-400 w-5`}></i>{area.nombre}</td>
									<td class="px-2 py-2 text-right tabular-nums whitespace-nowrap font-semibold">{soles(costoTotal(inv))}</td>
									<td class="px-2 py-2 text-xs text-slate-500">{inv.pasos.filter((p) => p.contrato_ref).length ? `${inv.pasos.filter((p) => p.contrato_ref).length} contrato(s)` : '—'}</td>
									<td class="px-2 py-2 text-slate-700 max-w-44 truncate">{proveedorDe(inv)}</td>
									<td class="px-2 py-2 text-xs text-slate-500">—</td>
									<td class={`px-2 py-2 whitespace-nowrap ${prox && prox.fecha < hoy ? 'text-red-600 font-semibold' : 'text-slate-700'}`}>{prox ? fecha(prox.fecha) : '—'}</td>
									<td class="px-2 py-2 text-right tabular-nums whitespace-nowrap">{prox ? soles(prox.monto) : '—'}</td>
									<td class="px-2 py-2">
										<div class="flex items-center gap-2">
											<div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div class={`h-full ${colorBarra(est)}`} style={`width:${Math.round(av * 100)}%`}></div></div>
											<span class="text-xs tabular-nums text-slate-600 w-9 text-right">{porcentaje(av)}</span>
										</div>
									</td>
									<td class="px-2 py-2"><span class={`px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${estadoInfo(est).clase}`}>{estadoInfo(est).nombre}</span></td>
									<td class="px-2 py-2 text-right whitespace-nowrap">
										{#if verEliminados}
											<button type="button" class="px-2 py-1 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-50" onclick={() => (aRestaurar = inv)}>Restaurar</button>
											<button type="button" class="px-2 py-1 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50" onclick={() => (aEliminar = inv)}>Eliminar</button>
										{:else if puedeEditar}
											<span class="relative inline-block">
												<button type="button" class="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={`Más acciones de ${inv.codigo}`} onclick={(e) => { e.stopPropagation(); menu = menu === inv.id_inversion ? null : inv.id_inversion; }}><i class="fas fa-ellipsis-vertical"></i></button>
												{#if menu === inv.id_inversion}
													<div class="absolute right-0 top-9 z-20 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
														<button type="button" class="w-full px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left" onclick={() => (editando = inv)}><i class="fas fa-pen w-5 text-slate-400"></i>Editar</button>
														<a class="block px-3 py-2 text-sm text-slate-700 hover:bg-slate-50" href={`/finanzas/cuentas-pagar?q=${encodeURIComponent(inv.codigo)}`}><i class="fas fa-file-invoice-dollar w-5 text-slate-400"></i>Ver en Cuentas por Pagar</a>
														<button type="button" class="w-full px-3 py-2 text-sm text-red-600 hover:bg-red-50 text-left" onclick={() => (aBaja = inv)}><i class="fas fa-trash-can w-5"></i>Dar de baja</button>
													</div>
												{/if}
											</span>
										{/if}
									</td>
								</tr>
								{#if abiertas[inv.id_inversion]}
									{#each inv.pasos as p (p.id_paso)}
										{@const pend = pendientesPaso(p, pagos)}
										{@const porGenerar = pagosPorGenerar(p, pagos)}
										{@const pagado = pagadoPaso(p, pagos)}
										<tr class="border-b border-slate-50 bg-slate-50/40 text-[13px]">
											<td class="px-2 py-1.5 text-center">
												<input type="checkbox" aria-label={`Paso ${p.orden} completado: ${p.descripcion}`} checked={p.completado} disabled={!puedeEditar || verEliminados} onchange={(e) => alternarPaso(p, e.currentTarget.checked)} />
											</td>
											<td class="px-2 py-1.5 pl-4">
												<span class={p.completado ? 'line-through text-slate-400' : 'text-slate-700'}>{p.orden}. {p.descripcion}</span>
											</td>
											<td></td>
											<td class="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{soles(p.costo)}</td>
											<td class="px-2 py-1.5 text-xs max-w-40 truncate">
												{#if esEnlace(p.contrato_ref)}<a href={p.contrato_ref} target="_blank" rel="noopener" class="text-blue-600 hover:underline"><i class="fas fa-link mr-1"></i>Ver contrato</a>{:else}{p.contrato_ref ?? '—'}{/if}
											</td>
											<td class="px-2 py-1.5 text-slate-600 max-w-44 truncate">{p.proveedor?.razon_social ?? '—'}</td>
											<td class="px-2 py-1.5 text-xs text-slate-600 whitespace-nowrap">{nombreFrecuenciaPaso(p.frecuencia)}{p.frecuencia !== 'unica' ? ` (${p.numero_pagos})` : ''}</td>
											<td class={`px-2 py-1.5 whitespace-nowrap ${pend[0] && pend[0].fecha < hoy ? 'text-red-600' : 'text-slate-600'}`}>{pend[0] ? fecha(pend[0].fecha) : '—'}</td>
											<td class="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{pend[0] ? soles(pend[0].monto) : '—'}</td>
											<td class="px-2 py-1.5 text-xs text-slate-500 whitespace-nowrap">Pagado {soles(pagado)}</td>
											<td></td>
											<td class="px-2 py-1.5 text-right whitespace-nowrap">
												{#if puedeEditar && !verEliminados && !p.completado && porGenerar.length && !finalizada(estadoInversion(inv, pagos))}
													<button type="button" disabled={trabajando} class="px-2 py-1 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50" aria-label={`Generar pagos del paso ${p.orden} de ${inv.codigo}`} onclick={() => (aGenerar = { inv, paso: p })}>
														Generar pagos
													</button>
												{/if}
											</td>
										</tr>
									{:else}
										<tr><td></td><td colspan="11" class="px-2 py-2 text-xs text-slate-400 italic">Sin pasos. Edita la inversión para agregarlos.</td></tr>
									{/each}
								{/if}
							{:else}
								<tr><td colspan="12" class="px-2 py-8 text-center text-slate-400 italic">{verEliminados ? 'No hay inversiones dadas de baja.' : `No hay inversiones en ${anio}${fArea || busqueda || ocultarFinalizadas ? ' con estos filtros' : ''}.`}</td></tr>
							{/each}
						</tbody>
					</table>
				</div>

				{#if !verEliminados}
					<div class="grid grid-cols-1 md:grid-cols-3 gap-2 text-sm">
						<div class="rounded-lg bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between"><span>Total inversiones {anio}</span><b class="tabular-nums">{soles(totalPlan)}</b></div>
						<div class="rounded-lg bg-blue-50 text-blue-800 px-4 py-2.5 flex items-center justify-between"><span>Próximos pagos de {nombreMes(mes)}</span><b class="tabular-nums">{soles(pagosMes)}</b></div>
						<div class="rounded-lg bg-green-50 text-green-800 px-4 py-2.5 flex items-center justify-between"><span>Desembolso de {nombreMes(mes)} (pagado)</span><b class="tabular-nums">{soles(desembolsoMes)}</b></div>
					</div>
				{/if}
			</div>

			{#if !verEliminados}
				<FranjaResumen
					titulo="Resumen de Inversiones"
					icono="fa-seedling"
					items={[
						{ icono: 'fa-bullseye', color: 'bg-blue-50 text-blue-600', valor: String(vigentes.length), texto: `Inversiones ${anio}`, detalle: `${conteo.completado ?? 0} completada(s)` },
						{ icono: 'fa-sack-dollar', color: 'bg-slate-100 text-slate-700', valor: soles(totalPlan), texto: 'Costo total del plan', detalle: 'Suma de sus pasos' },
						{ icono: 'fa-circle-check', color: 'bg-green-50 text-green-600', valor: soles(totalPagado), texto: 'Pagado', detalle: `${porcentaje(totalPlan ? totalPagado / totalPlan : 0)} del plan` },
						{ icono: 'fa-hourglass-half', color: 'bg-amber-50 text-amber-600', valor: soles(Math.max(0, totalPlan - totalPagado)), texto: 'Por pagar', detalle: 'Del plan del año' },
						{ icono: 'fa-calendar-days', color: 'bg-orange-50 text-orange-500', valor: soles(pagosMes), texto: 'Pagos del mes', detalle: nombreMes(mes) }
					]}
				/>
			{/if}
		{/if}
	</div>

	{#if editando !== undefined}
		<InversionModal inversion={editando} {pagos} {anio} onClose={() => (editando = undefined)} onSaved={() => { editando = undefined; cargar(); }} />
	{/if}

	<ConfirmModal
		open={!!aGenerar}
		title="Generar pagos en Cuentas por Pagar"
		message={aGenerar ? `Paso «${aGenerar.paso.descripcion}» de ${aGenerar.inv.codigo}: se creará(n) ${pagosPorGenerar(aGenerar.paso, pagos).length} pago(s) por ${soles(pagosPorGenerar(aGenerar.paso, pagos).reduce((t, x) => t + x.monto, 0))} a ${aGenerar.paso.proveedor?.razon_social ?? 'su proveedor'}. Después se pagan en Transacciones.` : ''}
		confirmLabel="Generar"
		danger={false}
		onConfirm={() => (aGenerar ? generar(aGenerar.inv, aGenerar.paso, 'todos') : undefined)}
		onClose={() => (aGenerar = null)}
	/>
	<ConfirmModal
		open={!!aBaja}
		title="Dar de baja la inversión"
		message={`${aBaja?.codigo} dejará de verse en la lista y en los totales. Sus pagos ya generados siguen en Cuentas por Pagar. Un administrador puede restaurarla.`}
		confirmLabel="Dar de baja"
		onConfirm={confirmarBaja}
		onClose={() => (aBaja = null)}
	/>
	<ConfirmModal
		open={!!aRestaurar}
		title="Restaurar la inversión"
		message={`${aRestaurar?.codigo} volverá a la lista y a los totales.`}
		confirmLabel="Restaurar"
		danger={false}
		onConfirm={confirmarRestaurar}
		onClose={() => (aRestaurar = null)}
	/>
	<AdminConfirmModal
		open={!!aEliminar}
		title="Eliminar la inversión definitivamente"
		message={`${aEliminar?.codigo} y sus pasos se borrarán para siempre. Si tiene pagos activos en Cuentas por Pagar no se podrá: dalos de baja allá primero.`}
		confirmLabel="Eliminar"
		onConfirm={eliminar}
		onClose={() => (aEliminar = null)}
	/>
{/if}
