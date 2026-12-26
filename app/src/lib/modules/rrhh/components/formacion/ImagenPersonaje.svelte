<script lang="ts">
	/** Imagen de un personaje de Formación: de la app (/snoopy-casco.webp) o subida a Drive (se muestra su miniatura). */
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	let { url, nombre, clase = '' }: { url: string; nombre: string; clase?: string } = $props();
	let fallo = $state(false);
	const src = $derived(url.startsWith('/') ? url : toDriveThumbnailUrl(url, 600));
	$effect(() => {
		void src;
		fallo = false;
	});
</script>

{#if fallo}
	<span class={`${clase} flex items-center justify-center text-slate-300`} role="img" aria-label={nombre}><i class="fas fa-user-astronaut text-2xl"></i></span>
{:else}
	<img {src} alt={nombre} class={clase} loading="lazy" draggable="false" referrerpolicy="no-referrer" onerror={() => (fallo = true)} />
{/if}
