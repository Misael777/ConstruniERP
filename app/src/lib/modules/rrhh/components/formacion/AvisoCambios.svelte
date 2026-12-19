<script lang="ts">
	/** Pide confirmación antes de salir de un formulario con cambios sin guardar. */
	import { beforeNavigate, goto } from '$app/navigation';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	let { hayCambios }: { hayCambios: () => boolean } = $props();
	let libre = false;
	let destino = $state<string | null>(null);
	/** Salir sin preguntar (después de guardar). */
	export async function ir(a: string) {
		libre = true;
		destino = null;
		await goto(a);
	}
	beforeNavigate((nav) => {
		if (libre || nav.willUnload || !nav.to || !hayCambios()) return;
		nav.cancel();
		destino = nav.to.url.pathname + nav.to.url.search;
	});
</script>

<ConfirmModal open={!!destino} title="Salir sin guardar" message="Los cambios que hiciste se perderán." confirmLabel="Salir sin guardar" cancelLabel="Seguir editando" onConfirm={async () => ir(destino ?? '/rrhh/formacion')} onClose={() => (destino = null)} />
