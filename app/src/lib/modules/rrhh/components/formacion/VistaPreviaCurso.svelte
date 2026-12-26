<script lang="ts">
	/**
	 * Formación → Editar curso → «Vista previa»: la ruta de aprendizaje como la vería el participante. Se pueden marcar
	 * lecciones para simular el avance (XP, nivel desbloqueado y cambio de personaje); nada de esto se guarda.
	 */
	import ImagenPersonaje from './ImagenPersonaje.svelte';
	import { TIPOS_LECCION, personajeDe, textoLecciones, xpCurso, xpNivel, type Nivel } from '$lib/modules/rrhh/services/formacion.service';

	let { open, nombre, niveles, cambiar, onClose }: { open: boolean; nombre: string; niveles: Nivel[]; cambiar: boolean; onClose: () => void } = $props();

	let hechas = $state(new Set<string>());
	$effect(() => {
		if (open) hechas = new Set();
	});
	const clave = (i: number, j: number) => `${i}-${j}`;
	const completo = (i: number) => niveles[i].lecciones.every((_, j) => hechas.has(clave(i, j)));
	// Nivel actual: el primero que no está completo (los siguientes quedan bloqueados).
	const actual = $derived.by(() => {
		void hechas;
		const i = niveles.findIndex((_, k) => !completo(k));
		return i < 0 ? niveles.length : i;
	});
	const ganado = $derived(niveles.reduce((s, n, i) => s + n.lecciones.reduce((t, l, j) => t + (hechas.has(clave(i, j)) ? Number(l.xp) || 0 : 0), 0), 0));
	const total = $derived(xpCurso(niveles));
	const personaje = $derived(personajeDe(niveles, Math.min(actual, niveles.length - 1), cambiar));
	const xpDe = (i: number) => niveles[i].lecciones.reduce((t, l, j) => t + (hechas.has(clave(i, j)) ? Number(l.xp) || 0 : 0), 0);

	function marcar(i: number, j: number) {
		if (i > actual) return;
		const s = new Set(hechas);
		if (s.has(clave(i, j))) s.delete(clave(i, j));
		else s.add(clave(i, j));
		hechas = s;
	}
	function teclado(e: KeyboardEvent) {
		if (open && e.key === 'Escape') onClose();
	}
</script>

<svelte:window onkeydown={teclado} />

