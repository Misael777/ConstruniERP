<script lang="ts">
	/** Ventana de Flujo y financiamiento (detalle de pagos, interpretación y edición de filas). */
	import type { Snippet } from 'svelte';
	let { titulo, detalle = '', ancho = 'max-w-2xl', ocupado = false, onClose, children, pie }: { titulo: string; detalle?: string; ancho?: string; ocupado?: boolean; onClose: () => void; children: Snippet; pie?: Snippet } = $props();
	const cerrar = () => !ocupado && onClose();
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && cerrar()} />

<div class="fixed inset-0 bg-black/50 backdrop-blur-sm z-[140] flex items-end sm:items-center justify-center sm:p-4">
	<button type="button" class="absolute inset-0 cursor-default" onclick={cerrar} aria-label="Cerrar ventana" tabindex="-1"></button>
	<div class={`relative bg-white w-full ${ancho} rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92vh]`} role="dialog" aria-modal="true" aria-label={titulo}>
		<div class="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100">
			<div class="min-w-0">
				<h2 class="text-base font-bold text-brand-marine">{titulo}</h2>
				{#if detalle}<p class="text-xs text-slate-500 mt-0.5">{detalle}</p>{/if}
			</div>
			<button type="button" onclick={cerrar} class="w-8 h-8 shrink-0 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
		</div>
		<div class="flex-1 overflow-y-auto px-5 py-4">{@render children()}</div>
		{#if pie}<div class="flex flex-wrap justify-end gap-2 px-5 py-3 border-t border-slate-100">{@render pie()}</div>{/if}
	</div>
</div>
