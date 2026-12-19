<script lang="ts">
	/** Movimientos que forman un importe de la tabla; desde aquí se elige en qué fila va cada pago. */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import FlujoVentana from './FlujoVentana.svelte';
	import { GRUPOS, type Concepto } from '../services/flujoCatalogo';
	import { soles, totalDe, type Movimiento } from '../services/flujoCalculo';
	import { moverPago, type Alcance } from '../services/flujo.service';

	let { titulo, detalle, movs, alcance, nombreAlcance, conceptos, editable, nombreCentro, onClose, onMovido }: { titulo: string; detalle: string; movs: Movimiento[]; alcance: Alcance; nombreAlcance: string; conceptos: Concepto[]; editable: boolean; nombreCentro: (id: number) => string; onClose: () => void; onMovido: () => Promise<void> } = $props();

	let abierto = $state<number | null>(null);
	let destino = $state('');
	let todos = $state(false);
	let guardando = $state(false);
	const lista = $derived([...movs].sort((a, b) => b.tx.fecha.localeCompare(a.tx.fecha) || b.tx.id_transaccion - a.tx.id_transaccion));
	const fecha = (f: string) => f.split('-').reverse().join('/');
	const neto = $derived(totalDe(movs));

	function abrir(m: Movimiento) {
		abierto = abierto === m.tx.id_transaccion ? null : m.tx.id_transaccion;
		destino = conceptos.some((x) => x.clave === m.concepto) ? m.concepto : '';
		todos = false;
	}
	async function mover(m: Movimiento) {
		if (!destino) return toast.error('Elige la fila.');
		guardando = true;
		try {
			await moverPago(supabase, alcance, m.tx, m.entrada, destino, todos, permisosState.userName || null);
			await onMovido();
			toast.success(todos ? `Los pagos de "${m.tx.categoria}" van ahora a esa fila` : 'Pago movido');
			onClose();
		} catch (err) {
			toast.error(`No se pudo mover el pago. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
</script>

<FlujoVentana {titulo} detalle={`${detalle} · ${movs.length} ${movs.length === 1 ? 'movimiento' : 'movimientos'} · ${soles(neto)}`} ocupado={guardando} {onClose}>
	<ul class="flex flex-col divide-y divide-slate-100">
		{#each lista as m (m.tx.id_transaccion)}
			<li class="py-2.5">
				<div class="flex items-start justify-between gap-3">
					<div class="min-w-0">
						<p class="text-sm font-semibold text-slate-700 break-words">{m.tx.descripcion?.trim() || m.tx.categoria || 'Sin descripción'}</p>
						<p class="text-xs text-slate-500">{fecha(m.tx.fecha)} · #{m.tx.id_transaccion} · {m.tx.categoria ?? 'Sin categoría'} · {m.entrada ? 'de' : 'a'} {nombreCentro(m.contraparte)}</p>
					</div>
					<div class="text-right shrink-0">
						<p class="text-sm font-bold text-slate-800 tabular-nums">{soles(m.tx.monto)}</p>
						{#if editable && m.naturaleza === 'operativo'}<button type="button" onclick={() => abrir(m)} class="text-xs font-semibold text-blue-600 hover:text-blue-800 py-1">Mover a otra fila</button>{/if}
					</div>
				</div>
				{#if abierto === m.tx.id_transaccion}
					<div class="mt-2 rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-col gap-2">
						<label class="text-xs font-semibold text-slate-600 flex flex-col gap-1"
							>Fila
							<select bind:value={destino} class="h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm font-normal text-slate-700">
								<option value="" disabled>Elige una fila</option>
								{#each GRUPOS[alcance.ambito].filter((g) => (g.bloque === 'ingreso') === m.entrada) as g (g.clave)}
									<optgroup label={g.titulo}>
										{#each conceptos.filter((x) => x.grupo === g.clave && !x.oculto) as x (x.clave)}<option value={x.clave}>{x.nombre}</option>{/each}
									</optgroup>
								{/each}
							</select>
						</label>
						{#if m.tx.categoria}
							<label class="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" bind:checked={todos} class="mt-0.5" /><span>Aplicar a todos los de categoría «{m.tx.categoria}» de {nombreAlcance}, también a los próximos</span></label>
						{/if}
						<button type="button" onclick={() => mover(m)} disabled={guardando || !destino} class="self-end h-9 px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50">{guardando ? 'Guardando…' : 'Mover'}</button>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
</FlujoVentana>
