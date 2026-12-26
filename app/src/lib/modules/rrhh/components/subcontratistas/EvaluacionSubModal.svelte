<script lang="ts">
	/**
	 * Evaluación de desempeño de un subcontratista por ámbito del servicio (pedido 26/12/2026, con imágenes):
	 * Obra, Consultoría o Corporativo, cada uno con sus criterios y ponderación; la nota es el promedio ponderado.
	 */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ModalBase from './ModalBase.svelte';
	import {
		AMBITOS_EVAL,
		ambitoDeArea,
		ambitoEval,
		areaDeContrato,
		criteriosIniciales,
		desempenoDe,
		guardarEvaluacionSub,
		nombreSub,
		notaPonderada,
		type AmbitoEval,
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

	const IN = 'h-10 w-full rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';
	const nueva = (): DatosEvaluacionSub => ({
		id_subcontratista: idSubcontratista ?? 0, id_subcontrato: null, fecha: hoy, ambito: 'obra', criterios: criteriosIniciales('obra'),
		calidad: null, plazo: null, seguridad: null, orden: null, comentario: '', evaluador: usuario
	});
	let d = $state<DatosEvaluacionSub>(nueva());
	let guardando = $state(false);
	$effect(() => {
		if (!open) return;
		if (evaluacion) {
			const { id_evaluacion: _i, created_at: _c, puntaje: _p, ...resto } = evaluacion;
			// Una evaluación anterior (solo los 4 criterios) se abre como Obra con esas notas.
			const previos = resto.criterios?.length
				? resto.criterios
				: (['calidad', 'plazo', 'seguridad', 'orden'] as const).filter((k) => resto[k] != null).map((k) => ({ clave: k, nombre: k, peso: 0, puntaje: resto[k]! }));
			const ambito = resto.ambito ?? 'obra';
			d = { ...resto, ambito, criterios: criteriosIniciales(ambito, previos), comentario: resto.comentario ?? '' };
		} else d = nueva();
	});

	const opcionesSub = $derived(subcontratistas.filter((s) => s.estado === 'activo' || s.id_subcontratista === d.id_subcontratista).map((s) => ({ value: String(s.id_subcontratista), label: nombreSub(s), detalle: s.especialidad })));
	const opcionesContrato = $derived([
		{ value: '', label: 'General (sin contrato)' },
		...contratos.filter((c) => c.id_subcontratista === d.id_subcontratista && c.estado !== 'baja').map((c) => ({ value: String(c.id_subcontrato), ...etiquetaContrato(c) }))
	]);
	const info = $derived(ambitoEval(d.ambito));
	const totalPesos = $derived(d.criterios.reduce((t, c) => t + c.peso, 0));
	const nota = $derived(notaPonderada(d.criterios));
	const desempeno = $derived(desempenoDe(nota));
	const icono = (clave: string) => info.criterios.find((c) => c.clave === clave);

	function elegirAmbito(a: AmbitoEval) {
		if (a === d.ambito) return;
		d.criterios = criteriosIniciales(a, d.criterios);
		d.ambito = a;
	}
	function elegirContrato(v: string) {
		d.id_subcontrato = v ? Number(v) : null;
		// El ámbito se sugiere por el área del contrato (Obra, Consultoría o Corporativo); se puede cambiar.
		const c = contratos.find((x) => x.id_subcontrato === d.id_subcontrato);
		if (c) elegirAmbito(ambitoDeArea(areaDeContrato(c)));
	}
	const limitar = (v: unknown) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));

	async function guardar() {
		guardando = true;
		try {
			await guardarEvaluacionSub(supabase, $state.snapshot(d) as DatosEvaluacionSub, evaluacion?.id_evaluacion ?? null);
			toast.success(evaluacion ? 'Evaluación actualizada.' : 'Evaluación registrada.');
			onSaved();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
</script>

<ModalBase {open} titulo={evaluacion ? 'Editar evaluación de desempeño' : 'Evaluación de Desempeño de Subcontratista'} icono="fa-star" ancho="max-w-4xl" {guardando} {onClose} onGuardar={guardar}>
	<div class="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-3">
		<label class={LB}>Subcontratista *
			<SelectConSaldo options={opcionesSub} value={d.id_subcontratista ? String(d.id_subcontratista) : ''} onchange={(v) => { d.id_subcontratista = Number(v); d.id_subcontrato = null; }} placeholder="Elige el subcontratista" />
		</label>
		<div class={LB}>
			<span>Ámbito del servicio *</span>
			<div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Ámbito del servicio">
				{#each AMBITOS_EVAL as a}
					<button type="button" role="radio" aria-checked={d.ambito === a.value} onclick={() => elegirAmbito(a.value)}
						class={`h-10 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${d.ambito === a.value ? 'border-blue-500 bg-blue-50 text-blue-700 ring-1 ring-blue-500' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
						<i class={`fas ${a.icono}`}></i><span class="truncate">{a.label}</span>
					</button>
				{/each}
			</div>
		</div>
		<label class={LB}>Contrato
			<SelectConSaldo options={opcionesContrato} value={d.id_subcontrato ? String(d.id_subcontrato) : ''} onchange={elegirContrato} />
		</label>
		<div class="grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
			<label class={LB}>Periodo de evaluación<input class={IN} type="date" bind:value={d.fecha} required /></label>
			<div class="h-10 flex items-center gap-2 text-xs text-slate-500">Ponderación total <span class={`px-2.5 py-1.5 rounded-lg font-bold text-sm ${totalPesos === 100 ? 'bg-slate-100 text-slate-800' : 'bg-rose-50 text-rose-700'}`}>{totalPesos}%</span></div>
		</div>
	</div>

	{#if info.aviso}
		{@const [titulo, ...resto] = info.aviso.split(':')}
		<div class="shrink-0 rounded-xl bg-blue-50/70 border border-blue-100 px-3 py-2 text-xs text-slate-600 flex items-start gap-2"><i class={`fas ${info.icono} text-blue-600 mt-0.5`}></i><span><b class="text-slate-800">{titulo}:</b>{resto.join(':')}</span></div>
	{/if}

	<div class="shrink-0 rounded-xl border border-slate-100 overflow-hidden">
		<div class="hidden sm:grid grid-cols-[minmax(0,1.6fr)_5.5rem_minmax(0,1.4fr)] gap-3 bg-blue-50 px-3 py-2 text-xs font-bold text-slate-700"><span>Criterio de evaluación</span><span class="text-center">Ponderación</span><span class="text-center">Calificación</span></div>
		{#each d.criterios as c, i (c.clave)}
			{@const def = icono(c.clave)}
			<div class="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.6fr)_5.5rem_minmax(0,1.4fr)] gap-x-3 gap-y-1.5 items-center px-3 py-2 border-t border-slate-100 first:border-t-0">
				<div class="min-w-0 flex items-start gap-2.5">
					{#if info.aviso && def}<i class={`fas ${def.icono} text-slate-400 w-5 text-center mt-1`}></i>{/if}
					<div class="min-w-0"><div class="text-sm font-semibold text-slate-800">{c.nombre}</div><div class="text-[11px] text-slate-500">{def?.descripcion ?? ''}</div></div>
				</div>
				<span class="justify-self-end sm:justify-self-center px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-xs font-bold tabular-nums">{c.peso}%</span>
				<div class="col-span-2 sm:col-span-1 flex items-center gap-3">
					<input type="range" min="0" max="100" step="1" bind:value={d.criterios[i].puntaje} class="flex-1 accent-blue-600" aria-label={`${c.nombre} (deslizador)`} />
					<input type="number" min="0" max="100" step="1" bind:value={d.criterios[i].puntaje} onblur={() => (d.criterios[i].puntaje = limitar(d.criterios[i].puntaje))} class="h-9 w-16 rounded-lg border border-slate-200 px-2 text-sm text-right tabular-nums" aria-label={c.nombre} />
				</div>
			</div>
		{/each}
	</div>

	<label class={LB}>Observaciones / Compromisos de mejora<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal" rows="2" placeholder="Escribe un comentario..." bind:value={d.comentario}></textarea></label>

	<div class="shrink-0 rounded-xl bg-blue-50/60 border border-blue-100 px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
		<span class="text-sm font-bold text-slate-800">Nota final <span class="font-normal text-slate-500">(promedio ponderado)</span></span>
		<span class="ml-auto px-3 py-1 rounded-lg bg-blue-100/70 text-2xl font-extrabold text-blue-700 tabular-nums">{nota}<span class="text-sm font-semibold text-slate-500">/100</span></span>
		<span class={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm font-semibold ${desempeno.clase}`}><i class="fas fa-circle-check"></i>Desempeño: {desempeno.texto}</span>
	</div>
</ModalBase>
