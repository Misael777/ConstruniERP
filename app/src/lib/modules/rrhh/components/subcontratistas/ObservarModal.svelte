<script lang="ts">
	/** Observar una valorización: se devuelve a quien la registró con el motivo, para que la corrija. */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import ModalBase from './ModalBase.svelte';
	import { observarValorizacion, type Valorizacion } from '$lib/modules/rrhh/services/subcontratistas.service';

	let {
		valorizacion,
		etiqueta,
		onClose,
		onSaved
	}: {
		/** null = cerrado. */
		valorizacion: Valorizacion | null;
		etiqueta: (v: Valorizacion) => { label: string; detalle: string };
		onClose: () => void;
		onSaved: () => void;
	} = $props();

	let motivo = $state('');
	let guardando = $state(false);
	$effect(() => {
		if (valorizacion) motivo = '';
	});

	async function guardar() {
		if (!valorizacion) return;
		guardando = true;
		try {
			await observarValorizacion(supabase, valorizacion.id_valorizacion, motivo);
			toast.success('Valorización observada.');
			onSaved();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
</script>

<ModalBase open={!!valorizacion} titulo="Observar valorización" icono="fa-comment-dots" ancho="max-w-lg" textoGuardar="Observar" {guardando} {onClose} onGuardar={guardar}>
	{#if valorizacion}
		{@const e = etiqueta(valorizacion)}
		<div class="rounded-xl bg-slate-50 px-3 py-2 text-xs"><div class="font-semibold text-slate-700">{e.label}</div><div class="text-slate-500">{e.detalle}</div></div>
	{/if}
	<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Motivo *
		<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" rows="3" maxlength="1000" bind:value={motivo} placeholder="Qué debe corregirse" required></textarea>
	</label>
	<p class="text-[11px] text-slate-400">Quien la registró verá el motivo y podrá corregirla; luego vuelve a quedar pendiente de aprobación.</p>
</ModalBase>
