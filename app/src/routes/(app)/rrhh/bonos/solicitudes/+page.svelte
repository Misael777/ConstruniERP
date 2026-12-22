<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e Incentivos → Solicitudes: todos los bonos (borradores propios, pendientes, aprobados,
	 * rechazados, entregados). ?estado= ?modalidad= ?periodo= ?q= llegan desde el Resumen. Los borradores se envían a
	 * aprobación desde aquí; nuevo y corregir abren la ventana "Nuevo bono o incentivo". Anular = dar de baja (no un pagado: primero se deshace el
	 * pago en Pagos y entregas). "Ver eliminados" (solo admin): restaurar (vuelve a pendiente) o eliminar con contraseña.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, isAdmin } from '$lib/stores/permisos.svelte';
	import { verifyAdminCredentials } from '$lib/shared/adminAuth';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import AdminConfirmModal from '$lib/shared/components/AdminConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import NuevoBonoModal from '$lib/modules/rrhh/components/bonos/NuevoBonoModal.svelte';
	import AvatarBono from '$lib/modules/rrhh/components/bonos/AvatarBono.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import {
		ESTADOS_BONO,
		MODALIDADES,
		MODALIDADES_LISTA,
		TIPOS_BONO,
		anularBono,
		detalleBono,
		eliminarBonoPermanente,
		enviarBorradores,
		estadoBono,
		getBonos,
		idUsuarioActual,
		nombreCentro,
		nombrePeriodoMes,
		nombrePersona,
		puedeCorregirBono,
		restaurarBono,
		tipoBono,
		type Bono,
		type EstadoBono
	} from '$lib/modules/rrhh/services/bonos.service';

	const puedeAprobar = hasPermiso('aprobar_bonos');
	const esAdmin = isAdmin();
	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';

	let cargando = $state(true);
	let bonos = $state<Bono[]>([]);
	let idUsuario = $state<string | null>(null);
	let verEliminados = $state(false);
	let fEstado = $state('');
	let fPeriodo = $state('');
	let fTipo = $state('');
	let fModalidad = $state('');
	let q = $state('');
	const hoy = hoyLima();
	/** Ventana de nuevo / corregir: id = corregir ese bono. */
	let ventana = $state<{ id: number | null } | null>(null);

	async function cargar() {
		try {
			[bonos, idUsuario] = await Promise.all([getBonos(supabase), idUsuarioActual(supabase)]);
		} catch (err) {
			toast.error(`No se pudieron cargar las solicitudes. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(() => {
		const p = new URLSearchParams(window.location.search);
		const e = p.get('estado');
		if (e && e in ESTADOS_BONO && e !== 'baja') fEstado = e;
		const m = p.get('modalidad');
		if (m && m in MODALIDADES) fModalidad = m;
		const per = p.get('periodo');
		if (per && /^\d{4}-\d{2}$/.test(per)) fPeriodo = per;
		q = p.get('q') ?? '';
		void cargar();
	});

	const periodos = $derived([...new Set(bonos.map((b) => b.periodo))].sort().reverse());
	const lista = $derived(
		bonos.filter((b) => {
			if (verEliminados) return b.estado === 'baja';
			if (b.estado === 'baja') return false;
			if (fEstado && b.estado !== fEstado) return false;
			if (fPeriodo && b.periodo !== fPeriodo) return false;
			if (fTipo && b.tipo !== fTipo) return false;
			if (fModalidad && b.modalidad !== fModalidad) return false;
			const t = q.trim().toLowerCase();
			return !t || `${nombrePersona(b.personal)} ${b.personal?.cargo ?? ''} ${b.programa?.nombre ?? ''} ${nombreCentro(b.centro)} ${b.motivo ?? ''} ${b.solicitado_por ?? ''} ${detalleBono(b)}`.toLowerCase().includes(t);
		})
	);
	const conteo = $derived(
		(['borrador', 'pendiente', 'aprobado', 'rechazado', 'pagado'] as EstadoBono[]).map((e) => {
			const xs = bonos.filter((b) => b.estado === e);
			return { e, n: xs.length, monto: xs.reduce((t, b) => t + b.monto, 0) };
		})
	);
	const total = $derived(lista.reduce((t, b) => t + b.monto, 0));
	/** Borradores que esta persona puede enviar (los suyos; quien aprueba, todos los que ve). */
	const enviables = $derived(bonos.filter((b) => b.estado === 'borrador' && puedeCorregirBono(b, idUsuario, puedeAprobar)));
	async function enviar(ids: number[]) {
		try {
			const n = await enviarBorradores(supabase, ids);
			toast.success(n === 1 ? 'Enviado a aprobación.' : `${n} incentivos enviados a aprobación.`);
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}

	let confirmar = $state<{ titulo: string; mensaje: string; boton: string; accion: () => Promise<void> } | null>(null);
	async function ejecutar() {
		if (!confirmar) return;
		try {
			await confirmar.accion();
			confirmar = null;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	let confirmarAdmin = $state<{ titulo: string; mensaje: string; accion: () => Promise<void> } | null>(null);
	async function ejecutarAdmin(email: string, password: string) {
		if (!confirmarAdmin) return;
		const v = await verifyAdminCredentials(email, password);
		if (!v.success) return void toast.error(v.message);
		try {
			await confirmarAdmin.accion();
			confirmarAdmin = null;
			toast.success('Eliminado permanentemente.');
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}

	const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	const fecha = (f: string | null) => (f ? f.split('-').reverse().join('/') : '—');
	const desc = (b: Bono) => `${nombrePersona(b.personal)} · ${soles(b.monto)} (${nombrePeriodoMes(b.periodo)})`;
</script>

<svelte:head>
	<title>Solicitudes de Bonos | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo={verEliminados ? 'Bonos anulados' : 'Solicitudes de Bonos'} subtitulo={verEliminados ? 'Solo administradores: restaurar o eliminar permanentemente' : 'Bonos e Incentivos · Todas las solicitudes y su estado'}>
		{#snippet acciones()}
			{#if !verEliminados && enviables.length}<button type="button" onclick={() => (confirmar = { titulo: 'Enviar borradores a aprobación', mensaje: `Se enviarán ${enviables.length} borrador${enviables.length === 1 ? '' : 'es'} (${soles(enviables.reduce((t, b) => t + b.monto, 0))}) a aprobación.`, boton: 'Enviar', accion: () => enviar(enviables.map((b) => b.id_bono)) })} class="h-10 px-4 rounded-xl border border-blue-200 bg-white text-blue-700 text-sm font-semibold flex items-center gap-2 hover:bg-blue-50"><i class="fas fa-paper-plane"></i> Enviar borradores ({enviables.length})</button>{/if}
			{#if !verEliminados}<button type="button" onclick={() => (ventana = { id: null })} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm"><i class="fas fa-plus"></i> Nuevo bono o incentivo</button>{/if}
			{#if esAdmin}
				<button type="button" onclick={() => (verEliminados = !verEliminados)} class={`h-10 px-3 rounded-xl border text-sm font-semibold flex items-center gap-2 ${verEliminados ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
					<i class={`fas ${verEliminados ? 'fa-arrow-left' : 'fa-trash-can-arrow-up'}`}></i>{verEliminados ? 'Volver' : 'Ver eliminados'}
				</button>
			{/if}
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		{#if !verEliminados}
			<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
				{#each conteo as c}
					<button type="button" onclick={() => (fEstado = fEstado === c.e ? '' : c.e)} class={`text-left bg-white border rounded-2xl shadow-sm p-3 ${fEstado === c.e ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-100 hover:border-slate-200'}`}>
						<span class={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${ESTADOS_BONO[c.e].clase}`}>{c.e === 'pagado' ? 'Pagado / entregado' : ESTADOS_BONO[c.e].texto}</span>
						<div class="mt-1.5 text-xl font-bold text-slate-800">{c.n}</div>
						<div class="text-xs text-slate-500 tabular-nums">{soles(c.monto)}</div>
					</button>
				{/each}
			</div>
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
				<div class={LB}><span>Estado</span><SelectConSaldo options={[{ value: '', label: 'Todos' }, ...(['borrador', 'pendiente', 'aprobado', 'rechazado', 'pagado'] as const).map((e) => ({ value: e, label: e === 'pagado' ? 'Pagado / entregado' : ESTADOS_BONO[e].texto }))]} value={fEstado} onchange={(v) => (fEstado = v)} /></div>
				<div class={LB}><span>Modalidad</span><SelectConSaldo options={[{ value: '', label: 'Todas' }, ...MODALIDADES_LISTA.map((m) => ({ value: m, label: MODALIDADES[m].texto }))]} value={fModalidad} onchange={(v) => (fModalidad = v)} /></div>
				<div class={LB}><span>Periodo</span><SelectConSaldo options={[{ value: '', label: 'Todos' }, ...periodos.map((p) => ({ value: p, label: nombrePeriodoMes(p) }))]} value={fPeriodo} onchange={(v) => (fPeriodo = v)} /></div>
				<div class={LB}><span>Motivo</span><SelectConSaldo options={[{ value: '', label: 'Todos' }, ...TIPOS_BONO.map((t) => ({ value: t.value, label: t.label }))]} value={fTipo} onchange={(v) => (fTipo = v)} /></div>
				<label class={LB}>Buscar<input class={IN} bind:value={q} placeholder="Colaborador, programa, obra…" /></label>
			</div>
		{/if}

		<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
			{#if cargando}
				<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-xs min-w-[62rem]">
						<thead><tr class="text-left text-[10px] uppercase text-slate-400 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2"><th>N°</th><th>Colaborador</th><th>Incentivo</th><th>Proyecto / Obra</th><th>Periodo</th><th class="text-right">Monto</th><th>Solicitud</th><th>Estado</th><th class="text-right">Acciones</th></tr></thead>
						<tbody>
							{#each lista as b}
								<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:px-2 align-top">
									<td class="text-slate-400">{b.id_bono}</td>
									<td>
										<span class="flex items-center gap-2 min-w-0">
											<AvatarBono p={b.personal} clase="w-7 h-7" />
											<span class="min-w-0"><span class="block font-semibold text-slate-800">{nombrePersona(b.personal)}</span><span class="block text-[10px] text-slate-400">{b.personal?.cargo ?? ''}</span></span>
										</span>
									</td>
									<td><div class="flex items-center gap-1.5"><span class={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${MODALIDADES[b.modalidad].chip}`}>{MODALIDADES[b.modalidad].corto}</span><span class="text-slate-700">{detalleBono(b)}</span></div><div class="text-[10px] flex items-center gap-1 text-slate-500 mt-0.5"><span class="w-1.5 h-1.5 rounded-full" style:background-color={tipoBono(b.tipo).color}></span>{tipoBono(b.tipo).label} · {b.programa?.nombre ?? 'Individual'}</div></td>
									<td class="text-slate-600">{nombreCentro(b.centro)}</td>
									<td class="whitespace-nowrap text-slate-600">{nombrePeriodoMes(b.periodo)}</td>
									<td class="text-right font-semibold tabular-nums whitespace-nowrap">{soles(b.monto)}</td>
									<td class="whitespace-nowrap text-slate-500">{fecha(b.fecha_solicitud)}<div class="text-[10px] text-slate-400">{b.solicitado_por ?? ''}</div></td>
									<td>
										<span class={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${estadoBono(b).clase}`}>{estadoBono(b).texto}</span>
										{#if b.estado === 'rechazado' && b.comentario_revision}<div class="text-[10px] text-rose-600 mt-1 max-w-[12rem]" title={b.comentario_revision}>{b.comentario_revision}</div>{/if}
										{#if b.estado === 'aprobado' && b.fecha_pago_programada}<div class="text-[10px] text-slate-400 mt-1">Prevista: {fecha(b.fecha_pago_programada)}</div>{/if}
										{#if b.estado === 'pagado'}<div class="text-[10px] text-slate-400 mt-1">{fecha(b.fecha_pago)}</div>{/if}
									</td>
									<td class="text-right whitespace-nowrap">
										{#if verEliminados}
											<button type="button" onclick={() => (confirmar = { titulo: 'Restaurar bono', mensaje: `${desc(b)} vuelve como solicitud pendiente de aprobación.`, boton: 'Restaurar', accion: async () => { await restaurarBono(supabase, b.id_bono); toast.success('Bono restaurado como pendiente.'); } })} class="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100">Restaurar</button>
											<button type="button" onclick={() => (confirmarAdmin = { titulo: 'Eliminar bono permanentemente', mensaje: `Se borrará el bono de ${desc(b)}. Ingresa el correo y la contraseña de un administrador.`, accion: () => eliminarBonoPermanente(supabase, b.id_bono) })} class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100 ml-1">Eliminar permanentemente</button>
										{:else}
											{#if b.estado === 'pendiente' && puedeAprobar}<a href={`/rrhh/bonos/aprobaciones?id=${b.id_bono}`} class="inline-flex px-2 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100 mr-1">Revisar</a>{/if}
											{#if b.estado === 'borrador' && puedeCorregirBono(b, idUsuario, puedeAprobar)}<button type="button" onclick={() => enviar([b.id_bono])} class="inline-flex px-2 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100 mr-1">Enviar</button>{/if}
											{#if puedeCorregirBono(b, idUsuario, puedeAprobar)}<button type="button" onclick={() => (ventana = { id: b.id_bono })} class="inline-flex w-7 h-7 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600" title="Corregir" aria-label="Corregir"><i class="fas fa-pen"></i></button>{/if}
											{#if puedeCorregirBono(b, idUsuario, puedeAprobar) || (puedeAprobar && b.estado === 'aprobado')}
												<button type="button" onclick={() => (confirmar = { titulo: 'Anular bono', mensaje: `Se anulará el bono de ${desc(b)}. Un administrador puede restaurarlo.`, boton: 'Anular', accion: async () => { await anularBono(supabase, b.id_bono); toast.success('Bono anulado.'); } })} class="w-7 h-7 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600" title="Anular" aria-label="Anular"><i class="fas fa-ban"></i></button>
											{/if}
										{/if}
									</td>
								</tr>
							{:else}
								<tr><td colspan="9" class="py-12 text-center text-slate-400">{verEliminados ? 'No hay bonos anulados.' : 'No hay solicitudes con este filtro.'}</td></tr>
							{/each}
						</tbody>
						{#if lista.length}
							<tfoot><tr class="border-t-2 border-slate-200 font-bold text-slate-800 [&_td]:py-2 [&_td]:px-2"><td colspan="5">Total ({lista.length})</td><td class="text-right tabular-nums">{soles(total)}</td><td colspan="3"></td></tr></tfoot>
						{/if}
					</table>
				</div>
			{/if}
		</section>
	</div>
</div>

<ConfirmModal open={!!confirmar} title={confirmar?.titulo ?? ''} message={confirmar?.mensaje ?? ''} confirmLabel={confirmar?.boton ?? 'Confirmar'} onConfirm={ejecutar} onClose={() => (confirmar = null)} />
<NuevoBonoModal open={!!ventana} idBono={ventana?.id ?? null} {hoy} onClose={() => (ventana = null)} onGuardado={async () => { ventana = null; await cargar(); }} />
<AdminConfirmModal open={!!confirmarAdmin} title={confirmarAdmin?.titulo ?? ''} message={confirmarAdmin?.mensaje ?? ''} confirmLabel="Eliminar permanentemente" onConfirm={ejecutarAdmin} onClose={() => (confirmarAdmin = null)} />
