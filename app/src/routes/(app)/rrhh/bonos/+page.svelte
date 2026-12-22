<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e incentivos → Resumen (diseño de la clienta, 22/12/2026). Del mes elegido: costo total y
	 * beneficiarios (otorgados = aprobados o entregados), incentivos por modalidad y los pagos y entregas pendientes.
	 *  ?nuevo=1 [&personal=N] abre "Nuevo bono o incentivo"; ?editar=N lo abre para corregir ese bono.
	 * Migraciones 20261218140000_rrhh_bonos y 20261223100000_rrhh_bono_modalidad.
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import CabeceraBonos from '$lib/modules/rrhh/components/bonos/CabeceraBonos.svelte';
	import NuevoBonoModal from '$lib/modules/rrhh/components/bonos/NuevoBonoModal.svelte';
	import EntregaModal from '$lib/modules/rrhh/components/bonos/EntregaModal.svelte';
	import AvatarBono from '$lib/modules/rrhh/components/bonos/AvatarBono.svelte';
	import {
		MODALIDADES,
		MODALIDADES_LISTA,
		contar,
		detalleBono,
		getBonos,
		idUsuarioActual,
		nombrePersona,
		pendientesDeEntrega,
		porModalidad,
		resumenMes,
		tipoIncentivo,
		type Bono,
		type Modalidad
	} from '$lib/modules/rrhh/services/bonos.service';

	const hoy = hoyLima();
	const puedeAprobar = hasPermiso('aprobar_bonos');
	let periodo = $state<string | null>(hoy.slice(0, 7));
	let cargando = $state(true);
	let sinMigracion = $state('');
	let bonos = $state<Bono[]>([]);
	let idUsuario = $state<string | null>(null);

	async function cargar() {
		try {
			[bonos, idUsuario] = await Promise.all([getBonos(supabase), idUsuarioActual(supabase)]);
			sinMigracion = '';
		} catch (err) {
			const t = describeError(err);
			if (/modalidad|tipo_incentivo|valor_unitario/.test(t)) sinMigracion = '20261223100000_rrhh_bono_modalidad.sql';
			else if (/rrhh_bono/.test(t)) sinMigracion = '20261218140000_rrhh_bonos.sql';
			else toast.error(`No se pudieron cargar los bonos. ${t}`);
		} finally {
			cargando = false;
		}
	}

	let nuevo = $state<{ id: number | null; personal: number | null } | null>(null);
	onMount(() => {
		const p = new URLSearchParams(window.location.search);
		const editar = Number(p.get('editar'));
		if (editar) nuevo = { id: editar, personal: null };
		else if (p.get('nuevo') === '1') nuevo = { id: null, personal: Number(p.get('personal')) || null };
		if (editar || p.get('nuevo')) void goto('/rrhh/bonos', { replaceState: true, noScroll: true, keepFocus: true });
		void cargar();
	});

	const mes = $derived(periodo ?? hoy.slice(0, 7));
	const vivos = $derived(bonos.filter((b) => b.estado !== 'baja'));
	const r = $derived(resumenMes(vivos, mes));
	const modalidades = $derived(porModalidad(vivos, mes));
	const misBorradores = $derived(vivos.filter((b) => b.estado === 'borrador' && b.creado_por === idUsuario).length);
	let fModalidad = $state('');
	const pendientes = $derived(pendientesDeEntrega(vivos).filter((b) => !fModalidad || b.modalidad === fModalidad));

	let entrega = $state<Bono | null>(null);
	const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
	const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
	const fechaLarga = (f: string | null) => (f ? `${Number(f.slice(8))} ${MESES[Number(f.slice(5, 7)) - 1]} ${f.slice(0, 4)}` : 'Sin fecha');

	const ILU: Record<Modalidad, { icono: string; extra: string }> = {
		monetario: { icono: 'fa-wallet', extra: 'fa-money-bill-wave' },
		especie: { icono: 'fa-gift', extra: 'fa-ticket' },
		beneficio: { icono: 'fa-calendar-check', extra: 'fa-graduation-cap' }
	};
</script>

