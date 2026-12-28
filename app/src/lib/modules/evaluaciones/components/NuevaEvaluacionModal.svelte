<script lang="ts">
	/**
	 * Ticket #203 (Romina, 26/12/2026): «Nueva evaluación» solo como acceso directo del dashboard. Se elige al trabajador,
	 * abajo sale su cargo y las obras o áreas donde está, y «Evaluar» abre su ficha en «Cargo y remuneración» con la
	 * evaluación del cargo vigente (la ficha es la fuente única de la evaluación).
	 */
	import { fade, scale } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getPersonal, hoyLima, type Personal } from '$lib/modules/personal/services/personal.service';
	import { infoPeriodicidad, type Periodicidad } from '../services/evaluacionPeriodica.service';

	/** modo 'plan' (ticket #205): mismo buscador para «Nuevo plan de mejora»; abre la ficha en «Plan de mejora». */
	let { open, onClose, modo = 'evaluacion' }: { open: boolean; onClose: () => void; modo?: 'evaluacion' | 'plan' } = $props();
	const esPlan = $derived(modo === 'plan');

	let personal = $state<Personal[]>([]);
	let cargando = $state(false);
	let elegido = $state('');
	const puedeAbrirFicha = $derived(hasPermiso('ver_rrhh_personal'));

	$effect(() => {
		if (!open) return;
		elegido = '';
		if (personal.length) return;
		cargando = true;
		const hoy = hoyLima();
		getPersonal(supabase)
			.then((l) => (personal = l.filter((p) => !p.fecha_cese || p.fecha_cese >= hoy)))
			.catch((err) => toast.error(`No se pudo cargar el personal. ${describeError(err)}`))
			.finally(() => (cargando = false));
	});

	const nombreP = (p: Personal) => [p.nombres, p.apellidos].filter(Boolean).join(' ') || p.nombre || `Código ${p.pin}`;
	const opciones = $derived(personal.map((p) => ({ value: String(p.id_personal), label: `${nombreP(p)}${p.numero_documento ? ` · ${p.numero_documento}` : ''}`, grupo: p.centro_costo?.nombre ?? 'Sin obra o área' })));
	const sel = $derived(personal.find((p) => String(p.id_personal) === elegido) ?? null);
	const areas = $derived.by(() => {
		if (!sel) return [] as string[];
		const nombres = [sel.centro_costo?.nombre, ...(sel.personal_obra ?? []).map((o) => o.centro_costo?.nombre)].filter((x): x is string => !!x);
		return [...new Set(nombres)];
	});
	const periodicidad = $derived(sel ? infoPeriodicidad((sel as Personal & { evaluacion_periodicidad?: Periodicidad | null }).evaluacion_periodicidad) : null);

	function evaluar() {
		if (!sel) return;
		onClose();
		void goto(esPlan ? `/rrhh/personal?ficha=${sel.id_personal}&seccion=plan` : `/rrhh/personal?ficha=${sel.id_personal}&seccion=cargo&evaluar=1`);
	}
</script>

{#if open}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4" transition:fade={{ duration: 120 }}>
		<button type="button" class="absolute inset-0 bg-slate-900/40" aria-label="Cerrar" onclick={onClose}></button>
		<div role="dialog" aria-modal="true" aria-labelledby="nueva-eval-titulo" class="relative w-full max-w-lg bg-white rounded-2xl shadow-xl" transition:scale={{ duration: 150, start: 0.96 }}>
			<div class="px-6 pt-5 pb-3 flex items-start gap-3">
				<span class="w-11 h-11 shrink-0 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center"><i class="fas fa-clipboard-check text-lg"></i></span>
				<div class="min-w-0 flex-1">
					<h2 id="nueva-eval-titulo" class="text-lg font-bold text-slate-800">{esPlan ? 'Nuevo plan de mejora' : 'Nueva evaluación'}</h2>
					<p class="text-sm text-slate-500">{esPlan ? 'Elige al trabajador; el plan se prepara en su ficha.' : 'Elige al trabajador; la evaluación se hace en su ficha.'}</p>
				</div>
				<button type="button" onclick={onClose} class="w-8 h-8 rounded-full text-slate-400 hover:bg-slate-100" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
			</div>
			<div class="px-6 pb-4 flex flex-col gap-4">
				<div class="flex flex-col gap-1">
					<label for="nueva-eval-trabajador" class="text-xs font-semibold text-slate-700">Trabajador<span class="text-orange-600"> *</span></label>
					<SelectConSaldo id="nueva-eval-trabajador" value={elegido} options={opciones} placeholder={cargando ? 'Cargando personal…' : 'Busca por nombre o DNI'} disabled={cargando} encabezadoNombre="Trabajador" onchange={(v) => (elegido = v)} />
				</div>
				{#if sel}
					<div class="rounded-xl border border-slate-100 bg-slate-50/60 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
						<div>
							<div class="text-xs text-slate-500">Cargo</div>
							<div class="font-semibold text-slate-800">{sel.cargo || 'Sin cargo registrado'}</div>
						</div>
						<div>
							<div class="text-xs text-slate-500">Evaluación periódica</div>
							<div class="font-semibold text-slate-800">{periodicidad ? periodicidad.label : 'No indicada en la ficha'}</div>
						</div>
						<div class="sm:col-span-2">
							<div class="text-xs text-slate-500">Obras o áreas donde está</div>
							{#if areas.length}
								<div class="flex flex-wrap gap-1.5 mt-1">{#each areas as a}<span class="text-xs font-medium px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">{a}</span>{/each}</div>
							{:else}
								<div class="font-semibold text-slate-800">Corporativo (sin obra asignada)</div>
							{/if}
						</div>
					</div>
				{/if}
				{#if !puedeAbrirFicha}
					<p class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Necesitas acceso a Personal para abrir la ficha.</p>
				{/if}
			</div>
			<div class="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
				<button type="button" onclick={onClose} class="h-10 px-4 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
				<button type="button" onclick={evaluar} disabled={!sel || !puedeAbrirFicha} class="h-10 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 flex items-center gap-2"><i class={`fas ${esPlan ? 'fa-bullseye' : 'fa-clipboard-check'}`}></i> {esPlan ? 'Abrir plan de mejora' : 'Evaluar'}</button>
			</div>
		</div>
	</div>
{/if}
