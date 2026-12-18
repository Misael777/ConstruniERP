<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e Incentivos → Historial de Pagos. "Por pagar" = aprobados (Registrar pago, con fecha y
	 * referencia); "Pagados" = historial por mes de pago (Deshacer pago si se registró por error). Registrar y deshacer
	 * pagos es de aprobar_bonos.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import { anularPagoBono, getBonos, nombreCentro, nombrePeriodoMes, nombrePersona, registrarPagoBono, tipoBono, type Bono } from '$lib/modules/rrhh/services/bonos.service';

	const hoy = hoyLima();
	const puedePagar = hasPermiso('aprobar_bonos');
	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';

	let cargando = $state(true);
	let bonos = $state<Bono[]>([]);
	let tab = $state<'por_pagar' | 'pagados'>('por_pagar');
	let fMes = $state('');
	let q = $state('');

	async function cargar() {
		try {
			bonos = await getBonos(supabase);
		} catch (err) {
			toast.error(`No se pudieron cargar los pagos. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	const coincide = (b: Bono) => {
		const t = q.trim().toLowerCase();
		return !t || `${nombrePersona(b.personal)} ${b.programa?.nombre ?? ''} ${nombreCentro(b.centro)} ${b.referencia_pago ?? ''}`.toLowerCase().includes(t);
	};
	const porPagar = $derived(bonos.filter((b) => b.estado === 'aprobado' && coincide(b)).sort((a, b) => (a.fecha_pago_programada ?? '9999').localeCompare(b.fecha_pago_programada ?? '9999')));
	const pagados = $derived(bonos.filter((b) => b.estado === 'pagado' && (!fMes || (b.fecha_pago ?? '').startsWith(fMes)) && coincide(b)).sort((a, b) => (b.fecha_pago ?? '').localeCompare(a.fecha_pago ?? '')));
	const mesesPago = $derived([...new Set(bonos.filter((b) => b.estado === 'pagado' && b.fecha_pago).map((b) => b.fecha_pago!.slice(0, 7)))].sort().reverse());
	const lista = $derived(tab === 'por_pagar' ? porPagar : pagados);
	const total = $derived(lista.reduce((t, b) => t + b.monto, 0));
	const vencidos = $derived(porPagar.filter((b) => b.fecha_pago_programada && b.fecha_pago_programada < hoy).length);

	let modal = $state<{ open: boolean; bono: Bono | null; fecha: string; referencia: string }>({ open: false, bono: null, fecha: hoy, referencia: '' });
	let guardando = $state(false);
	async function pagar() {
		if (!modal.bono) return;
		if (!modal.fecha) return toast.error('Ingresa la fecha de pago.');
		guardando = true;
		try {
			await registrarPagoBono(supabase, modal.bono.id_bono, modal.fecha, modal.referencia);
			toast.success('Pago registrado.');
			modal.open = false;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
	let deshacer = $state<Bono | null>(null);
	async function confirmarDeshacer() {
		if (!deshacer) return;
		try {
			await anularPagoBono(supabase, deshacer.id_bono);
			toast.success('Pago deshecho: el bono vuelve a "Por pagar".');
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
	<title>Historial de Pagos de Bonos | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Historial de Pagos" subtitulo="Bonos e Incentivos · Bonos aprobados por pagar y pagos realizados" />

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class="flex flex-wrap items-center gap-2">
			{#each [{ v: 'por_pagar', t: `Por pagar (${bonos.filter((b) => b.estado === 'aprobado').length})` }, { v: 'pagados', t: 'Pagados' }] as x}
				<button type="button" onclick={() => (tab = x.v as typeof tab)} class={`h-9 px-4 rounded-xl text-sm font-semibold border ${tab === x.v ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{x.t}</button>
			{/each}
			{#if tab === 'por_pagar' && vencidos}<span class="text-xs font-semibold text-rose-600 ml-2"><i class="fas fa-triangle-exclamation"></i> {vencidos} con fecha de pago vencida</span>{/if}
		</div>
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
			{#if tab === 'pagados'}<div class={LB}><span>Mes de pago</span><SelectConSaldo options={[{ value: '', label: 'Todos' }, ...mesesPago.map((m) => ({ value: m, label: nombrePeriodoMes(m) }))]} value={fMes} onchange={(v) => (fMes = v)} /></div>{/if}
			<label class={LB}>Buscar<input class={IN} bind:value={q} placeholder="Colaborador, programa, obra, referencia…" /></label>
		</div>

		<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
			{#if cargando}
				<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-xs min-w-[56rem]">
						<thead><tr class="text-left text-[10px] uppercase text-slate-400 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2"><th>Colaborador</th><th>Programa / Tipo</th><th>Proyecto</th><th>Periodo</th><th class="text-right">Monto</th>{#if tab === 'por_pagar'}<th>Pago programado</th><th>Aprobado por</th>{:else}<th>Fecha de pago</th><th>Referencia</th>{/if}<th class="text-right">Acción</th></tr></thead>
						<tbody>
							{#each lista as b}
								<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:px-2">
									<td><div class="font-semibold text-slate-800">{nombrePersona(b.personal)}</div><div class="text-[10px] text-slate-400">{b.personal?.cargo ?? ''}</div></td>
									<td><div class="text-slate-700">{b.programa?.nombre ?? 'Individual'}</div><div class="text-[10px] text-slate-500">{tipoBono(b.tipo).label}</div></td>
									<td class="text-slate-600">{nombreCentro(b.centro)}</td>
									<td class="whitespace-nowrap text-slate-600">{nombrePeriodoMes(b.periodo)}</td>
									<td class="text-right font-semibold tabular-nums whitespace-nowrap">{soles(b.monto)}</td>
									{#if tab === 'por_pagar'}
										<td class={`whitespace-nowrap ${b.fecha_pago_programada && b.fecha_pago_programada < hoy ? 'text-rose-600 font-semibold' : 'text-slate-600'}`}>{fecha(b.fecha_pago_programada)}</td>
										<td class="text-slate-500">{b.revisado_por ?? '—'}</td>
									{:else}
										<td class="whitespace-nowrap text-slate-600">{fecha(b.fecha_pago)}</td>
										<td class="text-slate-500">{b.referencia_pago ?? '—'}</td>
									{/if}
									<td class="text-right whitespace-nowrap">
										{#if puedePagar}
											{#if tab === 'por_pagar'}<button type="button" onclick={() => (modal = { open: true, bono: b, fecha: b.fecha_pago_programada && b.fecha_pago_programada <= hoy ? b.fecha_pago_programada : hoy, referencia: '' })} class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100">Registrar pago</button>
											{:else}<button type="button" onclick={() => (deshacer = b)} class="px-2.5 py-1 rounded-lg text-slate-500 hover:bg-slate-100" title="Deshacer pago">Deshacer</button>{/if}
										{/if}
									</td>
								</tr>
							{:else}
								<tr><td colspan="8" class="py-12 text-center text-slate-400">{tab === 'por_pagar' ? 'No hay bonos aprobados por pagar.' : 'No hay pagos con este filtro.'}</td></tr>
							{/each}
						</tbody>
						{#if lista.length}
							<tfoot><tr class="border-t-2 border-slate-200 font-bold text-slate-800 [&_td]:py-2 [&_td]:px-2"><td colspan="4">Total ({lista.length})</td><td class="text-right tabular-nums">{soles(total)}</td><td colspan="3"></td></tr></tfoot>
						{/if}
					</table>
				</div>
			{/if}
		</section>
	</div>
</div>

<ModalBase open={modal.open} titulo="Registrar Pago de Bono" icono="fa-money-bill-wave" ancho="max-w-md" {guardando} textoGuardar="Registrar pago" onClose={() => (modal.open = false)} onGuardar={pagar}>
	{#if modal.bono}
		<p class="text-sm text-slate-700"><b>{nombrePersona(modal.bono.personal)}</b> · {modal.bono.programa?.nombre ?? tipoBono(modal.bono.tipo).label} · <b>{soles(modal.bono.monto)}</b></p>
		<label class={LB}>Fecha de pago *<input class={IN} type="date" bind:value={modal.fecha} /></label>
		<label class={LB}>Referencia (N° de operación, planilla…)<input class={IN} bind:value={modal.referencia} maxlength="80" /></label>
	{/if}
</ModalBase>
<ConfirmModal open={!!deshacer} title="Deshacer pago" message={deshacer ? `El bono de ${nombrePersona(deshacer.personal)} (${soles(deshacer.monto)}) vuelve a "Por pagar" y se borra la fecha y referencia del pago.` : ''} confirmLabel="Deshacer pago" onConfirm={confirmarDeshacer} onClose={() => (deshacer = null)} />
