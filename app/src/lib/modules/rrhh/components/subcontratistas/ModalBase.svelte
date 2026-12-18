<script lang="ts">
	/** Marco común de los formularios de Subcontratistas (encabezado, cuerpo con scroll y pie con botones). */
	import type { Snippet } from 'svelte';
	let {
		open,
		titulo,
		icono = 'fa-pen',
		ancho = 'max-w-2xl',
		guardando = false,
		textoGuardar = 'Guardar',
		onClose,
		onGuardar,
		children
	}: {
		open: boolean;
		titulo: string;
		icono?: string;
		ancho?: string;
		guardando?: boolean;
		textoGuardar?: string;
		onClose: () => void;
		onGuardar: () => void;
		children: Snippet;
	} = $props();
</script>

{#if open}
	<div class="fixed inset-0 bg-black/50 backdrop-blur-sm z-[140] flex items-end sm:items-center justify-center sm:p-4">
		<form
			class={`bg-white w-full ${ancho} sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col max-h-[95vh]`}
			onsubmit={(e) => {
				e.preventDefault();
				if (!guardando) onGuardar();
			}}
		>
			<div class="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100">
				<h2 class="text-base font-bold text-slate-800 flex items-center gap-2"><i class={`fas ${icono} text-blue-600`}></i>{titulo}</h2>
				<button type="button" onclick={() => !guardando && onClose()} class="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
			</div>
			<div class="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">{@render children()}</div>
			<div class="flex justify-end gap-2 px-5 py-3 border-t border-slate-100 bg-slate-50/60 sm:rounded-b-2xl">
				<button type="button" onclick={() => !guardando && onClose()} class="h-10 px-4 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-white">Cancelar</button>
				<button type="submit" disabled={guardando} class="h-10 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-60 flex items-center gap-2">
					{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if}{textoGuardar}
				</button>
			</div>
		</form>
	</div>
{/if}
