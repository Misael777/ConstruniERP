<script lang="ts">
	/** Recursos Humanos → Formación → Biblioteca (catálogo de cursos). ?curso=ID|nuevo abre «Editar curso» (&seccion=niveles|evaluacion). */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import EditarCursoModal, { type PestanaCurso } from '$lib/modules/rrhh/components/formacion/EditarCursoModal.svelte';
	import ImagenPersonaje from '$lib/modules/rrhh/components/formacion/ImagenPersonaje.svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import Kpis from '$lib/modules/rrhh/components/formacion/Kpis.svelte';
	import Paginador from '$lib/modules/rrhh/components/formacion/Paginador.svelte';
	import BotonEliminados from '$lib/modules/rrhh/components/formacion/BotonEliminados.svelte';
	import BajaModales, { type AccionBaja } from '$lib/modules/rrhh/components/formacion/BajaModales.svelte';
	import { BTN, BTN_AZUL, ICONO, IN, SEL, TARJETA, TH, TR } from '$lib/modules/rrhh/components/formacion/estilos';
	import { exportarCursosXLSX } from '$lib/modules/rrhh/services/formacionExportar';
	import {
		CATEGORIAS_CURSO, ESTADOS_CURSO, INSIGNIA, MODALIDADES_CURSO, darDeBajaCurso, eliminarPermanente, etiquetaDe, filtrarCursos, getCursos, getPorVencer, getRutas, horasTexto, kpisCursos, responsableCurso, restaurarCurso,
		type Curso, type Ruta
	} from '$lib/modules/rrhh/services/formacion.service';

	const hoy = hoyLima();
	const POR_PAGINA = 15;
	let cargando = $state(true);
	let fallo = $state('');
	let cursos = $state.raw<Curso[]>([]);
	let rutas = $state.raw<Ruta[]>([]);
	let porVencer = $state(0);
	async function cargar() {
		try {
			[cursos, rutas, porVencer] = await Promise.all([getCursos(supabase), getRutas(supabase), getPorVencer(supabase, hoy)]);
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	let verEliminados = $state(false);
	let f = $state({ q: '', categoria: '', modalidad: '', estado: '' });
	let pagina = $state(1);
	const vigentes = $derived(cursos.filter((c) => c.estado !== 'baja'));
	const lista = $derived(verEliminados ? cursos.filter((c) => c.estado === 'baja') : filtrarCursos(vigentes, f));
	const visibles = $derived.by(() => {
		const p = Math.min(pagina, Math.max(1, Math.ceil(lista.length / POR_PAGINA)));
		return lista.slice((p - 1) * POR_PAGINA, p * POR_PAGINA);
	});
	$effect(() => {
		void [f.q, f.categoria, f.modalidad, f.estado, verEliminados];
		pagina = 1;
	});
	const k = $derived(kpisCursos(vigentes));
	const tarjetas = $derived([
		{ titulo: 'Cursos activos', valor: k.activos, detalle: 'en el catálogo', icono: 'fa-book-open', color: 'bg-blue-50 text-blue-600' },
		{ titulo: 'Horas de formación', valor: horasTexto(k.horas), detalle: 'suma de cursos activos', icono: 'fa-clock', color: 'bg-emerald-50 text-emerald-600' },
		{ titulo: 'Internos / externos', valor: `${k.internos} / ${k.externos}`, detalle: 'según proveedor', icono: 'fa-building', color: 'bg-slate-100 text-slate-600' },
		{ titulo: 'Por vencer', valor: porVencer, detalle: 'certificados en 30 días', icono: 'fa-certificate', color: 'bg-amber-50 text-amber-600', clase: porVencer ? 'text-amber-600' : undefined }
	]);
	const opcionesEstado = [{ value: '', label: 'Estado: todos' }, ...(['activo', 'borrador', 'inactivo'] as const).map((e) => ({ value: e, label: ESTADOS_CURSO[e].texto }))];

	let exportando = $state(false);
	async function exportar() {
		exportando = true;
		try {
			await exportarCursosXLSX(lista, `Catalogo_de_cursos_${hoy}.xlsx`);
		} catch (err) {
			toast.error(`No se pudo exportar. ${describeError(err)}`);
		} finally {
			exportando = false;
		}
	}

	// ── Editar curso (ventana) ──
	const pedido = page.url.searchParams.get('curso');
	const pedidaSeccion = page.url.searchParams.get('seccion');
	let editor = $state<{ id: number | null; seccion: PestanaCurso } | null>(
		pedido ? { id: pedido === 'nuevo' ? null : Number(pedido) || null, seccion: pedidaSeccion === 'niveles' || pedidaSeccion === 'evaluacion' ? pedidaSeccion : 'datos' } : null
	);
	function abrir(id: number | null) {
		editor = { id, seccion: 'datos' };
	}
	function cerrarEditor() {
		editor = null;
		if (page.url.searchParams.has('curso')) void goto('/rrhh/formacion', { replaceState: true, noScroll: true, keepFocus: true });
	}

	let accion = $state.raw<AccionBaja | null>(null);
	const rotulo = (c: Curso) => `el curso «${c.codigo} · ${c.nombre}»`;
	function darDeBaja(c: Curso) {
		const n = rutas.filter((r) => r.estado !== 'baja' && r.etapas.some((e) => e.id_curso === c.id_curso)).length;
		const detalle = n ? `Forma parte de ${n} ${n === 1 ? 'ruta' : 'rutas'}; lo ya asignado sigue su curso.` : '';
		accion = { tipo: 'baja', rotulo: rotulo(c), detalle, ejecutar: () => darDeBajaCurso(supabase, c) };
	}
</script>

<Marco titulo={verEliminados ? 'Cursos eliminados' : 'Biblioteca de cursos'} subtitulo={verEliminados ? 'Solo administradores: restaurar o eliminar permanentemente' : 'Cursos internos y externos disponibles para las rutas'} {cargando} {fallo} onReintentar={cargar}>
	{#snippet acciones()}
		<BotonEliminados bind:ver={verEliminados} />
		{#if !verEliminados}
			<button type="button" onclick={exportar} disabled={exportando || !lista.length} class={BTN}><i class={`fas ${exportando ? 'fa-spinner fa-spin' : 'fa-download'}`}></i> Exportar</button>
			<button type="button" onclick={() => abrir(null)} class={BTN_AZUL}><i class="fas fa-plus"></i> Nuevo curso</button>
		{/if}
	{/snippet}

	{#if !verEliminados}
		<Kpis lista={tarjetas} />
		<div class={`${TARJETA} p-3 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-[minmax(0,1fr)_13rem_12rem_11rem] gap-3`}>
			<div class="relative sm:col-span-3 lg:col-span-1">
				<i class="fas fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none"></i>
				<input class={IN} style="padding-left: 2.5rem" bind:value={f.q} placeholder="Nombre o código del curso" aria-label="Buscar curso" />
			</div>
			<SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Categoría: todas' }, ...CATEGORIAS_CURSO]} value={f.categoria} onchange={(v) => (f.categoria = v)} />
			<SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Modalidad: todas' }, ...MODALIDADES_CURSO]} value={f.modalidad} onchange={(v) => (f.modalidad = v)} />
			<SelectConSaldo claseBoton={SEL} options={opcionesEstado} value={f.estado} onchange={(v) => (f.estado = v)} />
		</div>
	{/if}

	<section class={`${TARJETA} overflow-hidden`}>
		<div class="overflow-x-auto">
			<table class="w-full text-sm min-w-[60rem]">
				<thead><tr class={TH}><th>Código</th><th>Curso</th><th>Categoría</th><th>Modalidad</th><th>Duración</th><th>Responsable</th><th>Estado</th><th class="text-right">Acciones</th></tr></thead>
				<tbody>
					{#each visibles as c (c.id_curso)}
						<tr class={TR}>
							<td class="text-slate-500 whitespace-nowrap tabular-nums">{c.codigo}</td>
							<td class="font-semibold text-slate-800">
									<div class="flex items-center gap-3">
										<span class="w-12 h-9 shrink-0 rounded-lg overflow-hidden bg-gradient-to-br from-blue-50 to-sky-100 flex items-center justify-center">
											{#if c.imagen}<ImagenPersonaje url={c.imagen} nombre="" clase="w-full h-full object-cover" />{:else}<i class="fas fa-graduation-cap text-blue-300"></i>{/if}
										</span>
										{c.nombre}
									</div>
								</td>
							<td class="text-slate-600 whitespace-nowrap">{c.categoria}</td>
							<td class="text-slate-600 whitespace-nowrap">{etiquetaDe(MODALIDADES_CURSO, c.modalidad)}</td>
							<td class="text-slate-600 whitespace-nowrap tabular-nums">{horasTexto(c.horas)}</td>
							<td class="text-slate-600">{responsableCurso(c)}</td>
							<td><span class={`${INSIGNIA} ${ESTADOS_CURSO[c.estado].clase}`}>{ESTADOS_CURSO[c.estado].texto}</span></td>
							<td class="text-right whitespace-nowrap">
								{#if verEliminados}
									<button type="button" onclick={() => (accion = { tipo: 'restaurar', rotulo: rotulo(c), ejecutar: () => restaurarCurso(supabase, c) })} class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100">Restaurar</button>
									<button type="button" onclick={() => (accion = { tipo: 'eliminar', rotulo: rotulo(c), ejecutar: () => eliminarPermanente(supabase, 'formacion_curso', c.id_curso) })} class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 ml-1">Eliminar permanentemente</button>
								{:else}
									<button type="button" onclick={() => abrir(c.id_curso)} class={ICONO} title="Editar" aria-label={`Editar ${c.nombre}`}><i class="fas fa-pen"></i></button>
									<button type="button" onclick={() => darDeBaja(c)} class={`${ICONO} hover:bg-rose-50 hover:text-rose-600`} title="Dar de baja" aria-label={`Dar de baja ${c.nombre}`}><i class="fas fa-trash-can"></i></button>
								{/if}
							</td>
						</tr>
					{:else}
						<tr>
							<td colspan="8" class="text-center text-slate-400">
								<div class="py-10 flex flex-col items-center gap-3">
									{#if verEliminados}
										No hay cursos eliminados.
									{:else if vigentes.length}
										Ningún curso coincide con la búsqueda.
										<button type="button" onclick={() => (f = { q: '', categoria: '', modalidad: '', estado: '' })} class="text-sm font-semibold text-blue-600 hover:underline">Quitar filtros</button>
									{:else}
										Aún no hay cursos. Registra el primero con «Nuevo curso».
									{/if}
								</div>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<Paginador bind:pagina total={lista.length} porPagina={POR_PAGINA} nombre={lista.length === 1 ? 'curso' : 'cursos'} />
	</section>
</Marco>

<BajaModales bind:accion onListo={cargar} />

{#if editor}
	{#key editor}
		<EditarCursoModal idCurso={editor.id} seccion={editor.seccion} onClose={cerrarEditor} onGuardado={() => void cargar()} />
	{/key}
{/if}
