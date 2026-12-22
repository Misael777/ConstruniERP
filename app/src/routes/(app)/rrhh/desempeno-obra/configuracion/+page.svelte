<script lang="ts">
	/** Recursos Humanos → Desempeño → Pesos y competencias (RR. HH.): los cambios valen para lo que aún no se cierra. */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ModalBase from '$lib/modules/rrhh/components/subcontratistas/ModalBase.svelte';
	import AvisoCambios from '$lib/modules/rrhh/components/formacion/AvisoCambios.svelte';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import { BTN_AZUL, ICONO, IN, LB, SEL, TARJETA, TH, TR } from '$lib/modules/rrhh/components/formacion/estilos';
	import { pestanasDesempeno } from '$lib/modules/rrhh/components/desempeno/pestanas';
	import {
		FRECUENCIAS, GRUPOS, ORDEN_GRUPOS, PARAMETROS, getCompetenciasDesempeno, getGrupos, guardarCompetenciaDesempeno, guardarGrupo, type CompetenciaDesempeno, type ConfigGrupo, type Frecuencia, type Grupo
	} from '$lib/modules/rrhh/services/desempeno.service';

	const rrhh = $derived(hasPermiso('aprobar_evaluaciones'));
	let cargando = $state(true);
	let fallo = $state('');
	let grupos = $state<Record<Grupo, ConfigGrupo> | null>(null);
	let guardados = $state.raw<Record<Grupo, string>>({ obrero: '', oficina: '', jefatura: '' });
	let competencias = $state.raw<CompetenciaDesempeno[]>([]);
	const foto = (g: ConfigGrupo) => JSON.stringify([...PARAMETROS.map((p) => g[p.clave]), g.frecuencia, g.cobertura_minima]);
	async function cargar() {
		try {
			const [g, c] = await Promise.all([getGrupos(supabase), getCompetenciasDesempeno(supabase)]);
			grupos = g;
			guardados = { obrero: foto(g.obrero), oficina: foto(g.oficina), jefatura: foto(g.jefatura) };
			competencias = c;
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	const total = (g: ConfigGrupo) => PARAMETROS.reduce((t, p) => t + (Number(g[p.clave]) || 0), 0);
	const cambiados = $derived(grupos ? ORDEN_GRUPOS.filter((g) => foto(grupos![g]) !== guardados[g]) : []);
	let guardando = $state(false);
	async function guardarPesos() {
		if (!grupos) return;
		for (const g of cambiados) {
			const c = grupos[g];
			if (PARAMETROS.some((p) => !Number.isInteger(c[p.clave]) || c[p.clave] < 0)) return void toast.error(`${GRUPOS[g]}: usa pesos enteros, de 0 a 100.`);
			if (total(c) !== 100) return void toast.error(`${GRUPOS[g]}: los pesos deben sumar 100 (suman ${total(c)}).`);
			if (!Number.isInteger(c.cobertura_minima) || c.cobertura_minima < 1 || c.cobertura_minima > 100) return void toast.error(`${GRUPOS[g]}: la información mínima debe estar entre 1 y 100.`);
		}
		guardando = true;
		try {
			for (const g of [...cambiados]) {
				const c = $state.snapshot(grupos[g]) as ConfigGrupo;
				await guardarGrupo(supabase, c);
				guardados = { ...guardados, [g]: foto(c) };
			}
			toast.success('Pesos guardados.');
		} catch (err) {
			toast.error(`No se pudieron guardar los pesos. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	/** Las marcas se guardan en orden: dos toques seguidos no se pisan. */
	let cola: Promise<unknown> = Promise.resolve();
	async function alternar(c: CompetenciaDesempeno, g: Grupo) {
		const nuevos = c.grupos.includes(g) ? c.grupos.filter((x) => x !== g) : [...c.grupos, g];
		const poner = (grupos: Grupo[]) => (competencias = competencias.map((x) => (x.id_competencia === c.id_competencia ? { ...x, grupos } : x)));
		poner(nuevos);
		try {
			const envio = cola.then(() => guardarCompetenciaDesempeno(supabase, c.id_competencia, { grupos: nuevos }));
			cola = envio.catch(() => {});
			await envio;
		} catch (err) {
			poner(c.grupos);
			toast.error(`No se pudo guardar. ${describeError(err)}`);
		}
	}
	let edicion = $state<{ id: number; nombre: string; escala: string[] } | null>(null);
	async function guardarEscala() {
		if (!edicion) return;
		const escala = edicion.escala.map((x) => x.trim());
		if (escala.some(Boolean) && !escala.every(Boolean)) return void toast.error('Describe las 5 notas, o deja todas vacías.');
		guardando = true;
		try {
			const valor = escala.every(Boolean) ? escala : [];
			await guardarCompetenciaDesempeno(supabase, edicion.id, { escala: valor });
			competencias = competencias.map((x) => (x.id_competencia === edicion!.id ? { ...x, escala: valor } : x));
			edicion = null;
			toast.success('Descripción guardada.');
		} catch (err) {
			toast.error(`No se pudo guardar. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
</script>

<Marco modulo="Desempeño" pestanas={pestanasDesempeno(rrhh)} titulo="Pesos y competencias" subtitulo="Cómo se calcula la nota de cada grupo" {cargando} {fallo} onReintentar={cargar}>
	{#snippet acciones()}
		{#if rrhh}<button type="button" onclick={guardarPesos} disabled={guardando || !cambiados.length} class={BTN_AZUL}><i class="fas fa-floppy-disk"></i> Guardar pesos</button>{/if}
	{/snippet}
	{#if !rrhh}
		<p class={`${TARJETA} p-8 text-center text-sm text-slate-500`}>Solo RR. HH. puede ver y cambiar esta configuración.</p>
	{:else if grupos}
		<section class={`${TARJETA} overflow-hidden`}>
			<div class="p-4"><h2 class="text-sm font-bold text-slate-800">Pesos por grupo (%)</h2><p class="text-xs text-slate-500">Las evaluaciones cerradas conservan sus pesos; los borradores usan los nuevos.</p></div>
			<div class="overflow-x-auto">
				<table class="w-full text-sm min-w-[40rem] table-fixed">
					<thead><tr class={TH}><th class="w-[34%]">Parámetro</th>{#each ORDEN_GRUPOS as g}<th>{GRUPOS[g]}</th>{/each}</tr></thead>
					<tbody>
						{#each PARAMETROS as p}
							<tr class={TR}><td class="font-semibold text-slate-700"><i class={`fas ${p.icono} text-blue-600 w-5 mr-1`}></i>{p.nombre}</td>
								{#each ORDEN_GRUPOS as g}<td><input type="number" min="0" max="100" step="1" class={IN} bind:value={grupos[g][p.clave]} aria-label={`${p.nombre}: ${GRUPOS[g]}`} /></td>{/each}</tr>
						{/each}
						<tr class={`${TR} bg-slate-50`}><td class="font-bold text-slate-800">Total</td>{#each ORDEN_GRUPOS as g}<td class={`font-bold tabular-nums ${total(grupos[g]) === 100 ? 'text-emerald-600' : 'text-rose-600'}`}>{total(grupos[g])}%</td>{/each}</tr>
						<tr class={TR}><td class="font-semibold text-slate-700">Frecuencia</td>{#each ORDEN_GRUPOS as g}<td><SelectConSaldo claseBoton={SEL} options={FRECUENCIAS} value={grupos[g].frecuencia} onchange={(v) => (grupos![g].frecuencia = v as Frecuencia)} /></td>{/each}</tr>
						<tr class={TR}><td><div class="font-semibold text-slate-700">Información mínima (%)</div><div class="text-xs text-slate-500">Con menos, la evaluación queda incompleta</div></td>{#each ORDEN_GRUPOS as g}<td><input type="number" min="1" max="100" step="1" class={IN} bind:value={grupos[g].cobertura_minima} aria-label={`Información mínima: ${GRUPOS[g]}`} /></td>{/each}</tr>
					</tbody>
				</table>
			</div>
		</section>
		<section class={`${TARJETA} overflow-hidden`}>
			<div class="p-4"><h2 class="text-sm font-bold text-slate-800">Competencias que se califican</h2><p class="text-xs text-slate-500">Calidad, normas y puntualidad vienen sin marcar porque ya son parámetros. Cada marca se guarda al momento.</p></div>
			<div class="overflow-x-auto">
				<table class="w-full text-sm min-w-[44rem]">
					<thead><tr class={TH}><th>Competencia</th>{#each ORDEN_GRUPOS as g}<th>{GRUPOS[g]}</th>{/each}<th class="text-right">Notas de 1 a 5</th></tr></thead>
					<tbody>
						{#each competencias as c (c.id_competencia)}
							<tr class={TR}><td><div class="font-semibold text-slate-800">{c.nombre}</div><div class="text-xs text-slate-500">{c.descripcion ?? ''}</div></td>
								{#each ORDEN_GRUPOS as g}<td><input type="checkbox" checked={c.grupos.includes(g)} onchange={() => alternar(c, g)} class="w-4 h-4 accent-blue-600" aria-label={`${c.nombre}: ${GRUPOS[g]}`} /></td>{/each}
								<td class="text-right whitespace-nowrap"><span class="text-xs text-slate-500">{c.escala.length ? 'Descritas' : 'Sin describir'}</span> <button type="button" onclick={() => (edicion = { id: c.id_competencia, nombre: c.nombre, escala: Array.from({ length: 5 }, (_, i) => c.escala[i] ?? '') })} class={ICONO} title="Describir las notas" aria-label={`Describir las notas de ${c.nombre}`}><i class="fas fa-pen"></i></button></td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}
</Marco>

<ModalBase open={!!edicion} titulo={`Notas de ${edicion?.nombre ?? ''}`} icono="fa-star" ancho="max-w-xl" {guardando} onClose={() => (edicion = null)} onGuardar={guardarEscala}>
	{#if edicion}{#each edicion.escala as _, i}<label class={LB}><span>{i + 1} de 5</span><input class={IN} maxlength="200" bind:value={edicion.escala[i]} /></label>{/each}{/if}
</ModalBase>
<AvisoCambios hayCambios={() => rrhh && cambiados.length > 0 && !guardando} />
