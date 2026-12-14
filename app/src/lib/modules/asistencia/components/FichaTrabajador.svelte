<script lang="ts">
	/**
	 * Ticket #170: ficha del trabajador abierta desde el Tareo (tocando su nombre). La ve quien tiene acceso al tareo
	 * de esa obra; la edita un jefe inmediato del trabajador, quien tiene el módulo Personal o el administrador.
	 */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import PersonalResumen from '$lib/modules/personal/components/PersonalResumen.svelte';
	import PersonalModal from '$lib/modules/personal/components/PersonalModal.svelte';
	import { getPersonal, type Personal } from '$lib/modules/personal/services/personal.service';
	import { getHuellerosElegibles, getObrasParaHuellero, type HuelleroElegible } from '$lib/modules/asistencia/services/huelleros.service';

	let {
		idPersonal,
		puedeEditar,
		onClose,
		onSaved
	}: {
		/** null = cerrado. */
		idPersonal: number | null;
		/** Jefe inmediato, módulo Personal o administrador. */
		puedeEditar: boolean;
		onClose: () => void;
		onSaved?: () => void;
	} = $props();

	let personal = $state<Personal | null>(null);
	let huelleros = $state<HuelleroElegible[]>([]);
	let obras = $state<{ value: string; label: string; grupo: string }[]>([]);
	let editando = $state(false);
	let cargadoId: number | null = null;

	async function cargar(id: number) {
		cargadoId = id;
		try {
			const [lista, hs, os] = await Promise.all([getPersonal(supabase), huelleros.length ? huelleros : getHuellerosElegibles(supabase), obras.length ? obras : getObrasParaHuellero(supabase)]);
			if (cargadoId !== id) return;
			huelleros = hs;
			obras = os;
			personal = lista.find((p) => p.id_personal === id) ?? null;
			if (!personal) {
				toast.error('No se encontró la ficha del trabajador.');
				onClose();
			}
		} catch (err) {
			toast.error(`No se pudo abrir la ficha. ${describeError(err)}`);
			onClose();
		}
	}

	$effect(() => {
		if (idPersonal == null) {
			personal = null;
			editando = false;
			cargadoId = null;
		} else if (idPersonal !== cargadoId) {
			void cargar(idPersonal);
		}
	});
</script>

{#if !editando}
	<PersonalResumen {personal} {huelleros} onEditar={puedeEditar ? () => (editando = true) : undefined} onClose={onClose} />
{/if}

<PersonalModal
	open={editando && !!personal}
	{personal}
	{obras}
	{huelleros}
	onClose={() => {
		editando = false;
		onClose();
	}}
	onSaved={() => {
		editando = false;
		onSaved?.();
		onClose();
	}}
/>
