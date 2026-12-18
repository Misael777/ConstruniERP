<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e Incentivos → Solicitudes: todos los bonos (pendientes, aprobados, rechazados, pagados).
	 * ?estado=pendiente|…  ?q=texto  llegan desde el Dashboard. Anular = dar de baja (no un pagado: primero se deshace el
	 * pago en Historial de Pagos). "Ver eliminados" (solo admin): restaurar (vuelve a pendiente) o eliminar con contraseña.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, isAdmin } from '$lib/stores/permisos.svelte';
	import { verifyAdminCredentials } from '$lib/shared/adminAuth';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import AdminConfirmModal from '$lib/shared/components/AdminConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import {
		ESTADOS_BONO,
		TIPOS_BONO,
		anularBono,
		eliminarBonoPermanente,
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
	let q = $state('');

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
			const t = q.trim().toLowerCase();
			return !t || `${nombrePersona(b.personal)} ${b.personal?.cargo ?? ''} ${b.programa?.nombre ?? ''} ${nombreCentro(b.centro)} ${b.motivo ?? ''} ${b.solicitado_por ?? ''}`.toLowerCase().includes(t);
		})
	);
	const conteo = $derived(
		(['pendiente', 'aprobado', 'rechazado', 'pagado'] as EstadoBono[]).map((e) => {
			const xs = bonos.filter((b) => b.estado === e);
			return { e, n: xs.length, monto: xs.reduce((t, b) => t + b.monto, 0) };
		})
	);
	const total = $derived(lista.reduce((t, b) => t + b.monto, 0));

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
			{#if !verEliminados}<a href="/rrhh/bonos/nuevo" class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm"><i class="fas fa-plus"></i> Nuevo Bono / Incentivo</a>{/if}
			{#if esAdmin}
				<button type="button" onclick={() => (verEliminados = !verEliminados)} class={`h-10 px-3 rounded-xl border text-sm font-semibold flex items-center gap-2 ${verEliminados ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
					<i class={`fas ${verEliminados ? 'fa-arrow-left' : 'fa-trash-can-arrow-up'}`}></i>{verEliminados ? 'Volver' : 'Ver eliminados'}
				</button>
			{/if}
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		{#if !verEliminados}
			<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
				{#each conteo as c}
					<button type="button" onclick={() => (fEstado = fEstado === c.e ? '' : c.e)} class={`text-left bg-white border rounded-2xl shadow-sm p-3 ${fEstado === c.e ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-100 hover:border-slate-200'}`}>
						<span class={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${ESTADOS_BONO[c.e].clase}`}>{ESTADOS_BONO[c.e].texto}</span>
						<div class="mt-1.5 text-xl font-bold text-slate-800">{c.n}</div>
						<div class="text-xs text-slate-500 tabular-nums">{soles(c.monto)}</div>
					</button>
				{/each}
			</div>
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
				<div class={LB}><span>Estado</span><SelectConSaldo options={[{ value: '', label: 'Todos' }, ...(['pendiente', 'aprobado', 'rechazado', 'pagado'] as const).map((e) => ({ value: e, label: ESTADOS_BONO[e].texto }))]} value={fEstado} onchange={(v) => (fEstado = v)} /></div>
				<div class={LB}><span>Periodo</span><SelectConSaldo options={[{ value: '', label: 'Todos' }, ...periodos.map((p) => ({ value: p, label: nombrePeriodoMes(p) }))]} value={fPeriodo} onchange={(v) => (fPeriodo = v)} /></div>
				<div class={LB}><span>Tipo</span><SelectConSaldo options={[{ value: '', label: 'Todos' }, ...TIPOS_BONO.map((t) => ({ value: t.value, label: t.label }))]} value={fTipo} onchange={(v) => (fTipo = v)} /></div>
				<label class={LB}>Buscar<input class={IN} bind:value={q} placeholder="Colaborador, programa, obra…" /></label>
			</div>
		{/if}

		<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
			{#if cargando}
				<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-xs min-w-[62rem]">
						<thead><tr class="text-left text-[10px] uppercase text-slate-400 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2"><th>N°</th><th>Colaborador</th><th>Programa / Tipo</th><th>Proyecto / Obra</th><th>Periodo</th><th class="text-right">Monto</th><th>Solicitud</th><th>Estado</th><th class="text-right">Acciones</th></tr></thead>
						<tbody>
							{#each lista as b}
								<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:px-2 align-top">
									<td class="text-slate-400">{b.id_bono}</td>
									<td>
										<span class="flex items-center gap-2 min-w-0">
											<span class="w-7 h-7 rounded-full bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">{#if b.personal?.foto_url}<img src={toDriveThumbnailUrl(b.personal.foto_url, 64)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}<i class="fas fa-user text-[10px] text-slate-300"></i>{/if}</span>
											<span class="min-w-0"><span class="block font-semibold text-slate-800">{nombrePersona(b.personal)}</span><span class="block text-[10px] text-slate-400">{b.personal?.cargo ?? ''}</span></span>
										</span>
									</td>
									<td><div class="text-slate-700">{b.programa?.nombre ?? 'Individual'}</div><div class="text-[10px] flex items-center gap-1 text-slate-500"><span class="w-1.5 h-1.5 rounded-full" style:background-color={tipoBono(b.tipo).color}></span>{tipoBono(b.tipo).label}</div></td>
									<td class="text-slate-600">{nombreCentro(b.centro)}</td>
									<td class="whitespace-nowrap text-slate-600">{nombrePeriodoMes(b.periodo)}</td>
									<td class="text-right font-semibold tabular-nums whitespace-nowrap">{soles(b.monto)}</td>
									<td class="whitespace-nowrap text-slate-500">{fecha(b.fecha_solicitud)}<div class="text-[10px] text-slate-400">{b.solicitado_por ?? ''}</div></td>
									<td>
										<span class={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${ESTADOS_BONO[b.estado].clase}`}>{ESTADOS_BONO[b.estado].texto}</span>
										{#if b.estado === 'rechazado' && b.comentario_revision}<div class="text-[10px] text-rose-600 mt-1 max-w-[12rem]" title={b.comentario_revision}>{b.comentario_revision}</div>{/if}
										{#if b.estado === 'aprobado' && b.fecha_pago_programada}<div class="text-[10px] text-slate-400 mt-1">Pago: {fecha(b.fecha_pago_programada)}</div>{/if}
										{#if b.estado === 'pagado'}<div class="text-[10px] text-slate-400 mt-1">{fecha(b.fecha_pago)}</div>{/if}
									</td>
									<td class="text-right whitespace-nowrap">
										{#if verEliminados}
											<button type="button" onclick={() => (confirmar = { titulo: 'Restaurar bono', mensaje: `${desc(b)} vuelve como solicitud pendiente de aprobación.`, boton: 'Restaurar', accion: async () => { await restaurarBono(supabase, b.id_bono); toast.success('Bono restaurado como pendiente.'); } })} class="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100">Restaurar</button>
											<button type="button" onclick={() => (confirmarAdmin = { titulo: 'Eliminar bono permanentemente', mensaje: `Se borrará el bono de ${desc(b)}. Ingresa el correo y la contraseña de un administrador.`, accion: () => eliminarBonoPermanente(supabase, b.id_bono) })} class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100 ml-1">Eliminar permanentemente</button>
										{:else}
											{#if b.estado === 'pendiente' && puedeAprobar}<a href={`/rrhh/bonos/aprobaciones?id=${b.id_bono}`} class="inline-flex px-2 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100 mr-1">Revisar</a>{/if}
											{#if puedeCorregirBono(b, idUsuario, puedeAprobar)}<a href={`/rrhh/bonos/nuevo?id=${b.id_bono}`} class="inline-flex w-7 h-7 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600" title="Corregir" aria-label="Corregir"><i class="fas fa-pen"></i></a>{/if}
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
<AdminConfirmModal open={!!confirmarAdmin} title={confirmarAdmin?.titulo ?? ''} message={confirmarAdmin?.mensaje ?? ''} confirmLabel="Eliminar permanentemente" onConfirm={ejecutarAdmin} onClose={() => (confirmarAdmin = null)} />
