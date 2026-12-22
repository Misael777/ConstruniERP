<script lang="ts">
	/** Registrar el pago (monetario), la entrega (vale, regalo) o el beneficio otorgado de un bono aprobado. */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import AvatarBono from './AvatarBono.svelte';
	import { MODALIDADES, detalleBono, nombrePersona, registrarPagoBono, type Bono } from '$lib/modules/rrhh/services/bonos.service';

	let { bono, hoy, onListo, onClose }: { bono: Bono | null; hoy: string; onListo: () => unknown; onClose: () => void } = $props();

	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';
	let fecha = $state('');
	let referencia = $state('');
	let guardando = $state(false);
	$effect(() => {
		if (!bono) return;
		fecha = bono.fecha_pago_programada && bono.fecha_pago_programada <= hoy ? bono.fecha_pago_programada : hoy;
		referencia = '';
	});
	const m = $derived(bono ? MODALIDADES[bono.modalidad] : MODALIDADES.monetario);
	const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

	async function guardar() {
		if (!bono) return;
		if (!fecha) return void toast.error('Ingresa la fecha.');
		if (fecha > hoy) return void toast.error('La fecha no puede ser futura.');
		guardando = true;
		try {
			await registrarPagoBono(supabase, bono.id_bono, fecha, referencia);
			toast.success(bono.modalidad === 'monetario' ? 'Pago registrado.' : bono.modalidad === 'especie' ? 'Entrega registrada.' : 'Beneficio registrado.');
			await onListo();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
</script>

<ModalBase open={!!bono} titulo={m.accion} icono={m.icono} ancho="max-w-md" {guardando} textoGuardar={m.accion} {onClose} onGuardar={guardar}>
	{#if bono}
		<div class="flex items-center gap-3 rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5">
			<AvatarBono p={bono.personal} clase="w-10 h-10" />
			<div class="min-w-0 flex-1">
				<div class="text-sm font-bold text-slate-800 truncate">{nombrePersona(bono.personal)}</div>
				<div class="text-xs text-slate-500 truncate">{detalleBono(bono)}</div>
			</div>
			<b class="text-sm tabular-nums shrink-0">{soles(bono.monto)}</b>
		</div>
		{#if bono.fecha_vencimiento}<p class="text-[11px] text-slate-500"><i class="fas fa-calendar-xmark mr-1"></i>El vale vence el {bono.fecha_vencimiento.split('-').reverse().join('/')}.</p>{/if}
		<label class={LB}>{bono.modalidad === 'monetario' ? 'Fecha de pago *' : bono.modalidad === 'especie' ? 'Fecha de entrega *' : 'Fecha *'}<input class={IN} type="date" max={hoy} bind:value={fecha} /></label>
		<label class={LB}>Referencia<input class={IN} bind:value={referencia} maxlength="80" placeholder={m.referencia} /></label>
	{/if}
</ModalBase>
