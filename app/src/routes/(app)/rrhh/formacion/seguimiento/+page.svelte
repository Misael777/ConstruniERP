<script lang="ts">
	/** Recursos Humanos → Formación → Seguimiento (?ruta= abre con esa ruta). Todo se calcula con los filtros aplicados. */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getPersonal, hoyLima } from '$lib/modules/personal/services/personal.service';
	import { getCentrosInfo } from '$lib/modules/rrhh/services/resumenPersonal.service';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import Kpis from '$lib/modules/rrhh/components/formacion/Kpis.svelte';
	import Paginador from '$lib/modules/rrhh/components/formacion/Paginador.svelte';
	import BotonEliminados from '$lib/modules/rrhh/components/formacion/BotonEliminados.svelte';
	import BajaModales, { type AccionBaja } from '$lib/modules/rrhh/components/formacion/BajaModales.svelte';
	import { BTN, BTN_AZUL, ICONO, IN, LB, SEL, TARJETA, TH, TR } from '$lib/modules/rrhh/components/formacion/estilos';
	import { exportarSeguimientoXLSX } from '$lib/modules/rrhh/services/formacionExportar';
	import {
		AREAS_FORMACION, ESTADOS_ASIGNACION, INSIGNIA, PERIODOS, armarFilasAsignacion, avancePorRuta, contiene, darDeBajaAsignacion, eliminarPermanente, fechaCorta, filtrarAsignaciones, getAsignaciones, getCursos, getRutas, kpisSeguimiento,
		recordar, restaurarAsignacion, textoRecordatorio, type EstadoAsignacion, type FilaAsignacion, type Ruta
	} from '$lib/modules/rrhh/services/formacion.service';

	const hoy = hoyLima();
	const POR_PAGINA = 20;
	const ESTADOS = Object.keys(ESTADOS_ASIGNACION) as EstadoAsignacion[];
	let cargando = $state(true);
	let fallo = $state('');
	let rutas = $state.raw<Ruta[]>([]);
	let todas = $state.raw<FilaAsignacion[]>([]);
	async function cargar() {
		try {
			const [a, p, c, r] = await Promise.all([getAsignaciones(supabase), getPersonal(supabase), getCursos(supabase), getRutas(supabase)]);
			const centros = await getCentrosInfo(supabase, p.map((x) => x.id_centro_costo).filter((x): x is number => !!x));
			rutas = r;
			todas = armarFilasAsignacion(a, p, centros, new Map(c.map((x) => [x.id_curso, x])), hoy);
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	let verEliminados = $state(false);
	let f = $state({ ruta: page.url.searchParams.get('ruta') ?? '', area: '', estado: '', periodo: 'trimestre' });
	let q = $state('');
	let pagina = $state(1);
	const vigentes = $derived(todas.filter((x) => x.a.estado === 'activa'));
	const filas = $derived(filtrarAsignaciones(vigentes, f, hoy));
	const lista = $derived((verEliminados ? todas.filter((x) => x.a.estado === 'baja') : filas).filter((x) => !q || contiene(`${x.nombre} ${x.p.numero_documento ?? ''} ${x.a.titulo}`, q)));
	const visibles = $derived.by(() => {
		const p = Math.min(pagina, Math.max(1, Math.ceil(lista.length / POR_PAGINA)));
		return lista.slice((p - 1) * POR_PAGINA, p * POR_PAGINA);
	});
	$effect(() => {
		void [f.ruta, f.area, f.estado, f.periodo, q, verEliminados];
		pagina = 1;
	});
	const k = $derived(kpisSeguimiento(filas, hoy, new Set(rutas.filter((r) => !r.obligatoria).map((r) => r.id_ruta))));
	const porRuta = $derived(avancePorRuta(filas));
	const tarjetas = $derived([
		{ titulo: 'Asignaciones activas', valor: k.activas, icono: 'fa-list-check', color: 'bg-blue-50 text-blue-600' },
		{ titulo: 'Cumplimiento promedio', valor: k.cumplimiento == null ? '—' : `${k.cumplimiento}%`, detalle: 'rutas obligatorias', icono: 'fa-chart-line', color: 'bg-emerald-50 text-emerald-600' },
		{ titulo: 'En riesgo', valor: k.porEstado.en_riesgo, icono: 'fa-triangle-exclamation', color: 'bg-amber-50 text-amber-600', clase: k.porEstado.en_riesgo ? 'text-amber-600' : undefined },
		{ titulo: 'Vencidas', valor: k.porEstado.vencido, icono: 'fa-calendar-xmark', color: 'bg-rose-50 text-rose-600', clase: k.porEstado.vencido ? 'text-rose-600' : undefined },
		{ titulo: 'Completadas este mes', valor: k.completadasMes, icono: 'fa-circle-check', color: 'bg-emerald-50 text-emerald-600' }
	]);
	const opcionesRuta = $derived([
		{ value: '', label: 'Todas las rutas' },
		...rutas.filter((r) => r.estado === 'publicada' || vigentes.some((x) => x.a.id_ruta === r.id_ruta)).map((r) => ({ value: String(r.id_ruta), label: r.nombre })),
		...(vigentes.some((x) => x.a.id_ruta == null) ? [{ value: 'renovacion', label: 'Renovación de certificados' }] : [])
	]);

	let exportando = $state(false);
	async function exportar() {
		exportando = true;
		try {
			await exportarSeguimientoXLSX(lista, `Seguimiento_formacion_${hoy}.xlsx`);
		} catch (err) {
			toast.error(`No se pudo exportar. ${describeError(err)}`);
		} finally {
			exportando = false;
		}
	}

	const vencidas = $derived(filas.filter((x) => x.estado === 'vencido'));
	let confirmarAviso = $state(false);
	async function avisarVencidos() {
		confirmarAviso = false;
		const ids = vencidas.map((x) => x.a.id_asignacion);
		try {
			const n = await recordar(supabase, ids);
			(n ? toast.success : toast.info)(textoRecordatorio(n, ids.length));
		} catch (err) {
			toast.error(`No se pudo enviar el recordatorio. ${describeError(err)}`);
		}
	}

	let accion = $state.raw<AccionBaja | null>(null);
	const rotulo = (x: FilaAsignacion) => `la asignación de «${x.a.titulo}» a ${x.nombre}`;
</script>

<Marco titulo={verEliminados ? 'Asignaciones eliminadas' : 'Seguimiento de la formación'} subtitulo={verEliminados ? 'Solo administradores: restaurar o eliminar permanentemente' : 'Cumplimiento de las rutas por empleado'} {cargando} {fallo} onReintentar={cargar}>
	{#snippet acciones()}
		<BotonEliminados bind:ver={verEliminados} />
		{#if !verEliminados}
			<button type="button" onclick={() => (confirmarAviso = true)} disabled={!vencidas.length} class={BTN}><i class="fas fa-bell"></i> Enviar recordatorio a vencidos</button>
			<button type="button" onclick={exportar} disabled={exportando || !lista.length} class={BTN}><i class={`fas ${exportando ? 'fa-spinner fa-spin' : 'fa-file-excel'}`}></i> Exportar a Excel</button>
			<button type="button" onclick={() => goto(`/rrhh/formacion/asignaciones${Number(f.ruta) ? `?ruta=${f.ruta}` : ''}`)} class={BTN_AZUL}><i class="fas fa-plus"></i> Nueva asignación</button>
		{/if}
	{/snippet}

	{#if !verEliminados}
		<div class={`${TARJETA} p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3`}>
			<div class={LB}><span>Ruta</span><SelectConSaldo claseBoton={SEL} options={opcionesRuta} value={f.ruta} onchange={(v) => (f.ruta = v)} /></div>
			<div class={LB}><span>Área</span><SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Todas' }, ...AREAS_FORMACION]} value={f.area} onchange={(v) => (f.area = v)} /></div>
			<div class={LB}><span>Estado</span><SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Todos' }, ...ESTADOS.map((e) => ({ value: e, label: ESTADOS_ASIGNACION[e].texto }))]} value={f.estado} onchange={(v) => (f.estado = v)} /></div>
			<div class={LB}><span title="Recorta las completadas por su fecha de término; lo que sigue en curso siempre se ve">Periodo (de las completadas)</span><SelectConSaldo claseBoton={SEL} options={PERIODOS} value={f.periodo} onchange={(v) => (f.periodo = v)} /></div>
		</div>
		<Kpis lista={tarjetas} columnas="sm:grid-cols-3 xl:grid-cols-5" />
		<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
			<section class={`${TARJETA} p-4 flex flex-col gap-3`}>
				<h2 class="text-sm font-bold text-slate-800">Avance promedio por ruta</h2>
				{#each porRuta as r}
					<div>
						<div class="flex justify-between gap-3 text-xs mb-1"><span class="text-slate-600 min-w-0 truncate" title={r.titulo}>{r.titulo} <span class="text-slate-400">({r.n})</span></span><strong class="text-slate-800 tabular-nums">{r.pct}%</strong></div>
						<div class="h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full bg-blue-600" style={`width:${r.pct}%`}></div></div>
					</div>
				{:else}<p class="text-sm text-slate-400 py-4 text-center">Sin asignaciones.</p>{/each}
			</section>
			<section class={`${TARJETA} p-4 flex flex-col gap-3`}>
				<h2 class="text-sm font-bold text-slate-800">Asignaciones por estado</h2>
				{#each ESTADOS as e}
					{@const n = k.porEstado[e]}
					<div>
						<div class="flex justify-between gap-3 text-xs mb-1"><span class="text-slate-600">{ESTADOS_ASIGNACION[e].texto}</span><strong class="text-slate-800 tabular-nums">{n}</strong></div>
						<div class="h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full" style={`width:${filas.length ? (n / filas.length) * 100 : 0}%; background-color:${ESTADOS_ASIGNACION[e].color}`}></div></div>
					</div>
				{/each}
				<p class="text-xs text-slate-500 mt-auto">En riesgo: le quedan menos de 7 días y su avance está por debajo de lo esperado.</p>
			</section>
		</div>
	{/if}

	<section class={`${TARJETA} overflow-hidden`}>
		<div class="p-4 flex flex-wrap items-center justify-between gap-3">
			<h2 class="text-sm font-bold text-slate-800">Detalle por empleado</h2>
			<div class="relative w-full sm:w-72">
				<i class="fas fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none"></i>
				<input class={IN} style="padding-left: 2.5rem" bind:value={q} placeholder="Buscar empleado o ruta" aria-label="Buscar empleado o ruta" />
			</div>
		</div>
		<div class="overflow-x-auto">
			<table class="w-full text-sm min-w-[56rem]">
				<thead><tr class={TH}><th>Empleado</th><th>Área</th><th>Ruta</th><th>Avance</th><th>Etapa actual</th><th>Fecha límite</th><th>Estado</th><th class="text-right">Acciones</th></tr></thead>
				<tbody>
					{#each visibles as x (x.a.id_asignacion)}
						<tr class={TR}>
							<td><div class="font-semibold text-slate-800">{x.nombre}</div><div class="text-xs text-slate-500">{x.cargo || 'Sin cargo'}</div></td>
							<td class="text-slate-600 whitespace-nowrap">{x.area}</td>
							<td class="text-slate-600">{x.a.titulo}</td>
							<td><div class="flex items-center gap-2"><div class="w-14 h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full" style={`width:${x.pct}%; background-color:${ESTADOS_ASIGNACION[x.estado].color}`}></div></div><span class="text-xs font-semibold tabular-nums">{x.pct}%</span></div></td>
							<td class="text-slate-600">{x.etapa}</td>
							<td class="text-slate-600 whitespace-nowrap tabular-nums">{fechaCorta(x.a.fecha_limite)}</td>
							<td><span class={`${INSIGNIA} ${ESTADOS_ASIGNACION[x.estado].clase}`}>{ESTADOS_ASIGNACION[x.estado].texto}</span></td>
							<td class="text-right whitespace-nowrap">
								{#if verEliminados}
									<button type="button" onclick={() => (accion = { tipo: 'restaurar', rotulo: rotulo(x), ejecutar: () => restaurarAsignacion(supabase, x.a.id_asignacion) })} class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100">Restaurar</button>
									<button type="button" onclick={() => (accion = { tipo: 'eliminar', rotulo: `${rotulo(x)}, con su avance e historial`, ejecutar: () => eliminarPermanente(supabase, 'formacion_asignacion', x.a.id_asignacion) })} class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 ml-1">Eliminar permanentemente</button>
								{:else}
									<a href={`/rrhh/formacion/seguimiento/avance?id=${x.a.id_asignacion}`} class="text-blue-600 font-semibold text-xs hover:underline mr-1">Ver detalle</a>
									<button type="button" onclick={() => (accion = { tipo: 'baja', rotulo: rotulo(x), ejecutar: () => darDeBajaAsignacion(supabase, x.a.id_asignacion) })} class={`${ICONO} hover:bg-rose-50 hover:text-rose-600`} title="Dar de baja" aria-label={`Dar de baja la asignación de ${x.nombre}`}><i class="fas fa-trash-can"></i></button>
								{/if}
							</td>
						</tr>
					{:else}
						<tr><td colspan="8" class="py-10 text-center text-slate-400">{verEliminados ? 'No hay asignaciones eliminadas.' : vigentes.length ? 'Ninguna asignación coincide con los filtros.' : 'Aún no hay asignaciones. Crea la primera con «Nueva asignación».'}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		<Paginador bind:pagina total={lista.length} porPagina={POR_PAGINA} nombre={lista.length === 1 ? 'asignación' : 'asignaciones'} />
	</section>
</Marco>

<ConfirmModal
	open={confirmarAviso}
	title="Enviar recordatorio"
	message={`Se avisará al celular de los empleados y responsables de ${vencidas.length} ${vencidas.length === 1 ? 'asignación vencida' : 'asignaciones vencidas'}. Solo llega a quienes usan la app del ERP.`}
	confirmLabel="Enviar recordatorio"
	danger={false}
	onConfirm={avisarVencidos}
	onClose={() => (confirmarAviso = false)}
/>
<BajaModales bind:accion onListo={cargar} />
