<script lang="ts">
	/** Recursos Humanos → Formación → Crear o editar ruta (?id=). Las etapas se guardan junto con la ruta, en un solo paso. */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { OPCIONES_CARGO } from '$lib/modules/personal/services/personal.service';
	import { getObrasParaHuellero } from '$lib/modules/asistencia/services/huelleros.service';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import Kpis from '$lib/modules/rrhh/components/formacion/Kpis.svelte';
	import AvisoCambios from '$lib/modules/rrhh/components/formacion/AvisoCambios.svelte';
	import { BTN, BTN_AZUL, ICONO, IN, LB, SEL, TARJETA, TX } from '$lib/modules/rrhh/components/formacion/estilos';
	import {
		AREAS_FORMACION, ESTADOS_RUTA, INSIGNIA, MODALIDADES_CURSO, etiquetaDe, getCursos, getRutas, guardarRuta, horasTexto, moverEtapa, reordenar, rutaVacia, soles, totalesRuta, validarRuta,
		type Curso, type DatosRuta, type Etapa
	} from '$lib/modules/rrhh/services/formacion.service';

	let id = $state(Number(page.url.searchParams.get('id')) || null);
	const LISTA = '/rrhh/formacion/rutas';
	let cargando = $state(true);
	let fallo = $state('');
	let guardando = $state(false);
	let d = $state<DatosRuta>(rutaVacia());
	let etapas = $state<Etapa[]>([]);
	let cursos = $state.raw<Map<number, Curso>>(new Map());
	let sedes = $state.raw<{ value: string; label: string; grupo: string }[]>([]);
	let inicial = '';
	let aviso: AvisoCambios;
	const foto = () => JSON.stringify([d, etapas]);

	async function cargar() {
		cargando = true;
		try {
			const [c, r, s] = await Promise.all([getCursos(supabase), id ? getRutas(supabase) : [], getObrasParaHuellero(supabase)]);
			cursos = new Map(c.map((x) => [x.id_curso, x]));
			sedes = s;
			if (id) {
				const ruta = r.find((x) => x.id_ruta === id);
				if (!ruta) throw new Error('La ruta no existe.');
				if (ruta.estado === 'baja') throw new Error('La ruta fue dada de baja. Restáurala para editarla.');
				d = Object.fromEntries(Object.keys(rutaVacia()).map((k) => [k, ruta[k as keyof DatosRuta]])) as unknown as DatosRuta;
				etapas = ruta.etapas;
			}
			inicial = foto();
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	const t = $derived(totalesRuta(etapas, cursos));
	const tarjetas = $derived([
		{ titulo: 'Etapas', valor: t.etapas, icono: 'fa-list-ol', color: 'bg-blue-50 text-blue-600' },
		{ titulo: 'Horas totales', valor: horasTexto(t.horas), icono: 'fa-clock', color: 'bg-emerald-50 text-emerald-600' },
		{ titulo: 'Obligatorias', valor: `${t.obligatorias} de ${t.etapas}`, icono: 'fa-circle-check', color: 'bg-amber-50 text-amber-600' },
		{ titulo: 'Costo estimado / persona', valor: soles(t.costo), icono: 'fa-coins', color: 'bg-slate-100 text-slate-600', clase: 'text-slate-800' }
	]);
	const opcionesCargo = $derived([
		{ value: '', label: 'Todos los cargos', grupo: '' },
		...(d.cargo && !OPCIONES_CARGO.some((o) => o.value === d.cargo) ? [{ value: d.cargo, label: d.cargo, grupo: 'Cargo actual' }] : []),
		...OPCIONES_CARGO.map((o) => ({ value: o.value, label: o.value, grupo: o.grupo }))
	]);
	const opcionesSede = $derived([{ value: '', label: 'Todas las sedes', grupo: '' }, ...sedes]);

	// ── Agregar curso ──
	const vacia = () => ({ curso: '', inicia: null as number | null, termina: null as number | null, requisito: '' });
	let n = $state(vacia());
	const opcionesCurso = $derived(
		[...cursos.values()].filter((c) => c.estado === 'activo' && !etapas.some((e) => e.id_curso === c.id_curso)).map((c) => ({ value: String(c.id_curso), label: `${c.codigo} · ${c.nombre}`, detalle: `${etiquetaDe(MODALIDADES_CURSO, c.modalidad)} · ${horasTexto(c.horas)} · ${c.categoria}` }))
	);
	const opcionesRequisito = (hasta: number) => [{ value: '', label: 'Sin requisito' }, ...etapas.filter((e) => e.orden < hasta).map((e) => ({ value: String(e.orden), label: `Etapa ${e.orden}: ${cursos.get(e.id_curso)?.nombre ?? ''}` }))];
	function elegirCurso(v: string) {
		n.curso = v;
		// Propone seguir después de la última etapa, sin pasar el plazo.
		const ultima = etapas.at(-1);
		const plazo = d.plazo_dias ?? 1;
		n.inicia ??= Math.min((ultima?.dia_fin ?? 0) + 1, plazo);
		n.termina ??= Math.min(Math.max(n.inicia, n.inicia + Math.max(1, Math.ceil(Number(cursos.get(Number(v))?.horas ?? 1) / 8)) - 1), plazo);
		if (ultima && d.respetar_orden) n.requisito = String(ultima.orden);
	}
	function agregar() {
		if (!n.curso) return toast.error('Elige un curso del catálogo.');
		const nueva: Etapa = { id_curso: Number(n.curso), orden: etapas.length + 1, dia_inicio: n.inicia, dia_fin: n.termina, requisito: Number(n.requisito) || null, obligatoria: true };
		const e = validarRuta({ ...d, nombre: 'x' }, [nueva], cursos, false);
		if (e) return toast.error(e);
		etapas.push(nueva);
		n = vacia();
	}

	async function guardar(publicar: boolean) {
		// "Guardar" en una ruta ya publicada la mantiene publicada: solo se vuelve borrador si se pide.
		const datos = { ...$state.snapshot(d), estado: publicar ? ('publicada' as const) : d.estado };
		const e = validarRuta(datos, etapas, cursos, datos.estado === 'publicada');
		if (e) return toast.error(e);
		if (n.curso) return toast.error('Tienes un curso elegido sin agregar: pulsa «Agregar» o quítalo.');
		guardando = true;
		try {
			id = await guardarRuta(supabase, id, datos, $state.snapshot(etapas));
			toast.success(publicar ? 'Ruta publicada.' : 'Ruta guardada.');
			await aviso.ir(publicar ? `/rrhh/formacion/asignaciones?ruta=${id}` : LISTA);
		} catch (err) {
			toast.error(`No se pudo guardar la ruta. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
</script>

<AvisoCambios bind:this={aviso!} hayCambios={() => !cargando && !fallo && foto() !== inicial} />

{#snippet check(etiqueta: string, detalle: string, valor: boolean, poner: (v: boolean) => void)}
	<label class="flex items-start gap-3 cursor-pointer">
		<input type="checkbox" class="mt-0.5 w-4 h-4 shrink-0 accent-blue-600" checked={valor} onchange={(e) => poner(e.currentTarget.checked)} />
		<span><span class="block text-sm font-semibold text-slate-700">{etiqueta}</span><span class="block text-xs text-slate-500">{detalle}</span></span>
	</label>
{/snippet}

<Marco titulo={id ? 'Editar ruta' : 'Crear ruta'} subtitulo="Define el público, las reglas y las etapas" {cargando} {fallo} onReintentar={cargar}>
	{#snippet acciones()}
		{#if !cargando && !fallo}
			<a href={LISTA} class={BTN}>Cancelar</a>
			<button type="button" onclick={() => guardar(false)} disabled={guardando} class={BTN}>{d.estado === 'publicada' ? 'Guardar cambios' : 'Guardar borrador'}</button>
			<button type="button" onclick={() => guardar(true)} disabled={guardando} class={BTN_AZUL}>{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if}{d.estado === 'publicada' ? 'Guardar y asignar' : 'Publicar y asignar'}</button>
		{/if}
	{/snippet}

	<div class="grid grid-cols-1 lg:grid-cols-[20rem_minmax(0,1fr)] gap-4 items-start">
		<div class="flex flex-col gap-4 min-w-0">
			<section class={`${TARJETA} p-4 flex flex-col gap-3`}>
				<div class="flex items-center justify-between gap-2"><h2 class="text-sm font-bold text-slate-800">Datos de la ruta</h2><span class={`${INSIGNIA} ${ESTADOS_RUTA[d.estado].clase}`}>{ESTADOS_RUTA[d.estado].texto}</span></div>
				<label class={LB}>Nombre *<input class={IN} bind:value={d.nombre} maxlength="150" placeholder="Ej. Inducción general" /></label>
				<label class={LB}>Descripción<textarea class={TX} rows="3" maxlength="2000" bind:value={d.descripcion}></textarea></label>
			</section>
			<section class={`${TARJETA} p-4 flex flex-col gap-3`}>
				<h2 class="text-sm font-bold text-slate-800">Público objetivo</h2>
				<div class={LB}><span>Área</span><SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Todas las áreas' }, ...AREAS_FORMACION]} value={d.area ?? ''} onchange={(v) => (d.area = v || null)} /></div>
				<div class={LB}><span>Cargo</span><SelectConSaldo claseBoton={SEL} options={opcionesCargo} value={d.cargo ?? ''} onchange={(v) => (d.cargo = v || null)} /></div>
				<div class={LB}><span>Sede</span><SelectConSaldo claseBoton={SEL} options={opcionesSede} value={d.id_centro_costo ? String(d.id_centro_costo) : ''} onchange={(v) => (d.id_centro_costo = Number(v) || null)} /></div>
			</section>
			<section class={`${TARJETA} p-4 flex flex-col gap-4`}>
				<h2 class="text-sm font-bold text-slate-800">Reglas</h2>
				<label class={LB}>Plazo total (días desde la asignación) *<input class={IN} type="number" min="1" max="1095" step="1" bind:value={d.plazo_dias} /></label>
				{@render check('Ruta obligatoria', 'Cuenta para el indicador de cumplimiento', d.obligatoria, (v) => (d.obligatoria = v))}
				{@render check('Asignar automáticamente a nuevos ingresos', 'Se asigna al registrar un empleado que cumpla el público objetivo', d.asignar_nuevos, (v) => (d.asignar_nuevos = v))}
				{@render check('Respetar el orden de las etapas', 'Una etapa se habilita al aprobar su requisito previo', d.respetar_orden, (v) => (d.respetar_orden = v))}
			</section>
		</div>

		<div class="flex flex-col gap-4 min-w-0">
			<Kpis lista={tarjetas} columnas="xl:grid-cols-4" compacta />
			<section class={`${TARJETA} p-4 flex flex-col gap-3`}>
				<div>
					<h2 class="text-sm font-bold text-slate-800">Etapas de la ruta</h2>
					<p class="text-xs text-slate-500">Ordena las etapas con las flechas{id ? '. Los cambios valen para las próximas asignaciones; lo ya asignado no se altera' : ''}.</p>
				</div>
				{#each etapas as e, i (e.id_curso)}
					{@const c = cursos.get(e.id_curso)}
					<div class="rounded-xl border border-slate-200 p-3 flex flex-col gap-3">
						<div class="flex items-start gap-3">
							<span class="w-8 h-8 rounded-full bg-blue-600 text-white text-sm font-bold flex items-center justify-center shrink-0">{i + 1}</span>
							<div class="flex-1 min-w-0">
								<div class="font-semibold text-sm text-slate-800 break-words">{c?.nombre ?? 'Curso'}</div>
								<div class="text-xs text-slate-500">{c?.codigo} · {etiquetaDe(MODALIDADES_CURSO, c?.modalidad)} · {horasTexto(c?.horas ?? 0)}{#if c && c.estado !== 'activo'}<span class="text-rose-600 font-semibold"> · no está activo</span>{/if}</div>
							</div>
							<div class="flex shrink-0">
								<button type="button" class={ICONO} onclick={() => (etapas = moverEtapa(etapas, i, -1))} disabled={i === 0} aria-label="Subir etapa" title="Subir"><i class="fas fa-arrow-up"></i></button>
								<button type="button" class={ICONO} onclick={() => (etapas = moverEtapa(etapas, i, 1))} disabled={i === etapas.length - 1} aria-label="Bajar etapa" title="Bajar"><i class="fas fa-arrow-down"></i></button>
								<button type="button" class={`${ICONO} hover:bg-rose-50 hover:text-rose-600`} onclick={() => (etapas = reordenar(etapas.filter((_, j) => j !== i)))} aria-label="Quitar etapa" title="Quitar"><i class="fas fa-xmark"></i></button>
							</div>
						</div>
						<div class="grid grid-cols-2 sm:grid-cols-[6rem_6rem_minmax(0,1fr)_9rem] gap-3 items-end">
							<label class={LB}>Inicia día<input class={IN} type="number" min="1" step="1" bind:value={e.dia_inicio} /></label>
							<label class={LB}>Termina día<input class={IN} type="number" min="1" step="1" bind:value={e.dia_fin} /></label>
							<div class={LB}><span>Requisito previo</span><SelectConSaldo claseBoton={SEL} options={opcionesRequisito(e.orden)} value={e.requisito ? String(e.requisito) : ''} disabled={i === 0} onchange={(v) => (e.requisito = Number(v) || null)} /></div>
							<button type="button" onclick={() => (e.obligatoria = !e.obligatoria)} title="Cambiar entre obligatorio y opcional" class={`h-10 rounded-xl border text-xs font-semibold ${e.obligatoria ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-50 text-slate-600 border-slate-200'}`}><i class="fas fa-rotate mr-1.5 text-[10px]"></i>{e.obligatoria ? 'Obligatorio' : 'Opcional'}</button>
						</div>
					</div>
				{:else}
					<div class="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-400">Aún no hay etapas. Agrega el primer curso aquí abajo.</div>
				{/each}

				<form
					class="rounded-xl bg-slate-50 border border-slate-100 p-3 flex flex-col gap-3"
					onsubmit={(e) => {
						e.preventDefault();
						agregar();
					}}
				>
					<h3 class="text-xs font-bold text-slate-700">Agregar curso a la ruta</h3>
					<div class={LB}><span>Curso del catálogo</span><SelectConSaldo claseBoton={SEL} options={opcionesCurso} value={n.curso} placeholder="Buscar curso activo…" onchange={elegirCurso} /></div>
					<div class="grid grid-cols-2 sm:grid-cols-[6rem_6rem_minmax(0,1fr)_auto] gap-3 items-end">
						<label class={LB}>Inicia día<input class={IN} type="number" min="1" step="1" bind:value={n.inicia} /></label>
						<label class={LB}>Termina día<input class={IN} type="number" min="1" step="1" bind:value={n.termina} /></label>
						<div class={LB}><span>Requisito previo</span><SelectConSaldo claseBoton={SEL} options={opcionesRequisito(etapas.length + 1)} value={n.requisito} disabled={!etapas.length} onchange={(v) => (n.requisito = v)} /></div>
						<div class="flex gap-2">
							{#if n.curso}<button type="button" onclick={() => (n = vacia())} class={`${BTN} !px-3`} aria-label="Quitar curso elegido"><i class="fas fa-xmark"></i></button>{/if}
							<button type="submit" class={`${BTN_AZUL} flex-1`}><i class="fas fa-plus"></i> Agregar</button>
						</div>
					</div>
					{#if !opcionesCurso.length}<p class="text-xs text-slate-500">No quedan cursos activos por agregar. Actívalos o regístralos en el <a href="/rrhh/formacion" class="text-blue-600 hover:underline">catálogo</a>.</p>{/if}
				</form>
			</section>
		</div>
	</div>
</Marco>
