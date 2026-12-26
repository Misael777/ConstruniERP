<script lang="ts">
	/** Dirección anterior de «Registrar / Editar curso»: ahora es una ventana sobre la Biblioteca (catálogo). */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	onMount(() => {
		const q = new URLSearchParams();
		q.set('curso', page.url.searchParams.get('id') || 'nuevo');
		const seccion = page.url.searchParams.get('seccion');
		if (seccion) q.set('seccion', seccion);
		void goto(`/rrhh/formacion?${q}`, { replaceState: true });
	});
</script>

<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Abriendo el curso…</div>
