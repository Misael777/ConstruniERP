<script lang="ts">
	/**
	 * Nuevo Subcontrato → paso 4 → 6B "Costos de Personal y Equipos" (ticket #180, con imagen de Romina): costo
	 * unitario por cargo (según su periodicidad) y tarifa de alquiler de herramientas y maquinaria. Son referenciales:
	 * no suman al monto del contrato; el costo total sale del personal y los alquileres usados en la ejecución.
	 */
	import { SvelteSet } from 'svelte/reactivity';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import InputConLista from '$lib/shared/components/InputConLista.svelte';
	import {
		PERIODICIDADES,
		UNIDADES_EQUIPO,
		costoUnitarioFila,
		equipoVacio,
		planillaVacia,
		type EquipoSub,
		type PlanillaSub
	} from '$lib/modules/rrhh/services/subcontratistas.service';
	import {
		cargoDesdeRecurso,
		combinarPorNombre,
		equipoDesdeRecurso,
		getCostosDeObra,
		getRecursosCostos,
		type CostosDeContrato,
		type RecursoCatalogo
	} from '$lib/modules/rrhh/services/subcontratoCostos';

	let {
		planilla = $bindable(),
		equipos = $bindable(),
		sim,
		cargos,
		idCentro,
		idContrato,
		disabled = false
	}: {
		planilla: PlanillaSub[];
		equipos: EquipoSub[];
		sim: string;
		cargos: { value: string; grupo?: string }[];
		idCentro: number | null;
		idContrato: number | null;
		disabled?: boolean;
	} = $props();

	const num = (n: number) => n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	const CELDA = 'h-8 w-full rounded-lg border border-slate-200 px-2 text-right tabular-nums bg-white';
	const SEL = 'h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs flex items-center gap-1 text-left';
	const BTN = 'h-8 px-3 rounded-lg border border-blue-200 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-40 whitespace-nowrap';

	// ── Importar ──
	let modal = $state<'catalogo' | 'obra' | null>(null);

	let recursos = $state<RecursoCatalogo[] | null>(null);
	const marcados = new SvelteSet<number>();
	async function abrirCatalogo() {
		modal = 'catalogo';
		marcados.clear();
		if (!recursos) recursos = await getRecursosCostos(supabase);
	}
	function importarCatalogo() {
		const elegidos = [...marcados].sort((a, b) => a - b).map((i) => recursos![i]);
		const nuevosCargos = elegidos.filter((r) => r.tipo === 'mano_obra').map(cargoDesdeRecurso);
		const nuevosEquipos = elegidos.filter((r) => r.tipo === 'equipo').map(equipoDesdeRecurso);
		if (nuevosCargos.length) planilla = combinarPorNombre(planilla, nuevosCargos, (f) => f.cargo);
		if (nuevosEquipos.length) equipos = combinarPorNombre(equipos, nuevosEquipos, (e) => e.nombre);
		toast.success(`Se importaron ${elegidos.length} del catálogo. Revisa los montos.`);
		modal = null;
	}

	let contratos = $state<CostosDeContrato[] | null>(null);
	let idOrigen = $state('');
	async function abrirObra() {
		if (!idCentro) return toast.error('Elige primero la obra o proyecto del contrato (paso 1).');
		modal = 'obra';
		idOrigen = '';
		contratos = null;
		try {
			contratos = await getCostosDeObra(supabase, idCentro, idContrato);
		} catch (err) {
			contratos = [];
			toast.error(`No se pudieron cargar los contratos de la obra. ${describeError(err)}`);
		}
	}
	const origen = $derived(contratos?.find((c) => String(c.id_subcontrato) === idOrigen) ?? null);
	function importarObra() {
		if (!origen) return;
		planilla = combinarPorNombre(planilla, origen.planilla.map((f) => ({ ...f })), (f) => f.cargo);
		equipos = combinarPorNombre(equipos, origen.equipos.map((e) => ({ ...e })), (e) => e.nombre);
		toast.success(`Se copiaron ${origen.planilla.length} cargos y ${origen.equipos.length} equipos de ${origen.etiqueta}.`);
		modal = null;
	}
</script>

