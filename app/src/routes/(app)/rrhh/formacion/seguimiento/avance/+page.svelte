<script lang="ts">
	/** Recursos Humanos → Formación → Avance del empleado (?id= de la asignación): etapas, historial y registro de avance. */
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { interceptarEnlaceExterno } from '$lib/shared/enlaceExterno';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getPersonal, getUsuariosErp, hoyLima } from '$lib/modules/personal/services/personal.service';
	import { subirArchivoPersonal } from '$lib/modules/personal/services/personalDocumentos.service';
	import { getJefes } from '$lib/modules/asistencia/services/responsables.service';
	import { getCentrosInfo } from '$lib/modules/rrhh/services/resumenPersonal.service';
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import CampoArchivo from '$lib/modules/rrhh/components/subcontratistas/CampoArchivo.svelte';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import { BTN, BTN_AZUL, IN, LB, SEL, TARJETA, TX } from '$lib/modules/rrhh/components/formacion/estilos';
	import { descargarConstancia } from '$lib/modules/rrhh/services/formacionExportar';
	import {
		ESTADOS_ASIGNACION, ESTADOS_ETAPA, INSIGNIA, MODALIDADES_CURSO, ampliarPlazo, armarFilasAsignacion, bloqueadaPor, etapaActual, etiquetaDe, fechaCorta, getAsignaciones, getCursos, getEventos, horasTexto, recordar, registrarAvance,
		textoRecordatorio, type Avance, type Curso, type DatosAvance, type EventoFormacion, type FilaAsignacion
	} from '$lib/modules/rrhh/services/formacion.service';

	const hoy = hoyLima();
	const SEGUIMIENTO = '/rrhh/formacion/seguimiento';
	const id = $derived(Number(page.url.searchParams.get('id')) || 0);
	let cargando = $state(true);
	let fallo = $state('');
	let filas = $state.raw<FilaAsignacion[]>([]);
	let cursos = $state.raw<Map<number, Curso>>(new Map());
	let eventos = $state.raw<EventoFormacion[]>([]);
	let jefes = $state('');
	let responsable = $state('');
	const x = $derived(filas.find((f) => f.a.id_asignacion === id) ?? null);

	async function cargar(idAsig: number) {
		try {
			const { data, error } = await supabase.from('formacion_asignacion').select('id_personal').eq('id_asignacion', idAsig).maybeSingle();
			if (error) throw error;
			if (!data) throw new Error('La asignación no existe.');
			const [a, p, c, ev, u] = await Promise.all([getAsignaciones(supabase, { personal: data.id_personal }), getPersonal(supabase), getCursos(supabase), getEventos(supabase, idAsig), getUsuariosErp(supabase)]);
			const persona = p.find((q) => q.id_personal === data.id_personal);
			if (!persona) throw new Error('La ficha del empleado fue dada de baja.');
			const [centros, ids] = await Promise.all([getCentrosInfo(supabase, persona.id_centro_costo ? [persona.id_centro_costo] : []), getJefes(supabase, persona)]);
			if (idAsig !== id) return; // se cambió de ruta mientras cargaba
			const nombre = (i: number) => u.find((q) => q.value === String(i))?.label.split(' · ')[0] ?? '';
			cursos = new Map(c.map((q) => [q.id_curso, q]));
			filas = armarFilasAsignacion(a.filter((q) => q.estado === 'activa'), [persona], centros, cursos, hoy);
			const actual = filas.find((f) => f.a.id_asignacion === idAsig);
			if (!actual) throw new Error('La asignación fue dada de baja.');
			eventos = ev;
			jefes = ids.map(nombre).filter(Boolean).join(', ');
			responsable = actual.a.id_responsable ? nombre(actual.a.id_responsable) : '';
			fallo = '';
			abrirEtapa(etapaActual(actual.a) ?? actual.a.avances.at(-1) ?? null);
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	$effect(() => {
		void cargar(id);
	});

	const aprobadas = $derived(x?.a.avances.filter((e) => e.resultado === 'aprobado').length ?? 0);
	const iniciales = $derived((x?.nombre ?? '').split(/\s+/).slice(0, 2).map((s) => s[0] ?? '').join('').toUpperCase());

	// ── Registrar avance ──
	let idEtapa = $state('');
	const vacio = (): DatosAvance => ({ resultado: 'aprobado', fecha: hoy, pct: 50, nota: null, asistencia: null, certificado: null, comentario: null });
	let d = $state<DatosAvance>(vacio());
	let guardando = $state(false);
	let subiendo = $state(false);
	const etapa = $derived(x?.a.avances.find((e) => String(e.id_avance) === idEtapa) ?? null);
	const curso = $derived(etapa ? cursos.get(etapa.id_curso) : undefined);
	/** Al elegir una etapa ya registrada se cargan sus datos, para corregirla. */
	function abrirEtapa(e: Avance | null) {
		idEtapa = e ? String(e.id_avance) : '';
		d =
			!e || e.resultado === 'pendiente'
				? vacio()
				: { resultado: e.resultado, fecha: e.fecha_fin ?? hoy, pct: e.resultado === 'en_curso' ? e.avance_pct : 50, nota: e.nota, asistencia: e.asistencia, certificado: e.certificado_url, comentario: e.comentario };
	}
	const opcionesEtapa = $derived(
		x ? x.a.avances.filter((e) => bloqueadaPor(x.a, e) == null).map((e) => ({ value: String(e.id_avance), label: `${e.orden}. ${cursos.get(e.id_curso)?.nombre ?? ''}`, detalle: ESTADOS_ETAPA[e.resultado].texto })) : []
	);
	const exigencias = $derived(
		curso
			? [
					curso.requiere_evaluacion && curso.nota_minima != null && `nota mínima ${Number(curso.nota_minima)}`,
					curso.asistencia_minima != null && `asistencia mínima ${Number(curso.asistencia_minima)}%`,
					curso.requiere_evaluacion && curso.intentos && `${curso.intentos} ${curso.intentos === 1 ? 'intento' : 'intentos'}${etapa?.intentos ? ` (usó ${etapa.intentos})` : ''}`
				]
					.filter(Boolean)
					.join(' · ')
			: ''
	);
	async function guardar() {
		if (!etapa) return toast.error('Elige la etapa.');
		if (subiendo) return toast.error('Espera a que termine de subir el archivo.');
		if (d.resultado === 'en_curso' && (d.pct == null || d.pct < 0 || d.pct > 99)) return toast.error('El avance debe estar entre 0 y 99 %.');
		if (d.resultado !== 'en_curso' && !d.fecha) return toast.error('Ingresa la fecha de finalización.');
		if (d.nota != null && (d.nota < 0 || d.nota > 20)) return toast.error('La nota debe estar entre 0 y 20.');
		if (d.asistencia != null && (d.asistencia < 0 || d.asistencia > 100)) return toast.error('La asistencia debe estar entre 0 y 100 %.');
		guardando = true;
		try {
			await registrarAvance(supabase, etapa.id_avance, $state.snapshot(d));
			toast.success('Avance registrado.');
			await cargar(id);
		} catch (err) {
			toast.error(`No se pudo registrar el avance. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	// ── Plazo, recordatorio y constancia ──
	let plazo = $state({ abierto: false, fecha: '' });
	async function guardarPlazo() {
		guardando = true;
		try {
			await ampliarPlazo(supabase, id, plazo.fecha);
			toast.success('Plazo ampliado.');
			plazo.abierto = false;
			await cargar(id);
		} catch (err) {
			toast.error(`No se pudo ampliar el plazo. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
	let enviando = $state(false);
	async function enviarRecordatorio() {
		enviando = true;
		try {
			const n = await recordar(supabase, [id]);
			(n ? toast.success : toast.info)(textoRecordatorio(n, 1));
			eventos = await getEventos(supabase, id);
		} catch (err) {
			toast.error(`No se pudo enviar el recordatorio. ${describeError(err)}`);
		} finally {
			enviando = false;
		}
	}
	let descargando = $state(false);
	async function constancia() {
		if (!x) return;
		descargando = true;
		try {
			await descargarConstancia(x, cursos, hoy);
		} catch (err) {
			toast.error(`No se pudo generar la constancia. ${describeError(err)}`);
		} finally {
			descargando = false;
		}
	}
	const PUNTO = { aprobado: 'bg-emerald-600 text-white', en_curso: 'bg-blue-600 text-white', desaprobado: 'bg-rose-600 text-white', pendiente: 'bg-slate-100 text-slate-500' };
	const momento = (f: string) => new Date(f).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
	async function subir(a: File): Promise<string> {
		if (a.size > 10 * 1024 * 1024) throw new Error('El archivo supera los 10 MB.');
		return subirArchivoPersonal(a, x?.p.numero_documento ?? '', 'certificado');
	}
</script>

<Marco titulo="Avance del empleado" subtitulo="Etapas, resultados y certificados" {cargando} {fallo} onReintentar={() => cargar(id)}>
	{#snippet acciones()}
		<a href={SEGUIMIENTO} class={BTN}><i class="fas fa-arrow-left"></i> Volver al seguimiento</a>
		{#if x && !fallo}
			<button type="button" onclick={constancia} disabled={!aprobadas || descargando} title={aprobadas ? '' : 'Disponible al aprobar la primera etapa'} class={BTN_AZUL}><i class={`fas ${descargando ? 'fa-spinner fa-spin' : 'fa-download'}`}></i> Descargar constancia</button>
		{/if}
	{/snippet}

	{#if x}
		<section class={`${TARJETA} p-4 sm:p-5 flex flex-col gap-4`}>
			<div class="flex flex-wrap items-start gap-4">
				<span class="w-14 h-14 rounded-full bg-blue-50 text-blue-700 text-lg font-bold flex items-center justify-center shrink-0">{iniciales}</span>
				<div class="flex-1 min-w-[12rem]">
					<h2 class="text-lg font-bold text-slate-800 leading-tight">{x.nombre}</h2>
					<p class="text-sm text-slate-500">{[x.cargo || 'Sin cargo', x.area, x.p.fecha_ingreso && `Ingresó el ${fechaCorta(x.p.fecha_ingreso)}`].filter(Boolean).join(' · ')}</p>
					<p class="text-sm text-slate-500">Jefe directo: {jefes || 'sin asignar'}{responsable ? ` · Seguimiento: ${responsable}` : ''}</p>
				</div>
				<span class={`${INSIGNIA} ${ESTADOS_ASIGNACION[x.estado].clase}`}>{ESTADOS_ASIGNACION[x.estado].texto}</span>
			</div>
			<div>
				<div class="flex justify-between gap-3 text-sm mb-1.5"><span class="font-semibold text-slate-700">{x.a.titulo}</span><strong class="tabular-nums">{x.pct}%</strong></div>
				<div class="h-2.5 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full" style={`width:${x.pct}%; background-color:${ESTADOS_ASIGNACION[x.estado].color}`}></div></div>
				<p class="text-xs text-slate-500 mt-1.5">{aprobadas} de {x.a.avances.length} {x.a.avances.length === 1 ? 'etapa aprobada' : 'etapas aprobadas'} · {x.a.completada_at ? `Completada el ${fechaCorta(x.a.completada_at)}` : `Fecha límite ${fechaCorta(x.a.fecha_limite)}`}</p>
			</div>
		</section>

		<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22rem] gap-4 items-start">
			<div class="flex flex-col gap-4 min-w-0">
				<section class={`${TARJETA} p-4 flex flex-col gap-4`}>
					<div class="flex flex-wrap items-end justify-between gap-3">
						<h2 class="text-sm font-bold text-slate-800">Etapas de la ruta</h2>
						<div class={`${LB} w-full sm:w-80`}><span>Ruta asignada</span><SelectConSaldo claseBoton={SEL} options={filas.map((f) => ({ value: String(f.a.id_asignacion), label: `${f.a.titulo} (${fechaCorta(f.a.fecha_inicio)})` }))} value={String(id)} onchange={(v) => goto(`${SEGUIMIENTO}/avance?id=${v}`)} /></div>
					</div>
					<ol class="flex flex-col">
						{#each x.a.avances as e, i (e.id_avance)}
							{@const c = cursos.get(e.id_curso)}
							{@const bloqueo = bloqueadaPor(x.a, e)}
							<li class="flex gap-3">
								<div class="flex flex-col items-center">
									<span class={`w-8 h-8 rounded-full text-sm font-bold flex items-center justify-center shrink-0 ${PUNTO[e.resultado]}`}>{#if e.resultado === 'aprobado'}<i class="fas fa-check"></i>{:else}{e.orden}{/if}</span>
									{#if i < x.a.avances.length - 1}<span class="w-px flex-1 bg-slate-200 my-1"></span>{/if}
								</div>
								<div class="flex-1 min-w-0 pb-5">
									<div class="flex flex-wrap items-center gap-2">
										<span class="font-semibold text-sm text-slate-800">{c?.nombre ?? 'Curso'}</span>
										<span class={`${INSIGNIA} ${ESTADOS_ETAPA[e.resultado].clase}`}>{ESTADOS_ETAPA[e.resultado].texto}{e.resultado === 'en_curso' ? ` · ${e.avance_pct}%` : ''}</span>
										{#if !e.obligatoria}<span class="text-[11px] text-slate-500">Opcional</span>{/if}
									</div>
									<p class="text-xs text-slate-500">{[c?.codigo, etiquetaDe(MODALIDADES_CURSO, c?.modalidad), horasTexto(c?.horas ?? 0)].filter(Boolean).join(' · ')}</p>
									<p class="text-xs text-slate-600 mt-1">
										{#if bloqueo}
											<i class="fas fa-lock text-slate-400 mr-1"></i>Se habilita al aprobar la etapa {bloqueo} · plazo {fechaCorta(e.fecha_limite)}
										{:else if e.resultado === 'aprobado' || e.resultado === 'desaprobado'}
											{[`${e.resultado === 'aprobado' ? 'Aprobado' : 'Desaprobado'} el ${fechaCorta(e.fecha_fin)}`, e.nota != null && `Nota ${Number(e.nota)}`, e.asistencia != null && `Asistencia ${Number(e.asistencia)}%`, e.certificado_vence && `Certificado vigente hasta ${fechaCorta(e.certificado_vence)}`].filter(Boolean).join(' · ')}
										{:else}
											Del {fechaCorta(e.fecha_inicio)} al <span class={e.fecha_limite < hoy ? 'text-rose-600 font-semibold' : ''}>{fechaCorta(e.fecha_limite)}</span>
										{/if}
									</p>
									{#if e.comentario}<p class="text-xs text-slate-500 italic mt-1 break-words">«{e.comentario}»</p>{/if}
									<div class="flex gap-4 mt-1 text-xs font-semibold text-blue-600">
										{#if e.certificado_url}<a href={e.certificado_url} target="_blank" rel="noopener noreferrer" onclick={(ev) => interceptarEnlaceExterno(ev, e.certificado_url)} class="hover:underline">Ver certificado</a>{/if}
										{#if e.resultado !== 'pendiente' && String(e.id_avance) !== idEtapa}<button type="button" onclick={() => abrirEtapa(e)} class="hover:underline">Corregir registro</button>{/if}
									</div>
								</div>
							</li>
						{/each}
					</ol>
				</section>
				<section class={`${TARJETA} p-4 flex flex-col gap-3`}>
					<h2 class="text-sm font-bold text-slate-800">Historial</h2>
					<ul class="flex flex-col gap-3">
						{#each eventos as ev (ev.id_evento)}
							<li class="flex gap-3 text-sm"><i class="fas fa-circle text-[6px] text-blue-500 mt-2"></i><div class="min-w-0"><div class="text-slate-700 break-words">{ev.texto}</div><div class="text-xs text-slate-400">{momento(ev.created_at)} · {ev.usuario}</div></div></li>
						{:else}<li class="text-sm text-slate-400">Sin movimientos.</li>{/each}
					</ul>
				</section>
			</div>

			<aside class="flex flex-col gap-4 min-w-0">
				<form
					class={`${TARJETA} p-4 flex flex-col gap-3`}
					onsubmit={(e) => {
						e.preventDefault();
						if (!guardando) void guardar();
					}}
				>
					<div><h2 class="text-sm font-bold text-slate-800">Registrar avance</h2><p class="text-xs text-slate-500">Para cursos presenciales o externos, que no se actualizan solos</p></div>
					<div class={LB}><span>Etapa *</span><SelectConSaldo claseBoton={SEL} options={opcionesEtapa} value={idEtapa} onchange={(v) => abrirEtapa(x?.a.avances.find((e) => String(e.id_avance) === v) ?? null)} /></div>
					{#if exigencias}<p class="text-xs text-slate-500 -mt-1">Para aprobar: {exigencias}</p>{/if}
					<div class={LB}><span>Resultado *</span><SelectConSaldo claseBoton={SEL} options={[{ value: 'aprobado', label: 'Aprobado' }, { value: 'desaprobado', label: 'Desaprobado' }, { value: 'en_curso', label: 'En curso' }]} value={d.resultado} onchange={(v) => (d.resultado = v as DatosAvance['resultado'])} /></div>
					{#if d.resultado === 'en_curso'}
						<div class="grid grid-cols-2 gap-3">
							<label class={LB}>Avance (%) *<input class={IN} type="number" min="0" max="99" step="1" bind:value={d.pct} /></label>
							<label class={LB}>Asistencia (%)<input class={IN} type="number" min="0" max="100" step="any" bind:value={d.asistencia} /></label>
						</div>
					{:else}
						<label class={LB}>Fecha de finalización *<input class={IN} type="date" max={hoy} bind:value={d.fecha} /></label>
						<div class="grid grid-cols-2 gap-3">
							<label class={LB}>Nota (0–20)<input class={IN} type="number" min="0" max="20" step="0.1" bind:value={d.nota} /></label>
							<label class={LB}>Asistencia (%)<input class={IN} type="number" min="0" max="100" step="any" bind:value={d.asistencia} /></label>
						</div>
					{/if}
					{#if d.resultado === 'aprobado'}
						<div class={LB}><span>Adjuntar certificado o constancia</span><CampoArchivo bind:url={d.certificado} {subir} onSubiendo={(v) => (subiendo = v)} /><span class="font-normal text-slate-400">PDF o imagen, máx. 10 MB</span></div>
					{/if}
					<label class={LB}>Comentario<textarea class={TX} rows="2" maxlength="1000" bind:value={d.comentario}></textarea></label>
					<button type="submit" disabled={guardando || subiendo} class={BTN_AZUL}>{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if}Guardar avance</button>
				</form>
				{#if !x.a.completada_at}
					<div class="grid grid-cols-2 gap-2">
						<button type="button" onclick={() => (plazo = { abierto: true, fecha: '' })} class={`${BTN} !px-2`}>Ampliar plazo</button>
						<button type="button" onclick={enviarRecordatorio} disabled={enviando} class={`${BTN} !px-2`}>{#if enviando}<i class="fas fa-spinner fa-spin"></i>{/if}Enviar recordatorio</button>
					</div>
				{/if}
			</aside>
		</div>
	{/if}
</Marco>

<ModalBase open={plazo.abierto} titulo="Ampliar plazo" icono="fa-calendar-plus" ancho="max-w-md" {guardando} textoGuardar="Ampliar plazo" onClose={() => (plazo.abierto = false)} onGuardar={guardarPlazo}>
	<p class="text-sm text-slate-600">La fecha límite actual es {fechaCorta(x?.a.fecha_limite)}. Las etapas sin aprobar se corren los mismos días.</p>
	<label class={LB}>Nueva fecha límite *<input class={IN} type="date" min={x?.a.fecha_limite} bind:value={plazo.fecha} required /></label>
</ModalBase>
