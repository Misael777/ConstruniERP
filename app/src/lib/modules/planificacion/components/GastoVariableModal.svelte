<script lang="ts">
	/** Planificación Financiera → Gastos: gasto variable estimado de un mes y área. */
	import { fade, scale } from 'svelte/transition';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { AMBITOS, type Ambito } from '../services/ambito';
	import { crearGastoVariable, editarGastoVariable, validarGastoVariable, type GastoVariable, type GastoVariablePayload } from '../services/gastos.service';
	import { nombreMes } from '../services/formato';

	let { gasto = null, ambito, mes, onClose, onSaved }: { gasto?: GastoVariable | null; ambito: Ambito; mes: string; onClose: () => void; onSaved: () => void } = $props();

	const inicial = (): GastoVariablePayload => ({
		ambito: gasto?.ambito ?? ambito,
		concepto: gasto?.concepto ?? '',
		criterio: gasto?.criterio ?? '',
		monto_estimado: gasto?.monto_estimado ?? 0
	});
	let f = $state<GastoVariablePayload>(inicial());
	let errores = $state<Record<string, string>>({});
	let guardando = $state(false);

	async function guardar() {
		errores = validarGastoVariable(f);
		if (Object.keys(errores).length) return;
		guardando = true;
		try {
			if (gasto) await editarGastoVariable(supabase, gasto.id_gasto_variable, f);
			else await crearGastoVariable(supabase, mes, f, permisosState.userName || null);
			toast.success(gasto ? 'Gasto variable actualizado' : 'Gasto variable agregado');
			onSaved();
		} catch (err) {
			toast.error(`No se pudo guardar. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
	const campo = 'w-full rounded-lg border px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-200';
	const borde = (k: string) => (errores[k] ? 'border-red-400' : 'border-slate-300');
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !guardando && onClose()} />

<div class="fixed inset-0 z-50 flex items-center justify-center p-4" transition:fade={{ duration: 120 }}>
	<button type="button" class="absolute inset-0 bg-slate-900/40" aria-label="Cerrar" onclick={onClose}></button>
	<div role="dialog" aria-modal="true" aria-labelledby="gv-titulo" class="relative w-full max-w-lg flex flex-col bg-white rounded-2xl shadow-xl" transition:scale={{ duration: 150, start: 0.96 }}>
		<div class="px-6 pt-5 pb-3 flex items-start gap-3 border-b border-slate-100">
			<span class="w-11 h-11 shrink-0 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center"><i class="fas fa-chart-line text-lg"></i></span>
			<div class="min-w-0 flex-1">
				<h2 id="gv-titulo" class="text-lg font-bold text-slate-800">{gasto ? 'Editar gasto variable' : 'Agregar gasto variable'}</h2>
				<p class="text-sm text-slate-500">Estimado de {nombreMes(mes)}.</p>
			</div>
			<button type="button" onclick={onClose} class="w-8 h-8 rounded-full text-slate-400 hover:bg-slate-100" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
		</div>
		<div class="px-6 py-4 grid grid-cols-1 gap-4">
			<div class="flex flex-col gap-1">
				<label for="gv-area" class="text-xs font-semibold text-slate-700">Área<span class="text-orange-600"> *</span></label>
				<SelectConSaldo id="gv-area" value={f.ambito} options={AMBITOS.map((a) => ({ value: a.clave, label: a.nombre }))} onchange={(v) => (f.ambito = v as Ambito)} />
			</div>
			<div class="flex flex-col gap-1">
				<label for="gv-concepto" class="text-xs font-semibold text-slate-700">Concepto<span class="text-orange-600"> *</span></label>
				<input id="gv-concepto" class={`${campo} ${borde('concepto')}`} bind:value={f.concepto} maxlength="150" placeholder="Ej. Movilidad, Materiales de oficina, Viáticos" />
				{#if errores.concepto}<span class="text-xs text-red-600">{errores.concepto}</span>{/if}
			</div>
			<div class="flex flex-col gap-1">
				<label for="gv-criterio" class="text-xs font-semibold text-slate-700">Base / criterio</label>
				<input id="gv-criterio" class={`${campo} border-slate-300`} value={f.criterio ?? ''} oninput={(e) => (f.criterio = e.currentTarget.value)} maxlength="200" placeholder="Ej. Promedio de los últimos 3 meses" />
			</div>
			<div class="flex flex-col gap-1">
				<label for="gv-monto" class="text-xs font-semibold text-slate-700">Monto estimado (S/)<span class="text-orange-600"> *</span></label>
				<input id="gv-monto" type="number" min="0" step="0.01" class={`${campo} ${borde('monto_estimado')}`} value={f.monto_estimado} oninput={(e) => (f.monto_estimado = e.currentTarget.value === '' ? 0 : Number(e.currentTarget.value))} />
				{#if errores.monto_estimado}<span class="text-xs text-red-600">{errores.monto_estimado}</span>{/if}
			</div>
		</div>
		<div class="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
			<button type="button" onclick={onClose} class="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
			<button type="button" disabled={guardando} onclick={guardar} class="px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">{guardando ? 'Guardando…' : gasto ? 'Guardar cambios' : 'Agregar'}</button>
		</div>
	</div>
</div>
