<script lang="ts">
	/** Evaluaciones → Objetivos (KPIs): catálogo de indicadores con meta y peso. Lo edita RR. HH. (aprobar_evaluaciones).
	 * Los pesos de los KPIs activos deberían sumar 100 %. Los cambios valen para las evaluaciones NUEVAS. */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { getKpis, guardarKpi, type Kpi } from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import AccesosRapidos from '$lib/modules/evaluaciones/components/AccesosRapidos.svelte';

	let cargando = $state(true);
	let lista = $state<Kpi[]>([]);
	let editando = $state<(Partial<Kpi> & { nombre: string; meta: number; peso: number }) | null>(null);
	let guardando = $state(false);
	const puedeEditar = $derived(hasPermiso('aprobar_evaluaciones'));
	const sumaPesos = $derived(lista.filter((k) => k.activo).reduce((t, k) => t + k.peso, 0));

	async function cargar() {
		try {
			lista = await getKpis(supabase);
		} catch (err) {
			toast.error(`No se pudieron cargar los KPIs. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	async function guardar() {
		if (!editando) return;
		if (!editando.nombre.trim()) return void toast.error('Escribe el nombre del KPI.');
		if (!(editando.meta > 0)) return void toast.error('La meta debe ser mayor que 0.');
		if (!(editando.peso >= 0 && editando.peso <= 100)) return void toast.error('El peso va de 0 a 100.');
		guardando = true;
		try {
			await guardarKpi(supabase, editando);
			toast.success('KPI guardado.');
			editando = null;
			await cargar();
		} catch (err) {
			toast.error(`No se pudo guardar. ${(err as { code?: string }).code === '23505' ? 'Ya existe un KPI con ese nombre.' : describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
	async function alternar(k: Kpi) {
		try {
			await guardarKpi(supabase, { ...k, activo: !k.activo });
			await cargar();
		} catch (err) {
			toast.error(`No se pudo cambiar. ${describeError(err)}`);
		}
	}
</script>

<svelte:head>
	<title>Objetivos (KPIs) | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Objetivos (KPIs)" subtitulo="Evaluaciones de Desempeño › KPIs e indicadores">
		{#snippet acciones()}
			{#if puedeEditar}<button type="button" onclick={() => (editando = { nombre: '', descripcion: '', meta: 100, peso: 0, orden: lista.length + 1, activo: true })} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700"><i class="fas fa-plus"></i> Nuevo KPI</button>{/if}
		{/snippet}
	</Encabezado>
	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class={`rounded-xl border px-4 py-2 text-sm ${sumaPesos === 100 ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
			<i class={`fas ${sumaPesos === 100 ? 'fa-circle-check' : 'fa-triangle-exclamation'}`}></i> Los pesos de los KPIs activos suman <b>{sumaPesos}%</b>{sumaPesos === 100 ? '.' : ' (deberían sumar 100%).'}
			{#if !puedeEditar}<span class="text-xs block">Solo RR. HH. (permiso «Revisar y aprobar evaluaciones») puede modificar el catálogo.</span>{/if}
		</div>
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
			{#if cargando}
				<div class="flex items-center justify-center py-16 text-slate-400"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i></div>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-sm min-w-[700px]">
						<thead class="bg-slate-50 text-xs text-slate-500 [&_th]:font-semibold [&_th]:px-3 [&_th]:py-2 [&_th]:text-left"><tr><th class="w-8">#</th><th>Indicador / KPI</th><th>Descripción</th><th>Meta</th><th>Peso</th><th>Estado</th><th></th></tr></thead>
						<tbody>
							{#each lista as k, i (k.id_kpi)}
								<tr class={`border-b border-slate-100 ${k.activo ? '' : 'opacity-50'}`}>
									<td class="px-3 py-2 text-slate-400">{i + 1}</td>
									<td class="px-3 py-2 font-medium text-slate-800">{k.nombre}</td>
									<td class="px-3 py-2 text-xs text-slate-500">{k.descripcion ?? ''}</td>
									<td class="px-3 py-2">{k.meta}%</td>
									<td class="px-3 py-2"><span class="flex items-center gap-2"><span class="w-16 h-2 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full bg-blue-600" style:width={`${k.peso}%`}></span></span>{k.peso}%</span></td>
									<td class="px-3 py-2"><span class={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${k.activo ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-50 text-slate-500 border-slate-200'}`}>{k.activo ? 'Activo' : 'Inactivo'}</span></td>
									<td class="px-3 py-2 text-right whitespace-nowrap">
										{#if puedeEditar}
											<button type="button" onclick={() => (editando = { ...k })} class="w-8 h-8 rounded-lg text-blue-600 hover:bg-blue-50" title="Editar"><i class="fas fa-pen"></i></button>
											<button type="button" onclick={() => alternar(k)} class="w-8 h-8 rounded-lg hover:bg-slate-100" title={k.activo ? 'Desactivar' : 'Activar'}><i class={`fas ${k.activo ? 'fa-toggle-on text-emerald-600' : 'fa-toggle-off text-slate-400'}`}></i></button>
										{/if}
									</td>
								</tr>
							{:else}
								<tr><td colspan="7" class="py-10 text-center text-slate-400">Sin KPIs registrados.</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</div>
		<AccesosRapidos />
	</div>
</div>

{#if editando}
	<div class="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="KPI">
		<div class="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 flex flex-col gap-3">
			<h2 class="text-lg font-bold text-slate-800">{editando.id_kpi ? 'Editar' : 'Nuevo'} KPI</h2>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Nombre *<input bind:value={editando.nombre} maxlength="80" class="h-10 rounded-lg border border-slate-200 px-3 text-sm font-normal" /></label>
			<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Descripción<textarea bind:value={editando.descripcion} maxlength="250" rows="2" class="rounded-lg border border-slate-200 p-2 text-sm font-normal"></textarea></label>
			<div class="grid grid-cols-3 gap-3">
				<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Meta (%) *<input type="number" min="1" step="1" bind:value={editando.meta} class="h-10 rounded-lg border border-slate-200 px-3 text-sm font-normal" /></label>
				<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Peso (%) *<input type="number" min="0" max="100" step="1" bind:value={editando.peso} class="h-10 rounded-lg border border-slate-200 px-3 text-sm font-normal" /></label>
				<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Orden<input type="number" min="0" bind:value={editando.orden} class="h-10 rounded-lg border border-slate-200 px-3 text-sm font-normal" /></label>
			</div>
			<div class="flex justify-end gap-2 pt-2">
				<button type="button" onclick={() => (editando = null)} class="h-10 px-4 rounded-xl border border-slate-200 text-sm text-slate-700">Cancelar</button>
				<button type="button" onclick={guardar} disabled={guardando} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-60">{guardando ? 'Guardando…' : 'Guardar'}</button>
			</div>
		</div>
	</div>
{/if}
