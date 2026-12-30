<script lang="ts">
	/**
	 * Finanzas → Planificación Financiera → Gastos (Fase 2, diseño «Gastos Fijos por Centro de Costo» de Miro):
	 * gastos fijos por área (sueldos desde Personal + gastos a mano), reparto del personal compartido, variables
	 * estimados vs real del mes, distribución por concepto y deudas por centro. Cálculos en gastoCalculo.ts.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, permisosState } from '$lib/stores/permisos.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import FranjaResumen from '$lib/shared/components/FranjaResumen.svelte';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';
	import GastoFijoModal from '$lib/modules/planificacion/components/GastoFijoModal.svelte';
	import GastoVariableModal from '$lib/modules/planificacion/components/GastoVariableModal.svelte';
	import DeudasPorCentro from '$lib/modules/planificacion/components/DeudasPorCentro.svelte';
	import { AMBITOS, type Ambito } from '$lib/modules/planificacion/services/ambito';
	import {
		CONCEPTOS_DISTRIBUCION,
		cuentaEnMes,
		distribucionConceptos,
		esObrero,
		fijoMensual,
		realVariables,
		redondear,
		repartoPersona,
		resumenGastos,
		sueldoMensual,
		validarDistribucion,
		vigenteEnMes,
		type AreaGasto,
		type Distribucion,
		type PersonaSueldo
	} from '$lib/modules/planificacion/services/gastoCalculo';
	import {
		categoriaFijo,
		copiarVariablesMesAnterior,
		eliminarGastoFijo,
		eliminarGastoVariable,
		getDatosGastos,
		guardarDistribucion,
		nombreFrecuenciaFijo,
		quitarDistribucion,
		type DatosGastos,
		type GastoFijo,
		type GastoVariable
	} from '$lib/modules/planificacion/services/gastos.service';
	import { nombreMes, porcentaje, soles } from '$lib/modules/planificacion/services/formato';

	const hoy = hoyLima();
	const PERIODICIDAD: Record<string, string> = { diaria: 'Jornal diario', semanal: 'Semanal', quincenal: 'Quincenal', mensual: 'Mensual' };
	const POR_AREA = 5;
	const POR_PAGINA = 10;
	const AREAS: { clave: AreaGasto; nombre: string; color: string; chip: string }[] = [
		{ clave: 'corporativo', nombre: 'Corporativo', color: 'text-green-700', chip: 'bg-green-50 text-green-700 border-green-200' },
		{ clave: 'consultoria', nombre: 'Consultoría', color: 'text-amber-700', chip: 'bg-amber-50 text-amber-700 border-amber-200' },
		{ clave: 'obra', nombre: 'Obra (gestión)', color: 'text-blue-800', chip: 'bg-blue-50 text-blue-700 border-blue-200' },
		{ clave: 'sin', nombre: 'Sin área', color: 'text-slate-500', chip: 'bg-slate-50 text-slate-500 border-slate-200' }
	];

	const puedeVer = $derived(hasPermiso('ver_finanzas_planificacion'));
	const puedeEditar = $derived(hasPermiso('editar_finanzas_planificacion'));

	let mes = $state(hoy.slice(0, 7));
	let incluirObreros = $state(false);
	let cargando = $state(true);
	let datos = $state.raw<DatosGastos | null>(null);

	async function cargar() {
		cargando = true;
		try {
			datos = await getDatosGastos(supabase, mes);
			borrador = {};
		} catch (err) {
			toast.error(`No se pudieron cargar los gastos. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(() => {
		if (puedeVer) cargar();
	});
	function cambiarMes(v: string) {
		if (!v || v === mes) return;
		mes = v;
		cargar();
	}

	const real = $derived(datos ? realVariables(datos.egresos, mes, datos.centrosDeFijos) : { corporativo: 0, consultoria: 0, obra: 0, sin: 0 });
	const resumen = $derived(datos ? resumenGastos(datos.personas, datos.distribuciones, datos.fijos, datos.variables, real, mes, incluirObreros) : null);
	const distPorPersona = $derived(new Map((datos?.distribuciones ?? []).map((d) => [d.id_personal, d])));
	const personasMes = $derived((datos?.personas ?? []).filter((p) => cuentaEnMes(p, mes, incluirObreros)));
	const obrerosFuera = $derived((datos?.personas ?? []).filter((p) => esObrero(p) && cuentaEnMes(p, mes, true)).length);

	// ── Gastos fijos por área ─────────────────────────────────────────────────────────────────────────────────────
	interface FilaFijo {
		clave: string;
		concepto: string;
		detalle: string;
		categoria: { nombre: string; clase: string };
		frecuencia: string;
		monto: number;
		gasto?: GastoFijo;
	}
	const filasPorArea = $derived.by(() => {
		const r: Record<AreaGasto, FilaFijo[]> = { corporativo: [], consultoria: [], obra: [], sin: [] };
		for (const p of personasMes) {
			const rep = repartoPersona(p, distPorPersona.get(p.id_personal));
			for (const a of Object.keys(rep) as AreaGasto[])
				if (rep[a] > 0)
					r[a].push({
						clave: `p${p.id_personal}${a}`,
						concepto: p.nombre,
						detalle: [p.cargo, distPorPersona.has(p.id_personal) ? `reparto ${porcentaje(rep[a] / (sueldoMensual(p) || 1))}` : null].filter(Boolean).join(' · '),
						categoria: { nombre: 'Personal', clase: 'bg-blue-50 text-blue-700 border-blue-200' },
						frecuencia: PERIODICIDAD[p.periodicidad_pago ?? ''] ?? '—',
						monto: rep[a]
					});
		}
		for (const g of datos?.fijos ?? [])
			if (vigenteEnMes(g, mes))
				r[g.ambito ?? 'sin'].push({
					clave: `g${g.id_gasto_fijo}`,
					concepto: g.concepto,
					detalle: [g.centro_costo?.codigo, g.proveedor?.razon_social].filter(Boolean).join(' · '),
					categoria: categoriaFijo(g.categoria),
					frecuencia: nombreFrecuenciaFijo(g.frecuencia),
					monto: fijoMensual(g),
					gasto: g
				});
		return r;
	});
	let abiertas = $state<Record<string, boolean>>({});
	const fijosNoVigentes = $derived((datos?.fijos ?? []).filter((g) => !vigenteEnMes(g, mes)));
	let verNoVigentes = $state(false);

	let editandoFijo = $state<GastoFijo | null | undefined>(undefined);
	let aEliminarFijo = $state<GastoFijo | null>(null);
	async function confirmarEliminarFijo() {
		if (!aEliminarFijo) return;
		try {
			await eliminarGastoFijo(supabase, aEliminarFijo.id_gasto_fijo);
			toast.success('Gasto fijo eliminado');
			aEliminarFijo = null;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}

	// ── Reparto del personal compartido ───────────────────────────────────────────────────────────────────────────
	type Pcts = { pct_corporativo: number; pct_consultoria: number; pct_obra: number };
	/** Cambios sin guardar por persona. */
	let borrador = $state<Record<number, Pcts>>({});
	let busquedaPersona = $state('');
	let paginaPersona = $state(1);
	let guardandoReparto = $state(false);

	const pctsDe = (p: PersonaSueldo): Pcts => {
		if (borrador[p.id_personal]) return borrador[p.id_personal];
		const d = distPorPersona.get(p.id_personal);
		if (d) return { pct_corporativo: d.pct_corporativo, pct_consultoria: d.pct_consultoria, pct_obra: d.pct_obra };
		return { pct_corporativo: p.ambito === 'corporativo' ? 100 : 0, pct_consultoria: p.ambito === 'consultoria' ? 100 : 0, pct_obra: p.ambito === 'obra' ? 100 : 0 };
	};
	function ponerPct(p: PersonaSueldo, campo: keyof Pcts, v: string) {
		borrador[p.id_personal] = { ...pctsDe(p), [campo]: v === '' ? 0 : Number(v) };
	}
	const personasFiltradas = $derived(
		personasMes
			.filter((p) => !busquedaPersona.trim() || `${p.nombre} ${p.cargo ?? ''}`.toLowerCase().includes(busquedaPersona.trim().toLowerCase()))
			.sort((a, b) => Number(distPorPersona.has(b.id_personal)) - Number(distPorPersona.has(a.id_personal)) || sueldoMensual(b) - sueldoMensual(a))
	);
	const paginasPersona = $derived(Math.max(1, Math.ceil(personasFiltradas.length / POR_PAGINA)));
	const personasPagina = $derived(personasFiltradas.slice((paginaPersona - 1) * POR_PAGINA, paginaPersona * POR_PAGINA));
	const cambios = $derived(Object.keys(borrador).length);
	const asignadoCorporativo = $derived(redondear(personasMes.reduce((t, p) => t + (sueldoMensual(p) * pctsDe(p).pct_corporativo) / 100, 0)));

	async function recalcular() {
		const ids = Object.keys(borrador).map(Number);
		for (const id of ids) {
			const e = validarDistribucion(borrador[id]);
			if (e) {
				const p = personasMes.find((x) => x.id_personal === id);
				toast.error(`${p?.nombre ?? 'Una persona'}: ${e}`);
				return;
			}
		}
		guardandoReparto = true;
		try {
			for (const id of ids) await guardarDistribucion(supabase, { id_personal: id, ...borrador[id] } as Distribucion, permisosState.userName || null);
			toast.success(ids.length === 1 ? 'Reparto guardado' : `Reparto guardado (${ids.length} personas)`);
			await cargar();
		} catch (err) {
			toast.error(`No se pudo guardar el reparto. ${describeError(err)}`);
		} finally {
			guardandoReparto = false;
		}
	}
	async function quitarReparto(p: PersonaSueldo) {
		try {
			await quitarDistribucion(supabase, p.id_personal);
			toast.success(`${p.nombre}: vuelve entero a su centro de costo`);
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}

	// ── Variables ─────────────────────────────────────────────────────────────────────────────────────────────────
	let editandoVariable = $state<{ gasto: GastoVariable | null; ambito: Ambito } | null>(null);
	let aEliminarVariable = $state<GastoVariable | null>(null);
	async function confirmarEliminarVariable() {
		if (!aEliminarVariable) return;
		try {
			await eliminarGastoVariable(supabase, aEliminarVariable.id_gasto_variable);
			toast.success('Gasto variable eliminado');
			aEliminarVariable = null;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	let copiando = $state(false);
	async function copiarAnterior() {
		copiando = true;
		try {
			const n = await copiarVariablesMesAnterior(supabase, mes, permisosState.userName || null);
			toast.success(n ? `Se copiaron ${n} gasto(s) del mes anterior` : 'No hay gastos nuevos para copiar del mes anterior');
			if (n) await cargar();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			copiando = false;
		}
	}

	// ── Distribución por concepto ─────────────────────────────────────────────────────────────────────────────────
	let filtroDona = $state<Ambito | null>(null);
	const conceptos = $derived(resumen && datos ? distribucionConceptos(resumen, datos.fijos, mes, filtroDona) : null);
	const totalConceptos = $derived(conceptos ? redondear(Object.values(conceptos).reduce((t, v) => t + v, 0)) : 0);
	let cuotasDeudas = $state(0);
</script>

{#if !puedeVer}
	<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-500">No tienes acceso a Planificación Financiera. Pide el permiso en IAM → Roles y Permisos.</div>
{:else}
	<div class="flex flex-col gap-4">
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-6 py-4 flex flex-wrap items-center gap-3">
			<div class="min-w-0 flex-1">
				<h1 class="text-2xl font-bold text-slate-800">Gastos</h1>
				<p class="text-sm text-slate-500">Gastos fijos y variables por centro de costo · {nombreMes(mes)}</p>
			</div>
			<label class="flex items-center gap-2 text-sm text-slate-600">
				<span class="font-semibold">Mes</span>
				<input type="month" aria-label="Mes" value={mes} onchange={(e) => cambiarMes(e.currentTarget.value)} class="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
			</label>
			{#if puedeEditar && datos && !datos.sinMigracion}
				<button type="button" onclick={() => (editandoFijo = null)} class="px-4 py-2 rounded-lg bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600"><i class="fas fa-plus mr-1"></i>Nuevo gasto fijo</button>
			{/if}
		</div>

		{#if cargando && !datos}
			<div class="bg-white rounded-2xl border border-slate-100 p-10 text-center text-slate-400">Cargando…</div>
		{:else if datos?.sinMigracion}
			<div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
				Falta crear las tablas de Gastos en la base de datos (migración <b>20261231120000_fin_gastos.sql</b>). El resto del ERP funciona igual.
			</div>
		{:else if datos && resumen}
			<div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
				<!-- Gastos fijos por centro de costo -->
				<div class="xl:col-span-2 bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
					<div class="flex flex-wrap items-center gap-2">
						<h2 class="font-bold text-slate-800 flex-1"><i class="fas fa-building text-orange-500 mr-2"></i>Gastos Fijos por Centro de Costo</h2>
						<label class="flex items-center gap-2 text-xs text-slate-600">
							<input type="checkbox" bind:checked={incluirObreros} />Incluir obreros de construcción civil{obrerosFuera ? ` (${obrerosFuera})` : ''}
						</label>
					</div>
					<div class="overflow-x-auto">
						<table class="w-full text-sm">
							<thead>
								<tr class="text-left text-xs text-slate-500 border-b border-slate-100 bg-slate-50/60">
									<th class="px-2 py-2">Concepto / cargo</th>
									<th class="px-2 py-2">Categoría</th>
									<th class="px-2 py-2">Frecuencia</th>
									<th class="px-2 py-2 text-right">Monto mensual</th>
									<th class="px-2 py-2 w-20"></th>
								</tr>
							</thead>
							<tbody>
								{#each AREAS as a (a.clave)}
									{@const filas = filasPorArea[a.clave]}
									{#if a.clave !== 'sin' || filas.length}
										<tr class="bg-slate-50/80 border-y border-slate-100">
											<td colspan="3" class={`px-2 py-2 font-bold ${a.color}`}>{a.nombre} <span class="font-normal text-slate-400 text-xs">({filas.length})</span></td>
											<td class="px-2 py-2 text-right font-bold tabular-nums whitespace-nowrap">{soles(resumen.porArea[a.clave].totalFijos)}</td>
											<td></td>
										</tr>
										{#each abiertas[a.clave] ? filas : filas.slice(0, POR_AREA) as x (x.clave)}
											<tr class="border-b border-slate-50">
												<td class="px-2 py-1.5">
													<span class="text-slate-700">{x.concepto}</span>
													{#if x.detalle}<span class="block text-[11px] text-slate-400">{x.detalle}</span>{/if}
												</td>
												<td class="px-2 py-1.5"><span class={`px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${x.categoria.clase}`}>{x.categoria.nombre}</span></td>
												<td class="px-2 py-1.5 text-slate-600 whitespace-nowrap">{x.frecuencia}</td>
												<td class="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{soles(x.monto)}</td>
												<td class="px-2 py-1.5 text-right whitespace-nowrap">
													{#if x.gasto && puedeEditar}
														<button type="button" class="w-7 h-7 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={`Editar ${x.concepto}`} onclick={() => (editandoFijo = x.gasto)}><i class="fas fa-pen text-xs"></i></button>
														<button type="button" class="w-7 h-7 rounded-lg text-red-500 hover:bg-red-50" aria-label={`Eliminar ${x.concepto}`} onclick={() => (aEliminarFijo = x.gasto ?? null)}><i class="fas fa-trash text-xs"></i></button>
													{:else if !x.gasto}
														<i class="fas fa-user text-slate-300 text-xs" title="Sueldo desde Personal"></i>
													{/if}
												</td>
											</tr>
										{:else}
											<tr><td colspan="5" class="px-2 py-2 text-xs text-slate-400 italic">Sin gastos fijos en esta área.</td></tr>
										{/each}
										{#if filas.length > POR_AREA}
											<tr>
												<td colspan="5" class="px-2 py-1">
													<button type="button" class="text-xs font-semibold text-blue-600 hover:underline" onclick={() => (abiertas[a.clave] = !abiertas[a.clave])}>
														{abiertas[a.clave] ? 'Ver menos' : `Ver todas (${filas.length})`}
													</button>
												</td>
											</tr>
										{/if}
									{/if}
								{/each}
							</tbody>
						</table>
					</div>
					{#if resumen.personasSinArea}
						<p class="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">
							{resumen.personasSinArea} persona(s) no tienen centro de costo de un área: asígnales un reparto abajo para que su sueldo cuente en Corporativo, Consultoría u Obras.
						</p>
					{/if}
					<div class="flex flex-wrap items-center gap-3 rounded-lg bg-slate-900 text-white px-4 py-2.5">
						<span class="font-semibold flex-1">Total mensual de gastos fijos</span>
						<span class="text-xs text-slate-300">Personal {soles(resumen.personal)} · Otros {soles(resumen.fijosManual)}</span>
						<b class="text-lg tabular-nums whitespace-nowrap">{soles(resumen.totalFijos)}</b>
					</div>
					{#if fijosNoVigentes.length}
						<button type="button" class="self-start text-xs font-semibold text-slate-500 hover:underline" onclick={() => (verNoVigentes = !verNoVigentes)}>
							{verNoVigentes ? 'Ocultar' : 'Ver'} gastos fijos fuera de vigencia en {nombreMes(mes)} ({fijosNoVigentes.length})
						</button>
						{#if verNoVigentes}
							<ul class="text-xs text-slate-500 flex flex-col gap-1">
								{#each fijosNoVigentes as g (g.id_gasto_fijo)}
									<li class="flex items-center gap-2">
										<span class="flex-1">{g.concepto} · {g.centro_costo?.codigo} · desde {g.vigente_desde}{g.vigente_hasta ? ` hasta ${g.vigente_hasta}` : ''}</span>
										{#if puedeEditar}<button type="button" class="text-blue-600 hover:underline" onclick={() => (editandoFijo = g)}>Editar</button>{/if}
									</li>
								{/each}
							</ul>
						{/if}
					{/if}
				</div>

				<!-- Distribución fijos + variables -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
					<h2 class="font-bold text-slate-800"><i class="fas fa-chart-pie text-orange-500 mr-2"></i>Distribución de Gastos <span class="font-normal text-slate-400 text-sm">(fijos + variables)</span></h2>
					<div class="flex flex-wrap gap-1.5">
						{#each [{ k: null, n: 'Todos' }, ...AMBITOS.map((x) => ({ k: x.clave, n: x.nombre }))] as b (b.n)}
							<button type="button" onclick={() => (filtroDona = b.k as Ambito | null)} class={`px-2.5 py-1 rounded-full text-xs font-semibold ${filtroDona === b.k ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{b.n}</button>
						{/each}
					</div>
					{#if conceptos}
						<div class="flex justify-center">
							<Dona segmentos={CONCEPTOS_DISTRIBUCION.map((c) => ({ valor: conceptos[c.clave], color: c.color }))} centro={soles(totalConceptos)} subtitulo="Total del mes" size={170} grosor={16} escalaCentro={0.1} />
						</div>
						<div class="flex flex-col gap-1.5 text-sm">
							{#each CONCEPTOS_DISTRIBUCION as c (c.clave)}
								<div class="flex items-center gap-2">
									<span class="w-2.5 h-2.5 rounded-full shrink-0" style={`background:${c.color}`}></span>
									<span class="flex-1 text-slate-700 whitespace-nowrap">{c.nombre}</span>
									<span class="text-slate-500 w-10 text-right">{porcentaje(totalConceptos ? conceptos[c.clave] / totalConceptos : 0)}</span>
									<span class="font-semibold tabular-nums whitespace-nowrap w-28 text-right">{soles(conceptos[c.clave])}</span>
								</div>
							{/each}
							<div class="mt-1 rounded-lg bg-slate-50 px-3 py-2 flex items-center justify-between font-bold text-slate-700"><span>Total</span><span class="tabular-nums">{soles(totalConceptos)}</span></div>
						</div>
					{/if}
				</div>

				<!-- Reparto del personal compartido -->
				<div class="xl:col-span-2 bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
					<div class="flex flex-wrap items-center gap-2">
						<h2 class="font-bold text-slate-800 flex-1"><i class="fas fa-people-arrows text-orange-500 mr-2"></i>Distribución de Personal Compartido</h2>
						<div class="relative w-56">
							<input bind:value={busquedaPersona} oninput={() => (paginaPersona = 1)} placeholder="Buscar persona…" class="w-full rounded-lg border border-slate-300 pl-3 pr-9 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
							<i class="fas fa-magnifying-glass absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
						</div>
					</div>
					<p class="text-xs text-slate-500">Sin reparto, el sueldo va entero al área de su centro de costo (en Personal). Cambia los % y pulsa «Recalcular distribución»; deben sumar 100.</p>
					<div class="overflow-x-auto">
						<table class="w-full text-sm">
							<thead>
								<tr class="text-left text-xs text-slate-500 border-b border-slate-100 bg-slate-50/60">
									<th class="px-2 py-2">Persona</th>
									<th class="px-2 py-2 text-right">Sueldo mensual</th>
									<th class="px-2 py-2 text-center">% Corp.</th>
									<th class="px-2 py-2 text-center">% Consult.</th>
									<th class="px-2 py-2 text-center">% Obras</th>
									<th class="px-2 py-2 text-right">Asignado a Corporativo</th>
									<th class="px-2 py-2 w-8"></th>
								</tr>
							</thead>
							<tbody>
								{#each personasPagina as p (p.id_personal)}
									{@const pc = pctsDe(p)}
									{@const err = borrador[p.id_personal] ? validarDistribucion(pc) : null}
									<tr class={`border-b border-slate-50 ${borrador[p.id_personal] ? 'bg-blue-50/40' : ''}`}>
										<td class="px-2 py-1.5">
											<span class="text-slate-700">{p.nombre}</span>
											<span class="block text-[11px] text-slate-400">{[p.cargo, p.centro ?? 'Sin centro de costo'].filter(Boolean).join(' · ')}{distPorPersona.has(p.id_personal) ? ' · con reparto' : ''}</span>
											{#if err}<span class="block text-[11px] text-red-600">{err}</span>{/if}
										</td>
										<td class="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{soles(sueldoMensual(p))}</td>
										{#each [['pct_corporativo', 'corporativo'], ['pct_consultoria', 'consultoría'], ['pct_obra', 'obras']] as [campo, txt] (campo)}
											<td class="px-1 py-1.5 text-center">
												<input
													type="number"
													min="0"
													max="100"
													step="1"
													aria-label={`% ${txt} de ${p.nombre}`}
													disabled={!puedeEditar}
													value={pc[campo as keyof Pcts]}
													oninput={(e) => ponerPct(p, campo as keyof Pcts, e.currentTarget.value)}
													class={`w-16 rounded-md border px-2 py-1 text-sm text-right ${err ? 'border-red-400' : 'border-slate-300'} disabled:bg-slate-50`}
												/>
											</td>
										{/each}
										<td class="px-2 py-1.5 text-right tabular-nums whitespace-nowrap font-semibold text-green-700">{soles((sueldoMensual(p) * pc.pct_corporativo) / 100)}</td>
										<td class="px-1 py-1.5 text-right">
											{#if puedeEditar && distPorPersona.has(p.id_personal) && !borrador[p.id_personal]}
												<button type="button" class="w-7 h-7 rounded-lg text-slate-400 hover:bg-slate-100" title="Quitar reparto (vuelve a su centro de costo)" aria-label={`Quitar reparto de ${p.nombre}`} onclick={() => quitarReparto(p)}><i class="fas fa-rotate-left text-xs"></i></button>
											{/if}
										</td>
									</tr>
								{:else}
									<tr><td colspan="7" class="px-2 py-4 text-center text-slate-400 italic">No hay personal de planilla con sueldo en {nombreMes(mes)}.</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
					<div class="flex flex-wrap items-center gap-3">
						{#if paginasPersona > 1}
							<div class="flex items-center gap-1 text-sm">
								<button type="button" disabled={paginaPersona === 1} onclick={() => paginaPersona--} class="w-8 h-8 rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Página anterior"><i class="fas fa-chevron-left text-xs"></i></button>
								<span class="px-2 text-slate-500">{paginaPersona} / {paginasPersona}</span>
								<button type="button" disabled={paginaPersona === paginasPersona} onclick={() => paginaPersona++} class="w-8 h-8 rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Página siguiente"><i class="fas fa-chevron-right text-xs"></i></button>
							</div>
						{/if}
						<span class="flex-1 text-sm text-slate-600">Total asignado a Corporativo: <b class="text-green-700 tabular-nums">{soles(asignadoCorporativo)}</b></span>
						{#if cambios}<button type="button" class="text-sm text-slate-500 hover:underline" onclick={() => (borrador = {})}>Descartar cambios</button>{/if}
						{#if puedeEditar}
							<button type="button" disabled={!cambios || guardandoReparto} onclick={recalcular} class="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
								<i class="fas fa-calculator mr-1"></i>{guardandoReparto ? 'Guardando…' : `Recalcular distribución${cambios ? ` (${cambios})` : ''}`}
							</button>
						{/if}
					</div>
				</div>

				<!-- Deudas por centro -->
				<DeudasPorCentro {mes} onTotal={(t) => (cuotasDeudas = t)} />

				<!-- Variables estimados -->
				<div class="xl:col-span-3 bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3 min-w-0">
					<div class="flex flex-wrap items-center gap-2">
						<h2 class="font-bold text-slate-800 flex-1"><i class="fas fa-chart-line text-orange-500 mr-2"></i>Gastos Variables Estimados <span class="font-normal text-slate-400 text-sm">({nombreMes(mes)})</span></h2>
						{#if puedeEditar}
							<button type="button" disabled={copiando} onclick={copiarAnterior} class="px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"><i class="far fa-copy mr-1"></i>Copiar del mes anterior</button>
						{/if}
					</div>
					<div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
						{#each AMBITOS as a (a.clave)}
							{@const vs = datos.variables.filter((v) => v.ambito === a.clave)}
							{@const ra = resumen.porArea[a.clave]}
							<div class="rounded-xl border border-slate-100 p-3 flex flex-col gap-2 min-w-0">
								<div class="flex items-center gap-2">
									<h3 class="font-bold text-slate-700 flex-1">{a.nombre}</h3>
									{#if puedeEditar}<button type="button" class="text-xs font-semibold text-blue-600 hover:underline" aria-label={`Agregar variable a ${a.nombre}`} onclick={() => (editandoVariable = { gasto: null, ambito: a.clave })}>+ Agregar</button>{/if}
								</div>
								<table class="w-full text-sm">
									<thead><tr class="text-left text-[11px] text-slate-500 border-b border-slate-100"><th class="py-1">Concepto</th><th class="py-1">Base / criterio</th><th class="py-1 text-right">Estimado</th><th class="w-14"></th></tr></thead>
									<tbody>
										{#each vs as v (v.id_gasto_variable)}
											<tr class="border-b border-slate-50">
												<td class="py-1 pr-2 text-slate-700">{v.concepto}</td>
												<td class="py-1 pr-2 text-xs text-slate-500">{v.criterio ?? '—'}</td>
												<td class="py-1 text-right tabular-nums whitespace-nowrap">{soles(v.monto_estimado)}</td>
												<td class="py-1 text-right whitespace-nowrap">
													{#if puedeEditar}
														<button type="button" class="w-6 h-6 rounded text-slate-500 hover:bg-slate-100" aria-label={`Editar ${v.concepto}`} onclick={() => (editandoVariable = { gasto: v, ambito: v.ambito })}><i class="fas fa-pen text-[10px]"></i></button>
														<button type="button" class="w-6 h-6 rounded text-red-500 hover:bg-red-50" aria-label={`Eliminar ${v.concepto}`} onclick={() => (aEliminarVariable = v)}><i class="fas fa-trash text-[10px]"></i></button>
													{/if}
												</td>
											</tr>
										{:else}
											<tr><td colspan="4" class="py-2 text-xs text-slate-400 italic">Sin estimados.</td></tr>
										{/each}
									</tbody>
								</table>
								<div class="mt-auto text-sm flex flex-col gap-0.5 rounded-lg bg-slate-50 px-3 py-2">
									<div class="flex justify-between"><span class="text-slate-600">Total estimado</span><b class="tabular-nums">{soles(ra.variablesEstimado)}</b></div>
									<div class="flex justify-between"><span class="text-slate-600" title="Egresos del mes del área, sin planillas, préstamos, cuotas de deuda, inversiones ni pagos a proveedores de gastos fijos">Real del mes</span><span class="tabular-nums">{soles(ra.variablesReal)}</span></div>
									<div class="flex justify-between">
										<span class="text-slate-600">Diferencia</span>
										<span class={`tabular-nums font-semibold ${ra.diferencia > 0 ? 'text-red-600' : ra.diferencia < 0 ? 'text-green-700' : 'text-slate-500'}`}>{ra.diferencia > 0 ? '+' : ''}{soles(ra.diferencia)}</span>
									</div>
								</div>
							</div>
						{/each}
					</div>
					{#if resumen.porArea.sin.variablesReal}
						<p class="text-xs text-slate-500">Egresos del mes en centros sin área (empleados, clientes, proveedores…): {soles(resumen.porArea.sin.variablesReal)}. No se comparan con ningún estimado.</p>
					{/if}
				</div>
			</div>

			<FranjaResumen
				titulo="Resumen de Gastos"
				icono="fa-wallet"
				items={[
					{ icono: 'fa-users', color: 'bg-blue-50 text-blue-600', valor: soles(resumen.personal), texto: 'Personal', detalle: `${personasMes.length} persona(s) de planilla` },
					{ icono: 'fa-receipt', color: 'bg-violet-50 text-violet-600', valor: soles(resumen.fijosManual), texto: 'Otros gastos fijos', detalle: 'Software, servicios, alquileres…' },
					{ icono: 'fa-building', color: 'bg-slate-100 text-slate-700', valor: soles(resumen.totalFijos), texto: 'Total gastos fijos', detalle: 'Al mes' },
					{ icono: 'fa-chart-line', color: 'bg-amber-50 text-amber-600', valor: soles(resumen.variablesEstimado), texto: 'Variables estimados', detalle: `Real: ${soles(resumen.variablesReal - resumen.porArea.sin.variablesReal)}` },
					{ icono: 'fa-building-columns', color: 'bg-orange-50 text-orange-500', valor: soles(cuotasDeudas), texto: 'Cuotas de deudas', detalle: 'Del mes' },
					{ icono: 'fa-sack-dollar', color: 'bg-green-50 text-green-600', valor: soles(resumen.total + cuotasDeudas), texto: 'Total del mes', detalle: 'Fijos + variables + deudas' }
				]}
			/>
		{/if}
	</div>

	{#if editandoFijo !== undefined}
		<GastoFijoModal gasto={editandoFijo} {hoy} onClose={() => (editandoFijo = undefined)} onSaved={() => { editandoFijo = undefined; cargar(); }} />
	{/if}
	{#if editandoVariable}
		<GastoVariableModal gasto={editandoVariable.gasto} ambito={editandoVariable.ambito} {mes} onClose={() => (editandoVariable = null)} onSaved={() => { editandoVariable = null; cargar(); }} />
	{/if}
	<ConfirmModal
		open={!!aEliminarFijo}
		title="Eliminar gasto fijo"
		message={`¿Eliminar «${aEliminarFijo?.concepto}»? Si solo dejó de pagarse, mejor edítalo y ponle «Vigente hasta».`}
		confirmLabel="Eliminar"
		onConfirm={confirmarEliminarFijo}
		onClose={() => (aEliminarFijo = null)}
	/>
	<ConfirmModal
		open={!!aEliminarVariable}
		title="Eliminar gasto variable"
		message={`¿Eliminar «${aEliminarVariable?.concepto}» de ${nombreMes(mes)}?`}
		confirmLabel="Eliminar"
		onConfirm={confirmarEliminarVariable}
		onClose={() => (aEliminarVariable = null)}
	/>
{/if}
