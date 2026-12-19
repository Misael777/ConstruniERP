<script lang="ts">
	/** Recursos Humanos → Formación → Registrar curso (?id= para editar). */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { interceptarEnlaceExterno } from '$lib/shared/enlaceExterno';
	import { isRunningInTauri } from '$lib/driveUploadClient';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import { subirArchivoPersonal } from '$lib/modules/personal/services/personalDocumentos.service';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import AvisoCambios from '$lib/modules/rrhh/components/formacion/AvisoCambios.svelte';
	import { BTN, BTN_AZUL, IN, LB, SEL, TARJETA, TX } from '$lib/modules/rrhh/components/formacion/estilos';
	import {
		AL_VENCER, CATEGORIAS_CURSO, ESTADOS_CURSO, MODALIDADES_CURSO, NIVELES_CURSO, TIPOS_CURSO, cursoVacio, getCursos, getRutas, guardarCurso, siguienteCodigo, validarCurso, type DatosCurso, type EstadoCurso, type Ruta
	} from '$lib/modules/rrhh/services/formacion.service';

	const id = Number(page.url.searchParams.get('id')) || null;
	const LISTA = '/rrhh/formacion';
	const MB = 15;
	let cargando = $state(true);
	let fallo = $state('');
	let guardando = $state(false);
	let d = $state<DatosCurso>(cursoVacio(''));
	let rutas = $state.raw<Ruta[]>([]);
	let inicial = '';
	let aviso: AvisoCambios;

	async function cargar() {
		cargando = true;
		try {
			const [cursos, r] = await Promise.all([getCursos(supabase), getRutas(supabase)]);
			if (id) {
				const c = cursos.find((x) => x.id_curso === id);
				if (!c) throw new Error('El curso no existe.');
				if (c.estado === 'baja') throw new Error('El curso fue dado de baja. Restáuralo para editarlo.');
				d = Object.fromEntries(Object.keys(cursoVacio('')).map((k) => [k, c[k as keyof DatosCurso]])) as unknown as DatosCurso;
				rutas = r.filter((x) => x.estado !== 'baja' && x.etapas.some((e) => e.id_curso === id));
			} else d = cursoVacio(siguienteCodigo(cursos));
			inicial = JSON.stringify(d);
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

	async function guardar() {
		if (subiendo) return toast.error('Espera a que terminen de subir los materiales.');
		const e = validarCurso(d);
		if (e) return toast.error(e);
		if (id && d.estado !== 'activo' && rutas.some((r) => r.estado === 'publicada')) toast.info('El curso está en una ruta publicada: esa ruta lo seguirá incluyendo hasta que la edites.');
		guardando = true;
		try {
			await guardarCurso(supabase, $state.snapshot(d), id, permisosState.userName || null);
			toast.success(id ? 'Curso actualizado.' : 'Curso registrado.');
			await aviso.ir(LISTA);
		} catch (err) {
			toast.error(`No se pudo guardar el curso. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
	const opcionesEstado = (['borrador', 'activo', 'inactivo'] as const).map((e) => ({ value: e, label: ESTADOS_CURSO[e].texto }));
	// Categorías antiguas que ya no estén en la lista se conservan.
	const opcionesCategoria = $derived(d.categoria && !CATEGORIAS_CURSO.some((c) => c.value === d.categoria) ? [...CATEGORIAS_CURSO, { value: d.categoria, label: d.categoria }] : CATEGORIAS_CURSO);
</script>

<AvisoCambios bind:this={aviso!} hayCambios={() => !cargando && !fallo && JSON.stringify(d) !== inicial} />

{#snippet titulo(texto: string, detalle = '')}
	<div>
		<h2 class="text-sm font-bold text-slate-800">{texto}</h2>
		{#if detalle}<p class="text-xs text-slate-500">{detalle}</p>{/if}
	</div>
{/snippet}

<Marco titulo={id ? 'Editar curso' : 'Registrar curso'} subtitulo="Datos, aprobación y materiales del curso" {cargando} {fallo} onReintentar={cargar}>
	{#snippet acciones()}
		<a href={LISTA} class={BTN}><i class="fas fa-arrow-left"></i> Volver al catálogo</a>
	{/snippet}

	<form
		class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_19rem] gap-4 items-start"
		onsubmit={(e) => {
			e.preventDefault();
			if (!guardando) void guardar();
		}}
	>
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
			<div class="grid grid-cols-2 gap-2">
				<a href={LISTA} class={BTN}>Cancelar</a>
				<button type="submit" disabled={guardando || !!subiendo} class={BTN_AZUL}>{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if}Guardar curso</button>
			</div>
		</aside>
	</form>
</Marco>
