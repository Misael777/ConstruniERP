<script lang="ts">
	/** Evaluaciones → Competencias: catálogo de competencias técnicas y blandas. Lo edita RR. HH. (aprobar_evaluaciones).
	 * Los cambios valen para las evaluaciones NUEVAS; las ya hechas guardan su propia copia. */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { getCompetencias, guardarCompetencia, type Competencia, type TipoCompetencia } from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';

	const ICONOS = ['fa-gears', 'fa-file-circle-check', 'fa-scale-balanced', 'fa-laptop-code', 'fa-puzzle-piece', 'fa-lightbulb', 'fa-people-group', 'fa-comments', 'fa-user-tie', 'fa-shield-halved', 'fa-clock', 'fa-arrows-rotate', 'fa-helmet-safety', 'fa-ruler-combined', 'fa-chart-line', 'fa-handshake', 'fa-graduation-cap', 'fa-circle-check'];
	let cargando = $state(true);
	let lista = $state<Competencia[]>([]);
	let editando = $state<(Partial<Competencia> & { tipo: TipoCompetencia; nombre: string }) | null>(null);
	let guardando = $state(false);
	const puedeEditar = $derived(hasPermiso('aprobar_evaluaciones'));

	async function cargar() {
		try {
			lista = await getCompetencias(supabase);
		} catch (err) {
			toast.error(`No se pudieron cargar las competencias. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	function nueva(tipo: TipoCompetencia) {
		editando = { tipo, nombre: '', descripcion: '', icono: 'fa-circle-check', orden: lista.filter((c) => c.tipo === tipo).length + 1, activo: true };
	}
	async function guardar() {
		if (!editando || !editando.nombre.trim()) {
			toast.error('Escribe el nombre de la competencia.');
			return;
		}
		guardando = true;
		try {
			await guardarCompetencia(supabase, editando);
			toast.success('Competencia guardada.');
			editando = null;
			await cargar();
		} catch (err) {
			toast.error(`No se pudo guardar. ${(err as { code?: string }).code === '23505' ? 'Ya existe una competencia con ese nombre.' : describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
	async function alternar(c: Competencia) {
		try {
			await guardarCompetencia(supabase, { ...c, activo: !c.activo });
			await cargar();
		} catch (err) {
			toast.error(`No se pudo cambiar. ${describeError(err)}`);
		}
	}
</script>

<svelte:head>
	<title>Competencias | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Competencias" subtitulo="Evaluaciones de Desempeño › Competencias técnicas y blandas" />
	<div class="p-4 sm:p-6 flex flex-col gap-4">
		{#if !puedeEditar}<p class="text-xs text-slate-500"><i class="fas fa-circle-info"></i> Solo RR. HH. (permiso «Revisar y aprobar evaluaciones») puede modificar el catálogo.</p>{/if}
		{#if cargando}
			<div class="flex items-center justify-center py-16 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i></div>
		{:else}
			<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
				{#each [{ tipo: 'tecnica' as TipoCompetencia, t: 'Competencias Técnicas', c: 'text-emerald-600' }, { tipo: 'blanda' as TipoCompetencia, t: 'Competencias Blandas', c: 'text-blue-600' }] as g}
					<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-2">
						<div class="flex items-center justify-between"><h2 class="text-sm font-bold text-slate-800">{g.t}</h2>{#if puedeEditar}<button type="button" onclick={() => nueva(g.tipo)} class="h-8 px-3 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100"><i class="fas fa-plus"></i> Agregar</button>{/if}</div>
						{#each lista.filter((c) => c.tipo === g.tipo) as c (c.id_competencia)}
							<div class={`flex items-start gap-3 rounded-xl border border-slate-100 px-3 py-2 ${c.activo ? '' : 'opacity-50'}`}>
								<i class={`fas ${c.icono ?? 'fa-circle-check'} ${g.c} w-5 text-center mt-0.5`}></i>
								<div class="flex-1 min-w-0"><div class="text-sm font-semibold text-slate-800">{c.nombre} {#if !c.activo}<span class="text-[10px] font-normal text-slate-400">(inactiva)</span>{/if}</div><div class="text-xs text-slate-500">{c.descripcion ?? ''}</div></div>
								{#if puedeEditar}
									<button type="button" onclick={() => (editando = { ...c })} class="w-8 h-8 rounded-lg text-blue-600 hover:bg-blue-50" title="Editar"><i class="fas fa-pen"></i></button>
									<button type="button" onclick={() => alternar(c)} class="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100" title={c.activo ? 'Desactivar' : 'Activar'}><i class={`fas ${c.activo ? 'fa-toggle-on text-emerald-600' : 'fa-toggle-off'}`}></i></button>
								{/if}
							</div>
						{:else}
							<p class="text-xs text-slate-400 py-4 text-center">Sin competencias.</p>
						{/each}
					</section>
				{/each}
			</div>
		{/if}
		<AccesosRapidos />
	</div>
</div>

{#if editando}
	<div class="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Competencia">
		<div class="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 flex flex-col gap-3">
			<h2 class="text-lg font-bold text-slate-800">{editando.id_competencia ? 'Editar' : 'Nueva'} competencia {editando.tipo === 'tecnica' ? 'técnica' : 'blanda'}</h2>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Nombre *<input bind:value={editando.nombre} maxlength="80" class="h-10 rounded-lg border border-slate-200 px-3 text-sm font-normal" /></label>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Descripción<textarea bind:value={editando.descripcion} maxlength="250" rows="2" class="rounded-lg border border-slate-200 p-2 text-sm font-normal"></textarea></label>
			<div class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Ícono
				<div class="flex flex-wrap gap-1">{#each ICONOS as ic}<button type="button" onclick={() => editando && (editando.icono = ic)} class={`w-9 h-9 rounded-lg border ${editando.icono === ic ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-500'}`} aria-label={ic}><i class={`fas ${ic}`}></i></button>{/each}</div>
			</div>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600 w-32">Orden<input type="number" min="0" bind:value={editando.orden} class="h-10 rounded-lg border border-slate-200 px-3 text-sm font-normal" /></label>
			<div class="flex justify-end gap-2 pt-2">
				<button type="button" onclick={() => (editando = null)} class="h-10 px-4 rounded-xl border border-slate-200 text-sm text-slate-700">Cancelar</button>
				<button type="button" onclick={guardar} disabled={guardando} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-60">{guardando ? 'Guardando…' : 'Guardar'}</button>
			</div>
		</div>
	</div>
{/if}
