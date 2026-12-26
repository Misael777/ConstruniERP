<script lang="ts">
	/**
	 * Formación → «Editar curso» (diseño de la clienta, 22/12/2026): ventana con pestañas Datos del curso · Niveles y
	 * lecciones · Evaluación, «Vista previa» y «Guardar cambios». La abren Biblioteca (catálogo) y Mis cursos.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { interceptarEnlaceExterno } from '$lib/shared/enlaceExterno';
	import { isRunningInTauri } from '$lib/driveUploadClient';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import { subirArchivoPersonal } from '$lib/modules/personal/services/personalDocumentos.service';
	import { reducirFoto, subirImagenReducida, FOTO_MAX_BYTES } from '$lib/modules/personal/services/personalFoto';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import NivelesCurso from './NivelesCurso.svelte';
	import VistaPreviaCurso from './VistaPreviaCurso.svelte';
	import ImagenPersonaje from './ImagenPersonaje.svelte';
	import { BTN, BTN_AZUL, IN, LB, SEL, TARJETA, TX } from './estilos';
	import {
		AL_VENCER, CATEGORIAS_CURSO, ESTADOS_CURSO, MODALIDADES_CURSO, NIVELES_CURSO, TIPOS_CURSO, TIPOS_LECCION, cursoVacio, getCursos, getNiveles, getRutas, guardarCurso, guardarNiveles,
		siguienteCodigo, validarCurso, validarNiveles, xpCurso, type DatosCurso, type EstadoCurso, type Nivel, type Ruta
	} from '$lib/modules/rrhh/services/formacion.service';

	export type PestanaCurso = 'datos' | 'niveles' | 'evaluacion';
	let {
		idCurso,
		seccion = 'datos',
		onClose,
		onGuardado
	}: { idCurso: number | null; seccion?: PestanaCurso; onClose: () => void; onGuardado?: (id: number) => void } = $props();

	// svelte-ignore state_referenced_locally
	let id = $state(idCurso); // cambia al registrar, por si luego falla guardar los niveles
	const PESTANAS: { id: PestanaCurso; texto: string }[] = [
		{ id: 'datos', texto: 'Datos del curso' },
		{ id: 'niveles', texto: 'Niveles y lecciones' },
		{ id: 'evaluacion', texto: 'Evaluación' }
	];
	// svelte-ignore state_referenced_locally
	let pestana = $state<PestanaCurso>(seccion);
	let niveles = $state<Nivel[]>([]);
	let vistaPrevia = $state(false);
	const MB = 15;
	let cargando = $state(true);
	let fallo = $state('');
	let guardando = $state(false);
	let d = $state<DatosCurso>(cursoVacio(''));
	let rutas = $state.raw<Ruta[]>([]);
	let inicial = '';
	let confirmarCierre = $state(false);

	async function cargar() {
		cargando = true;
		try {
			const [cursos, r, n] = await Promise.all([getCursos(supabase), getRutas(supabase), id ? getNiveles(supabase, id) : Promise.resolve([])]);
			if (id) {
				const c = cursos.find((x) => x.id_curso === id);
				if (!c) throw new Error('El curso no existe.');
				if (c.estado === 'baja') throw new Error('El curso fue dado de baja. Restáuralo para editarlo.');
				d = Object.fromEntries(Object.keys(cursoVacio('')).map((k) => [k, c[k as keyof DatosCurso]])) as unknown as DatosCurso;
				rutas = r.filter((x) => x.estado !== 'baja' && x.etapas.some((e) => e.id_curso === id));
			} else d = cursoVacio(siguienteCodigo(cursos));
			d.cambiar_personaje ??= true;
			d.personajes ??= [];
			d.imagen ??= null;
			niveles = n;
			inicial = estado();
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	// ── Materiales ──
	let subiendo = $state(0);
	let encima = $state(false);
	const enApp = isRunningInTauri(); // la ventana de Windows no entrega a la página los archivos arrastrados
	async function agregar(archivos: File[]) {
		for (const a of archivos) {
			if (a.size > MB * 1024 * 1024) {
				toast.error(`«${a.name}» supera los ${MB} MB. Para videos grandes usa el enlace externo.`);
				continue;
			}
			subiendo++;
			try {
				const url = await subirArchivoPersonal(a, d.codigo, 'material');
				d.materiales.push({ nombre: a.name, url });
			} catch (err) {
				toast.error(`No se pudo subir «${a.name}». ${describeError(err)}`);
			} finally {
				subiendo--;
			}
		}
	}

	// ── Foto del curso ──
	let subiendoFoto = $state(false);
	async function subirFoto(archivo: File | undefined) {
		if (!archivo) return;
		if (archivo.size > FOTO_MAX_BYTES) return toast.error('La imagen es demasiado grande (máx. 20 MB).');
		subiendoFoto = true;
		try {
			d.imagen = await subirImagenReducida(await reducirFoto(archivo), d.codigo, { prefijo: 'formacion-curso', tipo: 'formacion_curso', carpeta: 'Formacion' });
		} catch (err) {
			toast.error(`No se pudo subir la foto. ${describeError(err)}`);
		} finally {
			subiendoFoto = false;
		}
	}

	const estado = () => JSON.stringify({ d, niveles });
	const hayCambios = () => !cargando && !fallo && estado() !== inicial;
	function cerrar() {
		if (guardando) return;
		if (hayCambios()) confirmarCierre = true;
		else onClose();
	}
	async function guardar() {
		if (subiendo || subiendoFoto) return toast.error('Espera a que terminen de subir los archivos.');
		const e = validarCurso(d);
		if (e) {
			pestana = /nota|intentos|asistencia|certificado/i.test(e) ? 'evaluacion' : 'datos';
			return toast.error(e);
		}
		const en = validarNiveles(niveles);
		if (en) {
			pestana = 'niveles';
			return toast.error(en);
		}
		if (id && d.estado !== 'activo' && rutas.some((r) => r.estado === 'publicada')) toast.info('El curso está en una ruta publicada: esa ruta lo seguirá incluyendo hasta que la edites.');
		guardando = true;
		try {
			const nuevo = !id;
			id = await guardarCurso(supabase, $state.snapshot(d), id, permisosState.userName || null);
			try {
				await guardarNiveles(supabase, id, $state.snapshot(niveles));
			} catch (err) {
				pestana = 'niveles';
				toast.error(`${nuevo ? 'El curso se registró' : 'Los datos del curso se guardaron'}, pero no los niveles. ${describeError(err)} Corrige y vuelve a guardar.`);
				onGuardado?.(id);
				return;
			}
			toast.success(nuevo ? 'Curso registrado.' : 'Curso actualizado.');
			inicial = estado();
			onGuardado?.(id);
			onClose();
		} catch (err) {
			toast.error(`No se pudo guardar el curso. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
	const opcionesEstado = (['borrador', 'activo', 'inactivo'] as const).map((e) => ({ value: e, label: ESTADOS_CURSO[e].texto }));
	const quizzes = $derived(niveles.flatMap((n, i) => n.lecciones.filter((l) => l.tipo === 'quiz').map((l) => ({ nivel: i + 1, titulo: l.titulo, xp: Number(l.xp) || 0 }))));
	const nLecciones = $derived(niveles.reduce((s, n) => s + n.lecciones.length, 0));
	// Categorías antiguas que ya no estén en la lista se conservan.
	const opcionesCategoria = $derived(d.categoria && !CATEGORIAS_CURSO.some((c) => c.value === d.categoria) ? [...CATEGORIAS_CURSO, { value: d.categoria, label: d.categoria }] : CATEGORIAS_CURSO);
	function teclado(e: KeyboardEvent) {
		if (e.key === 'Escape' && !vistaPrevia && !confirmarCierre && !document.querySelector('form.max-h-\\[95vh\\]')) cerrar();
	}
</script>

<svelte:window onkeydown={teclado} />

{#snippet titulo(texto: string, detalle = '')}
	<div>
		<h2 class="text-sm font-bold text-slate-800">{texto}</h2>
		{#if detalle}<p class="text-xs text-slate-500">{detalle}</p>{/if}
	</div>
{/snippet}

<div class="fixed inset-0 bg-black/50 backdrop-blur-sm z-[120] flex items-end sm:items-center justify-center sm:p-4" role="presentation">
	<div class="bg-slate-50 w-full max-w-6xl sm:rounded-3xl rounded-t-3xl shadow-2xl flex flex-col h-[95vh] sm:h-[92vh] overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="editar-curso-titulo">
		<div class="bg-white px-4 sm:px-6 pt-4 sm:pt-5 border-b border-slate-200">
			<div class="flex items-start gap-3">
				<span class="w-12 h-12 shrink-0 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center text-lg"><i class="fas fa-pen"></i></span>
				<div class="flex-1 min-w-0">
					<h2 id="editar-curso-titulo" class="text-lg sm:text-xl font-bold text-slate-900">{id ? 'Editar curso' : 'Nuevo curso'}</h2>
					<p class="text-sm text-slate-500 truncate">{d.nombre.trim() || (cargando ? 'Cargando…' : 'Curso sin nombre')}</p>
				</div>
				<button type="button" onclick={cerrar} class="w-9 h-9 shrink-0 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label="Cerrar"><i class="fas fa-xmark text-lg"></i></button>
			</div>
			<div class="flex gap-1 sm:gap-4 overflow-x-auto mt-3" role="tablist" aria-label="Secciones del curso">
				{#each PESTANAS as t (t.id)}
					<button type="button" role="tab" aria-selected={pestana === t.id} onclick={() => (pestana = t.id)} class={`h-10 px-2 sm:px-1 text-sm font-semibold whitespace-nowrap border-b-2 flex items-center gap-2 ${pestana === t.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
						{t.texto}{#if t.id === 'niveles' && niveles.length}<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">{niveles.length}</span>{/if}
					</button>
				{/each}
			</div>
		</div>

		<div class="flex-1 overflow-y-auto p-3 sm:p-5">
			{#if cargando}
				<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
			{:else if fallo}
				<div class="py-12 px-4 flex flex-col items-center gap-3 text-center text-sm text-slate-500">
					<span>No se pudo cargar el curso. {fallo}</span>
					<button type="button" onclick={cargar} class={BTN}>Reintentar</button>
				</div>
			{:else}
				{#if pestana === 'datos'}
					<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_19rem] gap-4 items-start">
						<div class="flex flex-col gap-4 min-w-0">
							<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-4`}>
								{@render titulo('Datos generales')}
								<div class="grid grid-cols-1 sm:grid-cols-[9rem_minmax(0,1fr)] gap-3">
									<label class={LB}>Código *<input class={IN} bind:value={d.codigo} maxlength="20" /></label>
									<label class={LB}>Nombre del curso *<input class={IN} bind:value={d.nombre} maxlength="150" placeholder="Ej. Trabajo en altura" /></label>
								</div>
								<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
									<div class={LB}><span>Categoría *</span><SelectConSaldo claseBoton={SEL} options={opcionesCategoria} value={d.categoria} placeholder="Seleccionar…" onchange={(v) => (d.categoria = v)} /></div>
									<div class={LB}><span>Nivel</span><SelectConSaldo claseBoton={SEL} options={NIVELES_CURSO} value={d.nivel} onchange={(v) => (d.nivel = v)} /></div>
								</div>
								<label class={LB}>Descripción<textarea class={TX} rows="3" maxlength="2000" bind:value={d.descripcion} placeholder="¿De qué trata el curso?"></textarea></label>
								<label class={LB}>Objetivos de aprendizaje<textarea class={TX} rows="3" maxlength="2000" bind:value={d.objetivos} placeholder="Al finalizar, el participante podrá…"></textarea></label>
							</section>

							<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-4`}>
								{@render titulo('Modalidad y duración', 'Cómo y por cuánto tiempo se dicta')}
								<div class="grid grid-cols-3 gap-2 sm:gap-3" role="radiogroup" aria-label="Modalidad">
									{#each MODALIDADES_CURSO as m}
										<label class={`h-11 px-2 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer ${d.modalidad === m.value ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
											<input type="radio" name="modalidad" class="accent-blue-600" value={m.value} bind:group={d.modalidad} />{m.label}
										</label>
									{/each}
								</div>
								<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
									<label class={LB}>Duración (horas) *<input class={IN} type="number" min="0.5" step="0.5" bind:value={d.horas} /></label>
									<div class={LB}><span>Tipo</span><SelectConSaldo claseBoton={SEL} options={TIPOS_CURSO} value={d.tipo} onchange={(v) => (d.tipo = v)} /></div>
									<label class={LB}>Instructor o proveedor<input class={IN} bind:value={d.responsable} maxlength="150" placeholder={d.tipo === 'externo' ? 'Empresa que lo dicta' : 'Ej. RRHH'} /></label>
									<label class={LB}>Costo por participante (S/)<input class={IN} type="number" min="0" step="0.01" bind:value={d.costo} /></label>
									<label class={LB}>Capacidad máxima<input class={IN} type="number" min="1" step="1" bind:value={d.capacidad} placeholder="Sin límite" /></label>
									<label class={LB}>Lugar o enlace<input class={IN} bind:value={d.lugar} maxlength="500" placeholder="Sala, obra o enlace de la reunión" /></label>
								</div>
							</section>

							<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-4`}>
								{@render titulo('Materiales')}
								<label
									class={`rounded-xl border-2 border-dashed px-4 py-6 text-center text-sm cursor-pointer ${encima ? 'border-blue-400 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}`}
									ondragover={(e) => {
										e.preventDefault();
										encima = true;
									}}
									ondragleave={() => (encima = false)}
									ondrop={(e) => {
										e.preventDefault();
										encima = false;
										void agregar(Array.from(e.dataTransfer?.files ?? []));
									}}
								>
									<i class={`fas ${subiendo ? 'fa-spinner fa-spin' : 'fa-cloud-arrow-up'} text-xl text-blue-600`}></i>
									<span class="block mt-1 font-semibold text-slate-700">{subiendo ? `Subiendo ${subiendo} ${subiendo === 1 ? 'archivo' : 'archivos'}…` : enApp ? 'Selecciona archivos' : 'Arrastra o selecciona archivos'}</span>
									<span class="block text-xs text-slate-500">PDF, presentaciones, imágenes o video · hasta {MB} MB cada uno</span>
									<input
										type="file"
										multiple
										class="hidden"
										accept=".pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,image/*,video/*"
										onchange={(e) => {
											const archivos = Array.from(e.currentTarget.files ?? []);
											e.currentTarget.value = '';
											void agregar(archivos);
										}}
									/>
								</label>
								{#each d.materiales as m, i}
									<div class="flex items-center gap-2 rounded-xl border border-slate-200 px-3 h-10 text-sm min-w-0">
										<i class="fas fa-paperclip text-blue-600"></i>
										<a href={m.url} target="_blank" rel="noopener noreferrer" onclick={(e) => interceptarEnlaceExterno(e, m.url)} class="flex-1 min-w-0 truncate text-slate-700 hover:text-blue-600">{m.nombre}</a>
										<button type="button" onclick={() => d.materiales.splice(i, 1)} class="w-8 h-8 text-slate-400 hover:text-rose-600" aria-label={`Quitar ${m.nombre}`}><i class="fas fa-xmark"></i></button>
									</div>
								{/each}
								<label class={LB}>Enlace externo<input class={IN} type="text" inputmode="url" bind:value={d.enlace} maxlength="500" placeholder="https://" /></label>
							</section>
						</div>

						<aside class="flex flex-col gap-4 min-w-0">
							<section class={`${TARJETA} p-4 flex flex-col gap-3`}>
								{@render titulo('Foto del curso', 'Se muestra en las tarjetas de «Mis cursos»')}
								<div class="relative aspect-[16/10] rounded-xl overflow-hidden bg-gradient-to-br from-blue-50 to-sky-100 flex items-center justify-center">
									{#if d.imagen}<ImagenPersonaje url={d.imagen} nombre={`Foto de ${d.nombre}`} clase="w-full h-full object-cover" />{:else}<i class="fas fa-image text-3xl text-blue-200"></i>{/if}
								</div>
								<div class="flex gap-2">
									<label class={`${BTN} flex-1 cursor-pointer ${subiendoFoto ? 'opacity-60 pointer-events-none' : ''}`}>
										<i class={`fas ${subiendoFoto ? 'fa-spinner fa-spin' : 'fa-camera'}`}></i>{subiendoFoto ? 'Subiendo…' : d.imagen ? 'Cambiar foto' : 'Subir foto'}
										<input type="file" accept="image/*" class="hidden" onchange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void subirFoto(f); }} />
									</label>
									{#if d.imagen}<button type="button" onclick={() => (d.imagen = null)} class={BTN} aria-label="Quitar la foto"><i class="fas fa-trash-can"></i></button>{/if}
								</div>
							</section>
							<section class={`${TARJETA} p-4 flex flex-col gap-3`}>
								{@render titulo('Estado del curso')}
								<SelectConSaldo claseBoton={SEL} options={opcionesEstado} value={d.estado} onchange={(v) => (d.estado = v as EstadoCurso)} />
								<p class="text-xs text-slate-500">Solo los cursos activos pueden añadirse a una ruta de capacitación.</p>
							</section>
							<section class={`${TARJETA} p-4 flex flex-col gap-2`}>
								{@render titulo('Usado en rutas')}
								{#each rutas as r (r.id_ruta)}
									<a href={`/rrhh/formacion/rutas/editar?id=${r.id_ruta}`} class="text-sm text-blue-600 hover:underline">{r.nombre}</a>
								{:else}
									<p class="text-xs text-slate-500">Este curso aún no forma parte de ninguna ruta. Podrás agregarlo desde <a class="text-blue-600 hover:underline" href="/rrhh/formacion/rutas/editar">Crear ruta</a>.</p>
								{/each}
							</section>
						</aside>
					</div>
				{:else if pestana === 'niveles'}
					<NivelesCurso bind:niveles bind:cambiar={d.cambiar_personaje} bind:personajes={d.personajes} codigo={d.codigo} />
				{:else}
					<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_19rem] gap-4 items-start">
						<div class="flex flex-col gap-4 min-w-0">
							<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-4`}>
								{@render titulo('Evaluación y certificación', 'Define cuándo se considera aprobado el curso')}
								<label class="flex items-start gap-3 cursor-pointer">
									<input type="checkbox" class="mt-0.5 w-4 h-4 accent-blue-600" bind:checked={d.requiere_evaluacion} />
									<span class="text-sm"><span class="font-semibold text-slate-700">Requiere evaluación final</span><br /><span class="text-xs text-slate-500">El empleado debe rendir una prueba para aprobar</span></span>
								</label>
								<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
									{#if d.requiere_evaluacion}<label class={LB}>Nota mínima aprobatoria (0–20) *<input class={IN} type="number" min="0" max="20" step="0.5" bind:value={d.nota_minima} /></label>{/if}
									<label class={LB}>Asistencia mínima (%)<input class={IN} type="number" min="0" max="100" bind:value={d.asistencia_minima} placeholder="No se exige" /></label>
									{#if d.requiere_evaluacion}<label class={LB}>Intentos permitidos<input class={IN} type="number" min="1" max="20" step="1" bind:value={d.intentos} placeholder="Sin límite" /></label>{/if}
								</div>
								<label class="flex items-start gap-3 cursor-pointer border-t border-slate-100 pt-4">
									<input type="checkbox" class="mt-0.5 w-4 h-4 accent-blue-600" bind:checked={d.emite_certificado} />
									<span class="text-sm"><span class="font-semibold text-slate-700">Emite certificado</span><br /><span class="text-xs text-slate-500">Se adjunta al registrar la aprobación</span></span>
								</label>
								{#if d.emite_certificado}
									<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
										<label class={LB}>Vigencia del certificado (meses)<input class={IN} type="number" min="1" max="120" step="1" bind:value={d.vigencia_meses} placeholder="No vence" /></label>
										<div class={LB}><span>Al vencer</span><SelectConSaldo claseBoton={SEL} options={AL_VENCER} value={d.al_vencer} disabled={!d.vigencia_meses} onchange={(v) => (d.al_vencer = v)} /></div>
									</div>
								{/if}
							</section>

							<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-3`}>
								{@render titulo('Quizzes de la ruta de aprendizaje', 'Lecciones de tipo quiz en los niveles del curso')}
								{#each quizzes as q}
									<div class="flex items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-sm min-w-0">
										<span class={`w-8 h-8 shrink-0 rounded-lg flex items-center justify-center ${TIPOS_LECCION.quiz.clase}`}><i class={`fas ${TIPOS_LECCION.quiz.icono}`}></i></span>
										<span class="flex-1 min-w-0 truncate text-slate-700"><span class="text-slate-400">Nivel {q.nivel} ·</span> {q.titulo}</span>
										<span class="shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">{q.xp} XP</span>
									</div>
								{:else}
									<p class="text-xs text-slate-500">Aún no hay quizzes. Añádelos como lecciones de tipo «Quiz» en <button type="button" class="text-blue-600 hover:underline" onclick={() => (pestana = 'niveles')}>Niveles y lecciones</button>.</p>
								{/each}
							</section>
						</div>

						<aside class={`${TARJETA} p-4 flex flex-col gap-3`}>
							{@render titulo('Resumen')}
							<dl class="grid grid-cols-2 gap-2 text-center">
								<div class="rounded-xl bg-slate-50 p-2"><dt class="text-[11px] text-slate-500">Niveles</dt><dd class="text-lg font-bold text-slate-800">{niveles.length}</dd></div>
								<div class="rounded-xl bg-slate-50 p-2"><dt class="text-[11px] text-slate-500">Lecciones</dt><dd class="text-lg font-bold text-slate-800">{nLecciones}</dd></div>
								<div class="rounded-xl bg-slate-50 p-2"><dt class="text-[11px] text-slate-500">Quizzes</dt><dd class="text-lg font-bold text-slate-800">{quizzes.length}</dd></div>
								<div class="rounded-xl bg-amber-50 p-2"><dt class="text-[11px] text-amber-700">XP total</dt><dd class="text-lg font-bold text-amber-700">{xpCurso(niveles)}</dd></div>
							</dl>
							<p class="text-xs text-slate-500">{d.requiere_evaluacion ? `Para aprobar: nota mínima ${d.nota_minima ?? '—'} de 20${d.intentos ? ` en ${d.intentos} intento${d.intentos === 1 ? '' : 's'} como máximo` : ''}.` : 'Este curso no exige evaluación final.'}</p>
						</aside>
					</div>
				{/if}
			{/if}
		</div>

		<div class="bg-white border-t border-slate-200 px-4 sm:px-6 py-3 flex items-center gap-2 flex-wrap">
			<span class="text-xs text-slate-500 mr-auto hidden sm:block">{niveles.length ? `${niveles.length} ${niveles.length === 1 ? 'nivel' : 'niveles'} · ${nLecciones} ${nLecciones === 1 ? 'lección' : 'lecciones'} · ${xpCurso(niveles)} XP` : 'Sin niveles todavía'}</span>
			<button type="button" onclick={() => (vistaPrevia = true)} disabled={cargando || !!fallo} class={`${BTN} flex-1 sm:flex-none`}><i class="fas fa-eye"></i>Vista previa</button>
			<button type="button" onclick={() => !guardando && void guardar()} disabled={cargando || !!fallo || guardando || !!subiendo || subiendoFoto} class={`${BTN_AZUL} flex-1 sm:flex-none`}>{#if guardando}<i class="fas fa-spinner fa-spin"></i>{:else}<i class="fas fa-floppy-disk"></i>{/if}Guardar cambios</button>
		</div>
	</div>
</div>

<VistaPreviaCurso open={vistaPrevia} nombre={d.nombre} {niveles} cambiar={d.cambiar_personaje} onClose={() => (vistaPrevia = false)} />
<ConfirmModal
	open={confirmarCierre}
	title="Descartar cambios"
	message="Hay cambios sin guardar en el curso. ¿Cerrar sin guardarlos?"
	confirmLabel="Descartar"
	onConfirm={() => { confirmarCierre = false; onClose(); }}
	onClose={() => (confirmarCierre = false)}
/>
