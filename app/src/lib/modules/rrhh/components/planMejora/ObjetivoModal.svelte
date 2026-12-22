<script lang="ts">
	/** Agregar / editar un objetivo del plan de mejora (diseño de la clienta: objetivo y seguimiento a la izquierda, medición a la derecha). */
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import InputConLista from '$lib/shared/components/InputConLista.svelte';
	import { toast } from '$lib/stores/toast';
	import {
		FRECUENCIAS,
		ORIGENES,
		PRIORIDADES,
		conUnidad,
		mejoraEsperada,
		validarObjetivo,
		type Frecuencia,
		type Objetivo,
		type PersonaPlan,
		type Prioridad
	} from '$lib/modules/rrhh/services/planMejora.service';

	let {
		inicial,
		nombre,
		responsables,
		indicadores,
		soloLectura = false,
		onGuardar,
		onClose
	}: {
		/** null = cerrado. Sin id_objetivo y sin índice = nuevo. */
		inicial: { objetivo: Objetivo; nuevo: boolean } | null;
		/** Nombre del trabajador (subtítulo). */
		nombre: string;
		responsables: PersonaPlan[];
		indicadores: { nombre: string; unidad: string; detalle: string }[];
		soloLectura?: boolean;
		onGuardar: (o: Objetivo) => void;
		onClose: () => void;
	} = $props();

	let o = $state<Objetivo | null>(null);
	$effect(() => {
		o = inicial ? structuredClone($state.snapshot(inicial.objetivo)) as Objetivo : null;
	});

	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:bg-slate-50 disabled:text-slate-500';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';
	const opcionesResp = $derived(responsables.map((r) => ({ value: String(r.id_personal), label: r.nombre, detalle: r.cargo ?? '' })));
	const opcionesIndicador = $derived(indicadores.map((x) => ({ value: x.nombre, label: x.nombre })));
	function elegirIndicador(v: string) {
		if (!o) return;
		o.indicador = v;
		const x = indicadores.find((i) => i.nombre === v);
		if (x) o.unidad = x.unidad;
	}
	const esPct = $derived(o?.unidad === '%');
	/** Barras Inicio / Meta: en % sobre 100; en otras unidades, sobre el mayor de los dos. */
	const escala = $derived(o ? (esPct ? 100 : Math.max(Number(o.valor_inicial) || 0, Number(o.meta) || 0, 1)) : 1);
	const ancho = (v: number) => `${Math.max(0, Math.min(100, ((Number(v) || 0) / escala) * 100))}%`;
	const valido = $derived(o ? validarObjetivo(o) : null);

	function guardar() {
		if (!o) return;
		const err = validarObjetivo(o);
		if (err) return void toast.error(`Revisa el objetivo: ${err}.`);
		if (!o.id_responsable) return void toast.error('Elige al responsable del seguimiento.');
		onGuardar({ ...o, valor_inicial: Number(o.valor_inicial), meta: Number(o.meta) });
	}
</script>

