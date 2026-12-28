<script lang="ts" module>
	export type EstadoMapa = 'activo' | 'por_vencer' | 'vencido' | 'otro';
	export interface NodoMapa {
		id: number;
		nombre: string;
		logo: string | null;
		contratos: number;
		obras: { nombre: string; estado: EstadoMapa }[];
	}
</script>

<script lang="ts">
	/**
	 * Ticket #187: "Ver mapa" de Subcontratistas. Mapa mental con los subcontratistas alrededor del total y,
	 * a cada lado, las obras/proyectos de sus contratos con el color del estado (activo, por vencer, vencido).
	 * Respeta los filtros de la página (área Corporativo/Obras/Consultoría incluida): recibe los nodos ya filtrados.
	 */
	import { tick } from 'svelte';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';

	let { open, nodos, onClose }: { open: boolean; nodos: NodoMapa[]; onClose: () => void } = $props();

	const COLOR: Record<EstadoMapa, string> = { activo: 'bg-emerald-500', por_vencer: 'bg-amber-400', vencido: 'bg-rose-500', otro: 'bg-slate-300' };
	const TEXTO: Record<EstadoMapa, string> = { activo: 'Activo', por_vencer: 'Por vencer', vencido: 'Vencido', otro: 'Finalizado / otro' };

	const izquierda = $derived(nodos.slice(0, Math.ceil(nodos.length / 2)));
	const derecha = $derived(nodos.slice(Math.ceil(nodos.length / 2)));
	const resumen = $derived.by(() => {
		const obras = nodos.flatMap((n) => n.obras);
		return {
			subs: nodos.length,
			contratos: nodos.reduce((t, n) => t + n.contratos, 0),
			obras: new Set(obras.map((o) => o.nombre)).size,
			activos: obras.filter((o) => o.estado === 'activo').length,
			porVencer: obras.filter((o) => o.estado === 'por_vencer').length,
			vencidos: obras.filter((o) => o.estado === 'vencido').length
		};
	});

	let zoom = $state(1);
	let lienzo = $state<HTMLDivElement | null>(null);
	let marco = $state<HTMLDivElement | null>(null);
	let lineas = $state<string[]>([]);
	let tam = $state({ w: 0, h: 0 });

	/** Líneas: de cada tarjeta al círculo central y de la tarjeta a cada una de sus obras. */
	function trazar() {
		if (!lienzo) return;
		const base = lienzo.getBoundingClientRect();
		const p = (r: DOMRect, lado: 'izq' | 'der' | 'centro') => ({
			x: ((lado === 'izq' ? r.left : lado === 'der' ? r.right : r.left + r.width / 2) - base.left) / zoom,
			y: (r.top + r.height / 2 - base.top) / zoom
		});
		const centro = lienzo.querySelector<HTMLElement>('[data-centro]');
		if (!centro) return;
		const rc = centro.getBoundingClientRect();
		const cc = p(rc, 'centro');
		const radio = rc.width / 2 / zoom;
		const ds: string[] = [];
		for (const card of lienzo.querySelectorAll<HTMLElement>('[data-nodo]')) {
			const lado = card.dataset.lado as 'izq' | 'der';
			const rk = card.getBoundingClientRect();
			// Hacia el centro: sale del borde interior de la tarjeta.
			const a = p(rk, lado === 'izq' ? 'der' : 'izq');
			const ang = Math.atan2(a.y - cc.y, a.x - cc.x);
			const b = { x: cc.x + Math.cos(ang) * radio, y: cc.y + Math.sin(ang) * radio };
			const mx = (a.x + b.x) / 2;
			ds.push(`M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`);
			// Hacia sus obras: corchete desde el borde exterior.
			const s = p(rk, lado);
			for (const ob of lienzo.querySelectorAll<HTMLElement>(`[data-obra-de="${card.dataset.nodo}"]`)) {
				const t = p(ob.getBoundingClientRect(), lado === 'izq' ? 'der' : 'izq');
				const m = (s.x + t.x) / 2;
				ds.push(`M${s.x},${s.y} C${m},${s.y} ${m},${t.y} ${t.x},${t.y}`);
			}
		}
		lineas = ds;
		tam = { w: lienzo.offsetWidth, h: lienzo.offsetHeight };
	}

	$effect(() => {
		if (!open) return;
		void nodos;
		void zoom;
		let obs: ResizeObserver | null = null;
		void tick().then(() => {
			requestAnimationFrame(trazar);
			if (lienzo) {
				obs = new ResizeObserver(() => trazar());
				obs.observe(lienzo);
			}
		});
		return () => obs?.disconnect();
	});

	function pantallaCompleta() {
		if (document.fullscreenElement) void document.exitFullscreen();
		else void marco?.requestFullscreen?.().catch(() => {});
	}
	function teclado(e: KeyboardEvent) {
		if (open && e.key === 'Escape' && !document.fullscreenElement) onClose();
	}
