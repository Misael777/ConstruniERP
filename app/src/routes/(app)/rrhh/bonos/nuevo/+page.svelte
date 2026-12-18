<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e Incentivos → Nuevo Bono / Incentivo. Registra una solicitud (queda "Pendiente" hasta
	 * que quien tiene aprobar_bonos la apruebe en Aprobaciones).
	 *  ?id=N        corrige una solicitud pendiente o rechazada (al guardar vuelve a pendiente).
	 *  ?personal=N  deja elegido al colaborador.
	 * Si se elige un programa, se copian su tipo, su obra y su monto referencial (se pueden cambiar).
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, permisosState } from '$lib/stores/permisos.svelte';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import {
		ESTADOS_BONO,
		TIPOS_BONO,
		ejecucionPrograma,
		getBono,
		getBonos,
		getCentrosBonos,
		getPersonalBonos,
		getProgramas,
		guardarBono,
		idUsuarioActual,
		nombrePeriodoMes,
		nombrePersona,
		periodoPrograma,
		programaVigente,
		puedeCorregirBono,
		sumarMesesPeriodo,
		tipoBono,
		validarBono,
		type Bono,
		type CentroBono,
		type DatosBono,
		type PersonalBono,
		type ProgramaBono,
		type TipoBono
	} from '$lib/modules/rrhh/services/bonos.service';

	const hoy = hoyLima();
	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';

	const vacio = (): DatosBono => ({ id_personal: 0, id_programa: null, tipo: 'desempeno', id_centro_costo: null, periodo: hoy.slice(0, 7), monto: 0, motivo: '', fecha_pago_programada: null });
	let d = $state<DatosBono>(vacio());
	let idBono = $state<number | null>(null);
	let original = $state<Bono | null>(null);
	let cargando = $state(true);
	let guardando = $state(false);
	let personal = $state<PersonalBono[]>([]);
	let programas = $state<ProgramaBono[]>([]);
	let centros = $state<CentroBono[]>([]);
	let bonos = $state<Bono[]>([]);
	let inicial = $state('');

	onMount(async () => {
		const params = new URLSearchParams(window.location.search);
		try {
			[personal, programas, centros, bonos] = await Promise.all([getPersonalBonos(supabase), getProgramas(supabase), getCentrosBonos(supabase), getBonos(supabase)]);
			const id = Number(params.get('id'));
			if (id) {
				const b = await getBono(supabase, id);
				if (b.estado !== 'pendiente' && b.estado !== 'rechazado') {
					toast.error(`Este bono está ${ESTADOS_BONO[b.estado].texto.toLowerCase()}: ya no se puede modificar.`);
					await goto('/rrhh/bonos/solicitudes', { replaceState: true });
					return;
				}
				if (!puedeCorregirBono(b, await idUsuarioActual(supabase), hasPermiso('aprobar_bonos'))) {
					toast.error('Esta solicitud la hizo otra persona: solo puede corregirla esa persona o quien aprueba los bonos.');
					await goto('/rrhh/bonos/solicitudes', { replaceState: true });
					return;
				}
				original = b;
				idBono = id;
				d = { id_personal: b.id_personal, id_programa: b.id_programa, tipo: b.tipo, id_centro_costo: b.id_centro_costo, periodo: b.periodo, monto: b.monto, motivo: b.motivo ?? '', fecha_pago_programada: b.fecha_pago_programada };
				// Personal dado de baja después: se agrega para que se vea su nombre.
				if (b.personal && !personal.some((p) => p.id_personal === b.id_personal)) personal = [b.personal, ...personal];
			} else {
				const p = Number(params.get('personal'));
				if (p && personal.some((x) => x.id_personal === p)) elegirPersona(String(p));
			}
		} catch (err) {
			toast.error(`No se pudo cargar el formulario. ${describeError(err)}`);
		} finally {
			inicial = JSON.stringify(d);
			cargando = false;
		}
	});

	const colaborador = $derived(personal.find((p) => p.id_personal === d.id_personal) ?? null);
	const programa = $derived(programas.find((p) => p.id_programa === d.id_programa) ?? null);
	/** Lo ya otorgado del programa sin contar este bono (al corregirlo). */
	const ejecucion = $derived(programa ? ejecucionPrograma(programa, bonos.filter((b) => b.id_bono !== idBono && b.estado !== 'baja')) : null);
	const excede = $derived(!!programa && !!ejecucion && programa.presupuesto > 0 && Number(d.monto) > ejecucion.disponible);
	const sucio = $derived(!cargando && JSON.stringify(d) !== inicial);
	const historial = $derived(bonos.filter((b) => b.id_personal === d.id_personal && b.id_bono !== idBono && b.estado !== 'baja').slice(0, 5));

	const opcionesPersonal = $derived(personal.map((p) => ({ value: String(p.id_personal), label: nombrePersona(p), detalle: p.cargo ?? undefined })));
	const opcionesPrograma = $derived([
		{ value: '', label: 'Sin programa (bono individual)' },
		...programas.filter((p) => programaVigente(p, hoy) || p.id_programa === d.id_programa).map((p) => ({ value: String(p.id_programa), label: p.nombre, detalle: `${tipoBono(p.tipo).label} · ${periodoPrograma(p)}` }))
	]);
	const opcionesCentro = $derived([{ value: '', label: 'Sin proyecto / obra' }, ...centros.map((c) => ({ value: String(c.id_centro_costo), label: c.nombre, detalle: c.codigo }))]);
	const opcionesPeriodo = $derived.by(() => {
		const lista = Array.from({ length: 15 }, (_, i) => sumarMesesPeriodo(hoy.slice(0, 7), 2 - i));
		if (!lista.includes(d.periodo)) lista.push(d.periodo);
		return lista.map((p) => ({ value: p, label: nombrePeriodoMes(p) }));
	});

	function elegirPersona(v: string) {
		d.id_personal = Number(v);
		const p = personal.find((x) => x.id_personal === Number(v));
		if (p?.id_centro_costo && !d.id_centro_costo && centros.some((c) => c.id_centro_costo === p.id_centro_costo)) d.id_centro_costo = p.id_centro_costo;
	}
	function elegirPrograma(v: string) {
		d.id_programa = v ? Number(v) : null;
		const p = programas.find((x) => x.id_programa === Number(v));
		if (!p) return;
		d.tipo = p.tipo;
		if (p.id_centro_costo) d.id_centro_costo = p.id_centro_costo;
		if (p.monto_referencial && !(Number(d.monto) > 0)) d.monto = p.monto_referencial;
	}

	async function guardar() {
		const e = validarBono(d);
		if (e) return toast.error(e);
		guardando = true;
		try {
			await guardarBono(supabase, $state.snapshot(d) as DatosBono, idBono, permisosState.userName || null);
			inicial = JSON.stringify(d);
			toast.success(idBono ? 'Solicitud corregida: vuelve a quedar pendiente de aprobación.' : 'Solicitud registrada: queda pendiente de aprobación.');
			await goto('/rrhh/bonos/solicitudes');
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
	let confirmarSalir = $state(false);
	const cancelar = () => (sucio ? (confirmarSalir = true) : goto('/rrhh/bonos/solicitudes'));
	const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	const fecha = (f: string | null) => (f ? f.split('-').reverse().join('/') : '—');
</script>

<svelte:head>
	<title>{idBono ? 'Corregir Bono' : 'Nuevo Bono / Incentivo'} | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo={idBono ? 'Corregir Solicitud de Bono' : 'Nuevo Bono / Incentivo'} subtitulo="Bonos e Incentivos · La solicitud queda pendiente hasta su aprobación">
		{#snippet acciones()}
			<button type="button" onclick={cancelar} disabled={guardando} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
			<button type="button" onclick={guardar} disabled={guardando || cargando} class="h-10 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 shadow-sm disabled:opacity-60 flex items-center gap-2">
				{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if}{idBono ? 'Guardar corrección' : 'Registrar solicitud'}
			</button>
		{/snippet}
	</Encabezado>

	{#if cargando}
		<div class="flex-1 flex items-center justify-center py-24 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando…</span></div>
	{:else}
		<div class="p-4 sm:p-6 nb-grid">
			<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 sm:p-5 min-w-0 flex flex-col gap-4">
				{#if original?.estado === 'rechazado'}
					<div class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><i class="fas fa-circle-xmark mr-1"></i><b>Rechazado</b>{original.revisado_por ? ` por ${original.revisado_por}` : ''}: {original.comentario_revision}</div>
				{/if}
				<h2 class="text-sm font-bold text-slate-800">Datos del Bono</h2>
				<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
					<div class={`${LB} md:col-span-2`}>
						<span>Colaborador *</span>
						<SelectConSaldo options={opcionesPersonal} value={d.id_personal ? String(d.id_personal) : ''} onchange={elegirPersona} placeholder="Busca al colaborador…" encabezadoNombre="Colaborador" />
					</div>
					<div class={`${LB} md:col-span-2`}>
						<span>Programa de Bonos</span>
						<SelectConSaldo options={opcionesPrograma} value={d.id_programa ? String(d.id_programa) : ''} onchange={elegirPrograma} />
					</div>
					<div class={LB}><span>Tipo de Bono *</span><SelectConSaldo options={TIPOS_BONO.map((t) => ({ value: t.value, label: t.label }))} value={d.tipo} onchange={(v) => (d.tipo = v as TipoBono)} /></div>
					<div class={LB}><span>Proyecto / Obra</span><SelectConSaldo options={opcionesCentro} value={d.id_centro_costo ? String(d.id_centro_costo) : ''} onchange={(v) => (d.id_centro_costo = v ? Number(v) : null)} encabezadoNombre="Proyecto / Obra" /></div>
					<div class={LB}><span>Periodo *</span><SelectConSaldo options={opcionesPeriodo} value={d.periodo} onchange={(v) => (d.periodo = v)} /></div>
					<label class={LB}>Monto (S/) *<input class={IN} type="number" min="0.01" step="0.01" bind:value={d.monto} /></label>
					<label class={LB}>Fecha de pago propuesta<input class={IN} type="date" bind:value={d.fecha_pago_programada} /></label>
					<label class={`${LB} md:col-span-2`}>Motivo / Justificación<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" rows="4" maxlength="1000" bind:value={d.motivo} placeholder="Ej. Cumplió el 105% de la meta de avance del mes en la obra…"></textarea></label>
				</div>
				{#if excede && ejecucion}
					<p class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800"><i class="fas fa-triangle-exclamation mr-1"></i>El monto supera lo disponible del programa ({soles(ejecucion.disponible)}). Se puede registrar, pero quien aprueba lo verá.</p>
				{/if}
			</section>

			<aside class="flex flex-col gap-4 min-w-0">
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-3">Colaborador</h3>
					{#if colaborador}
						<div class="flex items-center gap-3">
							<span class="w-12 h-12 rounded-full bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">{#if colaborador.foto_url}<img src={toDriveThumbnailUrl(colaborador.foto_url, 100)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}<i class="fas fa-user text-slate-300"></i>{/if}</span>
							<div class="min-w-0"><div class="text-sm font-bold text-slate-800 truncate">{nombrePersona(colaborador)}</div><div class="text-xs text-slate-500 truncate">{colaborador.cargo ?? 'Sin cargo'}</div></div>
						</div>
						<h4 class="text-xs font-semibold text-slate-600 mt-4 mb-1.5">Últimos bonos</h4>
						<ul class="flex flex-col gap-1.5 text-xs">
							{#each historial as b}
								<li class="flex items-center justify-between gap-2"><span class="text-slate-600 truncate">{nombrePeriodoMes(b.periodo)} · {tipoBono(b.tipo).label}</span><span class="flex items-center gap-1.5 shrink-0"><b class="tabular-nums">{soles(b.monto)}</b><span class={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full border ${ESTADOS_BONO[b.estado].clase}`}>{ESTADOS_BONO[b.estado].texto}</span></span></li>
							{:else}
								<li class="text-slate-400">Sin bonos anteriores.</li>
							{/each}
						</ul>
					{:else}<p class="text-xs text-slate-400">Elige un colaborador para ver sus datos.</p>{/if}
				</section>
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-3">Programa</h3>
					{#if programa && ejecucion}
						<div class="text-sm font-semibold text-slate-800">{programa.nombre}</div>
						<div class="text-xs text-slate-500 mb-3">{tipoBono(programa.tipo).label} · {periodoPrograma(programa)}</div>
						<dl class="flex flex-col gap-1.5 text-xs">
							<div class="flex justify-between"><dt class="text-slate-500">Presupuesto</dt><dd class="font-semibold tabular-nums">{soles(programa.presupuesto)}</dd></div>
							<div class="flex justify-between"><dt class="text-slate-500">Ya otorgado</dt><dd class="font-semibold tabular-nums">{soles(ejecucion.ejecutado)}</dd></div>
							<div class="flex justify-between"><dt class="text-slate-500">Por aprobar</dt><dd class="font-semibold tabular-nums">{soles(ejecucion.pendiente)}</dd></div>
							<div class="flex justify-between border-t border-slate-100 pt-1.5"><dt class="font-semibold text-slate-700">Disponible</dt><dd class={`font-bold tabular-nums ${ejecucion.disponible < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{soles(ejecucion.disponible)}</dd></div>
						</dl>
						{#if programa.criterio}<p class="mt-3 text-[11px] text-slate-500"><b class="text-slate-600">Criterio:</b> {programa.criterio}</p>{/if}
					{:else}<p class="text-xs text-slate-400">Bono individual, sin programa. Elegir un programa controla su presupuesto.</p>{/if}
				</section>
				<p class="rounded-xl bg-blue-50/70 border border-blue-100 px-3 py-2 text-[11px] text-blue-800"><i class="fas fa-circle-info mr-1"></i>Monto en soles, con los impuestos de ley incluidos.{d.fecha_pago_programada ? ` Pago propuesto: ${fecha(d.fecha_pago_programada)}.` : ''}</p>
			</aside>
		</div>
	{/if}
</div>

<ConfirmModal open={confirmarSalir} title="Salir sin guardar" message="Hay cambios sin guardar. ¿Salir de todas formas? Se perderán." confirmLabel="Salir" onConfirm={() => goto('/rrhh/bonos/solicitudes')} onClose={() => (confirmarSalir = false)} />

<style>
	.nb-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		align-items: start;
	}
	@media (min-width: 1024px) {
		.nb-grid {
			grid-template-columns: minmax(0, 1fr) minmax(17rem, 20rem);
		}
	}
</style>