<svelte:head>
	<title>Bonos e incentivos | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<CabeceraBonos bind:periodo {hoy} onNuevo={() => (nuevo = { id: null, personal: null })} />

	{#if cargando}
		<div class="flex-1 flex items-center justify-center py-24 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando bonos…</span></div>
	{:else if sinMigracion}
		<div class="m-6 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">Falta aplicar la migración <b>{sinMigracion}</b> en esta base de datos.</div>
	{:else}
		<div class="p-4 sm:p-6 flex flex-col gap-5">
			{#if misBorradores}
				<a href="/rrhh/bonos/solicitudes?estado=borrador" class="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700 flex items-center gap-2 hover:bg-slate-50"><i class="fas fa-file-pen text-slate-400"></i>Tienes <b>{misBorradores}</b> borrador{misBorradores === 1 ? '' : 'es'} sin enviar a aprobación.<span class="ml-auto text-blue-600 text-xs font-semibold">Revisar</span></a>
			{/if}

			<!-- Tarjetas -->
			<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
				<div class="rounded-2xl bg-gradient-to-br from-blue-600 to-blue-700 text-white p-4 flex items-center gap-3 shadow-md shadow-blue-600/20 min-w-0">
					<span class="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0"><i class="fas fa-coins text-xl"></i></span>
					<div class="min-w-0"><div class="text-xs text-blue-100">Costo total</div><div class="text-xl sm:text-2xl font-bold tabular-nums truncate">{soles(r.costo)}</div></div>
				</div>
				{#each [{ t: 'Beneficiarios', v: r.beneficiarios, i: 'fa-users', c: 'bg-emerald-50 text-emerald-600', href: '/rrhh/bonos/ranking' }, { t: 'Entregas pendientes', v: r.entregasPendientes, i: 'fa-truck', c: 'bg-violet-50 text-violet-600', href: '/rrhh/bonos/pagos' }, { t: 'Por aprobar', v: r.porAprobar, i: 'fa-clipboard-check', c: 'bg-orange-50 text-orange-500', href: puedeAprobar ? '/rrhh/bonos/aprobaciones' : '/rrhh/bonos/solicitudes?estado=pendiente' }] as k}
					<a href={k.href} class="rounded-2xl bg-white border border-slate-100 shadow-sm p-4 flex items-center gap-3 hover:border-slate-200 min-w-0">
						<span class={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${k.c}`}><i class={`fas ${k.i} text-xl`}></i></span>
						<div class="min-w-0"><div class="text-xs text-slate-500 truncate">{k.t}</div><div class="text-2xl font-bold text-slate-800 tabular-nums">{k.v}</div></div>
					</a>
				{/each}
			</div>

			<!-- Por modalidad -->
			<section class="flex flex-col gap-3">
				<h2 class="text-xl font-bold text-slate-800">Incentivos por modalidad</h2>
				<div class="grid grid-cols-1 md:grid-cols-3 gap-3">
					{#each modalidades as x}
						{@const md = MODALIDADES[x.modalidad]}
						<a href={`/rrhh/bonos/solicitudes?modalidad=${x.modalidad}&periodo=${mes}`} class={`relative rounded-2xl border bg-gradient-to-br ${md.tarjeta} p-4 min-h-[9.5rem] flex flex-col gap-2 overflow-hidden hover:shadow-md transition-shadow min-w-0`}>
							<span class="absolute top-3 right-3 w-7 h-7 rounded-lg bg-white/70 text-slate-500 flex items-center justify-center text-xs"><i class="fas fa-arrow-up-right-from-square"></i></span>
							<h3 class="text-lg font-bold text-slate-800">{md.texto}</h3>
							<span class="self-start rounded-full bg-white px-3 py-1 text-lg font-bold text-slate-800 tabular-nums shadow-sm">{soles(x.monto)}</span>
							<div class="flex flex-col gap-0.5 text-xs text-slate-600 pr-16">
								{#if x.modalidad === 'monetario' || !x.tipos.length}
									<span>{x.cantidad ? `${md.subtitulo} · ${x.cantidad} ${x.cantidad === 1 ? 'incentivo' : 'incentivos'}` : 'Sin incentivos este mes'}</span>
								{:else}
									{#each x.tipos.slice(0, 3) as t}<span><i class={`fas ${t.tipo.icono} w-4 ${md.acento}`}></i> {contar(t.cantidad, t.tipo.value)} · {soles(t.monto)}</span>{/each}
								{/if}
							</div>
							<span class={`absolute bottom-3 right-4 text-5xl opacity-80 ${md.acento}`} aria-hidden="true"><i class={`fas ${ILU[x.modalidad].icono}`}></i><i class={`fas ${ILU[x.modalidad].extra} text-xl absolute -top-3 -left-4 opacity-70`}></i></span>
						</a>
					{/each}
				</div>
			</section>

			<!-- Pendientes -->
			<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
				<div class="flex flex-wrap items-center justify-between gap-2 mb-3">
					<h2 class="text-lg font-bold text-slate-800">Pagos y entregas pendientes</h2>
					<div class="flex items-center gap-2">
						<div class="w-56"><SelectConSaldo options={[{ value: '', label: 'Todas las modalidades' }, ...MODALIDADES_LISTA.map((m) => ({ value: m, label: MODALIDADES[m].texto }))]} value={fModalidad} onchange={(v) => (fModalidad = v)} /></div>
						<a href="/rrhh/bonos/pagos" class="text-xs text-blue-600 hover:underline whitespace-nowrap">Ver todos</a>
					</div>
				</div>
				<div class="overflow-x-auto">
					<table class="w-full text-sm min-w-[44rem]">
						<thead><tr class="text-left text-[11px] uppercase text-slate-500 [&_th]:font-semibold [&_th]:pb-2 [&_th]:pr-3"><th>Colaborador</th><th>Modalidad</th><th>Detalle</th><th>Fecha prevista</th><th class="text-center">Acción</th></tr></thead>
						<tbody>
							{#each pendientes.slice(0, 8) as b (b.id_bono)}
								{@const md = MODALIDADES[b.modalidad]}
								<tr class="border-t border-slate-100 [&_td]:py-2.5 [&_td]:pr-3">
									<td><span class="flex items-center gap-2.5 min-w-0"><AvatarBono p={b.personal} clase="w-9 h-9" /><span class="min-w-0"><span class="block font-semibold text-slate-800 truncate">{nombrePersona(b.personal)}</span><span class="block text-[11px] text-slate-400 truncate">{b.personal?.cargo ?? ''}</span></span></span></td>
									<td><span class={`inline-flex text-[11px] font-semibold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${md.chip}`}>{md.corto}</span></td>
									<td class="text-slate-700"><span class="flex items-center gap-2"><i class={`fas ${tipoIncentivo(b.tipo_incentivo).icono} ${md.acento} w-4`}></i>{detalleBono(b)}</span></td>
									<td class={`whitespace-nowrap ${b.fecha_pago_programada && b.fecha_pago_programada < hoy ? 'text-rose-600 font-semibold' : 'text-slate-600'}`}>{fechaLarga(b.fecha_pago_programada)}</td>
									<td class="text-center whitespace-nowrap">
										{#if puedeAprobar}<button type="button" onclick={() => (entrega = b)} class="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100">{md.accion}</button>
										{:else}<span class="text-[11px] text-slate-400">Por {b.modalidad === 'monetario' ? 'pagar' : 'entregar'}</span>{/if}
									</td>
								</tr>
							{:else}
								<tr><td colspan="5" class="py-10 text-center text-slate-400"><i class="fas fa-circle-check text-emerald-500 mr-1"></i>No hay pagos ni entregas pendientes.</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
				{#if pendientes.length > 8}<p class="text-xs text-slate-500 mt-2">Y {pendientes.length - 8} más en <a href="/rrhh/bonos/pagos" class="text-blue-600 hover:underline">Pagos y entregas</a>.</p>{/if}
			</section>

			<p class="rounded-xl bg-blue-50/70 border border-blue-100 px-4 py-2 text-xs text-blue-800"><i class="fas fa-circle-info mr-1"></i>Montos en soles (S/), con los impuestos de ley incluidos. El costo y los beneficiarios cuentan lo aprobado y lo ya entregado del mes.</p>
		</div>
	{/if}
</div>

<NuevoBonoModal open={!!nuevo} idBono={nuevo?.id ?? null} personalInicial={nuevo?.personal ?? null} {hoy} onClose={() => (nuevo = null)} onGuardado={async () => { nuevo = null; await cargar(); }} />
<EntregaModal bono={entrega} {hoy} onClose={() => (entrega = null)} onListo={async () => { entrega = null; await cargar(); }} />
