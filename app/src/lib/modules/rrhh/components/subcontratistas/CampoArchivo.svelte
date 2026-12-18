<script lang="ts">
	/** Adjuntar un archivo (sube a Google Drive) o quitarlo. Igual en navegador, Windows y Android. */
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { interceptarEnlaceExterno } from '$lib/shared/enlaceExterno';
	import { subirArchivoSub } from '$lib/modules/rrhh/services/subcontratistasArchivos';
	let { url = $bindable(null), ruc = '', tipo = 'documento', subir, onSubiendo }: { url: string | null; ruc?: string; tipo?: string; /** Otra forma de subir (p. ej. contratos del personal). */ subir?: (archivo: File) => Promise<string>; onSubiendo?: (v: boolean) => void } = $props();
	let subiendo = $state(false);
	async function elegir(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const archivo = input.files?.[0];
		input.value = '';
		if (!archivo) return;
		if (archivo.size > 15 * 1024 * 1024) return toast.error('El archivo supera los 15 MB.');
		subiendo = true;
		onSubiendo?.(true);
		try {
			url = await (subir ? subir(archivo) : subirArchivoSub(archivo, ruc, tipo));
		} catch (err) {
			toast.error(`No se pudo subir el archivo. ${describeError(err)}`);
		} finally {
			subiendo = false;
			onSubiendo?.(false);
		}
	}
</script>

<div class="flex items-center gap-2 min-w-0">
	{#if url}
		<a href={url} target="_blank" rel="noopener noreferrer" onclick={(e) => interceptarEnlaceExterno(e, url)} class="flex-1 min-w-0 h-10 px-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-semibold flex items-center gap-2 truncate"><i class="fas fa-paperclip"></i><span class="truncate">Archivo adjunto (ver)</span></a>
		<button type="button" onclick={() => (url = null)} class="h-10 w-10 shrink-0 rounded-xl border border-slate-200 text-slate-500 hover:text-rose-600" aria-label="Quitar archivo"><i class="fas fa-trash-can"></i></button>
	{:else}
		<label class={`flex-1 h-10 px-3 rounded-xl border border-dashed border-slate-300 text-xs text-slate-500 flex items-center gap-2 cursor-pointer hover:bg-slate-50 ${subiendo ? 'opacity-60 pointer-events-none' : ''}`}>
			<i class={`fas ${subiendo ? 'fa-spinner fa-spin' : 'fa-cloud-arrow-up'} text-blue-600`}></i>{subiendo ? 'Subiendo…' : 'Adjuntar archivo (PDF o imagen)'}
			<input type="file" accept=".pdf,image/*" class="hidden" onchange={elegir} />
		</label>
	{/if}
</div>
