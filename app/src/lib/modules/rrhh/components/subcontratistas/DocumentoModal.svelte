<script lang="ts">
	/** Subir / editar un documento del subcontratista (SCTR, póliza, carta fianza…) con su vencimiento. */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ModalBase from './ModalBase.svelte';
	import CampoArchivo from './CampoArchivo.svelte';
	import { TIPOS_DOCUMENTO, guardarDocumento, nombreSub, type DatosDocumento, type DocumentoSub, type Subcontratista, type Subcontrato } from '$lib/modules/rrhh/services/subcontratistas.service';

	let {
		open,
		documento = null,
		idSubcontratista = null,
		subcontratistas,
		contratos,
		etiquetaContrato,
		usuario,
		onClose,
		onSaved
	}: {
		open: boolean;
		documento?: DocumentoSub | null;
		idSubcontratista?: number | null;
		subcontratistas: Subcontratista[];
		contratos: Subcontrato[];
		etiquetaContrato: (c: Subcontrato) => { label: string; detalle: string };
		usuario: string | null;
		onClose: () => void;
		onSaved: () => void;
	} = $props();

	const IN = 'h-10 w-full rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
	const nuevo = (): DatosDocumento => ({ id_subcontratista: idSubcontratista ?? 0, id_subcontrato: null, tipo: 'sctr', nombre: '', archivo_url: null, fecha_emision: null, fecha_vencimiento: null });
	let d = $state<DatosDocumento>(nuevo());
	let guardando = $state(false);
	let subiendo = $state(false);
	$effect(() => {
		if (!open) return;
		if (documento) {
			const { id_documento: _i, created_at: _c, ...resto } = documento;
			d = { ...resto };
		} else d = nuevo();
	});
	const opcionesSub = $derived(subcontratistas.filter((s) => s.estado === 'activo' || s.id_subcontratista === d.id_subcontratista).map((s) => ({ value: String(s.id_subcontratista), label: nombreSub(s), detalle: s.especialidad })));
	const opcionesContrato = $derived([
		{ value: '', label: 'General (sin contrato)' },
		...contratos.filter((c) => c.id_subcontratista === d.id_subcontratista && c.estado !== 'baja').map((c) => ({ value: String(c.id_subcontrato), ...etiquetaContrato(c) }))
	]);
	const ruc = $derived(subcontratistas.find((s) => s.id_subcontratista === d.id_subcontratista)?.proveedor?.ruc ?? '');

	function elegirTipo(v: string) {
		const anterior = TIPOS_DOCUMENTO.find((t) => t.value === d.tipo)?.label;
		d.tipo = v as DatosDocumento['tipo'];
		if (!d.nombre || d.nombre === anterior) d.nombre = TIPOS_DOCUMENTO.find((t) => t.value === v)?.label ?? '';
	}

	async function guardar() {
		if (subiendo) return toast.error('Espera a que termine de subir el archivo.');
		guardando = true;
		try {
			await guardarDocumento(supabase, { ...d, fecha_emision: d.fecha_emision || null, fecha_vencimiento: d.fecha_vencimiento || null }, documento?.id_documento ?? null, usuario);
			toast.success(documento ? 'Documento actualizado.' : 'Documento registrado.');
			onSaved();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
</script>

<ModalBase {open} titulo={documento ? 'Editar documento' : 'Subir documento'} icono="fa-file-arrow-up" {guardando} {onClose} onGuardar={guardar}>
	<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">Subcontratista *
			<SelectConSaldo options={opcionesSub} value={d.id_subcontratista ? String(d.id_subcontratista) : ''} onchange={(v) => { d.id_subcontratista = Number(v); d.id_subcontrato = null; }} placeholder="Elige el subcontratista" />
		</label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Tipo
			<SelectConSaldo options={TIPOS_DOCUMENTO} value={d.tipo} onchange={elegirTipo} />
		</label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Contrato
			<SelectConSaldo options={opcionesContrato} value={d.id_subcontrato ? String(d.id_subcontrato) : ''} onchange={(v) => (d.id_subcontrato = v ? Number(v) : null)} />
		</label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">Nombre *<input class={IN} bind:value={d.nombre} maxlength="150" required /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Emisión<input class={IN} type="date" bind:value={d.fecha_emision} /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Vencimiento<input class={IN} type="date" bind:value={d.fecha_vencimiento} min={d.fecha_emision ?? undefined} /></label>
	</div>
	<div class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Archivo<CampoArchivo bind:url={d.archivo_url} {ruc} tipo={d.tipo} onSubiendo={(v) => (subiendo = v)} /></div>
</ModalBase>
