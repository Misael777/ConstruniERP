<script lang="ts">
	/**
	 * Aviso de «Resumen», «Mis cursos» y «Mis actividades» cuando el usuario no tiene ficha de Personal enlazada (los
	 * cursos se asignan a la ficha). Quien tiene ver_rrhh_formacion puede elegir a un trabajador para ver sus cursos.
	 */
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { TARJETA } from './estilos';
	import VerCursosDe from './VerCursosDe.svelte';

	let { onElegir }: { onElegir: (id: number | null) => void } = $props();
	const puedeVerOtros = hasPermiso('ver_rrhh_formacion');
</script>

<section class={`${TARJETA} px-6 py-12 flex flex-col items-center gap-3 text-center`}>
	<span class="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center"><i class="fas fa-id-card text-2xl"></i></span>
	<p class="font-semibold text-slate-800">Tu usuario aún no tiene ficha de Personal</p>
	<p class="text-sm text-slate-500 max-w-lg">
		Los cursos se asignan a la ficha de Personal de cada trabajador. Para ver los tuyos, un administrador debe enlazarla:
		en <span class="font-semibold text-slate-700">Control Accesos (IAM) → Empleados</span>, editar tu usuario y pulsar <span class="font-semibold text-slate-700">Guardar</span>
		(crea o enlaza la ficha automáticamente). Luego, RR. HH. te asigna los cursos en <span class="font-semibold text-slate-700">Formación → Asignaciones</span>.
	</p>
	{#if puedeVerOtros}
		<div class="mt-2 flex flex-col items-center gap-2">
			<p class="text-sm text-slate-600">Como tienes acceso de RR. HH. a Formación, puedes ver los cursos de un trabajador:</p>
			<VerCursosDe value={null} onchange={onElegir} conPropios={false} ancho="w-72 max-w-full" />
		</div>
	{/if}
</section>
