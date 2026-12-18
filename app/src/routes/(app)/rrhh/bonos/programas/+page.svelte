<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e Incentivos → Programas. Crear / editar / pausar / finalizar programas (aprobar_bonos);
	 * el resto solo los ve. Dar de baja oculta el programa; "Ver eliminados" (solo admin) restaura o elimina
	 * permanentemente con contraseña (los bonos del programa se conservan, sin programa).
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, isAdmin, permisosState } from '$lib/stores/permisos.svelte';
	import { verifyAdminCredentials } from '$lib/shared/adminAuth';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import AdminConfirmModal from '$lib/shared/components/AdminConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import {
		ESTADOS_PROGRAMA,
		PERIODICIDADES,
		TIPOS_BONO,
		cambiarEstadoPrograma,
		ejecucionPrograma,
		eliminarProgramaPermanente,
		getBonos,
		getCentrosBonos,
		getProgramas,
		guardarPrograma,
		nombreCentro,
		periodoPrograma,
		programaVigente,
		tipoBono,
		validarPrograma,
		type Bono,
		type CentroBono,
		type DatosPrograma,
		type EstadoPrograma,
		type Periodicidad,
		type ProgramaBono,
		type TipoBono
	} from '$lib/modules/rrhh/services/bonos.service';

	const hoy = hoyLima();
	const puedeEditar = hasPermiso('aprobar_bonos');
	const esAdmin = isAdmin();
	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';

	let cargando = $state(true);
	let programas = $state<ProgramaBono[]>([]);
	let bonos = $state<Bono[]>([]);
	let centros = $state<CentroBono[]>([]);
	let verEliminados = $state(false);
	let fEstado = $state('vigentes');
	let fTipo = $state('');
	let q = $state('');

	async function cargar() {
		try {
			[programas, bonos, centros] = await Promise.all([getProgramas(supabase), getBonos(supabase), getCentrosBonos(supabase)]);
		} catch (err) {
			toast.error(`No se pudieron cargar los programas. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	const vivos = $derived(bonos.filter((b) => b.estado !== 'baja'));
	const lista = $derived(
		programas.filter((p) => {
			if (verEliminados) return p.estado === 'baja';
			if (p.estado === 'baja') return false;
			if (fEstado === 'vigentes' && !programaVigente(p, hoy)) return false;
			if (fEstado && fEstado !== 'vigentes' && p.estado !== fEstado) return false;
			if (fTipo && p.tipo !== fTipo) return false;
			const t = q.trim().toLowerCase();
			return !t || `${p.nombre} ${p.descripcion ?? ''} ${nombreCentro(p.centro)}`.toLowerCase().includes(t);
		})
	);
	const totales = $derived(lista.reduce((t, p) => { const e = ejecucionPrograma(p, vivos); return { presupuesto: t.presupuesto + p.presupuesto, ejecutado: t.ejecutado + e.ejecutado }; }, { presupuesto: 0, ejecutado: 0 }));

	// ── Formulario ──
	const nuevo = (): DatosPrograma => ({ nombre: '', tipo: 'desempeno', descripcion: '', criterio: '', periodicidad: 'mensual', fecha_inicio: `${hoy.slice(0, 7)}-01`, fecha_fin: null, presupuesto: 0, monto_referencial: null, id_centro_costo: null });
	let modal = $state<{ open: boolean; id: number | null; d: DatosPrograma }>({ open: false, id: null, d: nuevo() });
	let guardando = $state(false);
	function abrir(p: ProgramaBono | null) {
		modal = p
			? { open: true, id: p.id_programa, d: { nombre: p.nombre, tipo: p.tipo, descripcion: p.descripcion ?? '', criterio: p.criterio ?? '', periodicidad: p.periodicidad, fecha_inicio: p.fecha_inicio, fecha_fin: p.fecha_fin, presupuesto: p.presupuesto, monto_referencial: p.monto_referencial, id_centro_costo: p.id_centro_costo } }
			: { open: true, id: null, d: nuevo() };
	}
	/** Fin sugerido según la periodicidad (último día del mes / trimestre / semestre / año). */
	function sugerirFin() {
		const f = modal.d.fecha_inicio;
		if (!f || modal.d.periodicidad === 'unico') return;
		const a = Number(f.slice(0, 4));
		const m = Number(f.slice(5, 7));
		const meses = { mensual: m, trimestral: Math.ceil(m / 3) * 3, semestral: m <= 6 ? 6 : 12, anual: 12 }[modal.d.periodicidad];
		modal.d.fecha_fin = new Date(Date.UTC(a, meses, 0)).toISOString().slice(0, 10);
	}
	async function guardar() {
		const e = validarPrograma(modal.d);
		if (e) return toast.error(e);
		guardando = true;
		try {
			await guardarPrograma(supabase, $state.snapshot(modal.d) as DatosPrograma, modal.id, permisosState.userName || null);
			toast.success(modal.id ? 'Programa actualizado.' : 'Programa creado.');
			modal.open = false;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}

	// ── Estados / baja ──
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
	const cambiar = (p: ProgramaBono, estado: EstadoPrograma, titulo: string, mensaje: string, boton: string) =>
		(confirmar = { titulo, mensaje, boton, accion: async () => { await cambiarEstadoPrograma(supabase, p.id_programa, estado); toast.success('Programa actualizado.'); } });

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
	const opcionesCentro = $derived([{ value: '', label: 'Todas las obras' }, ...centros.map((c) => ({ value: String(c.id_centro_costo), label: c.nombre, detalle: c.codigo }))]);
</script>

<svelte:head>
	<title>Programas de Bonos | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo={verEliminados ? 'Programas eliminados' : 'Programas de Bonos'} subtitulo={verEliminados ? 'Solo administradores: restaurar o eliminar permanentemente' : 'Bonos e Incentivos · Programas con su presupuesto y avance'}>
		{#snippet acciones()}
			{#if puedeEditar && !verEliminados}<button type="button" onclick={() => abrir(null)} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm"><i class="fas fa-plus"></i> Nuevo Programa</button>{/if}
			{#if esAdmin}
				<button type="button" onclick={() => (verEliminados = !verEliminados)} class={`h-10 px-3 rounded-xl border text-sm font-semibold flex items-center gap-2 ${verEliminados ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
					<i class={`fas ${verEliminados ? 'fa-arrow-left' : 'fa-trash-can-arrow-up'}`}></i>{verEliminados ? 'Volver' : 'Ver eliminados'}
				</button>
			{/if}
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		{#if !verEliminados}
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
				<div class={LB}><span>Estado</span><SelectConSaldo options={[{ value: 'vigentes', label: 'Activos y vigentes' }, { value: '', label: 'Todos' }, ...(['activo', 'pausado', 'finalizado'] as const).map((e) => ({ value: e, label: ESTADOS_PROGRAMA[e].texto }))]} value={fEstado} onchange={(v) => (fEstado = v)} /></div>
				<div class={LB}><span>Tipo</span><SelectConSaldo options={[{ value: '', label: 'Todos' }, ...TIPOS_BONO.map((t) => ({ value: t.value, label: t.label }))]} value={fTipo} onchange={(v) => (fTipo = v)} /></div>
				<label class={LB}>Buscar<input class={IN} bind:value={q} placeholder="Programa, obra…" /></label>
			</div>
		{/if}

		<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
			{#if cargando}
				<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-xs min-w-[60rem]">
						<thead><tr class="text-left text-[10px] uppercase text-slate-400 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2"><th>Programa</th><th>Tipo</th><th>Periodo</th><th>Vigencia</th><th>Obra</th><th class="text-right">Presupuesto</th><th class="text-right">Otorgado</th><th>Avance</th><th>Estado</th><th class="text-right">Acciones</th></tr></thead>
						<tbody>
							{#each lista as p}
								{@const e = ejecucionPrograma(p, vivos)}
								<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:px-2 align-top">
									<td><div class="font-semibold text-slate-800">{p.nombre}</div>{#if p.criterio}<div class="text-[10px] text-slate-400 max-w-[16rem] truncate" title={p.criterio}>{p.criterio}</div>{/if}</td>
									<td class="whitespace-nowrap"><span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full" style:background-color={tipoBono(p.tipo).color}></span>{tipoBono(p.tipo).label}</span></td>
									<td class="whitespace-nowrap text-slate-600">{periodoPrograma(p)}</td>
									<td class="whitespace-nowrap text-slate-500">{fecha(p.fecha_inicio)} – {fecha(p.fecha_fin)}</td>
									<td class="text-slate-600">{p.centro ? nombreCentro(p.centro) : 'Todas'}</td>
									<td class="text-right tabular-nums whitespace-nowrap">{soles(p.presupuesto)}</td>
									<td class="text-right tabular-nums whitespace-nowrap">{soles(e.ejecutado)}{#if e.pendiente}<div class="text-[10px] text-amber-600">+ {soles(e.pendiente)} por aprobar</div>{/if}</td>
									<td class="whitespace-nowrap">{#if e.avance != null}<span class="flex items-center gap-1.5"><span class="w-14 h-1.5 rounded-full bg-slate-100 overflow-hidden"><span class={`block h-full ${e.avance > 100 ? 'bg-rose-500' : e.avance >= 75 ? 'bg-emerald-500' : 'bg-amber-400'}`} style:width={`${Math.min(100, e.avance)}%`}></span></span>{e.avance}%</span>{:else}—{/if}</td>
									<td><span class={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${ESTADOS_PROGRAMA[p.estado].clase}`}>{ESTADOS_PROGRAMA[p.estado].texto}</span></td>
									<td class="text-right whitespace-nowrap">
										{#if verEliminados}
											<button type="button" onclick={() => cambiar(p, 'activo', 'Restaurar programa', `"${p.nombre}" vuelve a la lista como activo.`, 'Restaurar')} class="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100">Restaurar</button>
											<button type="button" onclick={() => (confirmarAdmin = { titulo: 'Eliminar programa permanentemente', mensaje: `Se borrará "${p.nombre}". Sus bonos se conservan, sin programa. Ingresa el correo y la contraseña de un administrador.`, accion: () => eliminarProgramaPermanente(supabase, p.id_programa) })} class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100 ml-1">Eliminar permanentemente</button>
										{:else if puedeEditar}
											<button type="button" onclick={() => abrir(p)} class="w-7 h-7 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600" title="Editar" aria-label="Editar"><i class="fas fa-pen"></i></button>
											{#if p.estado === 'activo'}
												<button type="button" onclick={() => cambiar(p, 'pausado', 'Pausar programa', `"${p.nombre}" deja de ofrecerse para nuevos bonos hasta reactivarlo.`, 'Pausar')} class="w-7 h-7 rounded-lg text-slate-500 hover:bg-amber-50 hover:text-amber-600" title="Pausar" aria-label="Pausar"><i class="fas fa-pause"></i></button>
												<button type="button" onclick={() => cambiar(p, 'finalizado', 'Finalizar programa', `"${p.nombre}" se cierra. Sus bonos se conservan.`, 'Finalizar')} class="w-7 h-7 rounded-lg text-slate-500 hover:bg-slate-100" title="Finalizar" aria-label="Finalizar"><i class="fas fa-flag-checkered"></i></button>
											{:else}
												<button type="button" onclick={() => cambiar(p, 'activo', 'Activar programa', `"${p.nombre}" vuelve a estar activo.`, 'Activar')} class="w-7 h-7 rounded-lg text-slate-500 hover:bg-emerald-50 hover:text-emerald-600" title="Activar" aria-label="Activar"><i class="fas fa-play"></i></button>
											{/if}
											<button type="button" onclick={() => cambiar(p, 'baja', 'Dar de baja el programa', `"${p.nombre}" se ocultará de las listas. Sus bonos se conservan. Un administrador puede restaurarlo.`, 'Dar de baja')} class="w-7 h-7 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600" title="Dar de baja" aria-label="Dar de baja"><i class="fas fa-trash-can"></i></button>
										{/if}
									</td>
								</tr>
							{:else}
								<tr><td colspan="10" class="py-12 text-center text-slate-400">{verEliminados ? 'No hay programas eliminados.' : puedeEditar ? 'No hay programas con este filtro. Crea uno con "Nuevo Programa".' : 'No hay programas con este filtro.'}</td></tr>
							{/each}
						</tbody>
						{#if lista.length && !verEliminados}
							<tfoot><tr class="border-t-2 border-slate-200 font-bold text-slate-800 [&_td]:py-2 [&_td]:px-2"><td colspan="5">Total ({lista.length})</td><td class="text-right tabular-nums">{soles(totales.presupuesto)}</td><td class="text-right tabular-nums">{soles(totales.ejecutado)}</td><td colspan="3"></td></tr></tfoot>
						{/if}
					</table>
				</div>
			{/if}
		</section>
	</div>
</div>

<ModalBase open={modal.open} titulo={modal.id ? 'Editar Programa' : 'Nuevo Programa de Bonos'} icono="fa-layer-group" {guardando} onClose={() => (modal.open = false)} onGuardar={guardar}>
	<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
		<label class={`${LB} sm:col-span-2`}>Nombre del Programa *<input class={IN} bind:value={modal.d.nombre} maxlength="120" placeholder="Ej. Bono por Desempeño" /></label>
		<div class={LB}><span>Tipo *</span><SelectConSaldo options={TIPOS_BONO.map((t) => ({ value: t.value, label: t.label }))} value={modal.d.tipo} onchange={(v) => (modal.d.tipo = v as TipoBono)} /></div>
		<div class={LB}><span>Periodicidad *</span><SelectConSaldo options={PERIODICIDADES} value={modal.d.periodicidad} onchange={(v) => { modal.d.periodicidad = v as Periodicidad; sugerirFin(); }} /></div>
		<label class={LB}>Inicio *<input class={IN} type="date" bind:value={modal.d.fecha_inicio} onchange={sugerirFin} /></label>
		<label class={LB}>Fin<input class={IN} type="date" bind:value={modal.d.fecha_fin} min={modal.d.fecha_inicio || undefined} /></label>
		<label class={LB}>Presupuesto (S/)<input class={IN} type="number" min="0" step="0.01" bind:value={modal.d.presupuesto} /></label>
		<label class={LB}>Monto referencial por persona (S/)<input class={IN} type="number" min="0" step="0.01" bind:value={modal.d.monto_referencial} /></label>
		<div class={`${LB} sm:col-span-2`}><span>Proyecto / Obra</span><SelectConSaldo options={opcionesCentro} value={modal.d.id_centro_costo ? String(modal.d.id_centro_costo) : ''} onchange={(v) => (modal.d.id_centro_costo = v ? Number(v) : null)} encabezadoNombre="Proyecto / Obra" /></div>
		<label class={`${LB} sm:col-span-2`}>Criterio de otorgamiento<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="2" maxlength="1000" bind:value={modal.d.criterio} placeholder="Ej. Puntaje de evaluación mensual ≥ 90"></textarea></label>
		<label class={`${LB} sm:col-span-2`}>Descripción<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="2" maxlength="1000" bind:value={modal.d.descripcion}></textarea></label>
	</div>
</ModalBase>

<ConfirmModal open={!!confirmar} title={confirmar?.titulo ?? ''} message={confirmar?.mensaje ?? ''} confirmLabel={confirmar?.boton ?? 'Confirmar'} onConfirm={ejecutar} onClose={() => (confirmar = null)} />
<AdminConfirmModal open={!!confirmarAdmin} title={confirmarAdmin?.titulo ?? ''} message={confirmarAdmin?.mensaje ?? ''} confirmLabel="Eliminar permanentemente" onConfirm={ejecutarAdmin} onClose={() => (confirmarAdmin = null)} />