{#if o}
	<div class="fixed inset-0 bg-black/50 backdrop-blur-sm z-[140] flex items-end sm:items-center justify-center sm:p-4">
		<form
			class="bg-white w-full max-w-4xl sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col max-h-[95vh]"
			onsubmit={(e) => {
				e.preventDefault();
				if (!soloLectura) guardar();
			}}
		>
			<div class="flex items-start justify-between gap-2 px-5 py-4 border-b border-slate-100">
				<div class="flex items-center gap-3 min-w-0">
					<span class="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><i class="fas fa-bullseye"></i></span>
					<div class="min-w-0">
						<h2 class="text-lg font-bold text-slate-800 leading-tight">{soloLectura ? 'Objetivo' : inicial?.nuevo ? 'Agregar objetivo' : 'Editar objetivo'}</h2>
						<p class="text-xs text-slate-500 truncate">Plan de mejora · {nombre}{o.origen !== 'manual' ? ` · ${ORIGENES[o.origen]}` : ''}</p>
					</div>
				</div>
				<button type="button" onclick={onClose} class="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
			</div>

			<fieldset disabled={soloLectura} class="flex-1 overflow-y-auto px-5 py-4 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] gap-5 min-w-0">
				<div class="flex flex-col gap-3 min-w-0">
					<label class={LB}>Objetivo *<input class={IN} bind:value={o.objetivo} maxlength="200" placeholder="Ej. Aumentar las entregas a tiempo" /></label>
					<div class={LB}>
						<span>Prioridad</span>
						<div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Prioridad">
							{#each Object.entries(PRIORIDADES) as [v, p]}
								{@const activa = o.prioridad === v}
								<button type="button" role="radio" aria-checked={activa} onclick={() => o && (o.prioridad = v as Prioridad)} class={`h-10 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${activa ? p.clase : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
									<span class={`w-2.5 h-2.5 rounded-full ${activa ? p.punto : 'border border-slate-300'}`}></span>{p.texto}
								</button>
							{/each}
						</div>
					</div>
					<label class={LB}>Acción de mejora<textarea class="w-full min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal" rows="3" maxlength="1000" bind:value={o.accion} placeholder="Ej. Revisar el cronograma y los pendientes cada lunes."></textarea></label>
					<h3 class="text-sm font-bold text-slate-800 flex items-center gap-2 mt-1"><i class="fas fa-layer-group text-blue-600"></i>Seguimiento</h3>
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
						<div class={LB}><span>Responsable del seguimiento *</span><SelectConSaldo options={opcionesResp} value={o.id_responsable ? String(o.id_responsable) : ''} onchange={(v) => o && (o.id_responsable = v ? Number(v) : null)} placeholder="Elige a la persona" encabezadoNombre="Persona" disabled={soloLectura} /></div>
						<div class={LB}><span>Frecuencia de revisión</span><SelectConSaldo options={FRECUENCIAS} value={o.frecuencia} onchange={(v) => o && (o.frecuencia = v as Frecuencia)} disabled={soloLectura} /></div>
						<label class={LB}>Fecha de inicio *<input class={IN} type="date" bind:value={o.fecha_inicio} /></label>
						<label class={LB}>Fecha límite *<input class={IN} type="date" bind:value={o.fecha_limite} min={o.fecha_inicio || undefined} /></label>
					</div>
				</div>

				<section class="rounded-2xl bg-blue-50/60 border border-blue-100 p-4 flex flex-col gap-3 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 flex items-center gap-2"><i class="fas fa-chart-line text-blue-600"></i>Medición del objetivo</h3>
					<div class={LB}>
						<span>Indicador *</span>
						<InputConLista class={IN} bind:value={o.indicador} opciones={opcionesIndicador} maxlength={120} disabled={soloLectura} placeholder="Elige o escribe el indicador" ariaLabel="Indicador" onelegir={elegirIndicador} />
					</div>
					<label class={LB}>Unidad<input class={IN} bind:value={o.unidad} maxlength="40" placeholder="Ej. %, días por entrega, puntos" /></label>
					<div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
						<label class={LB}>Resultado inicial *<input class={`${IN} h-12 text-xl font-bold text-center tabular-nums`} type="number" min="0" step="0.01" bind:value={o.valor_inicial} /></label>
						<i class="fas fa-arrow-right text-slate-400 pb-4"></i>
						<label class={LB}>Meta *<input class={`${IN} h-12 text-xl font-bold text-center tabular-nums text-blue-700`} type="number" min="0" step="0.01" bind:value={o.meta} /></label>
					</div>
					<div class="flex flex-col gap-1.5 text-[11px] text-slate-500">
						<div class="flex items-center gap-2"><span class="w-10">Inicio</span><div class="flex-1 h-2 rounded-full bg-white overflow-hidden"><div class="h-full bg-blue-300" style:width={ancho(o.valor_inicial)}></div></div><span class="w-24 text-right tabular-nums truncate">{conUnidad(Number(o.valor_inicial) || 0, o.unidad)}</span></div>
						<div class="flex items-center gap-2"><span class="w-10">Meta</span><div class="flex-1 h-2 rounded-full bg-white overflow-hidden"><div class="h-full bg-blue-600" style:width={ancho(o.meta)}></div></div><span class="w-24 text-right tabular-nums truncate">{conUnidad(Number(o.meta) || 0, o.unidad)}</span></div>
					</div>
					<div class="rounded-xl bg-white border border-blue-100 px-3 py-2.5 flex items-center gap-3">
						<span class="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0"><i class="fas fa-arrow-trend-up"></i></span>
						<div class="min-w-0">
							<div class="text-[11px] text-slate-500">Mejora esperada</div>
							<div class="text-sm font-bold text-emerald-700">{Number(o.meta) !== Number(o.valor_inicial) ? mejoraEsperada(o) : '—'}</div>
						</div>
					</div>
					{#if !soloLectura && valido}<p class="text-[11px] text-amber-700"><i class="fas fa-circle-info mr-1"></i>Falta: {valido}.</p>{/if}
				</section>
			</fieldset>

			<div class="flex justify-end gap-2 px-5 py-3 border-t border-slate-100 bg-slate-50/60 sm:rounded-b-2xl">
				<button type="button" onclick={onClose} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-600 hover:bg-slate-50">{soloLectura ? 'Cerrar' : 'Cancelar'}</button>
				{#if !soloLectura}
					<button type="submit" class="h-10 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 flex items-center gap-2"><i class={`fas ${inicial?.nuevo ? 'fa-plus' : 'fa-check'}`}></i>{inicial?.nuevo ? 'Agregar objetivo' : 'Guardar objetivo'}</button>
				{/if}
			</div>
		</form>
	</div>
{/if}
