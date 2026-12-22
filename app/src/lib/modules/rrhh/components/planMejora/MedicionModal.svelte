<script lang="ts">
	/** Registrar el avance (medición) de un objetivo aprobado: fecha, valor, comentario y evidencia (PDF o imagen). */
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { subirArchivoPersonal } from '$lib/modules/personal/services/personalDocumentos.service';
	import { avanceDe, conUnidad, registrarMedicion, valorActual, type Objetivo } from '$lib/modules/rrhh/services/planMejora.service';

	let {
		objetivo,
		hoy,
		documento,
		onListo,
		onClose
	}: {
		objetivo: Objetivo | null;
		hoy: string;
		/** DNI del trabajador (nombre del archivo de evidencia). */
		documento: string;
		onListo: () => unknown;
		onClose: () => void;
	} = $props();

	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';
	let fecha = $state('');
	let valor = $state<number | null>(null);
	let comentario = $state('');
	let evidencia = $state<string | null>(null);
	let subiendo = $state(false);
	let guardando = $state(false);
	$effect(() => {
		if (!objetivo) return;
		fecha = hoy > objetivo.fecha_limite ? objetivo.fecha_limite : hoy;
		valor = null;
		comentario = '';
		evidencia = null;
	});
	/** Si ya hay una medición en esa fecha, se corrige (la base guarda una por fecha). */
	const existente = $derived(objetivo?.mediciones.find((m) => m.fecha === fecha) ?? null);
	const avance = $derived(objetivo && valor != null && String(valor) !== '' ? avanceDe(Number(valor), objetivo.valor_inicial, objetivo.meta) : null);

	async function subir(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const archivo = input.files?.[0];
		input.value = '';
		if (!archivo) return;
		if (archivo.size > 20 * 1024 * 1024) return void toast.error('El archivo pesa más de 20 MB.');
		subiendo = true;
		try {
			evidencia = await subirArchivoPersonal(archivo, documento, 'evidencia');
		} catch (err) {
			toast.error(`No se pudo subir la evidencia. ${describeError(err)}`);
		} finally {
			subiendo = false;
		}
	}
	async function guardar() {
		if (!objetivo?.id_objetivo) return;
		if (subiendo) return void toast.error('Espera a que termine de subir la evidencia.');
		if (!fecha) return void toast.error('Indica la fecha de la medición.');
		if (fecha < objetivo.fecha_inicio || fecha > hoy) return void toast.error('La fecha debe estar entre el inicio del objetivo y hoy.');
		if (valor == null || String(valor) === '' || !(Number(valor) >= 0)) return void toast.error('Ingresa el valor medido.');
		guardando = true;
		try {
			await registrarMedicion(supabase, { id_objetivo: objetivo.id_objetivo, fecha, valor: Number(valor), comentario, evidencia_url: evidencia });
			toast.success(existente ? 'Avance corregido.' : 'Avance registrado.');
			await onListo();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
</script>

<ModalBase open={!!objetivo} titulo="Registrar avance" icono="fa-chart-line" ancho="max-w-lg" {guardando} textoGuardar={existente ? 'Corregir avance' : 'Registrar avance'} {onClose} onGuardar={guardar}>
	{#if objetivo}
		<div class="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5">
			<div class="text-sm font-bold text-slate-800">{objetivo.objetivo}</div>
			<div class="text-[11px] text-slate-500">{objetivo.indicador} · Al inicio {conUnidad(objetivo.valor_inicial, objetivo.unidad)} · Actual {conUnidad(valorActual(objetivo), objetivo.unidad)} · Meta {conUnidad(objetivo.meta, objetivo.unidad)}</div>
		</div>
		<div class="grid grid-cols-2 gap-3">
			<label class={LB}>Fecha *<input class={IN} type="date" bind:value={fecha} min={objetivo.fecha_inicio} max={hoy} /></label>
			<label class={LB}>Valor medido{objetivo.unidad ? ` (${objetivo.unidad})` : ''} *<input class={`${IN} tabular-nums`} type="number" min="0" step="0.01" bind:value={valor} /></label>
		</div>
		{#if existente}<p class="text-[11px] text-amber-700"><i class="fas fa-circle-info mr-1"></i>Ya hay un avance del {fecha.split('-').reverse().join('/')} ({conUnidad(existente.valor, objetivo.unidad)}): se corregirá.</p>{/if}
		{#if avance != null}
			<div class="flex items-center gap-2 text-xs"><span class="text-slate-500">Avance con este valor</span><div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-blue-600" style:width={`${avance}%`}></div></div><b class="tabular-nums">{avance}%</b></div>
		{/if}
		<label class={LB}>Comentario<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal" rows="2" maxlength="500" bind:value={comentario} placeholder="Qué se revisó o qué cambió (opcional)"></textarea></label>
		<div class={LB}>
			<span>Evidencia</span>
			{#if evidencia}
				<div class="flex items-center gap-2 text-sm"><a href={evidencia} target="_blank" rel="noopener noreferrer" class="text-blue-600 hover:underline"><i class="fas fa-paperclip mr-1"></i>Ver archivo</a><button type="button" onclick={() => (evidencia = null)} class="text-slate-400 hover:text-rose-600" aria-label="Quitar evidencia"><i class="fas fa-xmark"></i></button></div>
			{:else}
				<label class={`h-10 rounded-xl border border-dashed border-blue-300 text-blue-700 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer hover:bg-blue-50 ${subiendo ? 'opacity-60 pointer-events-none' : ''}`}>
					{#if subiendo}<i class="fas fa-spinner fa-spin"></i>Subiendo…{:else}<i class="fas fa-upload"></i>Adjuntar PDF o imagen{/if}
					<input type="file" accept=".pdf,image/*" class="hidden" onchange={subir} />
				</label>
				{#if existente?.evidencia_url}<span class="text-[10px] font-normal text-slate-400">Si no adjuntas otra, se conserva la evidencia que ya tenía.</span>{/if}
			{/if}
		</div>
	{/if}
</ModalBase>
