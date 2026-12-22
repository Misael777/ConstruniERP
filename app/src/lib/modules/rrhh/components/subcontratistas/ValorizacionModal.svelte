<script lang="ts">
	/**
	 * Nueva / editar valorización de un contrato. El neto se calcula con el adelanto y la retención del contrato. Queda
	 * siempre "pendiente": aprobar, observar y pagar son acciones aparte (aprobar_subcontratistas).
	 */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ModalBase from './ModalBase.svelte';
	import CampoArchivo from './CampoArchivo.svelte';
	import {
		calcularValorizacion,
		fmtMonto,
		guardarValorizacion,
		simboloMoneda,
		siguienteNumeroValorizacion,
		type DatosValorizacion,
		type Subcontrato,
		type Valorizacion
	} from '$lib/modules/rrhh/services/subcontratistas.service';

	let {
		open,
		valorizacion = null,
		idContrato = null,
		contratos,
		valorizaciones,
		etiquetaContrato,
		rucDeContrato,
		hoy,
		usuario,
		onClose,
		onSaved
	}: {
		open: boolean;
		valorizacion?: Valorizacion | null;
		idContrato?: number | null;
		contratos: Subcontrato[];
		valorizaciones: Valorizacion[];
		etiquetaContrato: (c: Subcontrato) => { label: string; detalle: string };
		rucDeContrato: (id: number) => string;
		hoy: string;
		usuario: string | null;
		onClose: () => void;
		onSaved: () => void;
	} = $props();

	const IN = 'h-10 w-full rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
	const nueva = (id: number | null): DatosValorizacion => ({
		id_subcontrato: id ?? 0,
		numero: id ? siguienteNumeroValorizacion(valorizaciones, id) : 1,
		fecha: hoy,
		periodo_inicio: null,
		periodo_fin: null,
		avance_pct: null,
		monto_bruto: 0,
		amortizacion: 0,
		retencion: 0,
		penalidad: 0,
		monto_neto: 0,
		observacion: '',
		archivo_url: null
	});
	let d = $state<DatosValorizacion>(nueva(null));
	let guardando = $state(false);
	let subiendo = $state(false);

	$effect(() => {
		if (!open) return;
		if (valorizacion) {
			const v = valorizacion;
			d = {
				id_subcontrato: v.id_subcontrato,
				numero: v.numero,
				fecha: v.fecha,
				periodo_inicio: v.periodo_inicio,
				periodo_fin: v.periodo_fin,
				avance_pct: v.avance_pct,
				monto_bruto: v.monto_bruto,
				amortizacion: v.amortizacion,
				retencion: v.retencion,
				penalidad: v.penalidad,
				monto_neto: v.monto_neto,
				observacion: v.observacion ?? '',
				archivo_url: v.archivo_url
			};
		} else d = nueva(idContrato);
	});

	const contrato = $derived(contratos.find((c) => c.id_subcontrato === d.id_subcontrato) ?? null);
	const opcionesContrato = $derived(contratos.filter((c) => c.estado !== 'baja').map((c) => ({ value: String(c.id_subcontrato), ...etiquetaContrato(c) })));
	const calculo = $derived(contrato ? calcularValorizacion(Number(d.monto_bruto), contrato, Number(d.penalidad)) : null);
	const yaValorizado = $derived(
		contrato ? valorizaciones.filter((v) => v.id_subcontrato === contrato.id_subcontrato && v.id_valorizacion !== valorizacion?.id_valorizacion && v.estado !== 'observada').reduce((t, v) => t + v.monto_bruto, 0) : 0
	);
	const fmt = (n: number) => fmtMonto(n, contrato?.moneda);
	const saldo = $derived(contrato ? contrato.monto - yaValorizado - (Number(d.monto_bruto) || 0) : 0);

	function elegirContrato(v: string) {
		d.id_subcontrato = Number(v);
		if (!valorizacion) d.numero = siguienteNumeroValorizacion(valorizaciones, Number(v));
	}

	async function guardar() {
		if (subiendo) return toast.error('Espera a que termine de subir el archivo.');
		if (!calculo) return toast.error('Elige el contrato.');
		guardando = true;
		try {
			await guardarValorizacion(
				supabase,
				{
					...d,
					numero: Number(d.numero),
					monto_bruto: Number(d.monto_bruto) || 0,
					avance_pct: d.avance_pct === null || (d.avance_pct as unknown) === '' ? null : Number(d.avance_pct),
					amortizacion: calculo.amortizacion,
					retencion: calculo.retencion,
					penalidad: calculo.penalidad,
					monto_neto: calculo.neto,
					periodo_inicio: d.periodo_inicio || null,
					periodo_fin: d.periodo_fin || null
				},
				valorizacion?.id_valorizacion ?? null,
				usuario
			);
			toast.success(valorizacion?.estado === 'observada' ? 'Valorización corregida: queda pendiente de aprobación.' : valorizacion ? 'Valorización actualizada.' : 'Valorización registrada: queda pendiente de aprobación.');
			onSaved();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
</script>

<ModalBase {open} titulo={valorizacion ? `Editar valorización N° ${valorizacion.numero}` : 'Registrar valorización'} icono="fa-file-invoice-dollar" ancho="max-w-3xl" {guardando} {onClose} onGuardar={guardar}>
	{#if valorizacion?.estado === 'observada' && valorizacion.comentario_revision}
		<div class="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"><b>Observada{valorizacion.revisado_por ? ` por ${valorizacion.revisado_por}` : ''}:</b> {valorizacion.comentario_revision}</div>
	{/if}
	<div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-3">Contrato *
			<SelectConSaldo options={opcionesContrato} value={d.id_subcontrato ? String(d.id_subcontrato) : ''} onchange={elegirContrato} placeholder="Elige el contrato" disabled={!!valorizacion} />
		</label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">N°<input class={IN} type="number" min="1" bind:value={d.numero} /></label>
	</div>
	{#if contrato}
		<div class="grid grid-cols-3 gap-2 text-[11px]">
			<div class="rounded-xl bg-slate-50 px-3 py-2"><div class="text-slate-400">Valor del contrato</div><b class="text-slate-700">{fmt(contrato.monto)}</b></div>
			<div class="rounded-xl bg-slate-50 px-3 py-2"><div class="text-slate-400">Ya valorizado</div><b class="text-slate-700">{fmt(yaValorizado)}</b></div>
			<div class="rounded-xl bg-slate-50 px-3 py-2"><div class="text-slate-400">Saldo por valorizar</div><b class={saldo < 0 ? 'text-rose-600' : 'text-slate-700'}>{fmt(saldo)}</b></div>
		</div>
		{#if saldo < -0.005}<p class="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"><i class="fas fa-triangle-exclamation mr-1"></i>Con este monto se supera el valor del contrato en {fmt(-saldo)}. Revísalo antes de registrar.</p>{/if}
	{/if}
	<div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Fecha<input class={IN} type="date" bind:value={d.fecha} required /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Periodo desde<input class={IN} type="date" bind:value={d.periodo_inicio} /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Periodo hasta<input class={IN} type="date" bind:value={d.periodo_fin} min={d.periodo_inicio ?? undefined} /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Avance (%)<input class={IN} type="number" min="0" max="100" step="0.01" bind:value={d.avance_pct} /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600 col-span-2">{`Monto valorizado bruto${contrato ? ` (${simboloMoneda(contrato.moneda)}${contrato.incluye_igv ? ', con IGV' : ''})` : ''} *`}<input class={IN} type="number" min="0" step="0.01" bind:value={d.monto_bruto} /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600 col-span-2">Penalidades a descontar<input class={IN} type="number" min="0" step="0.01" bind:value={d.penalidad} /></label>
	</div>
	{#if calculo && contrato}
		<div class="rounded-xl border border-slate-100 divide-y divide-slate-100 text-sm">
			<div class="flex justify-between px-3 py-1.5"><span class="text-slate-500">Monto valorizado</span><span class="tabular-nums">{fmt(Number(d.monto_bruto) || 0)}</span></div>
			<div class="flex justify-between px-3 py-1.5"><span class="text-slate-500">− Amortización de adelanto ({contrato.amortizar_adelanto === false ? 'no se amortiza por valorización' : `${contrato.adelanto_pct}%`})</span><span class="tabular-nums">{fmt(calculo.amortizacion)}</span></div>
			<div class="flex justify-between px-3 py-1.5"><span class="text-slate-500">− Retención de garantía ({contrato.retencion_pct}%)</span><span class="tabular-nums">{fmt(calculo.retencion)}</span></div>
			<div class="flex justify-between px-3 py-1.5"><span class="text-slate-500">− Penalidades</span><span class="tabular-nums">{fmt(calculo.penalidad)}</span></div>
			<div class="flex justify-between px-3 py-2 bg-blue-50/60 font-bold"><span class="text-blue-800">Neto a pagar</span><span class="tabular-nums text-blue-800">{fmt(calculo.neto)}</span></div>
		</div>
	{/if}
	<div class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Sustento (PDF)<CampoArchivo bind:url={d.archivo_url} ruc={d.id_subcontrato ? rucDeContrato(d.id_subcontrato) : ''} tipo="valorizacion" onSubiendo={(v) => (subiendo = v)} /></div>
	<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Observaciones<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="2" bind:value={d.observacion}></textarea></label>
</ModalBase>