{#if open}
	<div class="fixed inset-0 bg-black/50 backdrop-blur-sm z-[140] flex items-end sm:items-center justify-center sm:p-4" role="presentation" onclick={(e) => e.target === e.currentTarget && onClose()}>
		<div class="bg-white w-full max-w-2xl sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col max-h-[95vh]" role="dialog" aria-modal="true" aria-labelledby="vista-previa-titulo">
			<div class="flex items-start justify-between gap-2 px-5 py-4 border-b border-slate-100">
				<div class="min-w-0">
					<h2 id="vista-previa-titulo" class="text-base font-bold text-slate-800 flex items-center gap-2"><i class="fas fa-eye text-blue-600"></i>Vista previa</h2>
					<p class="text-xs text-slate-500 mt-0.5 truncate">{nombre || 'Curso sin nombre'} · así lo verá el participante</p>
				</div>
				<button type="button" onclick={onClose} class="w-8 h-8 shrink-0 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Cerrar vista previa"><i class="fas fa-xmark"></i></button>
			</div>

			<div class="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
				{#if !niveles.length}
					<p class="py-10 text-center text-sm text-slate-500">El curso aún no tiene niveles. Añádelos en «Niveles y lecciones».</p>
				{:else}
					<div class="rounded-2xl bg-gradient-to-r from-blue-600 to-sky-500 text-white p-4 flex items-center gap-4">
						<div class="w-24 h-24 shrink-0 rounded-2xl bg-white/90 overflow-hidden p-1">
							<ImagenPersonaje url={personaje.url} nombre={personaje.nombre} clase="w-full h-full object-contain" />
						</div>
						<div class="min-w-0 flex-1">
							<p class="text-xs text-blue-100">{actual >= niveles.length ? '¡Curso completado!' : `Nivel ${actual + 1} de ${niveles.length}`}</p>
							<p class="font-bold truncate">{actual >= niveles.length ? nombre : niveles[actual].titulo}</p>
							<div class="mt-2 h-2 rounded-full bg-white/30 overflow-hidden"><div class="h-full bg-amber-300 transition-all" style={`width: ${total ? Math.round((ganado / total) * 100) : 0}%`}></div></div>
							<p class="mt-1 text-xs font-semibold">{ganado} / {total} XP</p>
						</div>
					</div>

					<ol class="flex flex-col gap-2">
						{#each niveles as n, i}
							{@const bloqueado = i > actual}
							{@const listo = i < actual}
							{@const p = personajeDe(niveles, i, cambiar)}
							<li class={`rounded-2xl border p-3 ${i === actual ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200'} ${bloqueado ? 'opacity-60' : ''}`}>
								<div class="flex items-center gap-3">
									<div class="w-11 h-11 shrink-0 rounded-xl bg-white border border-slate-100 overflow-hidden"><ImagenPersonaje url={p.url} nombre={p.nombre} clase={`w-full h-full object-contain ${bloqueado ? 'grayscale' : ''}`} /></div>
									<div class="flex-1 min-w-0">
										<p class="text-sm font-bold text-slate-800 line-clamp-2 break-words">Nivel {i + 1} · {n.titulo}</p>
										<p class="text-xs text-slate-500">{textoLecciones(n.lecciones.length)} · {xpDe(i)}/{xpNivel(n)} XP</p>
									</div>
									{#if listo}<i class="fas fa-circle-check text-emerald-500 text-lg" aria-label="Nivel completado"></i>
									{:else if bloqueado}<i class="fas fa-lock text-slate-400" aria-label="Nivel bloqueado"></i>{/if}
								</div>
								{#if i === actual && n.lecciones.length}
									<div class="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-emerald-500 transition-all" style={`width: ${xpNivel(n) ? Math.round((xpDe(i) / xpNivel(n)) * 100) : 0}%`}></div></div>
									<ul class="mt-2 flex flex-col gap-1">
										{#each n.lecciones as l, j}
											{@const t = TIPOS_LECCION[l.tipo]}
											{@const hecha = hechas.has(clave(i, j))}
											<li>
												<button type="button" onclick={() => marcar(i, j)} aria-pressed={hecha} class="w-full flex items-center gap-2 rounded-xl bg-white border border-slate-100 px-2 py-1.5 text-left hover:border-blue-200">
													<i class={`fas ${hecha ? 'fa-circle-check text-emerald-500' : 'fa-circle text-slate-200'}`}></i>
													<span class={`w-7 h-7 shrink-0 rounded-lg flex items-center justify-center text-sm ${t.clase}`}><i class={`fas ${t.icono}`}></i></span>
													<span class="flex-1 min-w-0 text-sm text-slate-700 line-clamp-2 break-words">{t.texto} · {l.titulo}</span>
													<span class="shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">{l.xp ?? 0} XP</span>
												</button>
											</li>
										{/each}
									</ul>
								{/if}
							</li>
						{/each}
					</ol>
					<p class="text-[11px] text-slate-400"><i class="fas fa-circle-info"></i> Toca las lecciones para simular el avance. Nada de esto se guarda.</p>
				{/if}
			</div>

			<div class="flex justify-end gap-2 px-5 py-3 border-t border-slate-100 bg-slate-50/60 sm:rounded-b-2xl">
				{#if hechas.size}<button type="button" onclick={() => (hechas = new Set())} class="h-10 px-4 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-white">Reiniciar</button>{/if}
				<button type="button" onclick={onClose} class="h-10 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700">Cerrar</button>
			</div>
		</div>
	</div>
{/if}
