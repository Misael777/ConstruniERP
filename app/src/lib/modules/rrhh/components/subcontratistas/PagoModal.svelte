<script lang="ts">
	/** Registrar el pago de una valorización aprobada (la marca como pagada con fecha y referencia). */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ModalBase from './ModalBase.svelte';
	import { fmtMonto, registrarPago, type Moneda, type Valorizacion } from '$lib/modules/rrhh/services/subcontratistas.service';

	let {
		open,
		valorizacion = null,
		pendientes,
		etiqueta,
		monedaDe,
		hoy,
		onClose,
		onSaved
	}: {
		open: boolean;
		valorizacion?: Valorizacion | null;
		/** Valorizaciones por pagar (aprobadas), para elegir si no viene una. */
		pendientes: Valorizacion[];
		etiqueta: (v: Valorizacion) => { label: string; detalle: string };
		/** Moneda del contrato de la valorización. */
		monedaDe: (v: Valorizacion) => Moneda;
		hoy: string;
		onClose: () => void;
		onSaved: () => void;
	} = $props();

	const IN = 'h-10 w-full rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
	let id = $state('');
	let fecha = $state('');
	let referencia = $state('');
	let guardando = $state(false);
	$effect(() => {
		if (!open) return;
		id = valorizacion ? String(valorizacion.id_valorizacion) : '';
		fecha = hoy;
		referencia = '';
	});
	const elegida = $derived(pendientes.find((v) => String(v.id_valorizacion) === id) ?? valorizacion);

	async function guardar() {
		if (!id) return toast.error('Elige la valorización.');
		guardando = true;
		try {
			await registrarPago(supabase, Number(id), fecha, referencia);
			toast.success('Pago registrado.');
			onSaved();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
</script>

<ModalBase {open} titulo="Registrar pago" icono="fa-money-bill-wave" ancho="max-w-lg" textoGuardar="Registrar pago" {guardando} {onClose} onGuardar={guardar}>
	<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Valorización *
		<SelectConSaldo options={pendientes.map((v) => ({ value: String(v.id_valorizacion), ...etiqueta(v) }))} value={id} onchange={(v) => (id = v)} placeholder={pendientes.length ? 'Elige la valorización' : 'No hay valorizaciones aprobadas por pagar'} disabled={!!valorizacion} />
	</label>
	{#if elegida}
		<div class="rounded-xl bg-blue-50/60 px-3 py-2 flex justify-between text-sm"><span class="text-blue-800">Neto a pagar</span><b class="text-blue-800 tabular-nums">{fmtMonto(elegida.monto_neto, monedaDe(elegida))}</b></div>
	{/if}
	<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Fecha de pago *<input class={IN} type="date" bind:value={fecha} required /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Referencia (operación)<input class={IN} bind:value={referencia} maxlength="120" /></label>
	</div>
</ModalBase>
