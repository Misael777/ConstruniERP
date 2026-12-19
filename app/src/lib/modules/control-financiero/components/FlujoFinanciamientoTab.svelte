<script lang="ts">
	/** Ticket #172 — Flujo de caja y financiamiento por semana: Corporativo, Obras y Consultoría. */
	import { onMount, untrack } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { getFechaLocalHoy } from '$lib/shared/dateUtils';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import FlujoVentana from './FlujoVentana.svelte';
	import FlujoConceptos from './FlujoConceptos.svelte';
	import FlujoPagos from './FlujoPagos.svelte';
	import type { Ambito } from '../services/flujoCatalogo';
	import { getConfiguracion, getDatosFlujo, type Alcance, type CentroFlujo, type DatosFlujo } from '../services/flujo.service';
	import * as f from '../services/flujoCalculo';

	const AMBITOS: { clave: Ambito; nombre: string }[] = [
		{ clave: 'corporativo', nombre: 'Corporativo' },
		{ clave: 'obra', nombre: 'Obras' },
		{ clave: 'consultoria', nombre: 'Consultoría' }
	];
	const TODAS = 'todas';
	const hoy = getFechaLocalHoy();

	let cargando = $state(true);
	let error = $state('');
	let base = $state.raw<DatosFlujo>({ txs: [], centros: [] });
	let cfg = $state.raw<f.Configuracion & { editable: boolean }>({ ...f.SIN_CONFIGURACION, editable: false });
	let ambito = $state<Ambito>('obra');
	let vista = $state<'flujo' | 'financiamiento'>('flujo');
	let centro = $state('');
	let indice = $state(0);
	let semanaElegida = $state('');
	let editando = $state(false);
	let lecturaAbierta = $state(false);
	let celda = $state.raw<{ titulo: string; detalle: string; movs: f.Movimiento[] } | null>(null);

	const nombres = $derived(new Map(base.centros.map((x) => [x.id, x.nombre])));
	const nombreCentro = (id: number) => nombres.get(id) ?? `Centro ${id}`;
	const conMovimiento = $derived(new Set(base.txs.flatMap((t) => [t.origen, t.destino])));
	const opcionesDe = (a: Ambito) =>
		base.centros.filter((x) => x.ambito === a && (x.activo || conMovimiento.has(x.id))).sort((x, y) => Number(conMovimiento.has(y.id)) - Number(conMovimiento.has(x.id)) || x.nombre.localeCompare(y.nombre, 'es'));
	const centros = $derived(opcionesDe(ambito));
	const opciones = $derived([...(ambito === 'consultoria' && centros.length > 1 ? [{ value: TODAS, label: 'Toda la consultoría' }] : []), ...centros.map((x) => ({ value: String(x.id), label: x.activo ? x.nombre : `${x.nombre} (de baja)` }))]);
	const elegidos = $derived<CentroFlujo[]>(centro === TODAS ? centros : centros.filter((x) => String(x.id) === centro));
	const nombreElegido = $derived(centro === TODAS ? 'Toda la consultoría' : (elegidos[0]?.nombre ?? ''));
	const alcance = $derived<Alcance>({ ambito, idCentro: ambito === 'obra' ? (elegidos[0]?.id ?? 0) : null });
	const nombreAlcance = $derived(ambito === 'obra' ? nombreElegido : ambito === 'consultoria' ? 'consultoría' : 'Corporativo');

	const conceptos = $derived(f.conceptosDe(ambito, cfg));
	const movs = $derived(f.clasificar(base.txs, new Set(elegidos.map((x) => x.id)), ambito, cfg));
	const datos = $derived<f.Datos>({ ambito, movs, conceptos, nombreCentro });
	// Cada centro tiene su propio punto de corte: el saldo del grupo es la suma de sus saldos, como en el ERP.
	const vigente = $derived(f.r2(elegidos.reduce((t, x) => t + f.saldoVigente(f.clasificar(base.txs, new Set([x.id]), ambito, f.SIN_CONFIGURACION), x.corte), 0)));
	const fechas = $derived(movs.map((m) => m.tx.fecha));
	const bloques = $derived(ambito === 'obra' ? f.bloquesObra(elegidos[0]?.inicio ?? null, fechas, hoy) : f.bloquesMes(fechas, hoy));
	const bloque = $derived(bloques[Math.min(indice, bloques.length - 1)]);
	const indiceHoy = $derived(bloques.findIndex((b) => b.desde <= hoy && b.hasta >= hoy));

	const columnas = $derived.by<f.Columna[]>(() => {
		const semanas = bloque.semanas.map((s) => ({ titulo: s.titulo, detalle: f.rango(s.desde, s.hasta), desde: s.desde, hasta: s.hasta, semana: s, futura: s.desde > hoy && !f.enRango(movs, s).length }));
		const delBloque = { desde: bloque.desde, hasta: bloque.hasta };
		if (ambito === 'obra') return [vista === 'flujo' ? { titulo: 'Total del periodo', detalle: 'Toda la obra', ...f.TODO } : { titulo: 'Total del bloque', detalle: f.rango(bloque.desde, bloque.hasta), ...delBloque }, ...semanas];
		const anio = bloque.desde.slice(0, 4);
		const enero = bloque.desde.endsWith('-01-01');
		return [...(enero ? [] : [{ titulo: `Acumulado ${anio}`, detalle: `Desde enero`, desde: `${anio}-01-01`, hasta: bloque.hasta }]), { titulo: bloque.titulo, detalle: 'Total del mes', ...delBloque }, ...semanas];
	});
	const filas = $derived(vista === 'flujo' ? f.tablaFlujo(datos, columnas) : f.tablaFinanciamiento(datos, columnas, vigente));
	const periodo = $derived(columnas[0]);
	const resumen = $derived(f.resumir(datos, periodo));
	const cierre = $derived(f.saldoAntesDe(movs, vigente, f.diaSiguiente(periodo.hasta)));

	const semana = $derived.by(() => {
		const conPagos = bloque.semanas.filter((s) => f.enRango(movs, s).length);
		return bloque.semanas.find((s) => s.desde === semanaElegida) ?? bloque.semanas.find((s) => s.desde <= hoy && s.hasta >= hoy && f.enRango(movs, s).length) ?? conPagos.at(-1) ?? bloque.semanas.find((s) => s.desde <= hoy && s.hasta >= hoy) ?? bloque.semanas[0];
	});
	function leer(s: f.Semana): f.Lectura {
		const r = f.resumir(datos, s);
		if (vista === 'financiamiento') {
			const inicial = f.saldoAntesDe(movs, vigente, s.desde);
			return f.interpretarCaja({ inicial, entradas: f.r2(r.ingresos + r.finEntradas), salidas: f.r2(r.egresos + r.utilidad + r.finSalidas), cierre: f.saldoAntesDe(movs, vigente, f.diaSiguiente(s.hasta)) });
		}
		if (ambito === 'obra') return f.interpretarObra(r);
		if (ambito === 'consultoria') return f.interpretarConsultoria({ cobros: r.ingresos, pagos: r.egresos, financiamiento: r.financiamiento, movimientos: r.movimientos });
		return f.interpretarCorporativo({ entradas: f.r2(r.ingresos + r.finEntradas), salidas: f.r2(r.egresos + r.finSalidas), movimientos: r.todos });
	}
	const lectura = $derived(leer(semana));
	const deSemana = $derived(f.resumir(datos, semana));
	const saldoSemana = $derived(vista === 'financiamiento' ? f.saldoAntesDe(movs, vigente, f.diaSiguiente(semana.hasta)) : ambito === 'corporativo' ? f.r2(deSemana.saldo + deSemana.financiamiento) : deSemana.saldo);

	type Tarjeta = { nombre: string; monto: number; signo?: string };
	const tarjetas = $derived.by<Tarjeta[]>(() => {
		const r = resumen;
		if (vista === 'financiamiento')
			return [
				{ nombre: 'Ingresos con IGV', monto: r.ingresos },
				{ nombre: 'Egresos con IGV', monto: f.r2(r.egresos + r.utilidad) },
				{ nombre: 'Préstamos e inyecciones recibidos', monto: r.finEntradas },
				{ nombre: 'Préstamos e inyecciones entregados', monto: r.finSalidas }
			];
		if (ambito === 'obra') return [{ nombre: 'Ingresos', monto: r.ingresos }, { nombre: 'Egresos', monto: r.egresos, signo: '−' }, { nombre: 'Cobro de utilidad', monto: r.utilidad, signo: '−' }];
		if (ambito === 'consultoria') return [{ nombre: 'Ingresos', monto: r.ingresos }, { nombre: 'Costo directo', monto: r.directo, signo: '−' }, { nombre: 'Gastos operativos', monto: f.r2(r.egresos - r.directo), signo: '−' }];
		return [{ nombre: 'Ingresos', monto: f.r2(r.ingresos + r.finEntradas) }, { nombre: 'Egresos operativos', monto: r.egresos, signo: '−' }, { nombre: 'Egresos por financiamiento', monto: r.finSalidas, signo: '−' }];
	});
	const resultado = $derived<Tarjeta>(
		vista === 'financiamiento'
			? { nombre: 'Saldo de caja al cierre', monto: cierre }
			: { nombre: ambito === 'obra' ? 'Saldo operativo' : ambito === 'consultoria' ? 'Utilidad neta' : 'Resultado del periodo', monto: ambito === 'corporativo' ? f.r2(resumen.saldo + resumen.financiamiento) : resumen.saldo }
	);
	const porClasificar = $derived(f.enRango(movs, periodo).filter((m) => m.naturaleza === 'operativo' && [f.INGRESO_SIN_CLASIFICAR, f.EGRESO_SIN_CLASIFICAR].includes(m.concepto)));
	const conPagos = $derived(new Set(movs.filter((m) => m.naturaleza === 'operativo').map((m) => m.concepto)));

	const num = (n: number | null | undefined) => (n === null || n === undefined ? '' : n === 0 ? '-' : `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
	const COLOR: Record<f.Lectura['etiqueta'], string> = { Excedente: 'bg-emerald-100 text-emerald-800', Déficit: 'bg-orange-100 text-orange-800', Equilibrio: 'bg-amber-100 text-amber-800', 'Sin movimiento': 'bg-slate-100 text-slate-500' };
	const ICONO: Record<f.Lectura['etiqueta'], string> = { Excedente: 'fa-arrow-up', Déficit: 'fa-exclamation', Equilibrio: 'fa-equals', 'Sin movimiento': 'fa-minus' };
	const ESTILO: Record<f.FilaTabla['estilo'], string> = {
		seccion: 'bg-slate-100 font-bold text-brand-marine text-sm',
		grupo: 'bg-slate-50 font-semibold text-slate-700',
		fila: 'bg-white text-slate-600',
		subtotal: 'bg-slate-50 font-semibold text-slate-800',
		total: 'bg-orange-50 font-bold text-slate-800',
		final: 'bg-brand-marine font-bold text-white'
	};

	/** Abre el último bloque con movimientos (o el de hoy). */
	function ubicar() {
		const ultimo = [...fechas].sort().at(-1);
		const i = ultimo ? bloques.findIndex((b) => b.desde <= ultimo && b.hasta >= ultimo) : indiceHoy;
		indice = Math.max(0, i);
		semanaElegida = '';
	}
	let turno = 0;
	async function cargarConfiguracion() {
		const mio = ++turno;
		const nueva = await getConfiguracion(supabase, alcance);
		// Si entretanto se cambió de obra, esta respuesta ya no corresponde.
		if (mio === turno) cfg = nueva;
	}
	async function elegir(a: Ambito, id?: string) {
		ambito = a;
		const lista = opcionesDe(a);
		centro = id ?? (a === 'consultoria' && lista.length > 1 ? TODAS : lista[0] ? String(lista[0].id) : '');
		cfg = { ...f.SIN_CONFIGURACION, editable: false };
		ubicar();
		if (!centro) return;
		try {
			await cargarConfiguracion();
		} catch (err) {
			toast.error(`No se pudieron cargar los conceptos. ${describeError(err)}`);
		}
	}
	async function cargar() {
		cargando = true;
		error = '';
		try {
			base = await getDatosFlujo(supabase);
			await elegir(ambito, centro && opcionesDe(ambito).some((x) => String(x.id) === centro) ? centro : undefined);
		} catch (err) {
			error = describeError(err);
		} finally {
			cargando = false;
		}
	}
	function irAHoy() {
		if (indiceHoy < 0) return;
		indice = indiceHoy;
		semanaElegida = bloques[indiceHoy].semanas.find((s) => s.desde <= hoy && s.hasta >= hoy)?.desde ?? '';
	}
	function pasar(n: number) {
		indice = Math.min(Math.max(indice + n, 0), bloques.length - 1);
		semanaElegida = '';
	}
	function verCelda(fila: f.FilaTabla, i: number) {
		const x = columnas[i];
		celda = { titulo: fila.nombre, detalle: `${x.titulo} (${x.detalle})`, movs: f.enRango(fila.movs!, x) };
	}
	const boton = (activo: boolean) => `h-9 px-4 rounded-lg text-sm font-semibold transition-colors ${activo ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-white'}`;

	onMount(() => untrack(cargar));
</script>

{#if cargando}
	<div class="flex items-center justify-center gap-2 py-20 text-sm text-slate-500"><i class="fas fa-spinner fa-spin"></i>Cargando flujo…</div>
{:else if error}
	<div class="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
		<p class="font-semibold">No se pudo cargar el flujo.</p>
		<p class="mt-1 break-words">{error}</p>
		<button type="button" onclick={cargar} class="mt-3 h-9 px-4 rounded-lg bg-rose-600 text-white text-xs font-semibold">Reintentar</button>
	</div>
{:else}
	<div class="flex flex-col gap-4">
		<div class="flex flex-wrap items-center gap-3">
			<div class="flex gap-1 p-1 rounded-xl bg-slate-100" role="group" aria-label="Apartado">
				{#each AMBITOS as a (a.clave)}<button type="button" aria-pressed={ambito === a.clave} class={boton(ambito === a.clave)} onclick={() => elegir(a.clave)}>{a.nombre}</button>{/each}
			</div>
			<div class="flex gap-1 p-1 rounded-xl bg-slate-100" role="group" aria-label="Vista">
				<button type="button" aria-pressed={vista === 'flujo'} class={boton(vista === 'flujo')} onclick={() => (vista = 'flujo')}>Flujo de caja</button>
				<button type="button" aria-pressed={vista === 'financiamiento'} class={boton(vista === 'financiamiento')} onclick={() => (vista = 'financiamiento')}>Financiamiento</button>
			</div>
			{#if opciones.length > 1}
				<div class="w-full sm:w-80"><SelectConSaldo value={centro} options={opciones} placeholder="Centro de costo" onchange={(v: string) => v && elegir(ambito, v)} /></div>
			{/if}
		</div>

		{#if !elegidos.length}
			<div class="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">No hay centros de costo en este apartado.</div>
		{:else}
			<h2 class="text-xl font-bold text-brand-marine">{vista === 'flujo' ? 'Flujo de caja' : 'Financiamiento'} · {nombreElegido}</h2>

			<div class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-brand-marine text-white px-3 py-2 text-sm">
				<div class="flex items-center gap-2">
					<button type="button" onclick={() => pasar(-1)} disabled={indice <= 0} class="w-8 h-8 rounded-lg border border-white/30 hover:bg-white/10 disabled:opacity-30" aria-label="Bloque anterior"><i class="fas fa-chevron-left"></i></button>
					<span class="font-semibold">Bloque {Math.min(indice, bloques.length - 1) + 1} de {bloques.length} · {bloque.titulo}</span>
					<button type="button" onclick={() => pasar(1)} disabled={indice >= bloques.length - 1} class="w-8 h-8 rounded-lg border border-white/30 hover:bg-white/10 disabled:opacity-30" aria-label="Bloque siguiente"><i class="fas fa-chevron-right"></i></button>
				</div>
				<button type="button" onclick={irAHoy} disabled={indiceHoy < 0} class="underline-offset-2 hover:underline disabled:opacity-40">Ir a semana actual</button>
				{#if indice !== indiceHoy}<span class="sm:ml-auto text-white/70 text-xs">Consulta histórica</span>{/if}
			</div>

			<div class={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${vista === 'financiamiento' ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
				{#each tarjetas as t (t.nombre)}
					<div class="rounded-xl border border-slate-200 bg-white px-4 py-3">
						<p class="text-xs font-semibold text-slate-500">{#if t.signo}<span class="text-orange-600 font-bold mr-1">{t.signo}</span>{/if}{t.nombre}</p>
						<p class="text-lg font-bold text-brand-marine tabular-nums">{f.soles(t.monto)}</p>
					</div>
				{/each}
				<div class="rounded-xl bg-brand-marine px-4 py-3">
					<p class="text-xs font-semibold text-orange-200">{resultado.nombre}</p>
					<p class={`text-lg font-bold tabular-nums ${resultado.monto < 0 ? 'text-orange-300' : 'text-white'}`}>{f.soles(resultado.monto)}</p>
				</div>
			</div>
			<p class="-mt-2 text-xs text-slate-500">{ambito === 'obra' && vista === 'flujo' ? 'Totales de toda la obra.' : `Totales: ${periodo.titulo.toLowerCase()} (${periodo.detalle.toLowerCase()}).`} Importes en soles, con IGV.</p>

			<div class="rounded-xl border border-slate-200 bg-white px-4 py-3">
				<div class="flex flex-wrap items-center gap-2">
					<h3 class="font-bold text-brand-marine">¿Qué pasó en la {semana.titulo.toLowerCase()}?</h3>
					<span class="text-xs text-slate-500">{f.rango(semana.desde, semana.hasta)}</span>
					{#if semana.desde <= hoy && semana.hasta >= hoy}<span class="rounded-full bg-blue-100 text-blue-700 text-xs font-semibold px-2 py-0.5">Al corte</span>{/if}
				</div>
				<p class="mt-1 text-sm text-slate-600">{lectura.mensaje}{#if lectura.nota}{' '}{lectura.nota}{/if}</p>
			</div>

			{#if porClasificar.length}
				<button type="button" onclick={() => (celda = { titulo: 'Por clasificar', detalle: `${periodo.titulo} (${periodo.detalle})`, movs: porClasificar })} class="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-left text-sm text-amber-900 hover:bg-amber-100">
					<i class="fas fa-circle-info"></i><span>{porClasificar.length === 1 ? 'Hay 1 pago que todavía no tiene fila' : `Hay ${porClasificar.length} pagos que todavía no tienen fila`}. <span class="font-semibold underline">Clasificar</span></span>
				</button>
			{/if}

			<div class="flex items-center justify-between gap-3">
				<h3 class="text-lg font-bold text-brand-marine">Detalle semanal</h3>
				{#if cfg.editable}<button type="button" onclick={() => (editando = true)} class="h-9 px-4 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50">Editar conceptos</button>{/if}
			</div>

			<div class="overflow-x-auto rounded-xl border border-slate-200">
				<table class="w-full text-xs border-separate border-spacing-0">
					<thead>
						<tr class="bg-brand-marine text-white">
							<th class="sticky left-0 z-10 bg-brand-marine text-left px-3 py-2 text-sm font-semibold min-w-[150px] sm:min-w-[220px]">Concepto</th>
							{#each columnas as x (x.titulo)}
								<th class={`px-3 py-2 text-right whitespace-nowrap ${x.semana?.desde === semana.desde ? 'bg-orange-600' : ''}`}><span class="block font-semibold">{x.titulo}</span><span class="block font-normal text-white/75">{x.detalle}</span></th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each filas as x (x.clave)}
							<tr class={ESTILO[x.estilo]}>
								<th scope="row" class={`sticky left-0 z-10 bg-inherit text-left py-1.5 pr-3 font-[inherit] ${x.estilo === 'fila' ? 'pl-7' : x.estilo === 'grupo' || x.estilo === 'subtotal' ? 'pl-4' : 'pl-3'} ${x.estilo === 'seccion' ? 'border-l-4 border-orange-500' : ''}`}>{x.nombre}</th>
								{#each columnas as c, i (c.titulo)}
									{@const v = x.valores[i]}
									<td class={`text-right tabular-nums whitespace-nowrap px-3 py-1.5 ${c.semana?.desde === semana.desde && x.estilo !== 'final' ? 'bg-orange-50/70' : ''} ${typeof v === 'number' && v < 0 ? (x.estilo === 'final' ? 'text-orange-300' : 'text-orange-700') : ''}`}>
										{#if x.movs && v}<button type="button" onclick={() => verCelda(x, i)} class="tabular-nums hover:underline hover:text-blue-700" title="Ver movimientos">{num(v)}</button>{:else}{num(v)}{/if}
									</td>
								{/each}
							</tr>
						{/each}
						<tr class="bg-white">
							<th scope="row" class="sticky left-0 z-10 bg-white text-left px-3 py-3 font-bold text-brand-marine">{vista === 'flujo' ? 'Interpretación semanal' : 'Alerta semanal'}</th>
							{#each columnas as c (c.titulo)}
								<td class="px-2 py-3 text-right">
									{#if c.semana && !c.futura}
										{@const s = c.semana}
										{@const l = leer(s)}
										<button
											type="button"
											onclick={() => {
												semanaElegida = s.desde;
												lecturaAbierta = true;
											}}
											class={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold whitespace-nowrap hover:brightness-95 ${COLOR[l.etiqueta]}`}><i class={`fas ${ICONO[l.etiqueta]} text-[10px]`}></i>{l.etiqueta}</button>
									{/if}
								</td>
							{/each}
						</tr>
					</tbody>
				</table>
			</div>
		{/if}
	</div>
{/if}

{#if lecturaAbierta}
	<FlujoVentana titulo={`${semana.titulo} · ${f.rango(semana.desde, semana.hasta)}`} detalle={nombreElegido} ancho="max-w-md" onClose={() => (lecturaAbierta = false)}>
		<div class="flex items-center gap-2">
			<span class={`rounded-full px-3 py-1 text-xs font-semibold ${COLOR[lectura.etiqueta]}`}>{lectura.etiqueta}</span>
			{#if semana.desde <= hoy && semana.hasta >= hoy}<span class="rounded-full bg-blue-100 text-blue-700 text-xs font-semibold px-2.5 py-1">Al corte</span>{/if}
		</div>
		<p class={`mt-3 text-2xl font-bold tabular-nums ${saldoSemana < 0 ? 'text-orange-700' : 'text-brand-marine'}`}>{f.soles(saldoSemana)}</p>
		<p class="text-xs text-slate-500">{vista === 'financiamiento' ? 'Saldo de caja al cierre' : 'Resultado de la semana'}</p>
		<p class="mt-3 text-sm text-slate-700">{lectura.mensaje}</p>
		{#if lectura.nota}<p class="mt-2 text-sm text-slate-600">{lectura.nota}</p>{/if}
	</FlujoVentana>
{/if}
{#if celda}
	<FlujoPagos titulo={celda.titulo} detalle={celda.detalle} movs={celda.movs} {alcance} {nombreAlcance} {conceptos} editable={cfg.editable} {nombreCentro} onClose={() => (celda = null)} onMovido={cargarConfiguracion} />
{/if}
{#if editando}
	<FlujoConceptos {alcance} {nombreAlcance} {conceptos} configuracion={cfg} {conPagos} onClose={() => (editando = false)} onGuardado={cargarConfiguracion} />
{/if}
