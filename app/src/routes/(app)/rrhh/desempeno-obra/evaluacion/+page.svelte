<script lang="ts">
	/** Recursos Humanos → Desempeño → Evaluación de un trabajador (?personal=&periodo=). Cerrada: se muestra lo guardado; abierta: se calcula al momento. */
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { describeError } from '$lib/shared/describeError';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import { getPersonal, hoyLima, type Personal } from '$lib/modules/personal/services/personal.service';
	import { nivelDe } from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';
	import Estrellas from '$lib/modules/evaluaciones/components/Estrellas.svelte';
	import { areaDeCentro, cargoDe, getCentrosInfo } from '$lib/modules/rrhh/services/resumenPersonal.service';
	import { INSIGNIA, fechaCorta, nombreEmpleado } from '$lib/modules/rrhh/services/formacion.service';
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import AvisoCambios from '$lib/modules/rrhh/components/formacion/AvisoCambios.svelte';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import { BTN, BTN_AZUL, IN, LB, TARJETA, TX } from '$lib/modules/rrhh/components/formacion/estilos';
	import { pestanasDesempeno } from '$lib/modules/rrhh/components/desempeno/pestanas';
	import {
		GRUPOS, PARAMETROS, calcularNota, cambiarEstadoDesempeno, frecuenciaDe, getAsistenciaDesempeno, getCompetenciasDesempeno, getDesempenos, getFormacionDesempeno, getGrupos, grupoDe, guardarDesempeno, nombreDePeriodo, notaCompetencias, periodoDe,
		periodoValido, puedeEvaluar, rangoDe, textoAsistencia, textoFormacion, type Clave, type CompetenciaDesempeno, type ConfigGrupo, type Desempeno, type Grupo, type ParametroEvaluado
	} from '$lib/modules/rrhh/services/desempeno.service';

	const hoy = hoyLima();
	let cargando = $state(true);
	let fallo = $state('');
	let p = $state.raw<Personal | null>(null);
	let grupo = $state<Grupo>('oficina');
	let config = $state.raw<ConfigGrupo | null>(null);
	let periodo = $state('');
	let area = $state('');
	let ev = $state.raw<Desempeno | null>(null);
	let anteriores = $state.raw<Desempeno[]>([]);
	let competencias = $state.raw<CompetenciaDesempeno[]>([]);
	let permitido = $state(false);
	let medidos = $state.raw<Partial<Record<Clave, { sugerido: number | null; detalle: string | null }>>>({});
	// Lo que se edita.
	let notas = $state.raw<Record<number, number>>({});
	let ajustes = $state.raw<Partial<Record<Clave, { puntaje: number; motivo: string }>>>({});
	let comentario = $state('');
	let guardado = $state('');
	const actual = () => JSON.stringify([notas, ajustes, comentario]);

	async function cargar(params: URLSearchParams) {
		cargando = true;
		try {
			const id = Number(params.get('personal')) || 0;
			const [personal, grupos, comp, evs, puede] = await Promise.all([getPersonal(supabase), getGrupos(supabase), getCompetenciasDesempeno(supabase), getDesempenos(supabase, { idPersonal: id }), puedeEvaluar(supabase, id)]);
			p = personal.find((x) => x.id_personal === id) ?? null;
			if (!p) throw new Error('El trabajador no existe o está dado de baja.');
			const pedido = params.get('periodo') ?? '';
			const existente = evs.find((x) => x.periodo === pedido) ?? null;
			grupo = existente?.estado === 'cerrada' ? existente.grupo : grupoDe(p);
			config = grupos[grupo];
			periodo = periodoValido(pedido) && (existente?.estado === 'cerrada' || frecuenciaDe(pedido) === config.frecuencia) ? pedido : periodoDe(config.frecuencia, hoy);
			ev = evs.find((x) => x.periodo === periodo) ?? null;
			anteriores = evs.filter((x) => x.estado === 'cerrada' && x.periodo !== periodo).slice(0, 6);
			permitido = puede;
			competencias = comp.filter((c) => c.grupos.includes(grupo));
			const centros = await getCentrosInfo(supabase, p.id_centro_costo ? [p.id_centro_costo] : []);
			area = areaDeCentro(p.id_centro_costo ? centros.get(p.id_centro_costo) : null);
			if (ev?.estado !== 'cerrada') {
				const r = rangoDe(periodo);
				const [a, fo] = await Promise.all([getAsistenciaDesempeno(supabase, p, r.inicio, r.fin, hoy), getFormacionDesempeno(supabase, id, r.inicio, r.fin)]);
				medidos = {
					asistencia: { sugerido: a?.puntaje ?? null, detalle: a ? textoAsistencia(a) : p.id_horario ? 'Sin registros de asistencia con horario fijo en el periodo.' : 'El trabajador no tiene horario asignado.' },
					formacion: { sugerido: fo.puntaje, detalle: fo.puntaje == null ? 'Sin cursos obligatorios con plazo en el periodo.' : textoFormacion(fo) }
				};
			}
			notas = Object.fromEntries((ev?.competencias ?? []).map((c) => [c.id_competencia, c.calificacion]));
			ajustes = Object.fromEntries((ev?.parametros ?? []).filter((x) => x.motivo && x.puntaje != null).map((x) => [x.clave, { puntaje: x.puntaje!, motivo: x.motivo! }]));
			comentario = ev?.comentario ?? '';
			guardado = actual();
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	const recargar = () => cargar(page.url.searchParams);
	// Al abrir, y al pasar de una evaluación a otra desde «Evaluaciones anteriores».
	$effect(() => {
		const params = new URLSearchParams(page.url.search);
		cargar(params);
	});

	const cerrada = $derived(ev?.estado === 'cerrada');
	const editable = $derived(permitido && !cerrada);
	const rango = $derived(periodo ? rangoDe(periodo) : { inicio: '', fin: '' });
	const enCurso = $derived(rango.fin > hoy);
	const parametros = $derived.by((): ParametroEvaluado[] => {
		if (cerrada && ev) return ev.parametros;
		if (!config) return [];
		return PARAMETROS.map(({ clave }) => {
			const m = clave === 'competencias' ? { sugerido: notaCompetencias(competencias.map((c) => notas[c.id_competencia] ?? 0)), detalle: null } : (medidos[clave] ?? { sugerido: null, detalle: null });
			const aj = m.sugerido == null ? undefined : ajustes[clave];
			const ajustada = aj && aj.puntaje !== m.sugerido;
			return { clave, peso: config![clave], sugerido: m.sugerido, puntaje: ajustada ? aj.puntaje : m.sugerido, motivo: ajustada ? aj.motivo : null, detalle: m.detalle };
		});
	});
	const minima = $derived((cerrada ? ev?.cobertura_minima : config?.cobertura_minima) ?? 70);
	const nota = $derived(cerrada && ev ? { cobertura: ev.cobertura, puntaje: ev.puntaje } : calcularNota(parametros, minima));
	const nivel = $derived(nivelDe(nota.puntaje));
	const sinCalificar = $derived(competencias.filter((c) => !notas[c.id_competencia]).length);
	const listaCompetencias = $derived(
		cerrada && ev
			? ev.competencias.map((c) => ({ id: c.id_competencia, nombre: c.nombre, descripcion: null as string | null, valor: c.calificacion, nivel: c.nivel }))
			: competencias.map((c) => ({ id: c.id_competencia, nombre: c.nombre, descripcion: c.descripcion, valor: notas[c.id_competencia] ?? 0, nivel: c.escala[(notas[c.id_competencia] ?? 0) - 1] ?? null }))
	);

	let guardando = $state(false);
	let confirmarCierre = $state(false);
	async function guardar(cerrar: boolean) {
		confirmarCierre = false;
		if (!p) return;
		guardando = true;
		try {
			const vigentes = Object.fromEntries(parametros.filter((x) => x.motivo).map((x) => [x.clave, ajustes[x.clave]!]));
			await guardarDesempeno(
				supabase,
				{
					id_personal: p.id_personal, grupo, periodo, cargo: cargoDe(p), area, comentario, ajustes: vigentes,
					asistencia: { sugerido: medidos.asistencia?.sugerido ?? null, detalle: medidos.asistencia?.detalle ?? null },
					competencias: competencias.map((c) => ({ id_competencia: c.id_competencia, calificacion: notas[c.id_competencia] ?? 0 }))
				},
				cerrar
			);
			toast.success(cerrar ? 'Evaluación cerrada.' : 'Borrador guardado.');
			await recargar();
		} catch (err) {
			toast.error(`No se pudo guardar. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	// Ajuste de una nota y reapertura: los dos piden motivo.
	let modal = $state<{ tipo: 'ajuste' | 'reabrir'; clave: Clave; valor: number | null; motivo: string } | null>(null);
	async function aceptarModal() {
		if (!modal) return;
		const motivo = modal.motivo.trim();
		if (!motivo) return void toast.error('Escribe el motivo.');
		if (modal.tipo === 'ajuste') {
			if (modal.valor == null || modal.valor < 0 || modal.valor > 100) return void toast.error('La nota debe estar entre 0 y 100.');
			ajustes = { ...ajustes, [modal.clave]: { puntaje: Math.round(modal.valor * 10) / 10, motivo } };
			modal = null;
			return;
		}
		guardando = true;
		try {
			await cambiarEstadoDesempeno(supabase, ev!.id_desempeno, 'reabrir', motivo);
			modal = null;
			toast.success('Evaluación reabierta.');
			await recargar();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
	function quitarAjuste(clave: Clave) {
		const { [clave]: _, ...resto } = ajustes;
		ajustes = resto;
	}
	const rrhh = $derived(hasPermiso('aprobar_evaluaciones'));
	const info = (clave: Clave) => PARAMETROS.find((x) => x.clave === clave)!;
	const fechaHora = (f: string) => new Date(f).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>

<Marco modulo="Desempeño" pestanas={pestanasDesempeno(rrhh)} titulo={p ? nombreEmpleado(p) : 'Evaluación'} subtitulo={periodo ? nombreDePeriodo(periodo) : 'Evaluación'} {cargando} {fallo} onReintentar={recargar}>
	{#snippet acciones()}
		<a href={`/rrhh/desempeno-obra${periodo ? `?periodo=${periodo}` : ''}`} class={BTN}><i class="fas fa-arrow-left"></i> Volver</a>
		{#if p && hasPermiso('ver_rrhh_personal')}
			<a href={`/rrhh/personal?ficha=${p.id_personal}&seccion=plan`} class={BTN} title="Abrir el plan de mejora del trabajador"><i class="fas fa-bullseye"></i> Plan de mejora</a>
		{/if}
		{#if !cargando && !fallo}
			{#if editable}
				<button type="button" onclick={() => guardar(false)} disabled={guardando} class={BTN}><i class="fas fa-floppy-disk"></i> Guardar borrador</button>
				<button type="button" onclick={() => (confirmarCierre = true)} disabled={guardando || enCurso || sinCalificar > 0} title={enCurso ? `Se puede cerrar desde el ${fechaCorta(rango.fin)}` : sinCalificar ? 'Falta calificar competencias' : undefined} class={BTN_AZUL}><i class="fas fa-lock"></i> Cerrar evaluación</button>
			{:else if cerrada && rrhh && permitido}
				<button type="button" onclick={() => (modal = { tipo: 'reabrir', clave: 'asistencia', valor: null, motivo: '' })} class={BTN}><i class="fas fa-lock-open"></i> Reabrir</button>
			{/if}
		{/if}
	{/snippet}

	<div class="flex flex-col xl:grid xl:grid-cols-[20rem_minmax(0,1fr)] gap-4 xl:items-start">
		<!-- En el celular: nota, parámetros y al final las anteriores y el historial. -->
		<div class="contents xl:flex xl:flex-col xl:gap-4 xl:min-w-0">
			<section class={`${TARJETA} p-5 flex flex-col items-center gap-3 text-center`}>
				<Dona segmentos={[{ valor: nota.puntaje ?? 0, color: nivel?.color ?? '#cbd5e1' }, { valor: 100 - (nota.puntaje ?? 0), color: '#e2e8f0' }]} centro={nota.puntaje == null ? '—' : nota.puntaje.toFixed(1)} subtitulo="de 100" size={160} />
				{#if nivel}<span class={`${INSIGNIA} ${nivel.clase}`}>{nivel.texto}</span>
				{:else}<span class={`${INSIGNIA} bg-slate-100 text-slate-600 border-slate-200`}>Incompleta</span>{/if}
				<p class="text-xs text-slate-500">Hay información para el <strong class="text-slate-700">{nota.cobertura}%</strong> del peso. {nota.puntaje == null ? `La nota se calcula desde el ${minima}%.` : ''}</p>
				<dl class="w-full grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-left text-xs border-t border-slate-100 pt-3 [&_dt]:text-slate-500 [&_dd]:font-semibold [&_dd]:text-slate-700 [&_dd]:text-right">
					<dt>Estado</dt><dd>{cerrada ? `Cerrada por ${ev!.evaluador}` : ev ? 'Borrador' : 'Sin guardar'}</dd>
					<dt>Grupo</dt><dd>{GRUPOS[grupo]}</dd>
					<dt>Cargo</dt><dd>{(cerrada ? ev!.cargo : p && cargoDe(p)) || 'Sin cargo'}</dd>
					<dt>Área</dt><dd>{(cerrada && ev!.area) || area}</dd>
					<dt>Periodo</dt><dd>{fechaCorta(rango.inicio)} al {fechaCorta(rango.fin)}</dd>
				</dl>
			</section>
			<section class={`${TARJETA} p-4 flex flex-col gap-2 order-2 xl:order-none`}>
				<h2 class="text-sm font-bold text-slate-800">Evaluaciones anteriores</h2>
				{#each anteriores as a (a.id_desempeno)}
					<a href={`/rrhh/desempeno-obra/evaluacion?personal=${a.id_personal}&periodo=${a.periodo}`} class="flex justify-between gap-3 text-xs rounded-lg px-2 py-1.5 -mx-2 hover:bg-slate-50"><span class="text-slate-600">{nombreDePeriodo(a.periodo)}</span><strong class="text-slate-800 tabular-nums">{a.puntaje?.toFixed(1) ?? 'Incompleta'}</strong></a>
				{:else}<p class="text-xs text-slate-400">Sin otras evaluaciones cerradas.</p>{/each}
			</section>
			{#if ev?.historial.length}
				<section class={`${TARJETA} p-4 flex flex-col gap-2 order-3 xl:order-none`}>
					<h2 class="text-sm font-bold text-slate-800">Historial</h2>
					{#each [...ev.historial].reverse() as h}<div class="text-xs"><div class="text-slate-700 break-words">{h.texto}</div><div class="text-slate-400">{h.usuario} · {fechaHora(h.fecha)}</div></div>{/each}
				</section>
			{/if}
		</div>

		<div class="flex flex-col gap-4 min-w-0 order-1 xl:order-none">
			{#if !cerrada && !permitido}
				<p class="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">Solo lectura: evalúa su jefe inmediato o RR. HH., y nadie se evalúa a sí mismo.</p>
			{:else if !cerrada && enCurso}
				<p class="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">El periodo sigue en curso: puedes guardar el borrador y cerrarlo desde el {fechaCorta(rango.fin)}.</p>
			{/if}
			<section class={`${TARJETA} p-4`}>
				<h2 class="text-sm font-bold text-slate-800 mb-1">Parámetros</h2>
				{#each parametros as x (x.clave)}
					{@const i = info(x.clave)}
					<div class="py-3 border-t border-slate-100 first-of-type:border-t-0 grid grid-cols-[2.25rem_minmax(0,1fr)_auto] gap-3 items-center">
						<span class="w-9 h-9 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center"><i class={`fas ${i.icono} text-sm`}></i></span>
						<div class="min-w-0">
							<div class="text-sm font-semibold text-slate-800">{i.nombre} <span class="text-xs font-normal text-slate-500">· peso {x.peso}%</span></div>
							<div class="h-2 rounded-full bg-slate-100 overflow-hidden my-1.5"><div class="h-full rounded-full" style={`width:${x.puntaje ?? 0}%; background-color:${nivelDe(x.puntaje)?.color ?? '#cbd5e1'}`}></div></div>
							<div class="text-xs text-slate-500">{x.detalle ?? i.fuente}</div>
							{#if x.motivo}<div class="text-xs text-amber-700 mt-0.5 break-words">Ajustada: la calculada era {x.sugerido?.toFixed(1)}. Motivo: {x.motivo}</div>{/if}
						</div>
						<div class="text-right">
							{#if x.puntaje == null}<span class="text-xs text-slate-400">Sin<br />información</span>
							{:else}<div class="text-lg font-extrabold text-slate-800 tabular-nums">{x.puntaje.toFixed(1)}</div>{/if}
							{#if editable && x.sugerido != null && x.clave !== 'competencias'}
								<button type="button" onclick={() => (modal = { tipo: 'ajuste', clave: x.clave, valor: x.puntaje, motivo: x.motivo ?? '' })} class="text-xs font-semibold text-blue-600 hover:underline" aria-label={`Ajustar ${i.nombre}`}>Ajustar</button>
								{#if x.motivo}<button type="button" onclick={() => quitarAjuste(x.clave)} class="block ml-auto text-xs font-semibold text-slate-500 hover:underline">Quitar ajuste</button>{/if}
							{/if}
						</div>
					</div>
				{/each}
				{#if !cerrada}<p class="text-xs text-slate-500 border-t border-slate-100 pt-3">Los permisos y descansos médicos aún no se registran en el ERP: si una falta fue justificada, ajusta la nota de asistencia e indica el motivo.</p>{/if}
			</section>

			<section class={`${TARJETA} p-4`}>
				<div class="flex flex-wrap justify-between gap-2 mb-1"><h2 class="text-sm font-bold text-slate-800">Competencias</h2>{#if editable && sinCalificar}<span class="text-xs text-amber-600 font-semibold">{sinCalificar === 1 ? 'Falta calificar 1' : `Faltan calificar ${sinCalificar}`}</span>{/if}</div>
				{#each listaCompetencias as c (c.id)}
					<div class="py-3 border-t border-slate-100 first-of-type:border-t-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
						<div class="min-w-0">
							<div class="text-sm font-semibold text-slate-800">{c.nombre}</div>
							<div class={`text-xs ${c.nivel ? 'text-blue-700' : 'text-slate-500'}`}>{c.nivel ? `${c.valor}: ${c.nivel}` : (c.descripcion ?? '')}</div>
						</div>
						<Estrellas valor={c.valor} tamano="text-xl" etiqueta={c.nombre} onchange={editable ? (v) => (notas = { ...notas, [c.id]: v }) : undefined} />
					</div>
				{:else}<p class="text-sm text-slate-400 py-4">Este grupo no tiene competencias. RR. HH. las elige en «Pesos y competencias».</p>{/each}
			</section>

			<section class={`${TARJETA} p-4`}>
				<label class={LB}><span class="text-sm font-bold text-slate-800">Comentario del evaluador</span>
					<textarea class={TX} rows="3" maxlength="2000" bind:value={comentario} disabled={!editable} placeholder={editable ? 'Logros, dificultades y acuerdos para el siguiente periodo' : 'Sin comentario'}></textarea>
				</label>
			</section>
		</div>
	</div>
</Marco>

<ConfirmModal open={confirmarCierre} title="Cerrar evaluación" message={`Las notas y los pesos de ${p ? nombreEmpleado(p) : ''} quedarán fijos. ${nota.puntaje == null ? `Quedará «Incompleta», sin nota final: solo hay información para el ${nota.cobertura}% del peso. ` : ''}Solo RR. HH. podrá reabrirla.`} confirmLabel="Cerrar evaluación" danger={false} onConfirm={() => guardar(true)} onClose={() => (confirmarCierre = false)} />

<ModalBase open={!!modal} titulo={modal?.tipo === 'reabrir' ? 'Reabrir evaluación' : `Ajustar ${modal ? info(modal.clave).nombre.toLowerCase() : ''}`} icono={modal?.tipo === 'reabrir' ? 'fa-lock-open' : 'fa-sliders'} ancho="max-w-md" {guardando} textoGuardar={modal?.tipo === 'reabrir' ? 'Reabrir' : 'Ajustar nota'} onClose={() => (modal = null)} onGuardar={aceptarModal}>
	{#if modal}
		{#if modal.tipo === 'ajuste'}<label class={LB}><span>Nota (0 a 100) *</span><input type="number" min="0" max="100" step="0.1" class={IN} bind:value={modal.valor} /></label>{/if}
		<label class={LB}><span>Motivo *</span><textarea class={TX} rows="3" maxlength="500" bind:value={modal.motivo}></textarea></label>
	{/if}
</ModalBase>
<AvisoCambios hayCambios={() => editable && !guardando && actual() !== guardado} />
