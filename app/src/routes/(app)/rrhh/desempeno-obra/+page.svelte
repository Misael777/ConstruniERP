<script lang="ts">
	/** Recursos Humanos → Desempeño: evaluaciones de un periodo (?periodo=). Cada grupo se ve en su frecuencia (mensual o trimestral). */
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { hasPermiso, permisosState } from '$lib/stores/permisos.svelte';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getPersonal, hoyLima, type Personal } from '$lib/modules/personal/services/personal.service';
	import { esJefeDe, getJefesTodos } from '$lib/modules/asistencia/services/responsables.service';
	import { nivelDe } from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import { areaDeCentro, cargoDe, getCentrosInfo, type CentroInfo } from '$lib/modules/rrhh/services/resumenPersonal.service';
	import { AREAS_FORMACION, INSIGNIA, contiene, nombreEmpleado } from '$lib/modules/rrhh/services/formacion.service';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import Kpis from '$lib/modules/rrhh/components/formacion/Kpis.svelte';
	import Paginador from '$lib/modules/rrhh/components/formacion/Paginador.svelte';
	import BotonEliminados from '$lib/modules/rrhh/components/formacion/BotonEliminados.svelte';
	import BajaModales, { type AccionBaja } from '$lib/modules/rrhh/components/formacion/BajaModales.svelte';
	import { BTN, ICONO, IN, LB, SEL, TARJETA, TH, TR } from '$lib/modules/rrhh/components/formacion/estilos';
	import { pestanasDesempeno } from '$lib/modules/rrhh/components/desempeno/pestanas';
	import {
		FRECUENCIAS, GRUPOS, ORDEN_GRUPOS, cambiarEstadoDesempeno, eliminarDesempeno, exportarDesempenoXLSX, faltantesDe, frecuenciaDe, getDesempenos, getGrupos, grupoDe, nombreDePeriodo, opcionesDePeriodo, periodoDe, periodoValido, rangoDe,
		type ConfigGrupo, type Desempeno, type Frecuencia, type Grupo
	} from '$lib/modules/rrhh/services/desempeno.service';

	const hoy = hoyLima();
	const POR_PAGINA = 20;
	const inicial = page.url.searchParams.get('periodo') ?? '';
	let cargando = $state(true);
	let fallo = $state('');
	let personal = $state.raw<Personal[]>([]);
	let centros = $state.raw<Map<number, CentroInfo>>(new Map());
	let jefes = $state.raw<Record<number, number[]>>({});
	let grupos = $state.raw<Record<Grupo, ConfigGrupo> | null>(null);
	let evaluaciones = $state.raw<Desempeno[]>([]);
	let periodo = $state(periodoValido(inicial) ? inicial : periodoDe('mensual', hoy));
	let verEliminados = $state(false);
	let f = $state({ grupo: '', area: '', estado: '', equipo: false });
	let q = $state('');
	let pagina = $state(1);
	const frecuencia = $derived(frecuenciaDe(periodo));

	async function cargar() {
		try {
			const [p, g, j] = await Promise.all([getPersonal(supabase), getGrupos(supabase), getJefesTodos(supabase)]);
			centros = await getCentrosInfo(supabase, p.map((x) => x.id_centro_costo).filter((x): x is number => !!x));
			[personal, grupos, jefes] = [p, g, j];
			await cargarEvaluaciones();
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	let turno = 0;
	async function cargarEvaluaciones() {
		const mio = ++turno;
		const lista = await getDesempenos(supabase, { periodo, eliminadas: verEliminados });
		if (mio === turno) evaluaciones = lista;
	}
	const recargar = () => cargarEvaluaciones().catch((err) => toast.error(`No se pudieron cargar las evaluaciones. ${describeError(err)}`));
	onMount(cargar);
	function elegirPeriodo(v: string) {
		if (!v || v === periodo) return;
		periodo = v;
		evaluaciones = [];
		recargar();
	}
	$effect(() => {
		void [periodo, f.grupo, f.area, f.estado, f.equipo, q, verEliminados];
		pagina = 1;
	});
	let anteriorVer = false;
	$effect(() => {
		if (verEliminados === anteriorVer) return;
		anteriorVer = verEliminados;
		evaluaciones = [];
		untrack(recargar);
	});

	type Estado = 'pendiente' | 'borrador' | 'cerrada';
	const ESTADOS: Record<Estado | 'baja', { texto: string; clase: string }> = {
		pendiente: { texto: 'Por evaluar', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
		borrador: { texto: 'Borrador', clase: 'bg-slate-50 text-slate-600 border-slate-200' },
		cerrada: { texto: 'Cerrada', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
		baja: { texto: 'Dada de baja', clase: 'bg-rose-50 text-rose-700 border-rose-200' }
	};
	const OPCIONES_ESTADO = (['pendiente', 'borrador', 'cerrada'] as Estado[]).map((e) => ({ value: e, label: ESTADOS[e].texto }));
	interface Fila {
		id: number;
		nombre: string;
		documento: string;
		cargo: string;
		area: string;
		grupo: Grupo;
		ev: Desempeno | null;
		estado: Estado | 'baja';
		faltan: boolean;
		equipo: boolean;
	}
	function aFila(p: Personal, ev: Desempeno | null): Fila {
		const fija = ev && ev.estado !== 'borrador' ? ev : null; // cerrada o de baja: se muestra lo guardado
		return {
			id: p.id_personal,
			nombre: nombreEmpleado(p),
			documento: p.numero_documento ?? '',
			cargo: (fija ? fija.cargo : cargoDe(p)) || 'Sin cargo',
			area: fija?.area || areaDeCentro(p.id_centro_costo ? centros.get(p.id_centro_costo) : null),
			grupo: fija?.grupo ?? grupoDe(p),
			ev,
			estado: ev?.estado ?? 'pendiente',
			faltan: !fija && faltantesDe(p, jefes[p.id_personal] ?? []).length > 0,
			equipo: esJefeDe(jefes, p, permisosState.empleadoId)
		};
	}
	/** Trabajadores del periodo cuyo grupo se evalúa con esa frecuencia, más quien ya tenga una evaluación en él. */
	const filas = $derived.by(() => {
		if (!grupos) return [];
		if (verEliminados) {
			const fichas = new Map(personal.map((p) => [p.id_personal, p]));
			return evaluaciones.filter((e) => fichas.has(e.id_personal)).map((e) => aFila(fichas.get(e.id_personal)!, e));
		}
		const { inicio, fin } = rangoDe(periodo);
		const porPersona = new Map(evaluaciones.map((e) => [e.id_personal, e]));
		return personal
			.filter((p) => {
				if (porPersona.has(p.id_personal)) return true;
				const estuvo = !(p.fecha_ingreso && p.fecha_ingreso > fin) && !(p.fecha_cese && p.fecha_cese < inicio);
				return estuvo && grupos![grupoDe(p)].frecuencia === frecuencia;
			})
			.map((p) => aFila(p, porPersona.get(p.id_personal) ?? null));
	});
	const filtradas = $derived(filas.filter((x) => (!f.grupo || x.grupo === f.grupo) && (!f.area || x.area === f.area) && (!f.equipo || x.equipo)));
	const lista = $derived(filtradas.filter((x) => (verEliminados || !f.estado || x.estado === f.estado) && (!q || contiene(`${x.nombre} ${x.documento} ${x.cargo}`, q))));
	const visibles = $derived.by(() => {
		const p = Math.min(pagina, Math.max(1, Math.ceil(lista.length / POR_PAGINA)));
		return lista.slice((p - 1) * POR_PAGINA, p * POR_PAGINA);
	});
	const cerradas = $derived(filtradas.filter((x) => x.estado === 'cerrada'));
	const conNota = $derived(cerradas.filter((x) => x.ev!.puntaje != null));
	const promedio = $derived(conNota.length ? conNota.reduce((t, x) => t + x.ev!.puntaje!, 0) / conNota.length : null);
	const tarjetas = $derived([
		{ titulo: 'Por evaluar', valor: filtradas.filter((x) => x.estado === 'pendiente').length, detalle: `de ${filtradas.length} ${filtradas.length === 1 ? 'trabajador' : 'trabajadores'}`, icono: 'fa-hourglass-half', color: 'bg-amber-50 text-amber-600' },
		{ titulo: 'En borrador', valor: filtradas.filter((x) => x.estado === 'borrador').length, icono: 'fa-pen-to-square', color: 'bg-slate-100 text-slate-600' },
		{ titulo: 'Cerradas', valor: cerradas.length, detalle: cerradas.length ? `${cerradas.length - conNota.length} sin nota completa` : undefined, icono: 'fa-circle-check', color: 'bg-emerald-50 text-emerald-600' },
		{ titulo: 'Nota promedio', valor: promedio == null ? '—' : promedio.toFixed(1), detalle: promedio == null ? 'sin notas completas' : `${nivelDe(promedio)?.texto} · ${conNota.length} con nota`, icono: 'fa-star', color: 'bg-blue-50 text-blue-600' }
	]);

	let exportando = $state(false);
	async function exportar() {
		exportando = true;
		try {
			await exportarDesempenoXLSX(lista, periodo, `Desempeno_${periodo}.xlsx`);
		} catch (err) {
			toast.error(`No se pudo exportar. ${describeError(err)}`);
		} finally {
			exportando = false;
		}
	}
	let accion = $state.raw<AccionBaja | null>(null);
	const rotulo = (x: Fila) => `la evaluación de ${x.nombre} (${nombreDePeriodo(periodo)})`;
	const rrhh = $derived(hasPermiso('aprobar_evaluaciones'));
</script>

<Marco
	modulo="Desempeño"
	pestanas={pestanasDesempeno(rrhh)}
	titulo={verEliminados ? 'Evaluaciones eliminadas' : 'Evaluación de desempeño'}
	subtitulo={verEliminados ? 'Solo administradores: restaurar o eliminar permanentemente' : 'Una nota por trabajador y periodo'}
	{cargando}
	{fallo}
	onReintentar={cargar}
>
	{#snippet acciones()}
		<BotonEliminados bind:ver={verEliminados} />
		{#if !verEliminados}<button type="button" onclick={exportar} disabled={exportando || !lista.length} class={BTN}><i class={`fas ${exportando ? 'fa-spinner fa-spin' : 'fa-file-excel'}`}></i> Exportar a Excel</button>{/if}
	{/snippet}

	<div class={`${TARJETA} p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3`}>
		<div class={LB}><span>Frecuencia</span><SelectConSaldo claseBoton={SEL} options={FRECUENCIAS.map((x) => ({ ...x, detalle: ORDEN_GRUPOS.filter((g) => grupos?.[g].frecuencia === x.value).map((g) => GRUPOS[g]).join(', ') || undefined }))} value={frecuencia} onchange={(v) => v && elegirPeriodo(periodoDe(v as Frecuencia, hoy))} /></div>
		<div class={LB}><span>Periodo</span><SelectConSaldo claseBoton={SEL} options={opcionesDePeriodo(frecuencia, hoy)} value={periodo} onchange={elegirPeriodo} /></div>
		<div class={LB}><span>Grupo</span><SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Todos' }, ...ORDEN_GRUPOS.map((g) => ({ value: g, label: GRUPOS[g] }))]} value={f.grupo} onchange={(v) => (f.grupo = v)} /></div>
		<div class={LB}><span>Área</span><SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Todas' }, ...AREAS_FORMACION]} value={f.area} onchange={(v) => (f.area = v)} /></div>
		{#if !verEliminados}<div class={LB}><span>Estado</span><SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Todos' }, ...OPCIONES_ESTADO]} value={f.estado} onchange={(v) => (f.estado = v)} /></div>{/if}
	</div>
	{#if !verEliminados}<Kpis lista={tarjetas} />{/if}

	<section class={`${TARJETA} overflow-hidden`}>
		<div class="p-4 flex flex-wrap items-center justify-between gap-3">
			<h2 class="text-sm font-bold text-slate-800">{nombreDePeriodo(periodo)}</h2>
			<div class="flex flex-wrap items-center gap-3 w-full sm:w-auto">
				<label class="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" bind:checked={f.equipo} class="w-4 h-4 accent-blue-600" /> Solo mi equipo</label>
				<div class="relative w-full sm:w-72">
					<i class="fas fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none"></i>
					<input class={IN} style="padding-left: 2.5rem" bind:value={q} placeholder="Buscar trabajador o cargo" aria-label="Buscar trabajador o cargo" />
				</div>
			</div>
		</div>
		<div class="overflow-x-auto">
			<table class="w-full text-sm min-w-[54rem]">
				<thead><tr class={TH}><th>Trabajador</th><th>Grupo</th><th>Área</th><th>Estado</th><th>Información</th><th>Nota</th><th class="text-right">Acciones</th></tr></thead>
				<tbody>
					{#each visibles as x (x.ev?.id_desempeno ?? `p${x.id}`)}
						{@const nivel = nivelDe(x.ev?.puntaje)}
						<tr class={TR}>
							<td><div class="font-semibold text-slate-800">{x.nombre}</div><div class="text-xs text-slate-500">{x.cargo}{#if x.faltan}<a href="/rrhh/desempeno-obra/datos" class="ml-2 text-amber-600 font-semibold hover:underline"><i class="fas fa-triangle-exclamation"></i> Faltan datos</a>{/if}</div></td>
							<td class="text-slate-600">{GRUPOS[x.grupo]}</td>
							<td class="text-slate-600 whitespace-nowrap">{x.area}</td>
							<td><span class={`${INSIGNIA} ${ESTADOS[x.estado].clase}`}>{ESTADOS[x.estado].texto}</span></td>
							<td class="text-slate-600 tabular-nums">{x.ev ? `${x.ev.cobertura}%` : '—'}</td>
							<td>{#if !x.ev}<span class="text-slate-400">—</span>{:else if nivel}<span class="font-bold text-slate-800 tabular-nums mr-2">{x.ev.puntaje!.toFixed(1)}</span><span class={`${INSIGNIA} ${nivel.clase}`}>{nivel.texto}</span>{:else}<span class="text-slate-500">Incompleta</span>{/if}</td>
							<td class="text-right whitespace-nowrap">
								{#if verEliminados}
									<button type="button" onclick={() => (accion = { tipo: 'restaurar', rotulo: rotulo(x), ejecutar: () => cambiarEstadoDesempeno(supabase, x.ev!.id_desempeno, 'restaurar') })} class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100">Restaurar</button>
									<button type="button" onclick={() => (accion = { tipo: 'eliminar', rotulo: rotulo(x), ejecutar: () => eliminarDesempeno(supabase, x.ev!.id_desempeno) })} class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 ml-1">Eliminar permanentemente</button>
								{:else}
									<a href={`/rrhh/desempeno-obra/evaluacion?personal=${x.id}&periodo=${periodo}`} class="text-blue-600 font-semibold text-xs hover:underline mr-1">{x.estado === 'cerrada' || !(rrhh || x.equipo) ? 'Ver' : x.ev ? 'Continuar' : 'Evaluar'}</a>
									{#if x.ev && (rrhh || (x.equipo && x.estado === 'borrador'))}
										<button type="button" onclick={() => (accion = { tipo: 'baja', rotulo: rotulo(x), ejecutar: () => cambiarEstadoDesempeno(supabase, x.ev!.id_desempeno, 'baja') })} class={`${ICONO} hover:bg-rose-50 hover:text-rose-600`} title="Dar de baja" aria-label={`Dar de baja la evaluación de ${x.nombre}`}><i class="fas fa-trash-can"></i></button>
									{/if}
								{/if}
							</td>
						</tr>
					{:else}
						<tr><td colspan="7" class="py-10 text-center text-slate-400">{verEliminados ? 'No hay evaluaciones eliminadas en este periodo.' : filas.length ? 'Ningún trabajador coincide con los filtros.' : 'No hay trabajadores que se evalúen con esta frecuencia en el periodo.'}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		<Paginador bind:pagina total={lista.length} porPagina={POR_PAGINA} nombre={verEliminados ? (lista.length === 1 ? 'evaluación' : 'evaluaciones') : lista.length === 1 ? 'trabajador' : 'trabajadores'} />
	</section>
	<p class="text-xs text-slate-500">Información: parte del peso que ya tiene registros. Sin la mínima de su grupo, la evaluación queda «Incompleta» y no se calcula la nota.</p>
</Marco>

<BajaModales bind:accion onListo={recargar} />
