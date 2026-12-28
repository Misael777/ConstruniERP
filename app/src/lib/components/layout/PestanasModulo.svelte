<script lang="ts">
	/**
	 * Tickets #207/#211/#213 (Romina): los submódulos de Personal, Evaluaciones, Bonos, Formación y Desempeño ya no
	 * se despliegan en el menú lateral; se muestran como pestañas horizontales arriba de la página. Toma los grupos
	 * con `pestanas: true` de MODULE_REGISTRY y aplica la misma visibilidad que el menú (permiso o acceso por obra).
	 */
	import { page } from '$app/state';
	import { MODULE_REGISTRY, type SubItem } from '$lib/config/modules';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { accesoPorObra } from '$lib/modules/asistencia/misObras.svelte';

	const coincide = (ruta: string, p: string) => ruta === p || ruta.startsWith(`${p}/`);

	const actual = $derived.by(() => {
		const ruta = page.url.pathname;
		for (const mod of MODULE_REGISTRY) {
			if (!ruta.startsWith(mod.path)) continue;
			const permitido = hasPermiso(mod.permiso);
			const ver = (s: SubItem) => (s.permiso ? hasPermiso(s.permiso) : permitido) || accesoPorObra(s.path);
			for (const grupo of mod.subItems ?? []) {
				if (!grupo.pestanas || grupo.pestanas === 'propias' || !grupo.children) continue;
				// La pestaña activa es la de ruta más larga que coincide (Biblioteca = /rrhh/formacion es prefijo de las demás).
				const activa = grupo.children.filter((c) => coincide(ruta, c.path)).sort((a, b) => b.path.length - a.path.length)[0];
				if (!activa) continue;
				return { grupo, activa: activa.path, hijos: grupo.children.filter(ver) };
			}
		}
		return null;
	});
</script>

{#if actual && actual.hijos.length > 1}
	<nav class="-mt-1 mb-4 bg-white border border-slate-100 rounded-2xl shadow-sm px-2 overflow-x-auto" aria-label={actual.grupo.label}>
		<div class="flex items-center gap-1 min-w-max">
			<span class="hidden sm:flex items-center gap-2 pl-2 pr-3 mr-1 border-r border-slate-100 text-xs font-bold text-slate-700 whitespace-nowrap">
				{#if actual.grupo.icon}<i class={`${actual.grupo.icon} text-slate-400`}></i>{/if}{actual.grupo.label}
			</span>
			{#each actual.hijos as h (h.path)}
				<a
					href={h.path}
					aria-current={actual.activa === h.path ? 'page' : undefined}
					class={`px-3 py-3 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${actual.activa === h.path ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
				>
					{h.label}
				</a>
			{/each}
		</div>
	</nav>
{/if}
