<script lang="ts">
	/** Planificación Financiera → Inversiones: registrar o editar una inversión con sus pasos (costo, proveedor,
	 * contrato y forma de pago de cada uno). Los pagos se generan después como Cuentas por Pagar desde la lista. */
	import { untrack } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getCentrosCostoOptions, type CentroCostoOpcion } from '$lib/modules/dashboard-finanzas/services/dashboardFinanzas.service';
	import { ambitoDeCentro, nombreAmbito } from '../services/ambito';
	import { getProveedoresDeuda, type OpcionProveedor } from '../services/deudas.service';
	import {
		AREAS_INVERSION,
		FRECUENCIAS_PASO,
		getDeudasParaFinanciar,
		guardarInversion,
		validarInversion,
		type Inversion,
		type InversionPayload,
		type PasoPayload
	} from '../services/inversiones.service';
	import type { PagoPaso } from '../services/inversionCalculo';
	import { soles } from '../services/formato';

	let { inversion = null, pagos, anio, onClose, onSaved }: { inversion?: Inversion | null; pagos: PagoPaso[]; anio: number; onClose: () => void; onSaved: () => void } = $props();

	const inicial = (): InversionPayload => ({
		anio_plan: inversion?.anio_plan ?? anio,
		objetivo: inversion?.objetivo ?? '',
		area_inversion: inversion?.area_inversion ?? 'tecnologia',
		id_centro_costo: inversion?.id_centro_costo ?? 0,
		financiamiento: inversion?.financiamiento ?? 'propio',
		id_deuda: inversion?.id_deuda ?? null,
		fecha_limite: inversion?.fecha_limite ?? null,
		estado: inversion?.estado === 'cancelado' ? 'cancelado' : 'pendiente',
		observacion: inversion?.observacion ?? ''
	});
	const pasoVacio = (): PasoPayload => ({ descripcion: '', costo: 0, id_proveedor: null, contrato_ref: '', frecuencia: 'unica', numero_pagos: 1, fecha_pago: null, completado: false });
	let f = $state<InversionPayload>(untrack(inicial));
	const pasosIniciales = (): PasoPayload[] =>
		inversion?.pasos.length
			? inversion.pasos.map((p) => ({ id_paso: p.id_paso, descripcion: p.descripcion, costo: p.costo, id_proveedor: p.id_proveedor, contrato_ref: p.contrato_ref ?? '', frecuencia: p.frecuencia, numero_pagos: p.numero_pagos, fecha_pago: p.fecha_pago, completado: p.completado }))
			: [pasoVacio()];
	let pasos = $state<PasoPayload[]>(untrack(pasosIniciales));
	let errores = $state<Record<string, string>>({});
	let guardando = $state(false);
	let centros = $state<CentroCostoOpcion[]>([]);
	let proveedores = $state<OpcionProveedor[]>([]);
	let deudas = $state<{ id: number; nombre: string }[]>([]);
	let cargando = $state(true);

	$effect(() => {
		Promise.all([getCentrosCostoOptions(supabase), getProveedoresDeuda(supabase), getDeudasParaFinanciar(supabase)])
			.then(([c, p, d]) => {
				centros = c.filter((x) => ambitoDeCentro(x.tipo, x.tipoVenta));
				proveedores = p;
				deudas = d;
			})
			.catch((err) => toast.error(`No se pudieron cargar las listas. ${describeError(err)}`))
			.finally(() => (cargando = false));
	});

	const opcionesCentro = $derived(centros.map((c) => ({ value: c.value, label: c.label, grupo: nombreAmbito(ambitoDeCentro(c.tipo, c.tipoVenta)) })));
	const opcionesProveedor = $derived([{ value: '', label: 'Sin proveedor aún' }, ...proveedores.map((p) => ({ value: String(p.id), label: p.nombre, detalle: p.ruc ? `RUC ${p.ruc}` : undefined }))]);
	const opcionesDeuda = $derived([{ value: '', label: 'Ninguna (todavía)' }, ...deudas.map((d) => ({ value: String(d.id), label: d.nombre }))]);
	const total = $derived(pasos.reduce((t, p) => t + (Number(p.costo) || 0), 0));
	const tienePagos = (p: PasoPayload) => !!p.id_paso && pagos.some((x) => x.id_inversion_paso === p.id_paso && x.activo);

	function mover(i: number, d: -1 | 1) {
		const j = i + d;
		if (j < 0 || j >= pasos.length) return;
		const copia = [...pasos];
		[copia[i], copia[j]] = [copia[j], copia[i]];
		pasos = copia;
	}
	function quitar(i: number) {
		if (tienePagos(pasos[i])) return toast.error('Ese paso ya tiene pagos en Cuentas por Pagar: no se puede quitar.');
		pasos = pasos.filter((_, k) => k !== i);
	}

	async function guardar() {
		errores = validarInversion(f, pasos);
		if (Object.keys(errores).length) return;
		guardando = true;
		try {
			await guardarInversion(supabase, inversion?.id_inversion ?? null, f, pasos, pagos, permisosState.userName || null);
			toast.success(inversion ? `Inversión ${inversion.codigo} actualizada` : 'Inversión registrada');
			onSaved();
		} catch (err) {
			toast.error(`No se pudo guardar la inversión. ${describeError(err)}`);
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
	<div role="dialog" aria-modal="true" aria-labelledby="inv-titulo" class="relative w-full max-w-5xl max-h-[94vh] flex flex-col bg-white rounded-2xl shadow-xl" transition:scale={{ duration: 150, start: 0.96 }}>
		<div class="px-6 pt-5 pb-3 flex items-start gap-3 border-b border-slate-100">
			<span class="w-11 h-11 shrink-0 rounded-xl bg-green-50 text-green-600 flex items-center justify-center"><i class="fas fa-seedling text-lg"></i></span>
			<div class="min-w-0 flex-1">
				<h2 id="inv-titulo" class="text-lg font-bold text-slate-800">{inversion ? `Editar inversión ${inversion.codigo}` : 'Nueva inversión'}</h2>
				<p class="text-sm text-slate-500">Un objetivo del año con sus pasos. Los pagos de cada paso se generan como Cuentas por Pagar.</p>
			</div>
			<button type="button" onclick={onClose} class="w-8 h-8 rounded-full text-slate-400 hover:bg-slate-100" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
		</div>

		<div class="px-6 py-4 overflow-y-auto flex flex-col gap-4">
			<div class="grid grid-cols-1 md:grid-cols-4 gap-4">
				<div class="flex flex-col gap-1 md:col-span-3">
					<label for="i-objetivo" class="text-xs font-semibold text-slate-700">Objetivo<span class="text-orange-600"> *</span></label>
					<input id="i-objetivo" class={`${campo} ${borde('objetivo')}`} bind:value={f.objetivo} maxlength="200" placeholder="Ej. Implementar ERP propio, Renovar equipos de topografía" />
					{#if errores.objetivo}<span class="text-xs text-red-600">{errores.objetivo}</span>{/if}
				</div>
				<div class="flex flex-col gap-1">
					<label for="i-anio" class="text-xs font-semibold text-slate-700">Año del plan<span class="text-orange-600"> *</span></label>
					<input id="i-anio" type="number" min="2000" max="2100" class={`${campo} ${borde('anio_plan')}`} value={f.anio_plan} oninput={(e) => (f.anio_plan = num(e.currentTarget.value))} />
					{#if errores.anio_plan}<span class="text-xs text-red-600">{errores.anio_plan}</span>{/if}
				</div>
				<div class="flex flex-col gap-1">
					<label for="i-area" class="text-xs font-semibold text-slate-700">Área de inversión<span class="text-orange-600"> *</span></label>
					<SelectConSaldo id="i-area" value={f.area_inversion} options={AREAS_INVERSION.map((a) => ({ value: a.valor, label: a.nombre, icono: `fas ${a.icono}` }))} onchange={(v) => (f.area_inversion = v as InversionPayload['area_inversion'])} />
				</div>
				<div class="flex flex-col gap-1 md:col-span-2">
					<label for="i-centro" class="text-xs font-semibold text-slate-700">Centro de costo<span class="text-orange-600"> *</span></label>
					<SelectConSaldo id="i-centro" value={f.id_centro_costo ? String(f.id_centro_costo) : ''} options={opcionesCentro} placeholder={cargando ? 'Cargando…' : 'Corporativo, obra o consultoría'} disabled={cargando} hasError={!!errores.id_centro_costo} onchange={(v) => (f.id_centro_costo = Number(v))} />
					{#if errores.id_centro_costo}<span class="text-xs text-red-600">{errores.id_centro_costo}</span>{/if}
				</div>
				<div class="flex flex-col gap-1">
					<label for="i-limite" class="text-xs font-semibold text-slate-700">Fecha límite</label>
					<input id="i-limite" type="date" class={`${campo} border-slate-300`} value={f.fecha_limite ?? ''} oninput={(e) => (f.fecha_limite = e.currentTarget.value || null)} />
				</div>
				<div class="flex flex-col gap-1 md:col-span-2">
					<span class="text-xs font-semibold text-slate-700">Financiamiento</span>
					<div class="flex gap-2">
						{#each [['propio', 'Recursos propios'], ['externo', 'Financiamiento externo']] as [v, t] (v)}
							<button type="button" onclick={() => (f.financiamiento = v as 'propio' | 'externo')} class={`flex-1 py-2 rounded-lg border text-sm font-semibold ${f.financiamiento === v ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-300 text-slate-500'}`}>{t}</button>
						{/each}
					</div>
				</div>
				{#if f.financiamiento === 'externo'}
					<div class="flex flex-col gap-1 md:col-span-2">
						<label for="i-deuda" class="text-xs font-semibold text-slate-700">Deuda con la que se financia</label>
						<SelectConSaldo id="i-deuda" value={f.id_deuda ? String(f.id_deuda) : ''} options={opcionesDeuda} disabled={cargando} onchange={(v) => (f.id_deuda = v ? Number(v) : null)} />
						<span class="text-[11px] text-slate-500">Regístrala antes en Deudas si aún no existe.</span>
					</div>
				{/if}
				{#if inversion}
					<label class="md:col-span-4 flex items-center gap-2 text-sm text-slate-700">
						<input type="checkbox" checked={f.estado === 'cancelado'} onchange={(e) => (f.estado = e.currentTarget.checked ? 'cancelado' : 'pendiente')} />
						Inversión cancelada (ya no se hará; no cuenta en los próximos pagos)
					</label>
				{/if}
			</div>

			<div class="flex flex-col gap-2">
				<div class="flex items-center gap-2">
					<h3 class="font-bold text-slate-800 flex-1">Pasos <span class="font-normal text-slate-400 text-sm">({pasos.length})</span></h3>
					<span class="text-sm text-slate-600">Costo total: <b class="tabular-nums">{soles(total)}</b></span>
				</div>
				{#each pasos as s, i (i)}
					{@const bloqueado = tienePagos(s)}
					<div class="rounded-xl border border-slate-200 p-3 grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
						<div class="md:col-span-12 flex items-center gap-2">
							<span class="w-6 h-6 rounded-full bg-slate-100 text-slate-600 text-xs font-bold flex items-center justify-center">{i + 1}</span>
							<label class="flex items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" bind:checked={s.completado} />Completado</label>
							{#if bloqueado}<span class="text-[11px] text-blue-600">Con pagos en Cuentas por Pagar</span>{/if}
							<div class="flex-1"></div>
							<button type="button" class="w-7 h-7 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30" disabled={i === 0} aria-label={`Subir paso ${i + 1}`} onclick={() => mover(i, -1)}><i class="fas fa-arrow-up text-xs"></i></button>
							<button type="button" class="w-7 h-7 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30" disabled={i === pasos.length - 1} aria-label={`Bajar paso ${i + 1}`} onclick={() => mover(i, 1)}><i class="fas fa-arrow-down text-xs"></i></button>
							<button type="button" class="w-7 h-7 rounded text-red-500 hover:bg-red-50 disabled:opacity-30" disabled={bloqueado} aria-label={`Quitar paso ${i + 1}`} onclick={() => quitar(i)}><i class="fas fa-trash text-xs"></i></button>
						</div>
						<div class="flex flex-col gap-1 md:col-span-5">
							<label for={`p${i}-desc`} class="text-[11px] font-semibold text-slate-600">Descripción *</label>
							<input id={`p${i}-desc`} class={`${campo} ${borde(`paso.${i}.descripcion`)}`} bind:value={s.descripcion} maxlength="200" placeholder="Ej. Licencias, Implementación, Capacitación" />
						</div>
						<div class="flex flex-col gap-1 md:col-span-2">
							<label for={`p${i}-costo`} class="text-[11px] font-semibold text-slate-600">Costo (S/)</label>
							<input id={`p${i}-costo`} type="number" min="0" step="0.01" class={`${campo} ${borde(`paso.${i}.costo`)}`} value={s.costo || ''} oninput={(e) => (s.costo = num(e.currentTarget.value))} />
						</div>
						<div class="flex flex-col gap-1 md:col-span-5">
							<label for={`p${i}-prov`} class="text-[11px] font-semibold text-slate-600">Proveedor</label>
							<SelectConSaldo id={`p${i}-prov`} value={s.id_proveedor ? String(s.id_proveedor) : ''} options={opcionesProveedor} disabled={cargando} encabezadoNombre="Proveedor" onchange={(v) => (s.id_proveedor = v ? Number(v) : null)} />
						</div>
						<div class="flex flex-col gap-1 md:col-span-4">
							<label for={`p${i}-contrato`} class="text-[11px] font-semibold text-slate-600">Contrato (n.º o enlace)</label>
							<input id={`p${i}-contrato`} class={`${campo} border-slate-300`} value={s.contrato_ref ?? ''} oninput={(e) => (s.contrato_ref = e.currentTarget.value)} maxlength="300" placeholder="Ej. CT-2027-004 o https://drive…" />
						</div>
						<div class="flex flex-col gap-1 md:col-span-3">
							<label for={`p${i}-frec`} class="text-[11px] font-semibold text-slate-600">Forma de pago</label>
							<SelectConSaldo id={`p${i}-frec`} value={s.frecuencia} options={FRECUENCIAS_PASO.map((x) => ({ value: x.valor, label: x.nombre }))} disabled={bloqueado} onchange={(v) => { s.frecuencia = v as PasoPayload['frecuencia']; if (v === 'unica') s.numero_pagos = 1; else if (s.numero_pagos < 2) s.numero_pagos = 2; }} />
						</div>
						<div class="flex flex-col gap-1 md:col-span-2">
							<label for={`p${i}-n`} class="text-[11px] font-semibold text-slate-600">N.º de pagos</label>
							<input id={`p${i}-n`} type="number" min="1" max="120" class={`${campo} ${borde(`paso.${i}.numero_pagos`)}`} disabled={s.frecuencia === 'unica' || bloqueado} value={s.numero_pagos} oninput={(e) => (s.numero_pagos = num(e.currentTarget.value))} />
						</div>
						<div class="flex flex-col gap-1 md:col-span-3">
							<label for={`p${i}-fecha`} class="text-[11px] font-semibold text-slate-600">{s.frecuencia === 'unica' ? 'Fecha de pago' : 'Primer pago'}</label>
							<input id={`p${i}-fecha`} type="date" class={`${campo} border-slate-300`} disabled={bloqueado} value={s.fecha_pago ?? ''} oninput={(e) => (s.fecha_pago = e.currentTarget.value || null)} />
						</div>
						{#each ['descripcion', 'costo', 'numero_pagos'] as k}
							{#if errores[`paso.${i}.${k}`]}<span class="md:col-span-12 text-xs text-red-600">{errores[`paso.${i}.${k}`]}</span>{/if}
						{/each}
						{#if s.frecuencia !== 'unica' && s.numero_pagos > 1 && s.costo > 0}
							<span class="md:col-span-12 text-[11px] text-slate-500">{s.numero_pagos} pagos de {soles(Math.floor((s.costo / s.numero_pagos) * 100) / 100)}, uno por mes desde el primero.</span>
						{/if}
					</div>
				{/each}
				<button type="button" class="self-start px-3 py-1.5 rounded-lg border border-dashed border-slate-300 text-sm font-semibold text-blue-600 hover:bg-blue-50" onclick={() => (pasos = [...pasos, pasoVacio()])}>+ Agregar paso</button>
			</div>

			<div class="flex flex-col gap-1">
				<label for="i-obs" class="text-xs font-semibold text-slate-700">Observación</label>
				<textarea id="i-obs" rows="2" class={`${campo} border-slate-300`} bind:value={f.observacion}></textarea>
			</div>
		</div>

		<div class="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
			<button type="button" onclick={onClose} class="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
			<button type="button" disabled={guardando} onclick={guardar} class="px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">{guardando ? 'Guardando…' : inversion ? 'Guardar cambios' : 'Registrar inversión'}</button>
		</div>
	</div>
</div>
