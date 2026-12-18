<script lang="ts">
	/** Detalle de un contrato, con el historial de contratos de la persona. */
	import { ESTADOS_CONTRATO, etiquetaTipo, nombreEmpleado, textoEstado, type FilaContrato } from '$lib/modules/rrhh/services/contratos.service';
	let {
		fila,
		filas,
		onVer,
		onAbrir,
		onClose
	}: {
		fila: FilaContrato | null;
		filas: FilaContrato[];
		onVer: (f: FilaContrato) => void;
		onAbrir: (url: string) => void;
		onClose: () => void;
	} = $props();

	const historial = $derived(fila ? filas.filter((f) => f.p.id_personal === fila.p.id_personal).sort((a, b) => (b.c.fecha_inicio ?? '').localeCompare(a.c.fecha_inicio ?? '')) : []);
	const fecha = (f: string | null) => (f ? f.split('-').reverse().join('/') : '—');
</script>

<svelte:window onkeydown={(e) => fila && e.key === 'Escape' && onClose()} />

{#snippet insignia(f: FilaContrato)}
	<span class={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${ESTADOS_CONTRATO[f.estado].clase}`}>{textoEstado(f)}</span>
{/snippet}

{#if fila}
	<div class="fixed inset-0 bg-black/50 backdrop-blur-sm z-[140] flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-label="Detalle del contrato">
		<div class="bg-white w-full max-w-2xl sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col max-h-[95vh]">
			<div class="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100">
				<div class="min-w-0">
					<h2 class="text-base font-bold text-slate-800 truncate">{nombreEmpleado(fila.p)}</h2>
					<p class="text-xs text-slate-500">{[fila.cargo, fila.p.numero_documento, fila.area].filter(Boolean).join(' · ')}</p>
				</div>
				<button type="button" onclick={onClose} class="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
			</div>
			<div class="overflow-y-auto px-5 py-4 flex flex-col gap-5">
				<dl class="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm [&_dt]:text-xs [&_dt]:text-slate-500 [&_dd]:font-semibold [&_dd]:text-slate-800 [&_dd]:break-words">
					<div><dt>N.º de contrato</dt><dd>{fila.c.numero || '—'}</dd></div>
					<div><dt>Tipo</dt><dd>{etiquetaTipo(fila.tipo)}</dd></div>
					<div><dt>Estado</dt><dd>{@render insignia(fila)}</dd></div>
					<div><dt>Inicio</dt><dd>{fecha(fila.c.fecha_inicio)}</dd></div>
					<div><dt>Fin</dt><dd>{fecha(fila.c.fecha_fin)}</dd></div>
					<div><dt>Fecha de firma</dt><dd>{fila.c.firmado ? fecha(fila.c.fecha_firma) : 'Por firmar'}</dd></div>
					{#if fila.c.observacion}<div class="col-span-2 sm:col-span-3"><dt>Observación</dt><dd>{fila.c.observacion}</dd></div>{/if}
				</dl>
				{#if fila.c.archivo_url}
					<button type="button" onclick={() => onAbrir(fila.c.archivo_url!)} class="self-start h-10 px-4 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2"><i class="fas fa-file-lines text-blue-600"></i> Abrir documento</button>
				{/if}
				{#if historial.length > 1}
					<div>
						<h3 class="text-sm font-bold text-slate-800 mb-2">Todos sus contratos ({historial.length})</h3>
						<ul class="border border-slate-100 rounded-xl divide-y divide-slate-100 overflow-hidden">
							{#each historial as h (h.c.id_contrato)}
								<li>
									<button type="button" onclick={() => onVer(h)} class={`w-full text-left flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-xs hover:bg-slate-50 ${h.c.id_contrato === fila.c.id_contrato ? 'bg-blue-50/60' : ''}`}>
										<span class="font-semibold text-slate-700 min-w-[5rem]">{h.c.numero || 'Sin número'}</span>
										<span class="text-slate-500 flex-1 whitespace-nowrap">{fecha(h.c.fecha_inicio)} – {h.c.fecha_fin ? fecha(h.c.fecha_fin) : 'sin fin'}</span>
										{@render insignia(h)}
									</button>
								</li>
							{/each}
						</ul>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
