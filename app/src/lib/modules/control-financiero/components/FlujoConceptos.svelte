<script lang="ts">
	/** "Editar conceptos": agregar, renombrar u ocultar filas. Los títulos y los montos no se tocan. */
	import { untrack } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import FlujoVentana from './FlujoVentana.svelte';
	import { GRUPOS, type Concepto } from '../services/flujoCatalogo';
	import type { Configuracion } from '../services/flujoCalculo';
	import { guardarConceptos, type Alcance } from '../services/flujo.service';

	let { alcance, nombreAlcance, conceptos, configuracion, conPagos, onClose, onGuardado }: { alcance: Alcance; nombreAlcance: string; conceptos: Concepto[]; configuracion: Configuracion; /** Filas con pagos: no se pueden ocultar. */ conPagos: Set<string>; onClose: () => void; onGuardado: () => Promise<void> } = $props();

	let n = 0;
	let filas = $state(untrack(() => conceptos.map((x) => ({ ...x, id: n++ }))));
	let guardando = $state(false);

	function agregar(grupo: string) {
		const id = n++;
		filas.push({ clave: '', grupo, nombre: '', propio: true, id });
		requestAnimationFrame(() => document.getElementById(`concepto-${id}`)?.focus());
	}
	async function guardar() {
		guardando = true;
		try {
			await guardarConceptos(supabase, alcance, configuracion, conceptos, filas.map(({ id: _, ...x }) => x), permisosState.userName || null);
			await onGuardado();
			toast.success('Conceptos guardados');
			onClose();
		} catch (err) {
			toast.error(`No se pudieron guardar los conceptos. ${describeError(err)}`);
			await onGuardado().catch(() => {});
		} finally {
			guardando = false;
		}
	}
</script>

<FlujoVentana titulo="Editar conceptos" detalle={`${nombreAlcance} · Solo cambian las filas. Los montos salen de las transacciones.`} ocupado={guardando} {onClose}>
	<div class="flex flex-col gap-5">
		{#each GRUPOS[alcance.ambito] as g (g.clave)}
			<div>
				<div class="flex items-center justify-between gap-2 mb-2">
					<h3 class="text-sm font-bold text-brand-marine">{g.titulo}</h3>
					<button type="button" onclick={() => agregar(g.clave)} class="text-xs font-semibold text-blue-600 hover:text-blue-800 py-1"><i class="fas fa-plus mr-1"></i>Agregar fila</button>
				</div>
				<div class="flex flex-col gap-1.5">
					{#each filas.filter((x) => x.grupo === g.clave) as x (x.id)}
						<div class="flex items-center gap-2">
							<input id={`concepto-${x.id}`} bind:value={x.nombre} maxlength="80" placeholder="Nombre de la fila" aria-label={`Nombre de la fila en ${g.titulo}`} class={`flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${x.oculto ? 'text-slate-400 bg-slate-50' : 'text-slate-700'}`} />
							<button
								type="button"
								onclick={() => (x.oculto = !x.oculto)}
								disabled={!x.oculto && conPagos.has(x.clave)}
								title={!x.oculto && conPagos.has(x.clave) ? 'Tiene pagos: muévelos a otra fila para poder ocultarla' : x.oculto ? 'Mostrar' : 'Ocultar'}
								aria-label={x.oculto ? `Mostrar ${x.nombre}` : `Ocultar ${x.nombre}`}
								class="w-9 h-9 shrink-0 rounded-lg border border-slate-200 text-slate-500 hover:text-blue-600 disabled:opacity-35 disabled:hover:text-slate-500"><i class={`fas ${x.oculto ? 'fa-eye-slash' : 'fa-eye'}`}></i></button>
							{#if x.propio}
								<button
									type="button"
									onclick={() => (filas = filas.filter((y) => y.id !== x.id))}
									disabled={conPagos.has(x.clave)}
									title={conPagos.has(x.clave) ? 'Tiene pagos: muévelos a otra fila para poder quitarla' : 'Quitar fila'}
									aria-label={`Quitar ${x.nombre}`}
									class="w-9 h-9 shrink-0 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 disabled:opacity-35 disabled:hover:text-slate-500"><i class="fas fa-trash-can"></i></button>
							{/if}
						</div>
					{/each}
				</div>
			</div>
		{/each}
	</div>
	{#snippet pie()}
		<button type="button" onclick={onClose} disabled={guardando} class="h-10 px-4 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
		<button type="button" onclick={guardar} disabled={guardando} class="h-10 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-60">{guardando ? 'Guardando…' : 'Guardar conceptos'}</button>
	{/snippet}
</FlujoVentana>
