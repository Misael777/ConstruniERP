<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e Incentivos → Aprobaciones (aprobar_bonos). Solicitudes pendientes: Aprobar (con fecha
	 * de pago programada) o Rechazar (con motivo, obligatorio). ?id=N abre esa solicitud. Muestra el presupuesto del
	 * programa para que quien aprueba vea si se excede.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, permisosState } from '$lib/stores/permisos.svelte';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import {
		MODALIDADES,
		detalleBono,
		ejecucionPrograma,
		estadoBono,
		getBonos,
		getProgramas,
		nombreCentro,
		nombrePeriodoMes,
		nombrePersona,
		revisarBono,
		tipoBono,
		type Bono,
		type ProgramaBono
	} from '$lib/modules/rrhh/services/bonos.service';

	const puedeAprobar = hasPermiso('aprobar_bonos');
	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';

	let cargando = $state(true);
	let bonos = $state<Bono[]>([]);
	let programas = $state<ProgramaBono[]>([]);
	let seleccion = $state<Set<number>>(new Set());

	async function cargar() {
		try {
			[bonos, programas] = await Promise.all([getBonos(supabase), getProgramas(supabase)]);
		} catch (err) {
			toast.error(`No se pudieron cargar las solicitudes. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(async () => {
		if (!puedeAprobar) return void (cargando = false);
		await cargar();
		const id = Number(new URLSearchParams(window.location.search).get('id'));
		const b = bonos.find((x) => x.id_bono === id);
		if (b?.estado === 'pendiente') abrir(b, 'aprobado');
		else if (id) toast.error('Esa solicitud ya no está pendiente.');
	});

	const vivos = $derived(bonos.filter((b) => b.estado !== 'baja'));
	const pendientes = $derived(vivos.filter((b) => b.estado === 'pendiente').sort((a, b) => a.fecha_solicitud.localeCompare(b.fecha_solicitud) || a.id_bono - b.id_bono));
	const totalPend = $derived(pendientes.reduce((t, b) => t + b.monto, 0));
	const revisadosRecientes = $derived(vivos.filter((b) => b.fecha_revision && b.estado !== 'pendiente').sort((a, b) => (b.fecha_revision ?? '').localeCompare(a.fecha_revision ?? '')).slice(0, 8));
	const ejecucionDe = (b: Bono) => {
		const p = programas.find((x) => x.id_programa === b.id_programa);
		return p ? { p, e: ejecucionPrograma(p, vivos) } : null;
	};

	let modal = $state<{ open: boolean; bono: Bono | null; decision: 'aprobado' | 'rechazado'; fechaPago: string; comentario: string }>({ open: false, bono: null, decision: 'aprobado', fechaPago: '', comentario: '' });
	let guardando = $state(false);
	function abrir(b: Bono, decision: 'aprobado' | 'rechazado') {
		modal = { open: true, bono: b, decision, fechaPago: b.fecha_pago_programada ?? '', comentario: '' };
	}
	async function confirmar() {
		const b = modal.bono;
		if (!b) return;
		if (modal.decision === 'rechazado' && !modal.comentario.trim()) return toast.error('Indica el motivo del rechazo.');
		guardando = true;
		try {
			await revisarBono(supabase, b.id_bono, modal.decision, { comentario: modal.comentario, fechaPagoProgramada: modal.fechaPago || null, usuario: permisosState.userName || null });
			toast.success(modal.decision === 'aprobado' ? 'Bono aprobado.' : 'Bono rechazado.');
			modal.open = false;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
	// Aprobación en lote (las seleccionadas, sin cambiar su fecha de pago propuesta).
	let aprobandoLote = $state(false);
	async function aprobarSeleccion() {
		aprobandoLote = true;
		let ok = 0;
		const errores: string[] = [];
		for (const id of seleccion) {
			try {
				await revisarBono(supabase, id, 'aprobado', { usuario: permisosState.userName || null });
				ok++;
			} catch (err) {
				errores.push(`N° ${id}: ${describeError(err)}`);
			}
		}
		aprobandoLote = false;
		seleccion = new Set();
		if (ok) toast.success(`${ok} bono${ok === 1 ? '' : 's'} aprobado${ok === 1 ? '' : 's'}.`);
		if (errores.length) toast.error(errores.join(' · '));
		await cargar();
	}
	function alternar(id: number) {
		const s = new Set(seleccion);
		if (s.has(id)) s.delete(id);
		else s.add(id);
		seleccion = s;
	}

	const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	const fecha = (f: string | null) => (f ? f.split('-').reverse().join('/') : '—');
</script>

<svelte:head>
	<title>Aprobaciones de Bonos | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Aprobaciones" subtitulo="Bonos e Incentivos · Solicitudes pendientes de aprobación">
		{#snippet acciones()}
			{#if seleccion.size}
				<button type="button" onclick={aprobarSeleccion} disabled={aprobandoLote} class="h-10 px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700 disabled:opacity-60">
					{#if aprobandoLote}<i class="fas fa-spinner fa-spin"></i>{:else}<i class="fas fa-check-double"></i>{/if} Aprobar {seleccion.size} seleccionado{seleccion.size === 1 ? '' : 's'}
				</button>
			{/if}
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		{#if !puedeAprobar}
			<div class="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800"><i class="fas fa-lock mr-1"></i>Necesitas el permiso <b>"Bonos e Incentivos: aprobar o rechazar"</b> (IAM → Roles y Permisos).</div>
		{:else if cargando}
			<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
		{:else}
			<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
				<div class="flex flex-wrap items-center justify-between gap-2 mb-3">
					<h3 class="text-sm font-bold text-slate-800">Pendientes ({pendientes.length})</h3>
					<span class="text-xs text-slate-500">Total por aprobar: <b class="text-slate-800 tabular-nums">{soles(totalPend)}</b></span>
				</div>
				<div class="overflow-x-auto">
					<table class="w-full text-xs min-w-[62rem]">
						<thead><tr class="text-left text-[10px] uppercase text-slate-400 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2">
							<th class="w-8"><input type="checkbox" class="w-4 h-4 accent-blue-600" aria-label="Seleccionar todos" checked={pendientes.length > 0 && seleccion.size === pendientes.length} onchange={(e) => (seleccion = (e.currentTarget as HTMLInputElement).checked ? new Set(pendientes.map((b) => b.id_bono)) : new Set())} /></th>
							<th>Colaborador</th><th>Incentivo</th><th>Proyecto</th><th>Periodo</th><th class="text-right">Monto</th><th>Presupuesto del programa</th><th>Solicitud</th><th class="text-right">Acción</th>
						</tr></thead>
						<tbody>
							{#each pendientes as b}
								{@const ej = ejecucionDe(b)}
								<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:px-2 align-top">
									<td><input type="checkbox" class="w-4 h-4 accent-blue-600" checked={seleccion.has(b.id_bono)} onchange={() => alternar(b.id_bono)} aria-label={`Seleccionar ${nombrePersona(b.personal)}`} /></td>
									<td>
										<span class="flex items-center gap-2">
											<span class="w-7 h-7 rounded-full bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">{#if b.personal?.foto_url}<img src={toDriveThumbnailUrl(b.personal.foto_url, 64)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}<i class="fas fa-user text-[10px] text-slate-300"></i>{/if}</span>
											<span><span class="block font-semibold text-slate-800">{nombrePersona(b.personal)}</span><span class="block text-[10px] text-slate-400">{b.personal?.cargo ?? ''}</span></span>
										</span>
										{#if b.motivo}<div class="text-[10px] text-slate-500 mt-1 max-w-[16rem]">{b.motivo}</div>{/if}
									</td>
									<td><div class="flex items-center gap-1.5"><span class={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${MODALIDADES[b.modalidad].chip}`}>{MODALIDADES[b.modalidad].corto}</span><span class="text-slate-700">{detalleBono(b)}</span></div><div class="text-[10px] text-slate-500 mt-0.5">{tipoBono(b.tipo).label} · {b.programa?.nombre ?? 'Individual'}{b.lote ? ' · registrado en grupo' : ''}</div></td>
									<td class="text-slate-600">{nombreCentro(b.centro)}</td>
									<td class="whitespace-nowrap text-slate-600">{nombrePeriodoMes(b.periodo)}</td>
									<td class="text-right font-semibold tabular-nums whitespace-nowrap">{soles(b.monto)}</td>
									<td class="whitespace-nowrap">
										{#if ej && ej.p.presupuesto > 0}
											<div class={ej.e.disponible < b.monto ? 'text-rose-600 font-semibold' : 'text-slate-600'}>Disponible {soles(ej.e.disponible)}</div>
											<div class="text-[10px] text-slate-400">de {soles(ej.p.presupuesto)}</div>
										{:else}<span class="text-slate-400">—</span>{/if}
									</td>
									<td class="whitespace-nowrap text-slate-500">{fecha(b.fecha_solicitud)}<div class="text-[10px] text-slate-400">{b.solicitado_por ?? ''}</div></td>
									<td class="text-right whitespace-nowrap">
										<button type="button" onclick={() => abrir(b, 'aprobado')} class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100">Aprobar</button>
										<button type="button" onclick={() => abrir(b, 'rechazado')} class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100 ml-1">Rechazar</button>
									</td>
								</tr>
							{:else}
								<tr><td colspan="9" class="py-12 text-center text-slate-400"><i class="fas fa-circle-check text-emerald-500 mr-1"></i>No hay solicitudes pendientes.</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>

			<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
				<h3 class="text-sm font-bold text-slate-800 mb-3">Revisadas recientemente</h3>
				<ul class="flex flex-col divide-y divide-slate-100 text-xs">
					{#each revisadosRecientes as b}
						<li class="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
							<span class={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${estadoBono(b).clase}`}>{estadoBono(b).texto}</span>
							<span class="font-semibold text-slate-700">{nombrePersona(b.personal)}</span>
							<span class="text-slate-500">{detalleBono(b)} · {nombrePeriodoMes(b.periodo)}</span>
							<span class="font-semibold tabular-nums">{soles(b.monto)}</span>
							<span class="text-slate-400 ml-auto">{b.revisado_por ?? ''} · {b.fecha_revision ? new Date(b.fecha_revision).toLocaleDateString('es-PE') : ''}</span>
						</li>
					{:else}
						<li class="py-6 text-center text-slate-400">Sin revisiones todavía.</li>
					{/each}
				</ul>
			</section>
		{/if}
	</div>
</div>

<ModalBase open={modal.open} titulo={modal.decision === 'aprobado' ? 'Aprobar Bono' : 'Rechazar Bono'} icono={modal.decision === 'aprobado' ? 'fa-circle-check' : 'fa-circle-xmark'} ancho="max-w-lg" {guardando} textoGuardar={modal.decision === 'aprobado' ? 'Aprobar' : 'Rechazar'} onClose={() => (modal.open = false)} onGuardar={confirmar}>
	{#if modal.bono}
		{@const b = modal.bono}
		{@const ej = ejecucionDe(b)}
		<dl class="grid grid-cols-2 gap-x-4 gap-y-2 text-xs rounded-xl bg-slate-50 p-3">
			<div><dt class="text-slate-500">Colaborador</dt><dd class="font-semibold text-slate-800">{nombrePersona(b.personal)}</dd></div>
			<div><dt class="text-slate-500">Monto</dt><dd class="font-bold text-slate-800">{soles(b.monto)}</dd></div>
			<div><dt class="text-slate-500">Incentivo</dt><dd class="text-slate-700">{MODALIDADES[b.modalidad].texto} · {detalleBono(b)}</dd></div>
			<div><dt class="text-slate-500">Motivo · Programa</dt><dd class="text-slate-700">{tipoBono(b.tipo).label} · {b.programa?.nombre ?? 'Individual'}</dd></div>
			{#if b.fecha_vencimiento}<div><dt class="text-slate-500">Vencimiento del vale</dt><dd class="text-slate-700">{fecha(b.fecha_vencimiento)}</dd></div>{/if}
			<div><dt class="text-slate-500">Periodo</dt><dd class="text-slate-700">{nombrePeriodoMes(b.periodo)}</dd></div>
			<div class="col-span-2"><dt class="text-slate-500">Comentario</dt><dd class="text-slate-700">{b.motivo || '—'}</dd></div>
		</dl>
		{#if ej && ej.p.presupuesto > 0 && modal.decision === 'aprobado' && ej.e.disponible < b.monto}
			<p class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800"><i class="fas fa-triangle-exclamation mr-1"></i>Al aprobarlo, el programa supera su presupuesto (disponible {soles(ej.e.disponible)}).</p>
		{/if}
		<div class="flex gap-2">
			<button type="button" onclick={() => (modal.decision = 'aprobado')} class={`flex-1 h-9 rounded-xl border text-sm font-semibold ${modal.decision === 'aprobado' ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-200 text-slate-500'}`}>Aprobar</button>
			<button type="button" onclick={() => (modal.decision = 'rechazado')} class={`flex-1 h-9 rounded-xl border text-sm font-semibold ${modal.decision === 'rechazado' ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-200 text-slate-500'}`}>Rechazar</button>
		</div>
		{#if modal.decision === 'aprobado'}
			<label class={LB}>{b.modalidad === 'monetario' ? 'Fecha de pago programada' : 'Fecha de entrega programada'}<input class={IN} type="date" bind:value={modal.fechaPago} /></label>
		{/if}
		<label class={LB}>{modal.decision === 'rechazado' ? 'Motivo del rechazo *' : 'Comentario (opcional)'}<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="3" maxlength="500" bind:value={modal.comentario}></textarea></label>
	{/if}
</ModalBase>
