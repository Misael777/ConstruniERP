<script lang="ts">
	/**
	 * Planificación Financiera → Metas: «Configuración de metas» (editar las metas de un periodo) e «Historial de
	 * metas» (todas las metas de la línea con su cumplimiento).
	 */
	import { untrack } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import {
		PERIODICIDADES,
		cumplimiento,
		etiquetaPeriodo,
		finPeriodo,
		nombreLinea,
		periodosDelAnio,
		realPeriodo,
		totalIngresos,
		validarMeta,
		type Linea,
		type MetaIngreso,
		type Periodicidad
	} from '../services/metaCalculo';
	import { eliminarMeta, guardarMeta, type DatosMetas } from '../services/metas.service';
	import { fecha, porcentaje, soles } from '../services/formato';

	let {
		linea,
		periodicidad,
		periodoInicio,
		datos,
		puedeEditar,
		vista: vistaInicial = 'editar',
		onClose,
		onSaved
	}: {
		linea: Linea;
		periodicidad: Periodicidad;
		periodoInicio: string;
		datos: DatosMetas;
		puedeEditar: boolean;
		vista?: 'editar' | 'historial';
		onClose: () => void;
		onSaved: () => void;
	} = $props();

	let vista = $state(untrack(() => (puedeEditar ? vistaInicial : 'historial')));

	// ── Editar ────────────────────────────────────────────────────────────────────────────────────────────────────
	let per = $state<Periodicidad>(untrack(() => periodicidad));
	let anio = $state(untrack(() => Number(periodoInicio.slice(0, 4))));
	let inicio = $state(untrack(() => periodoInicio));
	const opciones = $derived(periodosDelAnio(anio, per));
	const anios = $derived.by(() => {
		const a = new Date().getFullYear();
		return [a - 2, a - 1, a, a + 1, a + 2];
	});
	let f = $state({ ventas: 0, adelantos: 0, avance: 0, entregados: 0, observacion: '' });
	let error = $state('');
	let guardando = $state(false);

	const existente = $derived(datos.metas.find((m) => m.linea === linea && m.periodicidad === per && m.periodo_inicio === inicio) ?? null);
	// Al cambiar de periodo se cargan sus metas (o cero si no tiene).
	$effect(() => {
		const m = existente;
		untrack(() => {
			f = { ventas: m?.ventas ?? 0, adelantos: m?.adelantos ?? 0, avance: m?.avance ?? 0, entregados: m?.entregados ?? 0, observacion: m?.observacion ?? '' };
			error = '';
		});
	});
	function cambiarPer(v: Periodicidad) {
		per = v;
		const lista = periodosDelAnio(anio, v);
		inicio = lista.find((x) => x <= inicio && finPeriodo(x, v) >= inicio) ?? lista[0];
	}
	function cambiarAnio(a: number) {
		anio = a;
		const lista = periodosDelAnio(a, per);
		const mismo = lista.find((x) => x.slice(4) === inicio.slice(4));
		inicio = mismo ?? lista[0];
	}

	async function guardar() {
		error = validarMeta({ ...f, periodicidad: per, periodo_inicio: inicio }) ?? '';
		if (error) return;
		guardando = true;
		try {
			await guardarMeta(supabase, { linea, periodicidad: per, periodo_inicio: inicio, ventas: Number(f.ventas), adelantos: Number(f.adelantos), avance: Number(f.avance), entregados: Number(f.entregados), observacion: f.observacion }, permisosState.userName || null);
			toast.success(`Metas de ${etiquetaPeriodo(inicio, per)} guardadas`);
			onSaved();
		} catch (err) {
			toast.error(`No se pudieron guardar las metas. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	// ── Historial ─────────────────────────────────────────────────────────────────────────────────────────────────
	const historial = $derived(
		datos.metas
			.filter((m) => m.linea === linea)
			.map((m) => {
				const r = realPeriodo(datos.ingresos, datos.proyectos, linea, m.periodo_inicio, finPeriodo(m.periodo_inicio, m.periodicidad));
				return { m, metaIngresos: totalIngresos(m), real: r, pctVentas: cumplimiento(r.ventas, m.ventas), pctIngresos: cumplimiento(r.total, totalIngresos(m)) };
			})
	);
	let aEliminar = $state<MetaIngreso | null>(null);
	async function eliminar() {
		if (!aEliminar) return;
		try {
			await eliminarMeta(supabase, aEliminar.id_meta);
			toast.success('Meta eliminada');
			aEliminar = null;
			onSaved();
		} catch (err) {
			toast.error(`No se pudo eliminar. ${describeError(err)}`);
		}
	}
	function editar(m: MetaIngreso) {
		per = m.periodicidad;
		anio = Number(m.periodo_inicio.slice(0, 4));
		inicio = m.periodo_inicio;
		vista = 'editar';
	}

	const campo = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-200';
	const nombrePer = (p: Periodicidad) => PERIODICIDADES.find((x) => x.clave === p)?.nombre ?? p;
	const colorPct = (p: number | null) => (p === null ? 'text-slate-400' : p >= 1 ? 'text-green-600' : p >= 0.7 ? 'text-amber-600' : 'text-red-600');
	const METAS = [
		{ k: 'ventas', nombre: 'Ventas contratadas', ayuda: 'Monto de venta de los proyectos cerrados en el periodo' },
		{ k: 'adelantos', nombre: 'Adelantos', ayuda: 'Ingresos categoría Adelanto' },
		{ k: 'avance', nombre: 'Ingresos por avance', ayuda: 'Valorizaciones, abonos y honorarios antes de la entrega' },
		{ k: 'entregados', nombre: 'Ingresos por entregados', ayuda: 'Lo cobrado desde la entrega del proyecto' }
	] as const;
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !guardando && !aEliminar && onClose()} />

<div class="fixed inset-0 z-50 flex items-center justify-center p-4" transition:fade={{ duration: 120 }}>
	<button type="button" class="absolute inset-0 bg-slate-900/40" aria-label="Cerrar" onclick={onClose}></button>
	<div role="dialog" aria-modal="true" aria-labelledby="mt-titulo" class="relative w-full max-w-3xl max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-xl" transition:scale={{ duration: 150, start: 0.96 }}>
		<div class="px-6 pt-5 pb-3 flex items-start gap-3 border-b border-slate-100">
			<span class="w-11 h-11 shrink-0 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center"><i class="fas fa-bullseye text-lg"></i></span>
			<div class="min-w-0 flex-1">
				<h2 id="mt-titulo" class="text-lg font-bold text-slate-800">Configuración de metas · {nombreLinea(linea)}</h2>
				<div class="flex gap-1 mt-2">
					{#if puedeEditar}
						<button type="button" onclick={() => (vista = 'editar')} class={`px-3 py-1 rounded-lg text-sm font-semibold ${vista === 'editar' ? 'bg-blue-600 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>Editar metas del periodo</button>
					{/if}
					<button type="button" onclick={() => (vista = 'historial')} class={`px-3 py-1 rounded-lg text-sm font-semibold ${vista === 'historial' ? 'bg-blue-600 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>Historial de metas</button>
				</div>
			</div>
			<button type="button" onclick={onClose} class="w-8 h-8 rounded-full text-slate-400 hover:bg-slate-100" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
		</div>

		{#if vista === 'editar'}
			<div class="px-6 py-4 flex flex-col gap-4 overflow-y-auto">
				<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
					<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">
						Periodicidad
						<select id="mt-per" class={campo} value={per} onchange={(e) => cambiarPer(e.currentTarget.value as Periodicidad)}>
							{#each PERIODICIDADES as p}<option value={p.clave}>{p.nombre}</option>{/each}
						</select>
					</label>
					<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">
						Año
						<select id="mt-anio" class={campo} value={anio} onchange={(e) => cambiarAnio(Number(e.currentTarget.value))}>
							{#each anios as a}<option value={a}>{a}</option>{/each}
						</select>
					</label>
					<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">
						Periodo
						<select id="mt-periodo" class={campo} value={inicio} onchange={(e) => (inicio = e.currentTarget.value)} disabled={per === 'anual'}>
							{#each opciones as o}<option value={o}>{etiquetaPeriodo(o, per)}</option>{/each}
						</select>
					</label>
				</div>
				<p class="text-xs text-slate-500">
					{#if existente}Editando la meta registrada {existente.usuario_registro ? `por ${existente.usuario_registro}` : ''} el {fecha(existente.updated_at?.slice(0, 10))}.{:else}Este periodo aún no tiene meta: se creará.{/if}
				</p>
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					{#each METAS as x}
						<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">
							{x.nombre} (S/)
							<input id={`mt-${x.k}`} type="number" min="0" step="0.01" class={campo} bind:value={f[x.k]} />
							<span class="font-normal text-[11px] text-slate-400">{x.ayuda}</span>
						</label>
					{/each}
				</div>
				<div class="rounded-xl bg-slate-50 px-4 py-2 text-sm text-slate-600 flex justify-between">
					<span>Meta total de ingresos (adelantos + avance + entregados)</span><b class="tabular-nums">{soles((Number(f.adelantos) || 0) + (Number(f.avance) || 0) + (Number(f.entregados) || 0))}</b>
				</div>
				<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">
					Observación
					<textarea id="mt-obs" rows="2" class={campo} bind:value={f.observacion}></textarea>
				</label>
				{#if error}<p class="text-sm text-red-600" role="alert">{error}</p>{/if}
			</div>
			<div class="px-6 py-3 border-t border-slate-100 flex justify-end gap-2">
				<button type="button" onclick={onClose} class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100">Cancelar</button>
				<button type="button" onclick={guardar} disabled={guardando} class="px-4 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">{guardando ? 'Guardando…' : 'Guardar metas'}</button>
			</div>
		{:else}
			<div class="px-6 py-4 overflow-y-auto">
				{#if historial.length}
					<table class="w-full text-sm">
						<thead>
							<tr class="text-left text-xs text-slate-500 border-b border-slate-100">
								<th class="py-2 px-2 font-semibold">Periodo</th>
								<th class="py-2 px-2 font-semibold text-right">Meta ventas</th>
								<th class="py-2 px-2 font-semibold text-right">Real ventas</th>
								<th class="py-2 px-2 font-semibold text-right">Meta ingresos</th>
								<th class="py-2 px-2 font-semibold text-right">Real ingresos</th>
								<th class="py-2 px-2 font-semibold">Registró</th>
								{#if puedeEditar}<th class="py-2 px-2"></th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each historial as h (h.m.id_meta)}
								<tr class="border-b border-slate-50" data-historial={h.m.id_meta}>
									<td class="py-2 px-2"><b class="text-slate-700">{etiquetaPeriodo(h.m.periodo_inicio, h.m.periodicidad)}</b><span class="block text-[11px] text-slate-400">{nombrePer(h.m.periodicidad)}</span></td>
									<td class="py-2 px-2 text-right tabular-nums">{soles(h.m.ventas)}</td>
									<td class="py-2 px-2 text-right tabular-nums">{soles(h.real.ventas)} <span class={`block text-[11px] font-bold ${colorPct(h.pctVentas)}`}>{h.pctVentas === null ? '—' : porcentaje(h.pctVentas)}</span></td>
									<td class="py-2 px-2 text-right tabular-nums">{soles(h.metaIngresos)}</td>
									<td class="py-2 px-2 text-right tabular-nums">{soles(h.real.total)} <span class={`block text-[11px] font-bold ${colorPct(h.pctIngresos)}`}>{h.pctIngresos === null ? '—' : porcentaje(h.pctIngresos)}</span></td>
									<td class="py-2 px-2 text-xs text-slate-500">{h.m.usuario_registro ?? '—'}<span class="block text-[11px] text-slate-400">{fecha(h.m.updated_at?.slice(0, 10))}</span></td>
									{#if puedeEditar}
										<td class="py-2 px-2 text-right whitespace-nowrap">
											<button type="button" onclick={() => editar(h.m)} class="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={`Editar meta ${etiquetaPeriodo(h.m.periodo_inicio, h.m.periodicidad)}`}><i class="fas fa-pen"></i></button>
											<button type="button" onclick={() => (aEliminar = h.m)} class="w-8 h-8 rounded-lg text-red-500 hover:bg-red-50" aria-label={`Eliminar meta ${etiquetaPeriodo(h.m.periodo_inicio, h.m.periodicidad)}`}><i class="fas fa-trash"></i></button>
										</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				{:else}
					<p class="text-sm text-slate-400 italic text-center py-8">Aún no hay metas registradas para {nombreLinea(linea)}.</p>
				{/if}
			</div>
		{/if}
	</div>
</div>

<ConfirmModal
	open={!!aEliminar}
	title="Eliminar meta"
	message={aEliminar ? `¿Eliminar la meta ${nombrePer(aEliminar.periodicidad).toLowerCase()} de ${etiquetaPeriodo(aEliminar.periodo_inicio, aEliminar.periodicidad)}?` : ''}
	confirmLabel="Eliminar"
	danger
	onConfirm={eliminar}
	onClose={() => (aEliminar = null)}
/>
