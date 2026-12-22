<script lang="ts">
	/**
	 * Ruta anterior de "Nuevo Bono / Incentivo". Desde el diseño del 22/12/2026 es una ventana del Resumen: se redirige
	 * conservando ?id=N (corregir) y ?personal=N (colaborador elegido), para no romper enlaces guardados.
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';

	onMount(() => {
		const p = new URLSearchParams(window.location.search);
		const id = Number(p.get('id'));
		const persona = Number(p.get('personal'));
		void goto(id ? `/rrhh/bonos?editar=${id}` : `/rrhh/bonos?nuevo=1${persona ? `&personal=${persona}` : ''}`, { replaceState: true });
	});
</script>

<div class="py-24 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Abriendo…</div>
