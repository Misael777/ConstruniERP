<script lang="ts">
	/** Nuevo / editar subcontratista: empresa (proveedor existente o nuevo) + ficha RR. HH. */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import InputConLista from '$lib/shared/components/InputConLista.svelte';
	import { BANCOS } from '$lib/modules/personal/services/personalDocumentos.service';
	import { VENDEDOR_SUBCONTRATISTA } from '$lib/modules/centro-costos/services/centroCostos.service';
	import ModalBase from './ModalBase.svelte';
	import SubirImagenCuenta from '$lib/components/ui/SubirImagenCuenta.svelte';
	import { ESPECIALIDADES_SUB, guardarSubcontratista, type ProveedorBase, type Subcontratista } from '$lib/modules/rrhh/services/subcontratistas.service';

	let {
		open,
		sub = null,
		proveedores,
		ocupados,
		usuario,
		onClose,
		onSaved
	}: {
		open: boolean;
		sub?: Subcontratista | null;
		proveedores: ProveedorBase[];
		/** Proveedores que ya son subcontratistas (no se pueden elegir de nuevo). */
		ocupados: Set<number>;
		usuario: string | null;
		onClose: () => void;
		/** Recibe el id del subcontratista guardado. */
		onSaved: (id: number) => void;
	} = $props();

	const IN = 'h-10 w-full rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
	const vacioProv = () => ({ razon_social: '', ruc: '', contacto: '', telefono: '', email: '', banco: '', cci: '', cuenta_banco: '' });
	let modo = $state<'existente' | 'nuevo'>('nuevo');
	let idProveedor = $state('');
	let prov = $state<ReturnType<typeof vacioProv> & { logo_url?: string | null }>(vacioProv());
	// Ticket #197: imagen del subcontratista (es el logo de su proveedor, el mismo de Finanzas → Proveedores).
	let logoUrl = $state<string | null>(null);
	let ficha = $state({ especialidad: '', representante: '', representante_dni: '', direccion: '', observacion: '' });
	let guardando = $state(false);
	/** Cambiar el "Producto y Servicio" de un proveedor que ya tenía otro (por defecto se respeta). */
	let clasificar = $state(false);

	const deProveedor = (p: ProveedorBase) => ({
		razon_social: p.razon_social ?? '',
		ruc: p.ruc ?? '',
		contacto: p.contacto ?? '',
		telefono: p.telefono ?? '',
		email: p.email ?? '',
		banco: p.banco ?? '',
		cci: p.cci ?? '',
		cuenta_banco: p.cuenta_banco ?? ''
	});

	$effect(() => {
		if (!open) return;
		clasificar = false;
		if (sub) {
			modo = 'existente';
			idProveedor = String(sub.id_proveedor);
			prov = sub.proveedor ? deProveedor(sub.proveedor) : vacioProv();
			logoUrl = sub.proveedor?.logo_url ?? null;
			ficha = { especialidad: sub.especialidad, representante: sub.representante ?? '', representante_dni: sub.representante_dni ?? '', direccion: sub.direccion ?? '', observacion: sub.observacion ?? '' };
		} else {
			modo = 'nuevo';
			idProveedor = '';
			prov = vacioProv();
			logoUrl = null;
			ficha = { especialidad: '', representante: '', representante_dni: '', direccion: '', observacion: '' };
		}
	});

	const opcionesProveedor = $derived(
		proveedores
			.filter((p) => !ocupados.has(p.id_proveedor) || p.id_proveedor === sub?.id_proveedor)
			.map((p) => ({ value: String(p.id_proveedor), label: p.razon_social, detalle: p.ruc ? `RUC ${p.ruc}` : 'Sin RUC' }))
	);
	/** "Producto y Servicio" actual del proveedor, si es otro distinto al de subcontratistas. */
	const otroServicio = $derived.by(() => {
		if (modo !== 'existente' || !idProveedor) return '';
		const v = (proveedores.find((p) => String(p.id_proveedor) === idProveedor) ?? sub?.proveedor)?.vendedor?.trim() ?? '';
		return v === VENDEDOR_SUBCONTRATISTA ? '' : v;
	});
	const opcionesEspecialidad = ESPECIALIDADES_SUB.map((e) => ({ value: e, label: e }));
	/** Ticket #178: el RUC escrito como empresa nueva ya es de un proveedor registrado. */
	const yaRegistrado = $derived.by(() => {
		const ruc = prov.ruc.trim();
		if (sub || modo !== 'nuevo' || ruc.length !== 11) return null;
		return proveedores.find((p) => p.ruc?.trim() === ruc) ?? null;
	});
	function usarRegistrado() {
		if (!yaRegistrado) return;
		modo = 'existente';
		elegirProveedor(String(yaRegistrado.id_proveedor));
	}

	function elegirProveedor(v: string) {
		clasificar = false;
		idProveedor = v;
		const p = proveedores.find((x) => String(x.id_proveedor) === v);
		prov = p ? deProveedor(p) : vacioProv();
		logoUrl = p?.logo_url ?? null;
	}

	async function guardar() {
		if (modo === 'existente' && !idProveedor) return toast.error('Elige el proveedor.');
		guardando = true;
		try {
			const id = await guardarSubcontratista(supabase, { id: sub?.id_subcontratista, idProveedor: modo === 'existente' ? Number(idProveedor) : null, proveedor: prov, ficha, clasificar, usuario });
			toast.success(sub ? 'Subcontratista actualizado.' : 'Subcontratista registrado.');
			onSaved(id);
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
</script>

<ModalBase {open} titulo={sub ? 'Editar subcontratista' : 'Nuevo subcontratista'} icono="fa-helmet-safety" {guardando} {onClose} onGuardar={guardar}>
	{#if !sub}
		<div class="grid grid-cols-2 rounded-xl border border-slate-200 overflow-hidden h-10 text-sm font-semibold">
			<button type="button" onclick={() => { modo = 'nuevo'; idProveedor = ''; prov = vacioProv(); }} class={modo === 'nuevo' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}>Empresa nueva</button>
			<button type="button" onclick={() => (modo = 'existente')} class={modo === 'existente' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}>Elegir de Proveedores</button>
		</div>
	{/if}
	{#if modo === 'existente' && !sub}
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Proveedor
			<SelectConSaldo options={opcionesProveedor} value={idProveedor} onchange={elegirProveedor} placeholder="Busca por razón social o RUC" />
		</label>
	{/if}

	<fieldset class="grid grid-cols-1 sm:grid-cols-2 gap-3" disabled={modo === 'existente' && !idProveedor}>
		<div class="text-xs font-bold text-slate-800 mb-2 col-span-full">Datos de la empresa</div>
		<div class="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">
			<span>Imagen (logo o foto)</span>
			<SubirImagenCuenta
				imagen={logoUrl}
				tipo="proveedor"
				nombre={prov.razon_social || prov.ruc}
				etiqueta="logo"
				carpeta="Proveedores"
				disabled={guardando}
				onchange={(url) => {
					logoUrl = url;
					prov.logo_url = url;
				}}
			/>
		</div>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">Razón social *<input class={IN} bind:value={prov.razon_social} maxlength="200" required /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">RUC<input class={IN} bind:value={prov.ruc} inputmode="numeric" maxlength="11" placeholder="11 dígitos" /></label>
		{#if yaRegistrado}
			<div class="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex flex-wrap items-center gap-2" role="status">
				{#if ocupados.has(yaRegistrado.id_proveedor)}
					<span class="flex-1 min-w-[12rem]"><i class="fas fa-circle-info mr-1"></i>«{yaRegistrado.razon_social.trim()}» ya es subcontratista: búscalo en la lista.</span>
				{:else}
					<span class="flex-1 min-w-[12rem]"><i class="fas fa-circle-info mr-1"></i>Este RUC ya es del proveedor «{yaRegistrado.razon_social.trim()}». Regístralo como subcontratista con sus datos.</span>
					<button type="button" onclick={usarRegistrado} class="h-8 px-3 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700">Usar este proveedor</button>
				{/if}
			</div>
		{/if}
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Especialidad *
			<SelectConSaldo options={opcionesEspecialidad} value={ficha.especialidad} onchange={(v) => (ficha.especialidad = v)} placeholder="Elige la especialidad" />
		</label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Representante legal<input class={IN} bind:value={ficha.representante} maxlength="150" /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">DNI del representante<input class={IN} bind:value={ficha.representante_dni} inputmode="numeric" maxlength="15" /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Contacto<input class={IN} bind:value={prov.contacto} maxlength="100" /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Teléfono<input class={IN} bind:value={prov.telefono} maxlength="20" /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Correo<input class={IN} type="email" bind:value={prov.email} maxlength="100" /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Dirección<input class={IN} bind:value={ficha.direccion} maxlength="250" /></label>
		<div class="text-xs font-bold text-slate-800 mt-2 col-span-full">Datos bancarios</div>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">Banco<InputConLista bind:value={prov.banco} opciones={BANCOS} maxlength={100} placeholder="Elige o escribe el banco" ariaLabel="Banco" disabled={modo === 'existente' && !idProveedor} class={IN} /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600">N° de cuenta<input class={IN} bind:value={prov.cuenta_banco} maxlength="50" /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">CCI<input class={IN} bind:value={prov.cci} maxlength="30" /></label>
		<label class="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">Observaciones<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="2" bind:value={ficha.observacion}></textarea></label>
	</fieldset>
	{#if otroServicio}
		<label class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
			<input type="checkbox" bind:checked={clasificar} class="mt-0.5" />
			<span>En Proveedores figura como <b>{otroServicio}</b>. Marca esta casilla para cambiarlo a <b>{VENDEDOR_SUBCONTRATISTA}</b> y que aparezca como Subcontratista en Transacciones.</span>
		</label>
	{/if}
	{#if modo === 'existente'}<p class="text-[11px] text-slate-400">Los datos de empresa y banco se guardan también en Proveedores.</p>{/if}
</ModalBase>
