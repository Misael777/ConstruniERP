<script lang="ts">
	/**
	 * Planificación Financiera → Proyecciones: «Nuevo plan». Ingreso a mano del plan de un año (ejecutado o proyectado)
	 * y de sus escenarios financieros. Un monto vacío se calcula con el ERP (se muestra el valor calculado como guía).
	 */
	import { untrack } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import { AREAS_INVERSION } from '../services/inversiones.service';
	import {
		COLUMNAS_ESCENARIO,
		CONCEPTOS_ESCENARIO,
		calculoERP,
		validarPlan,
		type ColumnaEscenario,
		type ConceptoEscenario,
		type TipoPlan
	} from '../services/proyeccionCalculo';
	import { guardarEscenarios, guardarPlan, type DatosProyecciones } from '../services/proyecciones.service';
	import { soles } from '../services/formato';

	let {
		datos,
		anioInicial,
		tipoDe,
		vista: vistaInicial = 'plan',
		onClose,
		onSaved
	}: {
		datos: DatosProyecciones;
		anioInicial: number;
		tipoDe: (anio: number) => TipoPlan;
		vista?: 'plan' | 'escenarios';
		onClose: () => void;
		onSaved: () => void;
	} = $props();

	let vista = $state(untrack(() => vistaInicial));
	const actual = new Date().getFullYear();
	const anios = [actual - 3, actual - 2, actual - 1, actual, actual + 1, actual + 2];
	let anio = $state(untrack(() => anioInicial));
	let tipo = $state<TipoPlan>(untrack(() => tipoDe(anioInicial)));

	type Campo = 'facturacion' | 'utilidad_neta' | 'inversion_total' | 'recursos_propios' | 'financiamiento_externo' | 'impacto_ventas_pct';
	const CAMPOS: { k: Campo; nombre: string; unidad: string }[] = [
		{ k: 'facturacion', nombre: 'Facturación', unidad: 'S/' },
		{ k: 'utilidad_neta', nombre: 'Utilidad neta', unidad: 'S/' },
		{ k: 'inversion_total', nombre: 'Inversión total', unidad: 'S/' },
		{ k: 'recursos_propios', nombre: 'Recursos propios', unidad: 'S/' },
		{ k: 'financiamiento_externo', nombre: 'Financiamiento externo', unidad: 'S/' },
		{ k: 'impacto_ventas_pct', nombre: 'Impacto esperado en ventas', unidad: '%' }
	];

	type Entrada = number | null | undefined | '';
	let f = $state<Record<Campo, Entrada>>({ facturacion: null, utilidad_neta: null, inversion_total: null, recursos_propios: null, financiamiento_externo: null, impacto_ventas_pct: null });
	let areas = $state<Record<string, Entrada>>({});
	let observacion = $state('');
	let errores = $state<Record<string, string>>({});
	let guardando = $state(false);

	const existente = $derived(datos.planes.find((p) => p.anio === anio && p.tipo === tipo));
	// Al cambiar de año o tipo se cargan sus valores guardados.
	$effect(() => {
		const p = existente;
		untrack(() => {
			for (const c of CAMPOS) f[c.k] = p?.[c.k] ?? null;
			areas = Object.fromEntries(AREAS_INVERSION.map((a) => [a.valor, p?.inversion_areas?.[a.valor] ?? null]));
			observacion = p?.observacion ?? '';
			errores = {};
		});
	});

	const calc = $derived(calculoERP(anio, tipo, datos.movimientos, datos.inversiones.inversiones, datos.inversiones.pagos, datos.inversiones.realizados));
	const guia: Record<Campo, () => string> = {
		facturacion: () => (tipo === 'real' ? (calc.conMovimientos ? `ERP: ${soles(calc.ingresos)}` : 'Sin movimientos en el ERP') : 'Vacío: se usa el escenario base'),
		utilidad_neta: () => (tipo === 'real' ? (calc.conMovimientos ? `ERP: ${soles(calc.ingresos - calc.egresos)}` : 'Sin movimientos en el ERP') : 'Vacío: se usa el escenario base'),
		inversion_total: () => `${tipo === 'real' ? 'Pagado' : 'Planificado'} en Inversiones: ${soles(calc.inversion)}`,
		recursos_propios: () => `Inversiones: ${soles(calc.propios)}`,
		financiamiento_externo: () => `Inversiones: ${soles(calc.externo)}`,
		impacto_ventas_pct: () => 'Vacío: variación de la facturación'
	};

	const aNum = (v: Entrada) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
	const sumaAreas = $derived(Object.values(areas).reduce<number>((s, v) => s + (aNum(v) ?? 0), 0));

	async function guardarElPlan() {
		const valores = Object.fromEntries(CAMPOS.map((c) => [c.k, aNum(f[c.k])])) as Record<Campo, number | null>;
		const areasNum = Object.fromEntries(Object.entries(areas).map(([k, v]) => [k, aNum(v)]));
		errores = validarPlan(valores, areasNum);
		if (Object.keys(errores).length) return;
		const areasLlenas = Object.fromEntries(Object.entries(areasNum).filter(([, v]) => v !== null)) as Record<string, number>;
		guardando = true;
		try {
			await guardarPlan(supabase, anio, tipo, { ...valores, inversion_areas: Object.keys(areasLlenas).length ? areasLlenas : null, observacion }, permisosState.userName || null);
			toast.success(`Plan ${anio} (${tipo === 'real' ? 'ejecutado' : 'proyectado'}) guardado`);
			onSaved();
		} catch (err) {
			toast.error(`No se pudo guardar el plan. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	// ── Escenarios ────────────────────────────────────────────────────────────────────────────────────────────────
	let esc = $state<Record<ConceptoEscenario, Record<ColumnaEscenario, Entrada>>>({} as any);
	$effect(() => {
		const a = anio;
		const filas = datos.escenarios;
		untrack(() => {
			esc = Object.fromEntries(
				CONCEPTOS_ESCENARIO.map((c) => {
					const e = filas.find((x) => x.anio === a && x.concepto === c.clave);
					return [c.clave, { conservador: e?.conservador ?? null, base: e?.base ?? null, agresivo: e?.agresivo ?? null }];
				})
			) as any;
		});
	});

	async function guardarLosEscenarios() {
		guardando = true;
		try {
			const filas = CONCEPTOS_ESCENARIO.map((c) => ({
				concepto: c.clave,
				conservador: aNum(esc[c.clave]?.conservador),
				base: aNum(esc[c.clave]?.base),
				agresivo: aNum(esc[c.clave]?.agresivo)
			}));
			await guardarEscenarios(supabase, anio, filas, permisosState.userName || null);
			toast.success(`Escenarios ${anio} guardados`);
			onSaved();
		} catch (err) {
			toast.error(`No se pudieron guardar los escenarios. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	const campo = 'rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 bg-white';
	const pestana = (activa: boolean) => `px-3 py-1 rounded-lg text-sm font-semibold ${activa ? 'bg-orange-500 text-white' : 'text-slate-500 hover:bg-slate-100'}`;
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !guardando && onClose()} />

<div class="fixed inset-0 z-50 flex items-center justify-center p-4" transition:fade={{ duration: 120 }}>
	<button type="button" class="absolute inset-0 bg-slate-900/40" aria-label="Cerrar" onclick={onClose}></button>
	<div role="dialog" aria-modal="true" aria-labelledby="pa-titulo" class="relative w-full max-w-3xl max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-xl" transition:scale={{ duration: 150, start: 0.96 }}>
		<div class="px-6 pt-5 pb-3 flex items-start gap-3 border-b border-slate-100">
			<span class="w-11 h-11 shrink-0 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center"><i class="fas fa-chart-line text-lg"></i></span>
			<div class="min-w-0 flex-1">
				<h2 id="pa-titulo" class="text-lg font-bold text-slate-800">Plan anual y escenarios</h2>
				<div class="flex gap-1 mt-2">
					<button type="button" onclick={() => (vista = 'plan')} class={pestana(vista === 'plan')}>Plan del año</button>
					<button type="button" onclick={() => (vista = 'escenarios')} class={pestana(vista === 'escenarios')}>Escenarios financieros</button>
				</div>
			</div>
			<button type="button" onclick={onClose} class="w-8 h-8 rounded-full text-slate-400 hover:bg-slate-100" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
		</div>

		<div class="px-6 py-4 flex flex-col gap-4 overflow-y-auto">
			<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
				<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">
					Año
					<select id="pa-anio" class={campo} value={anio} onchange={(e) => { anio = Number(e.currentTarget.value); tipo = tipoDe(anio); }}>
						{#each anios as a}<option value={a}>{a}</option>{/each}
					</select>
				</label>
				{#if vista === 'plan'}
					<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">
						Tipo de plan
						<select id="pa-tipo" class={campo} bind:value={tipo}>
							<option value="real">Ejecutado (real)</option>
							<option value="proyectado">Proyectado</option>
						</select>
					</label>
				{/if}
			</div>

			{#if vista === 'plan'}
				<p class="text-xs text-slate-500">Deja vacío lo que quieras que se calcule con el ERP. Lo que ingreses aquí manda sobre lo calculado. {tipo !== tipoDe(anio) ? `En la pantalla, ${anio} se muestra como ${tipoDe(anio) === 'real' ? 'ejecutado' : 'proyectado'}.` : ''}</p>
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					{#each CAMPOS as c (c.k)}
						<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">
							{c.nombre} ({c.unidad})
							<input id={`pa-${c.k}`} type="number" step="0.01" min={c.k === 'utilidad_neta' || c.k === 'impacto_ventas_pct' ? undefined : 0} class={campo} bind:value={f[c.k]} placeholder="Calculado" />
							<span class={`font-normal text-[11px] ${errores[c.k] ? 'text-red-600' : 'text-slate-400'}`}>{errores[c.k] ?? guia[c.k]()}</span>
						</label>
					{/each}
				</div>

				<div class="rounded-xl border border-slate-100 p-3 flex flex-col gap-2">
					<div class="flex items-center justify-between">
						<b class="text-sm text-slate-700">Inversión por área (S/)</b>
						<span class="text-xs text-slate-500">Suma: <b class="tabular-nums">{soles(sumaAreas)}</b></span>
					</div>
					<p class="text-[11px] text-slate-400">Solo para años sin inversiones registradas en el ERP. Si llenas alguna, la distribución del año usa estos montos.</p>
					<div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
						{#each AREAS_INVERSION as a (a.valor)}
							<label class="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
								{a.nombre}
								<input id={`pa-area-${a.valor}`} type="number" min="0" step="0.01" class={campo} bind:value={areas[a.valor]} />
								{#if errores[`area.${a.valor}`]}<span class="font-normal text-red-600">{errores[`area.${a.valor}`]}</span>{/if}
							</label>
						{/each}
					</div>
				</div>

				<label class="flex flex-col gap-1 text-xs font-semibold text-slate-700">
					Observación
					<textarea id="pa-obs" rows="2" class={campo} bind:value={observacion}></textarea>
				</label>
			{:else}
				<p class="text-xs text-slate-500">Margen y ROI en %; el resto en soles. Si dejas vacío el margen, se calcula con la utilidad y la facturación del mismo escenario. La facturación y la utilidad del escenario base se usan en el plan proyectado cuando no se ingresan a mano.</p>
				<table class="w-full text-sm">
					<thead>
						<tr class="text-left text-xs text-slate-500 border-b border-slate-100">
							<th class="py-2 px-2 font-semibold">Concepto</th>
							{#each COLUMNAS_ESCENARIO as col}<th class="py-2 px-2 font-semibold">{col.nombre}</th>{/each}
						</tr>
					</thead>
					<tbody>
						{#each CONCEPTOS_ESCENARIO as c (c.clave)}
							<tr class="border-b border-slate-50">
								<td class="py-2 px-2 font-semibold text-slate-700">{c.nombre} <span class="text-[11px] text-slate-400">({c.unidad === 'pct' ? '%' : 'S/'})</span></td>
								{#each COLUMNAS_ESCENARIO as col}
									<td class="py-1 px-2">
										{#if esc[c.clave]}
											<input id={`esc-${c.clave}-${col.clave}`} type="number" step="0.01" class={`${campo} w-full`} bind:value={esc[c.clave][col.clave]} aria-label={`${c.nombre} ${col.nombre}`} />
										{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</div>

		<div class="px-6 py-3 border-t border-slate-100 flex justify-end gap-2">
			<button type="button" onclick={onClose} class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100">Cancelar</button>
			{#if vista === 'plan'}
				<button type="button" onclick={guardarElPlan} disabled={guardando} class="px-4 py-2 rounded-lg text-sm font-semibold bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50">{guardando ? 'Guardando…' : 'Guardar plan'}</button>
			{:else}
				<button type="button" onclick={guardarLosEscenarios} disabled={guardando} class="px-4 py-2 rounded-lg text-sm font-semibold bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50">{guardando ? 'Guardando…' : 'Guardar escenarios'}</button>
			{/if}
		</div>
	</div>
</div>
