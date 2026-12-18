<script lang="ts">
	/** Evaluar el desempeño en obra de un subcontratista (4 criterios de 0 a 100; la nota es su promedio). */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ModalBase from './ModalBase.svelte';
	import {
		CRITERIOS_EVALUACION,
		guardarEvaluacionSub,
		nombreSub,
		puntajeEvaluacion,
		type DatosEvaluacionSub,
		type EvaluacionSub,
		type Subcontratista,
		type Subcontrato
	} from '$lib/modules/rrhh/services/subcontratistas.service';

	let {
		open,
		evaluacion = null,
		idSubcontratista = null,
		subcontratistas,
		contratos,
		etiquetaContrato,
		hoy,
		usuario,
		onClose,
		onSaved
	}: {
		open: boolean;
		evaluacion?: EvaluacionSub | null;
		idSubcontratista?: number | null;
		subcontratistas: Subcontratista[];
		contratos: Subcontrato[];
		etiquetaContrato: (c: Subcontrato) => { label: string; detalle: string };
		hoy: string;
		usuario: string | null;
		onClose: () => void;
		onSaved: () => void;
	} = $props();

	const IN = 'h-10 w-full rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
	const nueva = (): DatosEvaluacionSub => ({ id_subcontratista: idSubcontratista ?? 0, id_subcontrato: null, fecha: hoy, calidad: 80, plazo: 80, seguridad: 80, orden: 80, comentario: '', evaluador: usuario });
	let d = $state<DatosEvaluacionSub>(nueva());
	let guardando = $state(false);
	$effect(() => {
		if (!open) return;
		if (evaluacion) {
			const { id_evaluacion: _i, created_at: _c, puntaje: _p, ...resto } = evaluacion;
			d = { ...resto, comentario: resto.comentario ?? '' };
		} else d = nueva();
	});
	const opcionesSub = $derived(subcontratistas.filter((s) => s.estado === 'activo' || s.id_subcontratista === d.id_subcontratista).map((s) => ({ value: String(s.id_subcontratista), label: nombreSub(s), detalle: s.especialidad })));
	const opcionesContrato = $derived([
		{ value: '', label: 'General (sin contrato)' },
		...contratos.filter((c) => c.id_subcontratista === d.id_subcontratista && c.estado !== 'baja').map((c) => ({ value: String(c.id_subcontrato), ...etiquetaContrato(c) }))
	]);
	const nota = $derived(puntajeEvaluacion(d));
	const colorNota = (n: number) => (n >= 90 ? 'text-emerald-600' : n >= 75 ? 'text-blue-600' : n >= 60 ? 'text-amber-600' : 'text-rose-600');

	async function guardar() {
		guardando = true;
		try {
			await guardarEvaluacionSub(supabase, { ...d, calidad: Number(d.calidad), plazo: Number(d.plazo), seguridad: Number(d.seguridad), orden: Number(d.orden) }, evaluacion?.id_evaluacion ?? null);
			toast.success(evaluacion ? 'Evaluación actualizada.' : 'Evaluación registrada.');
			onSaved();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
</script>

<ModalBase {open} titulo={evaluacion ? 'Editar evaluación' : 'Evaluar desempeño en obra'} icono="fa-star-half-stroke" {guardando} {onClose} onGuardar={guardar}>
	<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">Subcontratista *
			<SelectConSaldo options={opcionesSub} value={d.id_subcontratista ? String(d.id_subcontratista) : ''} onchange={(v) => { d.id_subcontratista = Number(v); d.id_subcontrato = null; }} placeholder="Elige el subcontratista" />
		</label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Contrato
			<SelectConSaldo options={opcionesContrato} value={d.id_subcontrato ? String(d.id_subcontrato) : ''} onchange={(v) => (d.id_subcontrato = v ? Number(v) : null)} />
		</label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Fecha<input class={IN} type="date" bind:value={d.fecha} required /></label>
	</div>
	<div class="flex flex-col gap-3">
		{#each CRITERIOS_EVALUACION as c}
			<div class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 items-center">
				<div class="min-w-0"><div class="text-sm font-semibold text-slate-700">{c.label}</div><div class="text-[11px] text-slate-400">{c.descripcion}</div></div>
				<input type="number" min="0" max="100" bind:value={d[c.key]} class="h-9 w-20 rounded-lg border border-slate-200 px-2 text-sm text-right tabular-nums" aria-label={c.label} />
				<input type="range" min="0" max="100" bind:value={d[c.key]} class="col-span-2 accent-blue-600" aria-label={`${c.label} (deslizador)`} />
			</div>
		{/each}
	</div>
	<div class="rounded-xl bg-slate-50 px-4 py-3 flex items-center justify-between"><span class="text-sm font-semibold text-slate-600">Nota final (promedio)</span><span class={`text-2xl font-extrabold ${colorNota(nota)}`}>{nota}<span class="text-sm text-slate-400">/100</span></span></div>
	<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Comentario<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="2" bind:value={d.comentario}></textarea></label>
</ModalBase>
