<script lang="ts">
	/** Registrar el pago de una valorización aprobada. Tickets #188/#189: si tiene cuenta por pagar (contratos en soles)
	 * el pago se registra en Transacciones — este modal solo la elige y abre esa ventana (onPagarEnTransaccion). Sin
	 * cuenta por pagar (dólares) se marca pagada a mano con fecha y referencia, como antes. */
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
		pagado = new Map(),
		onPagarEnTransaccion,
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
		/** Ya pagado (soles) por valorización, para mostrar el saldo. */
		pagado?: Map<number, number>;
		/** Abre la transacción de pago vinculada a la cuenta por pagar de la valorización. */
		onPagarEnTransaccion: (v: Valorizacion) => void;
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
	const enTransacciones = $derived(!!elegida?.id_cuenta_pagar);
	const yaPagado = $derived(elegida ? (pagado.get(elegida.id_valorizacion) ?? 0) : 0);

	async function guardar() {
		if (!id) return toast.error('Elige la valorización.');
		if (enTransacciones && elegida) return onPagarEnTransaccion(elegida);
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

<ModalBase {open} titulo="Registrar pago" icono="fa-money-bill-wave" ancho="max-w-lg" textoGuardar={enTransacciones ? 'Continuar a la transacción' : 'Registrar pago'} {guardando} {onClose} onGuardar={guardar}>
	<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Valorización *
		<SelectConSaldo options={pendientes.map((v) => ({ value: String(v.id_valorizacion), ...etiqueta(v) }))} value={id} onchange={(v) => (id = v)} placeholder={pendientes.length ? 'Elige la valorización' : 'No hay valorizaciones aprobadas por pagar'} disabled={!!valorizacion} />
	</label>
	{#if elegida}
		<div class="rounded-xl bg-blue-50/60 px-3 py-2 flex justify-between text-sm"><span class="text-blue-800">Neto a pagar</span><b class="text-blue-800 tabular-nums">{fmtMonto(elegida.monto_neto, monedaDe(elegida))}</b></div>
		{#if enTransacciones && yaPagado > 0}
			<div class="rounded-xl bg-emerald-50 px-3 py-2 flex justify-between text-sm"><span class="text-emerald-800">Ya pagado · saldo</span><b class="text-emerald-800 tabular-nums">{fmtMonto(yaPagado, 'PEN')} · {fmtMonto(Math.max(0, elegida.monto_neto - yaPagado), 'PEN')}</b></div>
		{/if}
	{/if}
	{#if enTransacciones}
		<p class="text-xs text-slate-600 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
			<i class="fas fa-circle-info text-blue-500 mr-1"></i>El pago se registra como transacción de egreso, vinculada a la cuenta por pagar de esta valorización. Al continuar se abre la ventana de la transacción con la obra, el subcontratista y el saldo ya llenos; la valorización pasa a «Pagada» cuando su saldo llega a cero.
		</p>
	{:else}
		<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Fecha de pago *<input class={IN} type="date" bind:value={fecha} required /></label>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Referencia (operación)<input class={IN} bind:value={referencia} maxlength="120" /></label>
		</div>
	{/if}
</ModalBase>
