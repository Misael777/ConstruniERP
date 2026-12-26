<script lang="ts">
	/**
	 * Formación → Editar curso → «Niveles y lecciones» (diseño de la clienta, 22/12/2026): ruta de aprendizaje del curso
	 * (niveles con lecciones que dan XP) y, a la derecha, el personaje del nivel elegido. Solo edita la lista en memoria:
	 * la página la guarda con «Guardar cambios».
	 */
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { reducirFoto, subirImagenReducida, FOTO_MAX_BYTES } from '$lib/modules/personal/services/personalFoto';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import ImagenPersonaje from './ImagenPersonaje.svelte';
	import { IN, LB, TARJETA, TX } from './estilos';
	import {
		MAX_LECCIONES, MAX_NIVELES, PERSONAJES_BASE, TIPOS_LECCION, leccionVacia, nivelNuevo, personajeDe, textoLecciones, xpCurso, xpNivel,
		type Leccion, type Nivel, type Personaje, type TipoLeccion
	} from '$lib/modules/rrhh/services/formacion.service';

	let {
		niveles = $bindable(),
		cambiar = $bindable(),
		personajes = $bindable(),
		codigo
	}: { niveles: Nivel[]; cambiar: boolean; personajes: Personaje[]; codigo: string } = $props();

	let elegido = $state(0); // nivel cuyo personaje se muestra a la derecha
	let abiertos = $state<boolean[]>(niveles.map((_, i) => i === 0));
	const sel = $derived(Math.min(elegido, Math.max(0, niveles.length - 1)));
	const actual = $derived(personajeDe(niveles, sel, cambiar));
	const galeria = $derived([...PERSONAJES_BASE, ...personajes.filter((p) => !PERSONAJES_BASE.some((b) => b.url === p.url))]);

	// ── Niveles ──
	let edNivel = $state<{ i: number | null; titulo: string; descripcion: string } | null>(null);
	let aQuitar = $state<number | null>(null);
	function nuevoNivel() {
		if (niveles.length >= MAX_NIVELES) return toast.error(`Un curso admite como máximo ${MAX_NIVELES} niveles.`);
		edNivel = { i: null, titulo: '', descripcion: '' };
	}
	function guardarNivel() {
		if (!edNivel) return;
		if (!edNivel.titulo.trim()) return toast.error('Ponle nombre al nivel.');
		if (edNivel.i == null) {
			niveles.push({ ...nivelNuevo(niveles), titulo: edNivel.titulo.trim(), descripcion: edNivel.descripcion.trim() || null });
			abiertos = niveles.map((_, i) => i === niveles.length - 1);
			elegido = niveles.length - 1;
		} else {
			niveles[edNivel.i].titulo = edNivel.titulo.trim();
			niveles[edNivel.i].descripcion = edNivel.descripcion.trim() || null;
		}
		edNivel = null;
	}
	function quitarNivel() {
		if (aQuitar == null) return;
		niveles.splice(aQuitar, 1);
		abiertos.splice(aQuitar, 1);
		elegido = Math.max(0, Math.min(elegido, niveles.length - 1));
		aQuitar = null;
	}
	function moverNivel(i: number, paso: -1 | 1) {
		const j = i + paso;
		if (j < 0 || j >= niveles.length) return;
		[niveles[i], niveles[j]] = [niveles[j], niveles[i]];
		[abiertos[i], abiertos[j]] = [abiertos[j], abiertos[i]];
		if (elegido === i) elegido = j;
		else if (elegido === j) elegido = i;
	}

	// ── Lecciones ──
	let edLeccion = $state<{ nivel: number; i: number | null; l: Leccion } | null>(null);
	function nuevaLeccion(nivel: number) {
		if (niveles[nivel].lecciones.length >= MAX_LECCIONES) return toast.error(`Un nivel admite como máximo ${MAX_LECCIONES} lecciones.`);
		edLeccion = { nivel, i: null, l: leccionVacia() };
	}
	function guardarLeccion() {
		if (!edLeccion) return;
		const l = edLeccion.l;
		if (!l.titulo.trim()) return toast.error('Ponle nombre a la lección.');
		if (l.xp == null || !Number.isInteger(l.xp) || l.xp < 0 || l.xp > 1000) return toast.error('Los XP deben ser un número entero de 0 a 1000.');
		if (l.duracion_min != null && (!Number.isInteger(l.duracion_min) || l.duracion_min < 1 || l.duracion_min > 600)) return toast.error('La duración debe ser de 1 a 600 minutos.');
		if (l.enlace?.trim() && !/^https?:\/\/\S+\.\S+/i.test(l.enlace.trim())) return toast.error('El enlace debe empezar con http:// o https://.');
		const limpia = { ...l, titulo: l.titulo.trim(), enlace: l.enlace?.trim() || null, descripcion: l.descripcion?.trim() || null };
		if (edLeccion.i == null) niveles[edLeccion.nivel].lecciones.push(limpia);
		else niveles[edLeccion.nivel].lecciones[edLeccion.i] = limpia;
		edLeccion = null;
	}
	function quitarLeccion() {
		if (!edLeccion || edLeccion.i == null) return;
		niveles[edLeccion.nivel].lecciones.splice(edLeccion.i, 1);
		edLeccion = null;
	}
	function moverLeccion(n: number, i: number, paso: -1 | 1) {
		const l = niveles[n].lecciones;
		const j = i + paso;
		if (j < 0 || j >= l.length) return;
		[l[i], l[j]] = [l[j], l[i]];
	}

	// ── Personajes ──
	function elegir(p: Personaje) {
		if (!niveles.length) return toast.info('Primero añade un nivel.');
		const destino = cambiar ? [sel] : niveles.map((_, i) => i);
		for (const i of destino) {
			niveles[i].personaje = p.url;
			niveles[i].personaje_nombre = p.nombre;
		}
	}
	function alternarCambio() {
		cambiar = !cambiar;
		if (!cambiar && niveles.length) elegir(personajeDe(niveles, 0, true)); // todos con el del primer nivel
	}
	let subiendo = $state(false);
	async function subir(archivo: File | undefined) {
		if (!archivo) return;
		if (archivo.size > FOTO_MAX_BYTES) return toast.error('La imagen es demasiado grande (máx. 20 MB).');
		if (personajes.length >= 20) return toast.error('Puedes subir hasta 20 personajes por curso. Quita alguno primero.');
		subiendo = true;
		try {
			const url = await subirImagenReducida(await reducirFoto(archivo), codigo, { prefijo: 'formacion-personaje', tipo: 'formacion_personaje', carpeta: 'Formacion' });
			const p = { nombre: archivo.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Personaje', url };
			personajes.push(p);
			if (niveles.length) elegir(p);
			toast.success('Personaje subido.');
		} catch (err) {
			toast.error(`No se pudo subir el personaje. ${describeError(err)}`);
		} finally {
			subiendo = false;
		}
	}
	function quitarPersonaje(p: Personaje) {
		const i = personajes.findIndex((x) => x.url === p.url);
		if (i >= 0) personajes.splice(i, 1);
	}
</script>

<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_21rem] gap-4 items-start">
	<!-- Ruta de aprendizaje -->
	<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-3`}>
		<div class="flex items-center justify-between gap-2 flex-wrap">
			<h2 class="text-sm font-bold text-slate-800 flex items-center gap-2"><i class="fas fa-layer-group text-blue-600"></i>Ruta de aprendizaje</h2>
			<button type="button" onclick={nuevoNivel} class="h-9 px-3 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700"><i class="fas fa-plus"></i>Añadir nivel</button>
		</div>
		{#if niveles.length}
			<p class="text-xs text-slate-500">{niveles.length} {niveles.length === 1 ? 'nivel' : 'niveles'} · {textoLecciones(niveles.reduce((s, n) => s + n.lecciones.length, 0))} · {xpCurso(niveles)} XP en total</p>
		{/if}

		{#each niveles as n, i (n)}
			{@const p = personajeDe(niveles, i, cambiar)}
			<div class={`rounded-2xl border transition-colors ${sel === i ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200'}`}>
				<div class="flex items-center gap-3 p-3">
					<button type="button" onclick={() => (elegido = i)} class="shrink-0 w-12 h-12 rounded-xl bg-white border border-slate-100 overflow-hidden" aria-label={`Ver el personaje del nivel ${i + 1}`}>
						<ImagenPersonaje url={p.url} nombre={p.nombre} clase="w-full h-full object-contain" />
					</button>
					<button type="button" onclick={() => { elegido = i; abiertos[i] = !abiertos[i]; }} class="flex-1 min-w-0 text-left">
						<span class="text-sm font-bold text-slate-800 line-clamp-2 break-words">Nivel {i + 1} · {n.titulo}</span>
						<span class="block text-xs text-slate-500">{textoLecciones(n.lecciones.length)} · {xpNivel(n)} XP</span>
					</button>
					<div class="flex items-center gap-0.5 shrink-0">
						<button type="button" onclick={() => moverNivel(i, -1)} disabled={i === 0} class="max-sm:hidden w-7 h-8 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30" aria-label={`Subir el nivel ${i + 1}`}><i class="fas fa-arrow-up text-xs"></i></button>
						<button type="button" onclick={() => moverNivel(i, 1)} disabled={i === niveles.length - 1} class="max-sm:hidden w-7 h-8 rounded-lg text-slate-400 hover:bg-slate-100 disabled:opacity-30" aria-label={`Bajar el nivel ${i + 1}`}><i class="fas fa-arrow-down text-xs"></i></button>
						<button type="button" onclick={() => (edNivel = { i, titulo: n.titulo, descripcion: n.descripcion ?? '' })} class="w-8 h-8 rounded-lg text-blue-600 hover:bg-blue-50" aria-label={`Editar el nivel ${i + 1}`}><i class="fas fa-pen"></i></button>
						<button type="button" onclick={() => { elegido = i; abiertos[i] = !abiertos[i]; }} class="w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={abiertos[i] ? `Ocultar lecciones del nivel ${i + 1}` : `Ver lecciones del nivel ${i + 1}`} aria-expanded={!!abiertos[i]}>
							<i class={`fas ${abiertos[i] ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i>
						</button>
					</div>
				</div>
				{#if abiertos[i]}
					<div class="border-t border-slate-100 px-3 py-2 flex flex-col gap-1">
						{#if n.descripcion}<p class="text-xs text-slate-500 px-1 pb-1">{n.descripcion}</p>{/if}
						{#each n.lecciones as l, j}
							{@const t = TIPOS_LECCION[l.tipo]}
							<div class="flex items-center gap-2 rounded-xl bg-white border border-slate-100 px-2 py-1.5 min-w-0">
								<div class="flex flex-col shrink-0">
									<button type="button" onclick={() => moverLeccion(i, j, -1)} disabled={j === 0} class="h-4 w-5 text-slate-300 hover:text-slate-600 disabled:opacity-30" aria-label={`Subir la lección ${l.titulo}`}><i class="fas fa-caret-up"></i></button>
									<button type="button" onclick={() => moverLeccion(i, j, 1)} disabled={j === n.lecciones.length - 1} class="h-4 w-5 text-slate-300 hover:text-slate-600 disabled:opacity-30" aria-label={`Bajar la lección ${l.titulo}`}><i class="fas fa-caret-down"></i></button>
								</div>
								<span class={`w-8 h-8 shrink-0 rounded-lg flex items-center justify-center ${t.clase}`}><i class={`fas ${t.icono}`}></i></span>
								<span class="flex-1 min-w-0 text-sm text-slate-700 line-clamp-2 break-words"><span class="text-slate-400">{t.texto} ·</span> {l.titulo}{#if l.duracion_min}<span class="text-xs text-slate-400"> · {l.duracion_min} min</span>{/if}</span>
								<span class="shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">{l.xp ?? 0} XP</span>
								<button type="button" onclick={() => (edLeccion = { nivel: i, i: j, l: { ...l } })} class="w-8 h-8 shrink-0 rounded-lg text-blue-600 hover:bg-blue-50" aria-label={`Editar la lección ${l.titulo}`}><i class="fas fa-pen text-sm"></i></button>
							</div>
						{:else}
							<p class="text-xs text-slate-400 px-1 py-1">Este nivel aún no tiene lecciones.</p>
						{/each}
						<button type="button" onclick={() => nuevaLeccion(i)} class="self-start h-8 px-2 rounded-lg text-sm font-semibold text-blue-600 hover:bg-blue-50 flex items-center gap-2"><i class="fas fa-plus"></i>Añadir lección</button>
					</div>
				{/if}
			</div>
		{:else}
			<div class="rounded-2xl border-2 border-dashed border-slate-200 px-4 py-10 text-center flex flex-col items-center gap-2">
				<i class="fas fa-layer-group text-2xl text-slate-300"></i>
				<p class="text-sm font-semibold text-slate-600">Este curso aún no tiene niveles</p>
				<p class="text-xs text-slate-500 max-w-sm">Divide el curso en niveles con lecciones (videos, lecturas, prácticas y quizzes) que dan XP al completarlas.</p>
				<button type="button" onclick={nuevoNivel} class="mt-1 h-9 px-3 rounded-xl border border-blue-200 text-blue-700 text-sm font-semibold hover:bg-blue-50 flex items-center gap-2"><i class="fas fa-plus"></i>Añadir el primer nivel</button>
			</div>
		{/each}
	</section>

	<!-- Personaje del nivel -->
	<aside class={`${TARJETA} p-4 flex flex-col gap-3`} aria-label="Personaje">
		<h2 class="text-sm font-bold text-slate-800">{!niveles.length ? 'Personaje' : cambiar ? `Personaje del nivel ${sel + 1}` : 'Personaje del curso'}</h2>
		<div class="relative rounded-2xl bg-gradient-to-b from-sky-100 to-blue-50 h-52 flex items-end justify-center overflow-hidden">
			<i class="fas fa-building absolute left-4 bottom-0 text-7xl text-sky-200/70"></i>
			<i class="fas fa-city absolute right-3 bottom-0 text-6xl text-sky-200/70"></i>
			<ImagenPersonaje url={actual.url} nombre={actual.nombre} clase="relative h-44 w-auto max-w-[80%] object-contain mb-6" />
			<span class="absolute bottom-2 left-1/2 -translate-x-1/2 text-[11px] font-bold px-3 py-1 rounded-full bg-orange-500 text-white shadow whitespace-nowrap max-w-[90%] truncate">{actual.nombre}</span>
		</div>
		<div class="flex items-center justify-between gap-2">
			<span class="text-xs text-slate-600">{cambiar ? 'Elige un personaje para este nivel' : 'Elige el personaje del curso'}</span>
			<label class={`h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 shrink-0 ${subiendo ? 'opacity-60 pointer-events-none' : ''}`}>
				<i class={`fas ${subiendo ? 'fa-spinner fa-spin' : 'fa-arrow-up-from-bracket'}`}></i>{subiendo ? 'Subiendo…' : 'Subir personaje'}
				<input type="file" accept="image/*" class="hidden" onchange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void subir(f); }} />
			</label>
		</div>
		<div class="grid grid-cols-4 gap-2">
			{#each galeria as p (p.url)}
				{@const marcado = !!niveles.length && actual.url === p.url}
				{@const propio = !PERSONAJES_BASE.some((b) => b.url === p.url)}
				<div class="relative">
					<button type="button" onclick={() => elegir(p)} title={p.nombre} aria-label={`Elegir ${p.nombre}`} aria-pressed={marcado} class={`w-full aspect-square rounded-xl border-2 bg-white overflow-hidden p-1 ${marcado ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-100 hover:border-slate-300'}`}>
						<ImagenPersonaje url={p.url} nombre={p.nombre} clase="w-full h-full object-contain" />
					</button>
					{#if marcado}<span class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] flex items-center justify-center pointer-events-none"><i class="fas fa-check"></i></span>
					{:else if propio}<button type="button" onclick={() => quitarPersonaje(p)} class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-white border border-slate-200 text-slate-400 hover:text-rose-600 text-[10px] flex items-center justify-center" aria-label={`Quitar ${p.nombre} de la galería`}><i class="fas fa-xmark"></i></button>{/if}
				</div>
			{/each}
		</div>
		<label class="flex items-center gap-3 cursor-pointer border-t border-slate-100 pt-3">
			<button type="button" role="switch" aria-checked={cambiar} aria-label="Cambiar de personaje al cambiar de nivel" onclick={alternarCambio} class={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${cambiar ? 'bg-emerald-500' : 'bg-slate-300'}`}>
				<span class={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${cambiar ? 'left-[1.125rem]' : 'left-0.5'}`}></span>
			</button>
			<span class="text-xs text-slate-600">Cambiar de personaje al cambiar de nivel</span>
		</label>
	</aside>
</div>

<ModalBase open={!!edNivel} titulo={edNivel?.i == null ? 'Nuevo nivel' : `Editar nivel ${edNivel.i + 1}`} icono="fa-layer-group" ancho="max-w-lg" textoGuardar={edNivel?.i == null ? 'Añadir nivel' : 'Aplicar'} onClose={() => (edNivel = null)} onGuardar={guardarNivel}>
	{#if edNivel}
		<label class={LB}>Nombre del nivel *<input class={IN} bind:value={edNivel.titulo} maxlength="120" placeholder="Ej. Fundamentos Lean" /></label>
		<label class={LB}>Descripción<textarea class={TX} rows="3" maxlength="500" bind:value={edNivel.descripcion} placeholder="¿Qué aprenderá en este nivel?"></textarea></label>
		{#if edNivel.i != null}
			{@const i = edNivel.i}
			{#if niveles.length > 1}
				<div class="flex gap-2">
					<button type="button" disabled={i === 0} onclick={() => { moverNivel(i, -1); edNivel = edNivel && { ...edNivel, i: i - 1 }; }} class="h-9 px-3 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-2"><i class="fas fa-arrow-up"></i>Subir</button>
					<button type="button" disabled={i === niveles.length - 1} onclick={() => { moverNivel(i, 1); edNivel = edNivel && { ...edNivel, i: i + 1 }; }} class="h-9 px-3 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-2"><i class="fas fa-arrow-down"></i>Bajar</button>
				</div>
			{/if}
			<button type="button" onclick={() => { aQuitar = i; edNivel = null; }} class="self-start h-9 px-3 rounded-xl text-sm font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2"><i class="fas fa-trash-can"></i>Quitar este nivel</button>
		{/if}
	{/if}
</ModalBase>

<ModalBase open={!!edLeccion} titulo={edLeccion?.i == null ? 'Nueva lección' : 'Editar lección'} icono={edLeccion ? TIPOS_LECCION[edLeccion.l.tipo].icono : 'fa-pen'} ancho="max-w-lg" textoGuardar={edLeccion?.i == null ? 'Añadir lección' : 'Aplicar'} onClose={() => (edLeccion = null)} onGuardar={guardarLeccion}>
	{#if edLeccion}
		{@const ed = edLeccion}
		<p class="text-xs text-slate-500 -mt-1">Nivel {ed.nivel + 1} · {niveles[ed.nivel]?.titulo}</p>
		<div class="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label="Tipo de lección">
			{#each Object.entries(TIPOS_LECCION) as [v, t]}
				<button type="button" role="radio" aria-checked={ed.l.tipo === v} onclick={() => (ed.l.tipo = v as TipoLeccion)} class={`h-16 rounded-xl border text-xs font-semibold flex flex-col items-center justify-center gap-1 ${ed.l.tipo === v ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
					<i class={`fas ${t.icono} text-base`}></i>{t.texto}
				</button>
			{/each}
		</div>
		<label class={LB}>Nombre de la lección *<input class={IN} bind:value={ed.l.titulo} maxlength="150" placeholder="Ej. Planificación semanal" /></label>
		<div class="grid grid-cols-2 gap-3">
			<label class={LB}>XP que otorga *<input class={IN} type="number" min="0" max="1000" step="5" bind:value={ed.l.xp} /></label>
			<label class={LB}>Duración (min)<input class={IN} type="number" min="1" max="600" step="1" bind:value={ed.l.duracion_min} placeholder="Opcional" /></label>
		</div>
		<label class={LB}>Enlace del contenido<input class={IN} type="text" inputmode="url" bind:value={ed.l.enlace} maxlength="500" placeholder="https:// (video, documento o formulario del quiz)" /></label>
		<label class={LB}>Descripción<textarea class={TX} rows="2" maxlength="1000" bind:value={ed.l.descripcion} placeholder="Indicaciones para el participante"></textarea></label>
		{#if ed.i != null}
			<button type="button" onclick={quitarLeccion} class="self-start h-9 px-3 rounded-xl text-sm font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2"><i class="fas fa-trash-can"></i>Quitar esta lección</button>
		{/if}
	{/if}
</ModalBase>

<ConfirmModal
	open={aQuitar != null}
	title="Quitar nivel"
	message={aQuitar != null && niveles[aQuitar] ? `Se quitará el nivel «${niveles[aQuitar].titulo}»${niveles[aQuitar].lecciones.length ? ` con sus ${textoLecciones(niveles[aQuitar].lecciones.length)}` : ''}. El cambio se aplica al guardar el curso.` : ''}
	confirmLabel="Quitar"
	onConfirm={quitarNivel}
	onClose={() => (aQuitar = null)}
/>