</script>

<svelte:window onkeydown={teclado} />

{#snippet logo(n: NodoMapa, tam: string)}
	{#if n.logo}
		<img src={toDriveThumbnailUrl(n.logo)} alt="" class={`${tam} rounded-full object-cover bg-white border-2 border-white shadow shrink-0`} referrerpolicy="no-referrer" />
	{:else}
		<span class={`${tam} rounded-full bg-orange-50 text-orange-500 flex items-center justify-center border-2 border-white shadow shrink-0`}><i class="fas fa-helmet-safety text-lg"></i></span>
	{/if}
{/snippet}

{#snippet nodo(n: NodoMapa, lado: 'izq' | 'der')}
	<div class={`flex items-center gap-3 ${lado === 'izq' ? 'justify-end' : 'flex-row-reverse justify-end'}`}>
		<div class="flex flex-col gap-1.5 min-w-0">
			{#each n.obras as o, i (i)}
				<div data-obra-de={n.id} class="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] text-slate-700 shadow-sm max-w-[13rem]" title={`${o.nombre} · ${TEXTO[o.estado]}`}>
					<i class="fas fa-building text-slate-400"></i><span class="truncate">{o.nombre}</span><span class={`w-2.5 h-2.5 rounded-full shrink-0 ${COLOR[o.estado]}`}></span>
				</div>
			{:else}
				<div class="text-[11px] text-slate-400 italic">Sin contratos</div>
			{/each}
		</div>
		<div data-nodo={n.id} data-lado={lado} class={`flex items-center gap-2.5 rounded-full border-2 border-orange-300 bg-white pl-1 pr-3 py-1 shadow-sm w-60 shrink-0 ${lado === 'der' ? 'flex-row' : ''}`}>
			{@render logo(n, 'w-11 h-11')}
			<span class="flex-1 min-w-0 text-xs font-bold text-slate-800 leading-tight line-clamp-2" title={n.nombre}>{n.nombre}</span>
			<span class="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700" title="Contratos"><i class="far fa-file-lines mr-1 text-slate-500"></i>{n.contratos}</span>
		</div>
	</div>
{/snippet}

{#if open}
	<div class="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-2 sm:p-4" role="presentation" onclick={(e) => e.target === e.currentTarget && onClose()}>
		<div bind:this={marco} class="bg-white rounded-2xl shadow-2xl w-full max-w-7xl max-h-[95vh] flex flex-col overflow-hidden" role="dialog" aria-modal="true" aria-label="Mapa de subcontratistas">
			<div class="flex flex-wrap items-center gap-3 px-5 py-3 border-b border-slate-100">
				<div class="min-w-0">
					<h2 class="text-lg font-extrabold text-slate-800">Mapa de Subcontratistas</h2>
					<p class="text-xs text-slate-500">Relación de subcontratistas y sus obras / proyectos</p>
				</div>
				<div class="ml-auto flex flex-wrap items-center gap-2 text-[11px] font-semibold">
					<span class="flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700"><span class="w-2 h-2 rounded-full bg-emerald-500"></span>Activo</span>
					<span class="flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-amber-700"><span class="w-2 h-2 rounded-full bg-amber-400"></span>Por vencer</span>
					<span class="flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-rose-700"><span class="w-2 h-2 rounded-full bg-rose-500"></span>Vencido</span>
				</div>
				<button type="button" onclick={onClose} aria-label="Cerrar" class="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100"><i class="fas fa-xmark text-lg"></i></button>
			</div>

			<div class="flex-1 overflow-auto bg-slate-50/40">
				{#if nodos.length}
					<div style:transform={`scale(${zoom})`} style:transform-origin="top center" class="transition-transform">
						<div bind:this={lienzo} class="relative mx-auto w-max min-w-full px-6 py-8">
							<svg class="absolute inset-0 pointer-events-none" width={tam.w} height={tam.h} aria-hidden="true">
								{#each lineas as d}<path {d} fill="none" stroke="#cbd5e1" stroke-width="1.5" />{/each}
							</svg>
							<div class="relative grid items-center gap-x-10" style="grid-template-columns: auto auto auto">
								<div class="flex flex-col gap-6">
									{#each izquierda as n (n.id)}{@render nodo(n, 'izq')}{/each}
								</div>
								<div data-centro class="w-48 h-48 rounded-full border-4 border-orange-400 bg-white shadow-lg flex flex-col items-center justify-center text-center">
									<i class="fas fa-helmet-safety text-3xl text-orange-500"></i>
									<span class="text-sm font-extrabold text-slate-800 mt-1">Subcontratistas</span>
									<span class="text-4xl font-black text-orange-500 leading-none">{nodos.length}</span>
									<span class="text-xs text-slate-500">registrados</span>
								</div>
								<div class="flex flex-col gap-6">
									{#each derecha as n (n.id)}{@render nodo(n, 'der')}{/each}
								</div>
							</div>
						</div>
					</div>
				{:else}
					<div class="py-20 text-center text-sm text-slate-400">No hay subcontratistas con los filtros elegidos.</div>
				{/if}
			</div>

			<div class="flex flex-wrap items-center gap-3 px-5 py-3 border-t border-slate-100">
				<div class="flex flex-wrap items-center gap-x-5 gap-y-2 border-l-4 border-orange-400 pl-3">
					{#each [{ i: 'fa-users text-orange-500', v: resumen.subs, t: 'Subcontratistas' }, { i: 'fa-file-lines text-slate-600', v: resumen.contratos, t: 'Contratos' }, { i: 'fa-city text-blue-600', v: resumen.obras, t: 'Obras / Proyectos' }, { i: 'fa-circle-check text-emerald-600', v: resumen.activos, t: 'Activos' }, { i: 'fa-clock text-amber-500', v: resumen.porVencer, t: 'Por vencer' }, { i: 'fa-circle-xmark text-rose-600', v: resumen.vencidos, t: 'Vencidos' }] as r}
						<div class="flex items-center gap-2"><i class={`fas ${r.i} text-lg`}></i><span class="leading-tight"><b class="block text-base text-slate-800">{r.v}</b><span class="text-[11px] text-slate-500">{r.t}</span></span></div>
					{/each}
				</div>
				<div class="ml-auto flex items-center gap-2">
					<button type="button" onclick={pantallaCompleta} aria-label="Pantalla completa" class="w-9 h-9 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"><i class="fas fa-expand"></i></button>
					<div class="flex items-center rounded-lg border border-slate-200">
						<button type="button" onclick={() => (zoom = Math.max(0.5, +(zoom - 0.1).toFixed(1)))} aria-label="Alejar" class="w-9 h-9 text-slate-600 hover:bg-slate-50"><i class="fas fa-minus"></i></button>
						<span class="w-14 text-center text-xs font-semibold text-slate-700">{Math.round(zoom * 100)}%</span>
						<button type="button" onclick={() => (zoom = Math.min(1.5, +(zoom + 0.1).toFixed(1)))} aria-label="Acercar" class="w-9 h-9 text-slate-600 hover:bg-slate-50"><i class="fas fa-plus"></i></button>
					</div>
				</div>
			</div>
		</div>
	</div>
{/if}
