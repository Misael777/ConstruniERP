<script lang="ts">
	/** Planificación Financiera → Gastos: registrar o editar un gasto fijo escrito a mano (software, servicios,
	 * alquileres, gestión de obra u otros). Los sueldos no van aquí: salen de Personal. */
	import { fade, scale } from 'svelte/transition';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getCentrosCostoOptions, type CentroCostoOpcion } from '$lib/modules/dashboard-finanzas/services/dashboardFinanzas.service';
	import { ambitoDeCentro, nombreAmbito } from '../services/ambito';
	import { getProveedoresDeuda, type OpcionProveedor } from '../services/deudas.service';
	import { CATEGORIAS_FIJO, FRECUENCIAS_FIJO, crearGastoFijo, editarGastoFijo, validarGastoFijo, type GastoFijo, type GastoFijoPayload } from '../services/gastos.service';
	import { fijoMensual } from '../services/gastoCalculo';
	import { soles } from '../services/formato';

	let { gasto = null, hoy, onClose, onSaved }: { gasto?: GastoFijo | null; hoy: string; onClose: () => void; onSaved: () => void } = $props();

	const inicial = (): GastoFijoPayload => ({
		id_centro_costo: gasto?.id_centro_costo ?? 0,
		concepto: gasto?.concepto ?? '',
		categoria: gasto?.categoria ?? 'software',
		frecuencia: gasto?.frecuencia ?? 'mensual',
		moneda: gasto?.moneda ?? 'PEN',
		tipo_cambio: gasto?.tipo_cambio ?? null,
		monto: gasto?.monto ?? 0,
		id_proveedor: gasto?.id_proveedor ?? null,
		vigente_desde: gasto?.vigente_desde ?? `${hoy.slice(0, 7)}-01`,
		vigente_hasta: gasto?.vigente_hasta ?? null,
		observacion: gasto?.observacion ?? ''
	});
	let f = $state<GastoFijoPayload>(inicial());
	let errores = $state<Record<string, string>>({});
	let guardando = $state(false);
	let centros = $state<CentroCostoOpcion[]>([]);
	let proveedores = $state<OpcionProveedor[]>([]);
	let cargando = $state(true);

	$effect(() => {
		Promise.all([getCentrosCostoOptions(supabase), getProveedoresDeuda(supabase)])
			.then(([c, p]) => {
				centros = c.filter((x) => ambitoDeCentro(x.tipo, x.tipoVenta));
				proveedores = p;
			})
			.catch((err) => toast.error(`No se pudieron cargar las listas. ${describeError(err)}`))
			.finally(() => (cargando = false));
	});

	const opcionesCentro = $derived(centros.map((c) => ({ value: c.value, label: c.label, grupo: nombreAmbito(ambitoDeCentro(c.tipo, c.tipoVenta)) })));
	const opcionesProveedor = $derived([{ value: '', label: 'Ninguno' }, ...proveedores.map((p) => ({ value: String(p.id), label: p.nombre, detalle: p.ruc ? `RUC ${p.ruc}` : undefined }))]);
	const mensual = $derived(fijoMensual({ ...f, ambito: null, monto: Number(f.monto) || 0 }));

	async function guardar() {
		errores = validarGastoFijo(f);
		if (Object.keys(errores).length) return;
		guardando = true;
		try {
			if (gasto) await editarGastoFijo(supabase, gasto.id_gasto_fijo, f);
			else await crearGastoFijo(supabase, f, permisosState.userName || null);
			toast.success(gasto ? 'Gasto fijo actualizado' : 'Gasto fijo registrado');
			onSaved();
		} catch (err) {
			toast.error(`No se pudo guardar el gasto. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	const campo = 'w-full rounded-lg border px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-200';
	const borde = (k: string) => (errores[k] ? 'border-red-400' : 'border-slate-300');
	const num = (v: string) => (v === '' ? 0 : Number(v));
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !guardando && onClose()} />

<div class="fixed inset-0 z-50 flex items-center justify-center p-4" transition:fade={{ duration: 120 }}>
	<button type="button" class="absolute inset-0 bg-slate-900/40" aria-label="Cerrar" onclick={onClose}></button>
	<div role="dialog" aria-modal="true" aria-labelledby="gf-titulo" class="relative w-full max-w-2xl max-h-[92vh] flex flex-col bg-white rounded-2xl shadow-xl" transition:scale={{ duration: 150, start: 0.96 }}>
		<div class="px-6 pt-5 pb-3 flex items-start gap-3 border-b border-slate-100">
			<span class="w-11 h-11 shrink-0 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center"><i class="fas fa-receipt text-lg"></i></span>
			<div class="min-w-0 flex-1">
				<h2 id="gf-titulo" class="text-lg font-bold text-slate-800">{gasto ? 'Editar gasto fijo' : 'Nuevo gasto fijo'}</h2>
				<p class="text-sm text-slate-500">Software, servicios, alquileres y otros. Los sueldos salen solos de Personal.</p>
			</div>
			<button type="button" onclick={onClose} class="w-8 h-8 rounded-full text-slate-400 hover:bg-slate-100" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
		</div>

		<div class="px-6 py-4 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4">
			<div class="flex flex-col gap-1 md:col-span-2">
				<label for="gf-concepto" class="text-xs font-semibold text-slate-700">Concepto<span class="text-orange-600"> *</span></label>
				<input id="gf-concepto" class={`${campo} ${borde('concepto')}`} bind:value={f.concepto} maxlength="150" placeholder="Ej. Microsoft 365, Contabilidad externa, Alquiler de oficina" />
				{#if errores.concepto}<span class="text-xs text-red-600">{errores.concepto}</span>{/if}
			</div>
			<div class="flex flex-col gap-1">
				<label for="gf-centro" class="text-xs font-semibold text-slate-700">Centro de costo<span class="text-orange-600"> *</span></label>
				<SelectConSaldo id="gf-centro" value={f.id_centro_costo ? String(f.id_centro_costo) : ''} options={opcionesCentro} placeholder={cargando ? 'Cargando…' : 'Corporativo, obra o consultoría'} disabled={cargando} hasError={!!errores.id_centro_costo} onchange={(v) => (f.id_centro_costo = Number(v))} />
				{#if errores.id_centro_costo}<span class="text-xs text-red-600">{errores.id_centro_costo}</span>{/if}
			</div>
			<div class="flex flex-col gap-1">
				<label for="gf-categoria" class="text-xs font-semibold text-slate-700">Categoría<span class="text-orange-600"> *</span></label>
				<SelectConSaldo id="gf-categoria" value={f.categoria} options={CATEGORIAS_FIJO.map((c) => ({ value: c.valor, label: c.nombre }))} onchange={(v) => (f.categoria = v as GastoFijoPayload['categoria'])} />
			</div>
			<div class="flex flex-col gap-1">
				<span class="text-xs font-semibold text-slate-700">Moneda</span>
				<div class="flex gap-2">
					{#each ['PEN', 'USD'] as m}
						<button type="button" onclick={() => (f.moneda = m as 'PEN' | 'USD')} class={`flex-1 py-2 rounded-lg border text-sm font-semibold ${f.moneda === m ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-300 text-slate-500'}`}>{m === 'PEN' ? 'Soles (S/)' : 'Dólares (US$)'}</button>
					{/each}
				</div>
			</div>
			{#if f.moneda === 'USD'}
				<div class="flex flex-col gap-1">
					<label for="gf-tc" class="text-xs font-semibold text-slate-700">Tipo de cambio<span class="text-orange-600"> *</span></label>
					<input id="gf-tc" type="number" min="0" step="0.001" class={`${campo} ${borde('tipo_cambio')}`} value={f.tipo_cambio ?? ''} oninput={(e) => (f.tipo_cambio = num(e.currentTarget.value) || null)} />
					{#if errores.tipo_cambio}<span class="text-xs text-red-600">{errores.tipo_cambio}</span>{/if}
				</div>
			{:else}
				<div></div>
			{/if}
			<div class="flex flex-col gap-1">
				<label for="gf-monto" class="text-xs font-semibold text-slate-700">Monto<span class="text-orange-600"> *</span></label>
				<input id="gf-monto" type="number" min="0" step="0.01" class={`${campo} ${borde('monto')}`} value={f.monto || ''} oninput={(e) => (f.monto = num(e.currentTarget.value))} />
				{#if errores.monto}<span class="text-xs text-red-600">{errores.monto}</span>{:else}<span class="text-[11px] text-slate-500">Al mes: {soles(mensual)}</span>{/if}
			</div>
			<div class="flex flex-col gap-1">
				<label for="gf-frec" class="text-xs font-semibold text-slate-700">Frecuencia<span class="text-orange-600"> *</span></label>
				<SelectConSaldo id="gf-frec" value={f.frecuencia} options={FRECUENCIAS_FIJO.map((x) => ({ value: x.valor, label: x.nombre }))} onchange={(v) => (f.frecuencia = v as GastoFijoPayload['frecuencia'])} />
			</div>
			<div class="flex flex-col gap-1">
				<label for="gf-desde" class="text-xs font-semibold text-slate-700">Vigente desde<span class="text-orange-600"> *</span></label>
				<input id="gf-desde" type="date" class={`${campo} ${borde('vigente_desde')}`} bind:value={f.vigente_desde} />
				{#if errores.vigente_desde}<span class="text-xs text-red-600">{errores.vigente_desde}</span>{/if}
			</div>
			<div class="flex flex-col gap-1">
				<label for="gf-hasta" class="text-xs font-semibold text-slate-700">Vigente hasta</label>
				<input id="gf-hasta" type="date" class={`${campo} ${borde('vigente_hasta')}`} value={f.vigente_hasta ?? ''} oninput={(e) => (f.vigente_hasta = e.currentTarget.value || null)} />
				{#if errores.vigente_hasta}<span class="text-xs text-red-600">{errores.vigente_hasta}</span>{:else}<span class="text-[11px] text-slate-500">Vacío = sigue vigente.</span>{/if}
			</div>
			<div class="flex flex-col gap-1 md:col-span-2">
				<label for="gf-prov" class="text-xs font-semibold text-slate-700">Proveedor</label>
				<SelectConSaldo id="gf-prov" value={f.id_proveedor ? String(f.id_proveedor) : ''} options={opcionesProveedor} disabled={cargando} encabezadoNombre="Proveedor" onchange={(v) => (f.id_proveedor = v ? Number(v) : null)} />
				<span class="text-[11px] text-slate-500">Opcional. Sus pagos en Transacciones no se cuentan otra vez como gasto variable.</span>
			</div>
			<div class="flex flex-col gap-1 md:col-span-2">
				<label for="gf-obs" class="text-xs font-semibold text-slate-700">Observación</label>
				<textarea id="gf-obs" rows="2" class={`${campo} border-slate-300`} bind:value={f.observacion}></textarea>
			</div>
		</div>

		<div class="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
			<button type="button" onclick={onClose} class="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
			<button type="button" disabled={guardando} onclick={guardar} class="px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">{guardando ? 'Guardando…' : gasto ? 'Guardar cambios' : 'Registrar gasto'}</button>
		</div>
	</div>
</div>
