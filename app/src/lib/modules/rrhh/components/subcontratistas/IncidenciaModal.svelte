<script lang="ts">
	/** Registrar / editar una incidencia o penalidad de un contrato. */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ModalBase from './ModalBase.svelte';
	import { GRAVEDADES, TIPOS_INCIDENCIA, guardarIncidencia, simboloMoneda, type DatosIncidencia, type Incidencia, type Subcontrato } from '$lib/modules/rrhh/services/subcontratistas.service';

	let {
		open,
		incidencia = null,
		contratos,
		etiquetaContrato,
		hoy,
		usuario,
		onClose,
		onSaved
	}: {
		open: boolean;
		incidencia?: Incidencia | null;
		contratos: Subcontrato[];
		etiquetaContrato: (c: Subcontrato) => { label: string; detalle: string };
		hoy: string;
		usuario: string | null;
		onClose: () => void;
		onSaved: () => void;
	} = $props();

	const IN = 'h-10 w-full rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
	const nueva = (): DatosIncidencia => ({ id_subcontrato: 0, fecha: hoy, tipo: 'incidencia', gravedad: 'leve', descripcion: '', monto_penalidad: 0, estado: 'abierta', accion: '', fecha_cierre: null });
	let d = $state<DatosIncidencia>(nueva());
	let guardando = $state(false);
	$effect(() => {
		if (!open) return;
		if (incidencia) {
			const { id_incidencia: _i, created_at: _c, ...resto } = incidencia;
			d = { ...resto, accion: resto.accion ?? '' };
		} else d = nueva();
	});
	const opcionesContrato = $derived(contratos.filter((c) => c.estado !== 'baja' || c.id_subcontrato === d.id_subcontrato).map((c) => ({ value: String(c.id_subcontrato), ...etiquetaContrato(c) })));

	const simbolo = $derived(simboloMoneda(contratos.find((c) => c.id_subcontrato === d.id_subcontrato)?.moneda ?? 'PEN'));

	async function guardar() {
		guardando = true;
		try {
			await guardarIncidencia(supabase, { ...d, monto_penalidad: Number(d.monto_penalidad) || 0, fecha_cierre: d.estado === 'cerrada' ? d.fecha_cierre || hoy : null }, incidencia?.id_incidencia ?? null, usuario);
			toast.success(incidencia ? 'Incidencia actualizada.' : 'Incidencia registrada.');
			onSaved();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
</script>

<ModalBase {open} titulo={incidencia ? 'Editar incidencia' : 'Registrar incidencia'} icono="fa-triangle-exclamation" {guardando} {onClose} onGuardar={guardar}>
	<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Contrato *
		<SelectConSaldo options={opcionesContrato} value={d.id_subcontrato ? String(d.id_subcontrato) : ''} onchange={(v) => (d.id_subcontrato = Number(v))} placeholder="Elige el contrato" />
	</label>
	<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Fecha<input class={IN} type="date" bind:value={d.fecha} required /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Tipo
			<SelectConSaldo options={TIPOS_INCIDENCIA} value={d.tipo} onchange={(v) => (d.tipo = v as DatosIncidencia['tipo'])} />
		</label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Gravedad
			<SelectConSaldo options={GRAVEDADES.map((g) => ({ value: g.value, label: g.label }))} value={d.gravedad} onchange={(v) => (d.gravedad = v as DatosIncidencia['gravedad'])} />
		</label>
	</div>
	<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Descripción *<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="3" bind:value={d.descripcion} required></textarea></label>
	<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">{`Penalidad (${simbolo})`}<input class={IN} type="number" min="0" step="0.01" bind:value={d.monto_penalidad} /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Estado
			<SelectConSaldo options={[{ value: 'abierta', label: 'Abierta' }, { value: 'cerrada', label: 'Cerrada' }]} value={d.estado} onchange={(v) => (d.estado = v as 'abierta' | 'cerrada')} />
		</label>
		{#if d.estado === 'cerrada'}<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Fecha de cierre<input class={IN} type="date" bind:value={d.fecha_cierre} /></label>{/if}
	</div>
	<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Acción tomada<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="2" bind:value={d.accion}></textarea></label>
	<p class="text-[11px] text-slate-400">La penalidad se descuenta al registrar la valorización (campo "Penalidades a descontar").</p>
</ModalBase>
