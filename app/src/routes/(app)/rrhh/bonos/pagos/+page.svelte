<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e incentivos → Pagos y entregas (también "Historial" en el menú). "Por entregar" =
	 * aprobados (Registrar pago / entrega / beneficio, con fecha y referencia); "Entregados" = historial por mes
	 * (Deshacer si se registró por error). Registrar y deshacer es de aprobar_bonos. ?modalidad= y ?vista=entregados.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import CabeceraBonos from '$lib/modules/rrhh/components/bonos/CabeceraBonos.svelte';
	import NuevoBonoModal from '$lib/modules/rrhh/components/bonos/NuevoBonoModal.svelte';
	import EntregaModal from '$lib/modules/rrhh/components/bonos/EntregaModal.svelte';
	import CalendarioBonos from '$lib/modules/rrhh/components/bonos/CalendarioBonos.svelte';
	import AvatarBono from '$lib/modules/rrhh/components/bonos/AvatarBono.svelte';
	import {
		MODALIDADES,
		MODALIDADES_LISTA,
		anularPagoBono,
		detalleBono,
		getBonos,
		nombreCentro,
		nombrePeriodoMes,
		nombrePersona,
		pendientesDeEntrega,
		tipoBono,
		tipoIncentivo,
		type Bono
	} from '$lib/modules/rrhh/services/bonos.service';

	const hoy = hoyLima();
	const puedePagar = hasPermiso('aprobar_bonos');
	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';

	let cargando = $state(true);
	let bonos = $state<Bono[]>([]);
	let tab = $state<'por_pagar' | 'pagados'>('por_pagar');
	let fMes = $state('');
	let fModalidad = $state('');
	let q = $state('');
	let nuevo = $state(false);

	async function cargar() {
		try {
			bonos = await getBonos(supabase);
		} catch (err) {
			toast.error(`No se pudieron cargar los pagos. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(() => {
		const p = new URLSearchParams(window.location.search);
		const m = p.get('modalidad');
		if (m && m in MODALIDADES) fModalidad = m;
		if (p.get('vista') === 'entregados') tab = 'pagados';
		void cargar();
	});

	const coincide = (b: Bono) => {
		const t = q.trim().toLowerCase();
		if (fModalidad && b.modalidad !== fModalidad) return false;
		return !t || `${nombrePersona(b.personal)} ${b.programa?.nombre ?? ''} ${nombreCentro(b.centro)} ${b.referencia_pago ?? ''} ${detalleBono(b)}`.toLowerCase().includes(t);
	};
	const porPagar = $derived(pendientesDeEntrega(bonos).filter(coincide));
	const pagados = $derived(bonos.filter((b) => b.estado === 'pagado' && (!fMes || (b.fecha_pago ?? '').startsWith(fMes)) && coincide(b)).sort((a, b) => (b.fecha_pago ?? '').localeCompare(a.fecha_pago ?? '')));
	const mesesPago = $derived([...new Set(bonos.filter((b) => b.estado === 'pagado' && b.fecha_pago).map((b) => b.fecha_pago!.slice(0, 7)))].sort().reverse());
	const lista = $derived(tab === 'por_pagar' ? porPagar : pagados);
	const total = $derived(lista.reduce((t, b) => t + b.monto, 0));
	const vencidos = $derived(porPagar.filter((b) => b.fecha_pago_programada && b.fecha_pago_programada < hoy).length);

	let entrega = $state<Bono | null>(null);
	let deshacer = $state<Bono | null>(null);
	async function confirmarDeshacer() {
		if (!deshacer) return;
		try {
			await anularPagoBono(supabase, deshacer.id_bono);
			toast.success('Registro deshecho: el bono vuelve a "Por entregar".');
			deshacer = null;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}

	const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	const fecha = (f: string | null) => (f ? f.split('-').reverse().join('/') : '—');
</script>

<svelte:head>
	<title>Pagos y entregas de bonos | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<CabeceraBonos {hoy} subtitulo="Pagos, entregas de vales y regalos, y beneficios otorgados" onNuevo={() => (nuevo = true)} />

	<div class="p-4 sm:p-6 pg-grid">
		<div class="flex flex-col gap-4 min-w-0">
			<div class="flex flex-wrap items-center gap-2">
				{#each [{ v: 'por_pagar', t: `Por entregar (${bonos.filter((b) => b.estado === 'aprobado').length})` }, { v: 'pagados', t: 'Entregados' }] as x}
					<button type="button" onclick={() => (tab = x.v as typeof tab)} class={`h-9 px-4 rounded-xl text-sm font-semibold border ${tab === x.v ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{x.t}</button>
				{/each}
				{#if tab === 'por_pagar' && vencidos}<span class="text-xs font-semibold text-rose-600 ml-2"><i class="fas fa-triangle-exclamation"></i> {vencidos} con la fecha prevista vencida</span>{/if}
			</div>
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
				<div class={LB}><span>Modalidad</span><SelectConSaldo options={[{ value: '', label: 'Todas las modalidades' }, ...MODALIDADES_LISTA.map((m) => ({ value: m, label: MODALIDADES[m].texto }))]} value={fModalidad} onchange={(v) => (fModalidad = v)} /></div>
				{#if tab === 'pagados'}<div class={LB}><span>Mes de entrega</span><SelectConSaldo options={[{ value: '', label: 'Todos' }, ...mesesPago.map((m) => ({ value: m, label: nombrePeriodoMes(m) }))]} value={fMes} onchange={(v) => (fMes = v)} /></div>{/if}
				<label class={LB}>Buscar<input class={IN} bind:value={q} placeholder="Colaborador, detalle, obra, referencia…" /></label>
			</div>

			<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
				{#if cargando}
					<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
				{:else}
					<div class="overflow-x-auto">
						<table class="w-full text-xs min-w-[58rem]">
							<thead><tr class="text-left text-[10px] uppercase text-slate-400 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2"><th>Colaborador</th><th>Modalidad</th><th>Detalle</th><th>Proyecto</th><th>Periodo</th><th class="text-right">Monto</th>{#if tab === 'por_pagar'}<th>Fecha prevista</th><th>Aprobado por</th>{:else}<th>Fecha</th><th>Referencia</th>{/if}<th class="text-right">Acción</th></tr></thead>
							<tbody>
								{#each lista as b (b.id_bono)}
									{@const md = MODALIDADES[b.modalidad]}
									<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:px-2">
										<td><span class="flex items-center gap-2 min-w-0"><AvatarBono p={b.personal} clase="w-7 h-7" /><span class="min-w-0"><span class="block font-semibold text-slate-800">{nombrePersona(b.personal)}</span><span class="block text-[10px] text-slate-400">{b.personal?.cargo ?? ''}</span></span></span></td>
										<td><span class={`inline-flex text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${md.chip}`}>{md.corto}</span></td>
										<td><div class="text-slate-700 flex items-center gap-1.5"><i class={`fas ${tipoIncentivo(b.tipo_incentivo).icono} ${md.acento}`}></i>{detalleBono(b)}</div><div class="text-[10px] text-slate-500">{b.programa?.nombre ?? 'Individual'} · {tipoBono(b.tipo).label}{b.fecha_vencimiento ? ` · vence ${fecha(b.fecha_vencimiento)}` : ''}</div></td>
										<td class="text-slate-600">{nombreCentro(b.centro)}</td>
										<td class="whitespace-nowrap text-slate-600">{nombrePeriodoMes(b.periodo)}</td>
										<td class="text-right font-semibold tabular-nums whitespace-nowrap">{soles(b.monto)}</td>
										{#if tab === 'por_pagar'}
											<td class={`whitespace-nowrap ${b.fecha_pago_programada && b.fecha_pago_programada < hoy ? 'text-rose-600 font-semibold' : 'text-slate-600'}`}>{fecha(b.fecha_pago_programada)}</td>
											<td class="text-slate-500">{b.revisado_por ?? '—'}</td>
										{:else}
											<td class="whitespace-nowrap text-slate-600">{fecha(b.fecha_pago)}<div class="text-[10px] text-slate-400">{md.hecho}</div></td>
											<td class="text-slate-500">{b.referencia_pago ?? '—'}</td>
										{/if}
										<td class="text-right whitespace-nowrap">
											{#if puedePagar}
												{#if tab === 'por_pagar'}<button type="button" onclick={() => (entrega = b)} class="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100">{md.accion}</button>
												{:else}<button type="button" onclick={() => (deshacer = b)} class="px-2.5 py-1 rounded-lg text-slate-500 hover:bg-slate-100" title="Deshacer el registro">Deshacer</button>{/if}
											{/if}
										</td>
									</tr>
								{:else}
									<tr><td colspan="9" class="py-12 text-center text-slate-400">{tab === 'por_pagar' ? 'No hay pagos ni entregas pendientes.' : 'No hay entregas con este filtro.'}</td></tr>
								{/each}
							</tbody>
							{#if lista.length}
								<tfoot><tr class="border-t-2 border-slate-200 font-bold text-slate-800 [&_td]:py-2 [&_td]:px-2"><td colspan="5">Total ({lista.length})</td><td class="text-right tabular-nums">{soles(total)}</td><td colspan="3"></td></tr></tfoot>
							{/if}
						</table>
					</div>
				{/if}
			</section>
		</div>
		<aside class="min-w-0"><CalendarioBonos bonos={bonos.filter((b) => b.estado !== 'baja')} {hoy} /></aside>
	</div>
</div>

<NuevoBonoModal open={nuevo} {hoy} onClose={() => (nuevo = false)} onGuardado={async () => { nuevo = false; await cargar(); }} />
<EntregaModal bono={entrega} {hoy} onClose={() => (entrega = null)} onListo={async () => { entrega = null; await cargar(); }} />
<ConfirmModal open={!!deshacer} title="Deshacer registro" message={deshacer ? `El bono de ${nombrePersona(deshacer.personal)} (${soles(deshacer.monto)}) vuelve a "Por entregar" y se borra la fecha y la referencia.` : ''} confirmLabel="Deshacer" onConfirm={confirmarDeshacer} onClose={() => (deshacer = null)} />

<style>
	.pg-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		align-items: start;
	}
	@media (min-width: 1280px) {
		.pg-grid {
			grid-template-columns: minmax(0, 1fr) 18rem;
		}
	}
</style>
