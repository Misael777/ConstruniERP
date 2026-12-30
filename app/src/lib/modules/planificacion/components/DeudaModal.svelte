<script lang="ts">
	/** Planificación Financiera → Deudas: registrar o editar una deuda. El acreedor es un proveedor (si el banco no
	 * existe se registra aquí mismo con su RUC, igual que en Transacciones). */
	import { untrack } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { isAdmin, permisosState } from '$lib/stores/permisos.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getCentrosCostoOptions, type CentroCostoOpcion } from '$lib/modules/dashboard-finanzas/services/dashboardFinanzas.service';
	import { ambitoDeCentro, nombreAmbito } from '../services/ambito';
	import {
		ESTADOS_DEUDA,
		FRECUENCIAS_DEUDA,
		PRIORIDADES_DEUDA,
		TIPOS_DEUDA,
		crearDeuda,
		editarDeuda,
		getCuentasBancoDeuda,
		getProveedoresDeuda,
		registrarAcreedor,
		validarDeuda,
		type Deuda,
		type DeudaPayload,
		type OpcionCuentaBanco,
		type OpcionProveedor
	} from '../services/deudas.service';
	import { numeroCuotasPlan } from '../services/deudaCalculo';
	import { soles } from '../services/formato';

	let { deuda = null, onClose, onSaved }: { deuda?: Deuda | null; onClose: () => void; onSaved: (d: Deuda) => void } = $props();

	const inicial = (): DeudaPayload => ({
		tipo: deuda?.tipo ?? 'prestamo_bancario',
		id_proveedor: deuda?.id_proveedor ?? 0,
		id_centro_costo: deuda?.id_centro_costo ?? 0,
		destino: deuda?.destino ?? '',
		moneda: (deuda?.moneda as 'PEN' | 'USD') ?? 'PEN',
		tipo_cambio: deuda?.tipo_cambio ?? null,
		monto_original: deuda?.monto_original ?? 0,
		saldo_inicial: deuda?.saldo_inicial ?? 0,
		cuota: deuda?.cuota ?? 0,
		frecuencia: deuda?.frecuencia ?? 'mensual',
		numero_cuotas: deuda?.numero_cuotas ?? null,
		fecha_primer_vencimiento: deuda?.fecha_primer_vencimiento ?? '',
		tasa_anual: deuda?.tasa_anual ?? null,
		prioridad: deuda?.prioridad ?? 'media',
		estado: deuda?.estado ?? 'activa',
		id_cuenta_banco: deuda?.id_cuenta_banco ?? null,
		observacion: deuda?.observacion ?? ''
	});
	let f = $state<DeudaPayload>(inicial());
	let errores = $state<Record<string, string>>({});
	let guardando = $state(false);
	/** El usuario tocó el saldo: ya no se copia del monto original. */
	let saldoTocado = $state(untrack(() => !!deuda));

	let proveedores = $state<OpcionProveedor[]>([]);
	let centros = $state<CentroCostoOpcion[]>([]);
	let cuentas = $state<OpcionCuentaBanco[]>([]);
	let cargando = $state(true);

	let nuevoAcreedor = $state(false);
	let acrNombre = $state('');
	let acrRuc = $state('');
	let registrando = $state(false);

	$effect(() => {
		Promise.all([getProveedoresDeuda(supabase), getCentrosCostoOptions(supabase), getCuentasBancoDeuda(supabase)])
			.then(([p, c, b]) => {
				proveedores = p;
				centros = c.filter((x) => ambitoDeCentro(x.tipo, x.tipoVenta));
				cuentas = b;
			})
			.catch((err) => toast.error(`No se pudieron cargar las listas. ${describeError(err)}`))
			.finally(() => (cargando = false));
	});

	const opcionesProveedor = $derived(proveedores.map((p) => ({ value: String(p.id), label: p.nombre, detalle: p.ruc ? `RUC ${p.ruc}` : undefined })));
	const opcionesCentro = $derived(
		centros.map((c) => ({ value: c.value, label: c.label, grupo: nombreAmbito(ambitoDeCentro(c.tipo, c.tipoVenta)) }))
	);
	const opcionesCuenta = $derived([{ value: '', label: 'Ninguna' }, ...cuentas.map((c) => ({ value: String(c.id), label: c.nombre }))]);
	const cuotasPlan = $derived(
		numeroCuotasPlan({ frecuencia: f.frecuencia, numero_cuotas: f.numero_cuotas, saldo_inicial: Number(f.saldo_inicial), cuota: Number(f.cuota) })
	);
	const totalCuotas = $derived(f.numero_cuotas ? Number(f.cuota) * Number(f.numero_cuotas) : null);

	const num = (v: string) => (v === '' ? 0 : Number(v));
	function ponerMonto(v: string) {
		f.monto_original = num(v);
		if (!saldoTocado) f.saldo_inicial = f.monto_original;
	}

	async function registrar() {
		registrando = true;
		try {
			const p = await registrarAcreedor(supabase, acrNombre, acrRuc, isAdmin());
			if (!proveedores.some((x) => x.id === p.id)) proveedores = [...proveedores, p].sort((a, b) => a.nombre.localeCompare(b.nombre));
			f.id_proveedor = p.id;
			nuevoAcreedor = false;
			acrNombre = acrRuc = '';
			toast.success(`Acreedor «${p.nombre}» listo`);
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			registrando = false;
		}
	}

	async function guardar() {
		errores = validarDeuda(f);
		if (Object.keys(errores).length) return;
		guardando = true;
		try {
			const d = deuda ? await editarDeuda(supabase, deuda.id_deuda, f) : await crearDeuda(supabase, f, permisosState.userName || null);
			toast.success(deuda ? 'Deuda actualizada' : `Deuda ${d.codigo} registrada`);
			onSaved(d);
		} catch (err) {
			toast.error(`No se pudo guardar la deuda. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	const campo = 'w-full rounded-lg border px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-200';
	const borde = (k: string) => (errores[k] ? 'border-red-400' : 'border-slate-300');
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !guardando && onClose()} />

<div class="fixed inset-0 z-50 flex items-center justify-center p-4" transition:fade={{ duration: 120 }}>
	<button type="button" class="absolute inset-0 bg-slate-900/40" aria-label="Cerrar" onclick={onClose}></button>
	<div role="dialog" aria-modal="true" aria-labelledby="deuda-titulo" class="relative w-full max-w-3xl max-h-[92vh] flex flex-col bg-white rounded-2xl shadow-xl" transition:scale={{ duration: 150, start: 0.96 }}>
		<div class="px-6 pt-5 pb-3 flex items-start gap-3 border-b border-slate-100">
			<span class="w-11 h-11 shrink-0 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center"><i class="fas fa-building-columns text-lg"></i></span>
			<div class="min-w-0 flex-1">
				<h2 id="deuda-titulo" class="text-lg font-bold text-slate-800">{deuda ? `Editar deuda ${deuda.codigo}` : 'Nueva deuda'}</h2>
				<p class="text-sm text-slate-500">Las cuotas se generan como Cuentas por Pagar y se pagan en Transacciones.</p>
			</div>
			<button type="button" onclick={onClose} class="w-8 h-8 rounded-full text-slate-400 hover:bg-slate-100" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
		</div>

		<div class="px-6 py-4 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4">
			<div class="flex flex-col gap-1">
				<label for="d-tipo" class="text-xs font-semibold text-slate-700">Tipo de deuda<span class="text-orange-600"> *</span></label>
				<SelectConSaldo id="d-tipo" value={f.tipo} options={TIPOS_DEUDA.map((t) => ({ value: t.valor, label: t.nombre, icono: `fas ${t.icono}` }))} hasError={!!errores.tipo} onchange={(v) => (f.tipo = v as DeudaPayload['tipo'])} />
			</div>

			<div class="flex flex-col gap-1">
				<div class="flex items-center justify-between">
					<label for="d-acreedor" class="text-xs font-semibold text-slate-700">Acreedor (banco, socio…)<span class="text-orange-600"> *</span></label>
					<button type="button" class="text-xs font-semibold text-blue-600 hover:underline" onclick={() => (nuevoAcreedor = !nuevoAcreedor)}>{nuevoAcreedor ? 'Cancelar' : '+ Registrar acreedor'}</button>
				</div>
				<SelectConSaldo id="d-acreedor" value={f.id_proveedor ? String(f.id_proveedor) : ''} options={opcionesProveedor} placeholder={cargando ? 'Cargando…' : 'Busca por razón social o RUC'} disabled={cargando} hasError={!!errores.id_proveedor} encabezadoNombre="Proveedor" onchange={(v) => (f.id_proveedor = Number(v))} />
				{#if errores.id_proveedor}<span class="text-xs text-red-600">{errores.id_proveedor}</span>{/if}
			</div>

			{#if nuevoAcreedor}
				<div class="md:col-span-2 rounded-xl border border-blue-100 bg-blue-50/50 p-3 grid grid-cols-1 sm:grid-cols-[1fr_10rem_auto] gap-2 items-end">
					<div class="flex flex-col gap-1">
						<label for="d-acr-nombre" class="text-xs font-semibold text-slate-700">Razón social</label>
						<input id="d-acr-nombre" class={`${campo} border-slate-300`} bind:value={acrNombre} placeholder="Ej. Banco de Crédito del Perú" />
					</div>
					<div class="flex flex-col gap-1">
						<label for="d-acr-ruc" class="text-xs font-semibold text-slate-700">RUC</label>
						<input id="d-acr-ruc" class={`${campo} border-slate-300`} bind:value={acrRuc} inputmode="numeric" maxlength="11" placeholder="11 dígitos" />
					</div>
					<button type="button" disabled={registrando} onclick={registrar} class="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">{registrando ? 'Guardando…' : 'Registrar'}</button>
					<p class="sm:col-span-3 text-[11px] text-slate-500">Si el RUC ya existe se usa ese proveedor. Si no eres administrador, se avisa a los administradores para revisarlo.</p>
				</div>
			{/if}

			<div class="flex flex-col gap-1">
				<label for="d-centro" class="text-xs font-semibold text-slate-700">Centro de costo<span class="text-orange-600"> *</span></label>
				<SelectConSaldo id="d-centro" value={f.id_centro_costo ? String(f.id_centro_costo) : ''} options={opcionesCentro} placeholder={cargando ? 'Cargando…' : 'Corporativo, obra o consultoría'} disabled={cargando} hasError={!!errores.id_centro_costo} onchange={(v) => (f.id_centro_costo = Number(v))} />
				{#if errores.id_centro_costo}<span class="text-xs text-red-600">{errores.id_centro_costo}</span>{/if}
			</div>
			<div class="flex flex-col gap-1">
				<label for="d-destino" class="text-xs font-semibold text-slate-700">Proyecto / destino</label>
				<input id="d-destino" class={`${campo} border-slate-300`} bind:value={f.destino} maxlength="200" placeholder="Ej. Administración, compra de equipos" />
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
					<label for="d-tc" class="text-xs font-semibold text-slate-700">Tipo de cambio<span class="text-orange-600"> *</span></label>
					<input id="d-tc" type="number" step="0.0001" min="0" class={`${campo} ${borde('tipo_cambio')}`} value={f.tipo_cambio ?? ''} oninput={(e) => (f.tipo_cambio = num(e.currentTarget.value))} />
					{#if errores.tipo_cambio}<span class="text-xs text-red-600">{errores.tipo_cambio}</span>{/if}
				</div>
			{:else}
				<div class="hidden md:block"></div>
			{/if}

			<div class="flex flex-col gap-1">
				<label for="d-monto" class="text-xs font-semibold text-slate-700">Monto original<span class="text-orange-600"> *</span></label>
				<input id="d-monto" type="number" step="0.01" min="0" class={`${campo} ${borde('monto_original')}`} value={f.monto_original || ''} oninput={(e) => ponerMonto(e.currentTarget.value)} />
				{#if errores.monto_original}<span class="text-xs text-red-600">{errores.monto_original}</span>{/if}
			</div>
			<div class="flex flex-col gap-1">
				<label for="d-saldo" class="text-xs font-semibold text-slate-700">Saldo a hoy<span class="text-orange-600"> *</span></label>
				<input id="d-saldo" type="number" step="0.01" min="0" class={`${campo} ${borde('saldo_inicial')}`} value={f.saldo_inicial || ''} oninput={(e) => { saldoTocado = true; f.saldo_inicial = num(e.currentTarget.value); }} />
				<span class={`text-[11px] ${errores.saldo_inicial ? 'text-red-600' : 'text-slate-500'}`}>{errores.saldo_inicial ?? 'Lo que falta pagar hoy, sin contar lo ya pagado antes de registrarla.'}</span>
			</div>

			<div class="flex flex-col gap-1">
				<label for="d-cuota" class="text-xs font-semibold text-slate-700">Cuota<span class="text-orange-600"> *</span></label>
				<input id="d-cuota" type="number" step="0.01" min="0" class={`${campo} ${borde('cuota')}`} value={f.cuota || ''} oninput={(e) => (f.cuota = num(e.currentTarget.value))} />
				{#if errores.cuota}<span class="text-xs text-red-600">{errores.cuota}</span>{/if}
			</div>
			<div class="flex flex-col gap-1">
				<label for="d-frec" class="text-xs font-semibold text-slate-700">Frecuencia<span class="text-orange-600"> *</span></label>
				<SelectConSaldo id="d-frec" value={f.frecuencia} options={FRECUENCIAS_DEUDA.map((x) => ({ value: x.valor, label: x.nombre }))} onchange={(v) => (f.frecuencia = v as DeudaPayload['frecuencia'])} />
			</div>

			<div class="flex flex-col gap-1">
				<label for="d-ncuotas" class="text-xs font-semibold text-slate-700">N.º de cuotas que faltan</label>
				<input id="d-ncuotas" type="number" step="1" min="1" disabled={f.frecuencia === 'unica'} class={`${campo} ${borde('numero_cuotas')} disabled:bg-slate-50`} value={f.numero_cuotas ?? ''} oninput={(e) => (f.numero_cuotas = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} />
				<span class={`text-[11px] ${errores.numero_cuotas ? 'text-red-600' : 'text-slate-500'}`}>
					{errores.numero_cuotas ?? (f.numero_cuotas ? `Total en cuotas: ${soles(totalCuotas)} (puede incluir intereses).` : `Vacío: las que hagan falta para cubrir el saldo (${cuotasPlan}).`)}
				</span>
			</div>
			<div class="flex flex-col gap-1">
				<label for="d-venc" class="text-xs font-semibold text-slate-700">Próximo vencimiento<span class="text-orange-600"> *</span></label>
				<input id="d-venc" type="date" class={`${campo} ${borde('fecha_primer_vencimiento')}`} bind:value={f.fecha_primer_vencimiento} />
				<span class={`text-[11px] ${errores.fecha_primer_vencimiento ? 'text-red-600' : 'text-slate-500'}`}>{errores.fecha_primer_vencimiento ?? 'Fecha de la próxima cuota por pagar; las siguientes se calculan solas.'}</span>
			</div>

			<div class="flex flex-col gap-1">
				<label for="d-prio" class="text-xs font-semibold text-slate-700">Prioridad</label>
				<SelectConSaldo id="d-prio" value={f.prioridad} options={PRIORIDADES_DEUDA.map((x) => ({ value: x.valor, label: x.nombre }))} onchange={(v) => (f.prioridad = v as DeudaPayload['prioridad'])} />
			</div>
			<div class="flex flex-col gap-1">
				<label for="d-tasa" class="text-xs font-semibold text-slate-700">Tasa anual (%)</label>
				<input id="d-tasa" type="number" step="0.001" min="0" class={`${campo} ${borde('tasa_anual')}`} value={f.tasa_anual ?? ''} oninput={(e) => (f.tasa_anual = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} />
			</div>

			<div class="flex flex-col gap-1">
				<label for="d-cuenta" class="text-xs font-semibold text-slate-700">Cuenta o tarjeta asociada</label>
				<SelectConSaldo id="d-cuenta" value={f.id_cuenta_banco ? String(f.id_cuenta_banco) : ''} options={opcionesCuenta} onchange={(v) => (f.id_cuenta_banco = v ? Number(v) : null)} />
			</div>
			{#if deuda}
				<div class="flex flex-col gap-1">
					<label for="d-estado" class="text-xs font-semibold text-slate-700">Estado</label>
					<SelectConSaldo id="d-estado" value={f.estado} options={ESTADOS_DEUDA.map((x) => ({ value: x.valor, label: x.nombre }))} onchange={(v) => (f.estado = v as DeudaPayload['estado'])} />
				</div>
			{:else}
				<div class="hidden md:block"></div>
			{/if}

			<div class="md:col-span-2 flex flex-col gap-1">
				<label for="d-obs" class="text-xs font-semibold text-slate-700">Observación</label>
				<textarea id="d-obs" rows="2" class={`${campo} border-slate-300`} bind:value={f.observacion}></textarea>
			</div>
		</div>

		<div class="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
			<button type="button" onclick={onClose} class="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
			<button type="button" disabled={guardando || cargando} onclick={guardar} class="px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
				{guardando ? 'Guardando…' : deuda ? 'Guardar cambios' : 'Registrar deuda'}
			</button>
		</div>
	</div>
</div>