<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 flex flex-col">
	<div class="flex flex-wrap items-start justify-between gap-2 mb-3">
		<div>
			<h3 class="text-sm font-bold text-slate-800">6B. Costos de Personal y Equipos</h3>
			<p class="text-[11px] text-slate-500">Costos unitarios referenciales para la ejecución.</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<button type="button" class={BTN} {disabled} onclick={abrirCatalogo}><i class="fas fa-book mr-1"></i>Importar de Catálogo</button>
			<button type="button" class={BTN} {disabled} onclick={abrirObra}><i class="fas fa-helmet-safety mr-1"></i>Importar de Obra</button>
		</div>
	</div>

	<fieldset {disabled} class="min-w-0 flex flex-col gap-4">
		<div>
			<div class="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 mb-1">
				<h4 class="text-xs font-bold text-slate-700">Personal por planilla</h4>
				<button type="button" class={BTN} onclick={() => (planilla = [...planilla, planillaVacia()])}><i class="fas fa-plus mr-1"></i>Agregar cargo</button>
			</div>
			<div class="overflow-x-auto">
				<table class="w-full text-xs">
					<thead><tr class="text-left text-slate-500 [&_th]:font-semibold [&_th]:py-1.5 [&_th]:px-1.5 [&_th]:whitespace-nowrap"><th>Cargo</th><th class="w-28">Periodicidad</th><th class="w-28 text-right">Sueldo ({sim})</th><th class="w-28 text-right">Beneficios ({sim})</th><th class="w-32 text-right">Costo Unitario ({sim})</th><th class="w-9"></th></tr></thead>
					<tbody>
						{#each planilla as f, i}
							<tr class="border-t border-slate-100 [&_td]:px-1.5 [&_td]:py-1">
								<td><InputConLista class="h-8 w-full min-w-[9rem] rounded-lg border border-slate-200 px-2" bind:value={f.cargo} opciones={cargos} maxlength={80} {disabled} placeholder="Elige el cargo" ariaLabel="Cargo" /></td>
								<td><SelectConSaldo options={PERIODICIDADES} value={f.periodicidad ?? 'mensual'} onchange={(v) => (f.periodicidad = v as PlanillaSub['periodicidad'])} {disabled} claseBoton={SEL} /></td>
								<td><input class={CELDA} type="number" min="0" step="0.01" bind:value={f.sueldo} aria-label="Sueldo" /></td>
								<td><input class={CELDA} type="number" min="0" step="0.01" bind:value={f.beneficios} aria-label="Beneficios" /></td>
								<td><div class="h-8 rounded-lg bg-blue-50 px-2 flex items-center justify-end font-bold tabular-nums text-blue-900">{sim} {num(costoUnitarioFila(f))}</div></td>
								<td class="text-center"><button type="button" onclick={() => (planilla = planilla.filter((_, k) => k !== i))} class="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Quitar cargo"><i class="fas fa-trash-can"></i></button></td>
							</tr>
						{:else}
							<tr><td colspan="6" class="py-4 text-center text-slate-400">Sin cargos. Usa «Agregar cargo» o importa.</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>

		<div>
			<div class="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 mb-1">
				<h4 class="text-xs font-bold text-slate-700">Alquiler de herramientas y maquinaria</h4>
				<button type="button" class={BTN} onclick={() => (equipos = [...equipos, equipoVacio()])}><i class="fas fa-plus mr-1"></i>Agregar</button>
			</div>
			<div class="overflow-x-auto">
				<table class="w-full text-xs">
					<thead><tr class="text-left text-slate-500 [&_th]:font-semibold [&_th]:py-1.5 [&_th]:px-1.5 [&_th]:whitespace-nowrap"><th>Equipo / Herramienta</th><th class="w-32">Unidad</th><th class="w-32 text-right">Tarifa ({sim})</th><th class="w-9"></th></tr></thead>
					<tbody>
						{#each equipos as e, i}
							<tr class="border-t border-slate-100 [&_td]:px-1.5 [&_td]:py-1">
								<td><input class="h-8 w-full min-w-[9rem] rounded-lg border border-slate-200 px-2 bg-white" bind:value={e.nombre} maxlength={100} placeholder="p. ej. Mezcladora" aria-label="Equipo o herramienta" /></td>
								<td><SelectConSaldo options={UNIDADES_EQUIPO} value={e.unidad} onchange={(v) => (e.unidad = v as EquipoSub['unidad'])} {disabled} claseBoton={SEL} /></td>
								<td><input class={`${CELDA} font-bold bg-blue-50 border-blue-100`} type="number" min="0" step="0.01" bind:value={e.tarifa} aria-label="Tarifa" /></td>
								<td class="text-center"><button type="button" onclick={() => (equipos = equipos.filter((_, k) => k !== i))} class="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Quitar equipo"><i class="fas fa-trash-can"></i></button></td>
							</tr>
						{:else}
							<tr><td colspan="4" class="py-4 text-center text-slate-400">Sin equipos ni herramientas.</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>
	</fieldset>

	<p class="mt-3 rounded-lg bg-blue-50/70 px-3 py-2 text-[11px] text-slate-600"><i class="fas fa-circle-info mr-1 text-blue-500"></i>Los costos totales se determinarán según el personal asignado, la periodicidad (semanal o mensual) y los alquileres utilizados durante la ejecución. No se suman al monto del contrato.</p>
</section>

{#if modal}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="presentation" onclick={(ev) => ev.target === ev.currentTarget && (modal = null)}>
		<div class="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-xl" role="dialog" aria-modal="true" aria-labelledby="titulo-costos">
			<div class="flex items-center justify-between px-5 py-3 border-b border-slate-100">
				<h4 id="titulo-costos" class="text-sm font-bold text-slate-800">{modal === 'catalogo' ? 'Importar de Catálogo' : 'Importar de Obra'}</h4>
				<button type="button" class="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Cerrar" onclick={() => (modal = null)}><i class="fas fa-xmark"></i></button>
			</div>
			<div class="flex-1 overflow-y-auto px-5 py-4 text-sm flex flex-col gap-3">
				{#if modal === 'catalogo'}
					{#if recursos === null}
						<p class="text-slate-400"><i class="fas fa-spinner fa-spin mr-2"></i>Cargando catálogo…</p>
					{:else if !recursos.length}
						<p class="text-slate-500">El catálogo no tiene mano de obra ni equipos (Proyectos → Catálogo).</p>
					{:else}
						{#each [{ tipo: 'mano_obra', t: 'Mano de obra → cargos' }, { tipo: 'equipo', t: 'Equipos → alquiler' }] as sec}
							{#if recursos.some((r) => r.tipo === sec.tipo)}
								<div>
									<p class="text-xs font-bold text-slate-600 mb-1">{sec.t}</p>
									<div class="rounded-xl border border-slate-100 divide-y divide-slate-100">
										{#each recursos as r, i}
											{#if r.tipo === sec.tipo}
												<label class="flex items-center gap-2 px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer">
													<input type="checkbox" checked={marcados.has(i)} onchange={() => (marcados.has(i) ? marcados.delete(i) : marcados.add(i))} />
													<span class="flex-1 text-slate-700">{r.nombre}</span>
													<span class="text-slate-500 whitespace-nowrap">S/ {num(r.precio)} / {r.unidad || '—'}</span>
												</label>
											{/if}
										{/each}
									</div>
								</div>
							{/if}
						{/each}
						<p class="text-[11px] text-slate-500">La mano de obra por hora (hh) se convierte a jornal diario de 8 horas.</p>
					{/if}
				{:else if contratos === null}
					<p class="text-slate-400"><i class="fas fa-spinner fa-spin mr-2"></i>Buscando contratos de la obra…</p>
				{:else if !contratos.length}
					<p class="text-slate-500">Ningún otro contrato de esta obra tiene costos de personal o equipos.</p>
				{:else}
					<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">
						Contrato de la misma obra
						<SelectConSaldo options={contratos.map((c) => ({ value: String(c.id_subcontrato), label: c.etiqueta, detalle: `${c.planilla.length} cargos · ${c.equipos.length} equipos` }))} value={idOrigen} onchange={(v) => (idOrigen = v)} placeholder="Elige el contrato" encabezadoNombre="Contrato" />
					</label>
					{#if origen}<p class="text-xs text-slate-600">Se copiarán {origen.planilla.length} cargos y {origen.equipos.length} equipos. Si un cargo o equipo ya está, se reemplaza.</p>{/if}
				{/if}
			</div>
			<div class="flex justify-end gap-2 px-5 py-3 border-t border-slate-100">
				<button type="button" class="h-9 px-4 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50" onclick={() => (modal = null)}>Cancelar</button>
				{#if modal === 'catalogo'}
					<button type="button" class="h-9 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-40" disabled={!marcados.size} onclick={importarCatalogo}>Importar {marcados.size || ''}</button>
				{:else}
					<button type="button" class="h-9 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-40" disabled={!origen} onclick={importarObra}>Importar</button>
				{/if}
			</div>
		</div>
	</div>
{/if}
