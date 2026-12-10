<script lang="ts">
	import { COLORES_CENTRO, esColorHex } from '$lib/shared/colorCentroCosto';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';

	/** Tickets #160/#161: puntito de color con su paleta (colores sugeridos + uno personalizado). */
	let {
		color,
		titulo = 'Color',
		etiqueta = 'Elegir color',
		tamano = 'w-4 h-4',
		onguardar
	}: { color: string | null; titulo?: string; etiqueta?: string; tamano?: string; onguardar: (color: string | null) => Promise<void> } = $props();

	let abierto = $state(false);
	let personalizado = $state('');
	let guardando = $state(false);

	function alternar() {
		personalizado = color ?? '';
		abierto = !abierto;
	}
	async function elegir(c: string | null) {
		if (guardando) return;
		if (c && !esColorHex(c)) return void toast.error('Escribe el color como #RRGGBB, por ejemplo #14B8A6.');
		guardando = true;
		try {
			await onguardar(c ? c.trim().toUpperCase() : null);
			abierto = false;
		} catch (err) {
			toast.error(`No se pudo guardar el color. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
</script>

<div class="relative shrink-0 inline-flex">
	<button type="button" onclick={alternar} title={etiqueta} aria-label={etiqueta} aria-expanded={abierto} class={`${tamano} rounded-full border-2 border-white ring-1 ring-slate-300 hover:scale-110 transition-transform ${color ? '' : 'bg-slate-200'}`} style:background-color={color}></button>
	{#if abierto}
		<button type="button" class="fixed inset-0 z-30 cursor-default" aria-label="Cerrar" onclick={() => (abierto = false)}></button>
		<div class="absolute left-0 top-6 z-40 w-56 rounded-xl border border-slate-200 bg-white shadow-xl p-3 flex flex-col gap-2.5 text-left normal-case tracking-normal font-normal">
			<p class="text-xs font-bold text-slate-700">{titulo}</p>
			<div class="grid grid-cols-5 gap-2">
				{#each COLORES_CENTRO as c (c)}
					<button type="button" onclick={() => elegir(c)} disabled={guardando} aria-label={`Color ${c}`} class="w-7 h-7 rounded-full inline-flex items-center justify-center text-white hover:scale-110 transition-transform disabled:opacity-50" style:background-color={c}>
						{#if color?.toUpperCase() === c}<i class="fas fa-check text-[11px]"></i>{/if}
					</button>
				{/each}
			</div>
			<div class="flex items-center gap-1.5">
				<input type="color" bind:value={personalizado} class="w-7 h-7 shrink-0 rounded cursor-pointer border border-slate-200 p-0" aria-label="Elegir color personalizado" />
				<input type="text" bind:value={personalizado} placeholder="#14B8A6" maxlength="7" class="min-w-0 flex-1 h-7 px-2 rounded-md border border-slate-200 text-xs font-mono" aria-label="Color personalizado" />
				<button type="button" onclick={() => elegir(personalizado)} disabled={guardando || !personalizado} class="h-7 px-2.5 rounded-md bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50">Guardar</button>
			</div>
			{#if color}
				<button type="button" onclick={() => elegir(null)} disabled={guardando} class="self-start text-[11px] text-slate-500 hover:text-rose-600">Quitar color</button>
			{/if}
		</div>
	{/if}
</div>
