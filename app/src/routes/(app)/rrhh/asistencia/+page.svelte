<script lang="ts">
	/**
	 * Asistencia por trabajador: eliges trabajador y periodo y se ve el día a día (entrada, salida, horas,
	 * tardanza, horas extra, faltas) contra su horario, con los totales del periodo. El periodo por defecto
	 * sigue su periodicidad de pago. Se abre también desde Personal (?p=id_personal).
	 * Pestaña "Tareo" (?tab=tareo): Obra (TareoSemanal.svelte, semanal, vistas Real y Proyección) y Consultoría
	 * (TareoConsultoria.svelte, quincenal o mensual). Tickets #118/#119.
	 * Pestaña "Configuración" (?tab=config&p=id): horario, métodos de registro, huelleros y consentimiento del
	 * trabajador (ConfiguracionAsistencia.svelte; antes estaba en la ficha de Personal).
	 */
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { hasPermiso, permisosState } from '$lib/stores/permisos.svelte';
	import { puedeVerTareo } from '$lib/modules/asistencia/permisosTareo';
	import { misObras, cargarMisObras, tieneObrasAsignadas } from '$lib/modules/asistencia/misObras.svelte';
	import { describeError } from '$lib/shared/describeError';
	import ResponsiveDataView from '$lib/shared/components/ResponsiveDataView.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import TareoSemanal from '$lib/modules/asistencia/components/TareoSemanal.svelte';
	import TareoConsultoria from '$lib/modules/asistencia/components/TareoConsultoria.svelte';
	import ConfiguracionAsistencia from '$lib/modules/asistencia/components/ConfiguracionAsistencia.svelte';
	import { getPersonal, nombreCompleto, hoyLima, type Personal } from '$lib/modules/personal/services/personal.service';
	import { DIAS_SEMANA, esLibre, hhmm, resumenHorario, type Horario } from '$lib/modules/personal/services/horarios.service';
	import {
		ESTADOS_DIA,
		calcularAsistencia,
		resumirAsistencia,
		minutosProgramados,
		getMarcas,
		getMarcasVarios,
		sumarDias,
		diaSemana,
		duracion,
		reloj,
		type DiaAsistencia
	} from '$lib/modules/asistencia/services/asistencia.service';

	const hoy = hoyLima();
	type Tab = 'trabajador' | 'config' | 'tareo';
	const tabInicial = page.url.searchParams.get('tab');
	let tab = $state<Tab>(tabInicial === 'tareo' || tabInicial === 'config' ? tabInicial : 'trabajador');
	// Pedido de la clienta (27/11/2026): el residente (jefe inmediato que solo aprueba) ve SOLO la pestaña Tareo, no
	// "Por trabajador" ni "Configuración" (asistencia y configuración de todo el personal). Esas dos quedan para quien
	// administra personal, horarios, huelleros o el tareo (administrador, socio).
	const soloTareo = $derived(
		permisosState.loaded && !['aprobar_tareo', 'ver_rrhh_personal', 'ver_rrhh_horarios', 'ver_rrhh_huelleros'].some((k) => hasPermiso(k))
	);
	$effect(() => {
		if (soloTareo && tab !== 'tareo') elegirTab('tareo');
	});
	function elegirTab(t: Tab) {
		if (soloTareo && t !== 'tareo') t = 'tareo';
		tab = t;
		if (t === 'config' && idPersonal === TODOS) idPersonal = '';
		const q = new URLSearchParams(page.url.searchParams);
		if (t !== 'trabajador') q.set('tab', t);
		else q.delete('tab');
		goto(`?${q.toString()}`, { replaceState: true, keepFocus: true, noScroll: true });
	}
	// Ticket #118: el tareo tiene dos pestañas, Obra (semanal) y Consultoría (quincena o mes).
	// 26/11/2026: se sumó la pestaña Corporativo (pedido de la clienta), igual a Consultoría.
	type TareoTipo = 'obra' | 'consultoria' | 'corporativo';
	const tareoInicial = page.url.searchParams.get('tareo');
	let tareoTipo = $state<TareoTipo>(tareoInicial === 'consultoria' || tareoInicial === 'corporativo' ? tareoInicial : 'obra');
	// 12/12/2026: solo las pestañas de tareo que el rol puede ver (Roles y Permisos → Tareo: ver / editar).
	const TIPOS_TAREO: { t: TareoTipo; label: string }[] = [
		{ t: 'obra', label: 'Obra' },
		{ t: 'consultoria', label: 'Consultoría' },
		{ t: 'corporativo', label: 'Corporativo' }
	];
	// Ticket #170: Obra también aparece para quien está asignado como responsable de alguna obra.
	$effect(() => {
		if (permisosState.loaded) void cargarMisObras();
	});
	const tiposVisibles = $derived(
		permisosState.loaded && misObras.cargado ? TIPOS_TAREO.filter((x) => puedeVerTareo(x.t) || (x.t === 'obra' && tieneObrasAsignadas())) : []
	);
	$effect(() => {
		if (tiposVisibles.length && !tiposVisibles.some((x) => x.t === tareoTipo)) tareoTipo = tiposVisibles[0].t;
	});
	function elegirTareoTipo(t: TareoTipo) {
		tareoTipo = t;
		const q = new URLSearchParams(page.url.searchParams);
		if (t !== 'obra') q.set('tareo', t);
		else q.delete('tareo');
		goto(`?${q.toString()}`, { replaceState: true, keepFocus: true, noScroll: true });
	}
	let personal = $state<Personal[]>([]);
	let idPersonal = $state('');
	let desde = $state(hoy);
	let hasta = $state(hoy);
	let horario = $state<Horario | null>(null);
	let dias = $state<DiaAsistencia[]>([]);
	let cargando = $state(false);

	const trabajador = $derived(personal.find((p) => String(p.id_personal) === idPersonal) ?? null);
	const opciones = $derived(
		personal.map((p) => ({ value: String(p.id_personal), label: `${nombreCompleto(p)} · n.º huellero ${p.pin}`, grupo: p.centro_costo?.nombre ?? 'Sin obra o área' }))
	);
	// ── "Todos los trabajadores" (pedido del usuario, 11/12/2026): la asistencia de todo el personal en las fechas
	// elegidas, día por día y ordenada por obra o área. Solo en "Por trabajador" (Configuración es de uno en uno).
	const TODOS = 'todos';
	const esTodos = $derived(idPersonal === TODOS);
	const opcionesConTodos = $derived([
		{
			value: TODOS,
			label: 'Todos los trabajadores',
			detalle: `Asistencia de los ${personal.length} trabajadores en las fechas elegidas`,
			icono: 'fa-users',
			clase: 'bg-gradient-to-r from-indigo-50 to-violet-50 text-indigo-700 hover:from-indigo-100 hover:to-violet-100 border-b-indigo-100'
		},
		...opciones
	]);
	const CLASE_TODOS = 'h-10 rounded-xl border border-indigo-300 bg-gradient-to-r from-indigo-50 to-violet-50 text-indigo-700 px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-200';
	type FilaTodos = { p: Personal; d: DiaAsistencia; horario: Horario | null; obra: string };
	let todos = $state<{ p: Personal; dias: DiaAsistencia[]; horario: Horario | null }[]>([]);
	type FiltroTodos = 'todos' | 'asistieron' | 'faltas' | 'tardanzas' | 'sin_salida' | 'sin_marcas';
	let filtroTodos = $state<FiltroTodos>('todos');
	let diasAbiertos = $state<Record<string, boolean>>({});
	const obraDe = (p: Personal) => p.centro_costo?.nombre ?? 'Sin obra o área';
	/** Todas las filas trabajador-día del periodo (sin los días fuera de su contrato). */
	const filasTodos = $derived(
		todos.flatMap(({ p, dias: ds, horario: h }) => ds.filter((d) => d.estado !== 'fuera_contrato').map((d): FilaTodos => ({ p, d, horario: h, obra: obraDe(p) })))
	);
	const pasaFiltro = (f: FilaTodos, filtro: FiltroTodos) =>
		filtro === 'todos' ||
		(filtro === 'asistieron' && f.d.marcas.length > 0) ||
		(filtro === 'faltas' && f.d.estado === 'falta') ||
		(filtro === 'tardanzas' && f.d.tardanza > 0) ||
		(filtro === 'sin_salida' && f.d.estado === 'incompleto') ||
		(filtro === 'sin_marcas' && !f.d.marcas.length && f.d.estado !== 'descanso');
	const resumenTodos = $derived({
		trabajadores: todos.length,
		asistieron: filasTodos.filter((f) => pasaFiltro(f, 'asistieron')).length,
		faltas: filasTodos.filter((f) => pasaFiltro(f, 'faltas')).length,
		tardanzas: filasTodos.filter((f) => pasaFiltro(f, 'tardanzas')).length,
		sinSalida: filasTodos.filter((f) => pasaFiltro(f, 'sin_salida')).length,
		sinMarcas: filasTodos.filter((f) => pasaFiltro(f, 'sin_marcas')).length,
		minutos: filasTodos.reduce((t, f) => t + f.d.trabajados, 0),
		extra: filasTodos.reduce((t, f) => t + f.d.extra, 0)
	});
	const FILTROS_TODOS: { id: FiltroTodos; texto: string; n: () => number; clase: string }[] = [
		{ id: 'todos', texto: 'Todos', n: () => filasTodos.length, clase: 'bg-indigo-600 text-white border-indigo-600' },
		{ id: 'asistieron', texto: 'Asistieron', n: () => resumenTodos.asistieron, clase: 'bg-emerald-600 text-white border-emerald-600' },
		{ id: 'faltas', texto: 'Faltas', n: () => resumenTodos.faltas, clase: 'bg-rose-600 text-white border-rose-600' },
		{ id: 'tardanzas', texto: 'Tardanzas', n: () => resumenTodos.tardanzas, clase: 'bg-amber-500 text-white border-amber-500' },
		{ id: 'sin_salida', texto: 'Sin salida', n: () => resumenTodos.sinSalida, clase: 'bg-orange-500 text-white border-orange-500' },
		{ id: 'sin_marcas', texto: 'Sin marcas', n: () => resumenTodos.sinMarcas, clase: 'bg-slate-600 text-white border-slate-600' }
	];
	/** Un bloque por día (el más reciente arriba); dentro, por obra o área y por apellido. */
	const diasTodos = $derived.by(() => {
		const porDia = new Map<string, FilaTodos[]>();
		for (const f of filasTodos) if (pasaFiltro(f, filtroTodos)) porDia.set(f.d.fecha, [...(porDia.get(f.d.fecha) ?? []), f]);
		return [...porDia.entries()]
			.sort(([a], [b]) => b.localeCompare(a))
			.map(([fecha, filas]) => {
				const orden = [...filas].sort((a, b) => a.obra.localeCompare(b.obra, 'es') || nombreCompleto(a.p).localeCompare(nombreCompleto(b.p), 'es'));
				const grupos: { obra: string; filas: FilaTodos[] }[] = [];
				for (const f of orden) {
					if (grupos.at(-1)?.obra !== f.obra) grupos.push({ obra: f.obra, filas: [] });
					grupos.at(-1)!.filas.push(f);
				}
				const todasDelDia = filasTodos.filter((f) => f.d.fecha === fecha);
				return {
					fecha,
					grupos,
					total: filas.length,
					asistieron: todasDelDia.filter((f) => f.d.marcas.length).length,
					esperados: todasDelDia.filter((f) => f.d.estado !== 'descanso').length,
					faltas: todasDelDia.filter((f) => f.d.estado === 'falta').length,
					tardanzas: todasDelDia.filter((f) => f.d.tardanza).length
				};
			});
	});
	const diaAbierto = (fecha: string, i: number) => diasAbiertos[fecha] ?? i === 0;
	const horarioTexto = (f: FilaTodos) =>
		f.d.programado ? `${hhmm(f.d.programado.hora_entrada)}–${hhmm(f.d.programado.hora_salida)}` : esLibre(f.horario) ? 'Libre' : f.horario ? 'Descanso' : 'Sin horario';

	async function cargarTodos() {
		if (desde > hasta) {
			toast.error('La fecha "desde" no puede ser posterior a "hasta".');
			return;
		}
		cargando = true;
		try {
			const idsHorario = [...new Set(personal.map((p) => p.id_horario).filter((x): x is number => x != null))];
			const [marcas, horarios] = await Promise.all([
				getMarcasVarios(supabase, personal.map((p) => p.pin), desde, hasta),
				idsHorario.length
					? supabase.from('horario').select('*, horario_dia(*)').in('id_horario', idsHorario).then(({ data, error }) => {
							if (error) throw error;
							return (data ?? []) as Horario[];
						})
					: Promise.resolve([] as Horario[])
			]);
			const porId = new Map(horarios.map((h) => [h.id_horario, h]));
			todos = personal.map((p) => {
				const h = p.id_horario ? (porId.get(p.id_horario) ?? null) : null;
				return { p, horario: h, dias: calcularAsistencia(marcas.get(p.pin) ?? [], h, desde, hasta, hoy, { ingreso: p.fecha_ingreso, cese: p.fecha_cese }) };
			});
			diasAbiertos = {};
		} catch (err) {
			toast.error(`No se pudo cargar la asistencia de todos los trabajadores. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	const resumen = $derived(resumirAsistencia(dias));
	const programados = $derived(minutosProgramados(dias));
	/** Más reciente primero. */
	const filas = $derived([...dias].reverse());

	// ── Vista calendario (por defecto) o lista ──
	let vista = $state<'calendario' | 'lista'>('calendario');
	let fechaElegida = $state<string | null>(null);
	const porFecha = $derived(new Map(dias.map((d) => [d.fecha, d])));
	/** Un bloque por mes del periodo (el más reciente arriba), cada uno con sus semanas de lunes a domingo;
	 * null = día de otro mes. */
	const meses = $derived.by(() => {
		if (desde > hasta) return [];
		const lista: { ym: string; titulo: string; semanas: (string | null)[][]; resumen: ReturnType<typeof resumirAsistencia> }[] = [];
		for (let ym = desde.slice(0, 7); ym <= hasta.slice(0, 7); ym = sumarDias(`${ym}-28`, 4).slice(0, 7)) {
			const primero = `${ym}-01`;
			const ultimo = finDeMes(primero);
			const semanas: (string | null)[][] = [];
			for (let lunes = lunesDe(primero); lunes <= ultimo; lunes = sumarDias(lunes, 7))
				semanas.push(Array.from({ length: 7 }, (_, i) => (sumarDias(lunes, i).startsWith(ym) ? sumarDias(lunes, i) : null)));
			const titulo = new Date(`${primero}T00:00:00`).toLocaleDateString('es-PE', { month: 'long', year: 'numeric' });
			lista.push({ ym, titulo: titulo.charAt(0).toUpperCase() + titulo.slice(1), semanas, resumen: resumirAsistencia(dias.filter((d) => d.fecha.startsWith(ym))) });
		}
		return lista.reverse();
	});
	const diaElegido = $derived(fechaElegida ? (porFecha.get(fechaElegida) ?? null) : null);
	/** Estados presentes en el periodo, para la leyenda. */
	const estadosPresentes = $derived([...new Set(dias.map((d) => d.estado))]);

	// ── Periodos rápidos ──
	const lunesDe = (f: string) => sumarDias(f, 1 - diaSemana(f));
	const finDeMes = (f: string) => sumarDias(`${sumarDias(`${f.slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1);
	const PERIODOS: { id: string; texto: string; rango: () => [string, string] }[] = [
		{ id: 'semana', texto: 'Esta semana', rango: () => [lunesDe(hoy), sumarDias(lunesDe(hoy), 6)] },
		{ id: 'semana_ant', texto: 'Semana anterior', rango: () => [sumarDias(lunesDe(hoy), -7), sumarDias(lunesDe(hoy), -1)] },
		{
			id: 'quincena',
			texto: 'Esta quincena',
			rango: () => (Number(hoy.slice(8)) <= 15 ? [`${hoy.slice(0, 7)}-01`, `${hoy.slice(0, 7)}-15`] : [`${hoy.slice(0, 7)}-16`, finDeMes(hoy)])
		},
		{ id: 'mes', texto: 'Este mes', rango: () => [`${hoy.slice(0, 7)}-01`, finDeMes(hoy)] },
		{
			id: 'mes_ant',
			texto: 'Mes anterior',
			rango: () => {
				const fin = sumarDias(`${hoy.slice(0, 7)}-01`, -1);
				return [`${fin.slice(0, 7)}-01`, fin];
			}
		}
	];
	const periodoActivo = $derived(PERIODOS.find((p) => p.rango()[0] === desde && p.rango()[1] === hasta)?.id ?? null);

	function usarPeriodo(id: string) {
		[desde, hasta] = PERIODOS.find((p) => p.id === id)!.rango();
		cargar();
	}

	/** El periodo inicial sigue cada cuánto se le paga. */
	function periodoPorDefecto(p: Personal) {
		usarPeriodo(p.periodicidad_pago === 'mensual' ? 'mes' : p.periodicidad_pago === 'quincenal' ? 'quincena' : 'semana');
	}

	function elegirTrabajador(v: string) {
		idPersonal = v;
		const q = new URLSearchParams(page.url.searchParams);
		if (v) q.set('p', v);
		else q.delete('p');
		goto(`?${q.toString()}`, { replaceState: true, keepFocus: true, noScroll: true });
		if (v === TODOS) {
			// Conserva las fechas elegidas (por defecto, hoy).
			if (tab === 'config') idPersonal = '';
			else cargarTodos();
			return;
		}
		const p = personal.find((x) => String(x.id_personal) === v);
		if (p) periodoPorDefecto(p);
		else dias = [];
	}

	async function cargar() {
		if (esTodos) return cargarTodos();
		const p = trabajador;
		if (!p) return;
		if (desde > hasta) {
			toast.error('La fecha "desde" no puede ser posterior a "hasta".');
			return;
		}
		cargando = true;
		fechaElegida = null;
		try {
			const [marcas, h] = await Promise.all([
				getMarcas(supabase, p.pin, desde, hasta),
				p.id_horario
					? supabase.from('horario').select('*, horario_dia(*)').eq('id_horario', p.id_horario).single().then(({ data, error }) => {
							if (error) throw error;
							return data as Horario;
						})
					: Promise.resolve(null)
			]);
			horario = h;
			dias = calcularAsistencia(marcas, h, desde, hasta, hoy, { ingreso: p.fecha_ingreso, cese: p.fecha_cese });
		} catch (err) {
			toast.error(`No se pudo cargar la asistencia. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}

	/** Tras guardar la configuración: se relee el personal (horario, huelleros) y su asistencia. */
	async function recargarPersonal() {
		try {
			personal = await getPersonal(supabase);
			await cargar();
		} catch (err) {
			toast.error(`No se pudo recargar el personal. ${describeError(err)}`);
		}
	}

	onMount(async () => {
		try {
			personal = await getPersonal(supabase);
		} catch (err) {
			toast.error(`No se pudo cargar el personal. ${describeError(err)}`);
			return;
		}
		const inicial = page.url.searchParams.get('p');
		if (inicial && (inicial === TODOS || personal.some((p) => String(p.id_personal) === inicial))) elegirTrabajador(inicial);
	});

	const fechaCorta = (f: string) => new Date(`${f}T00:00:00`).toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit' });
	const libre = $derived(esLibre(horario));
	const programadoTexto = (d: DiaAsistencia) =>
		d.programado ? `${hhmm(d.programado.hora_entrada)}–${hhmm(d.programado.hora_salida)}` : libre ? 'Libre' : horario ? 'Descanso' : '—';
	/** Horario libre: "08:00–12:00 · 14:00–18:00" (una marca sin pareja queda "14:00–…"). */
	const tramos = (d: DiaAsistencia) =>
		d.marcas
			.filter((_, i) => i % 2 === 0)
			.map((m, k) => `${reloj(m.minuto)}–${d.marcas[k * 2 + 1] ? reloj(d.marcas[k * 2 + 1].minuto) : '…'}`)
			.join(' · ');
	const diasTrabajados = $derived(dias.filter((d) => d.trabajados > 0).length);

	const columnas = [
		{ label: 'Día' },
		{ label: 'Horario' },
		{ label: 'Entrada' },
		{ label: 'Salida' },
		{ label: 'Horas trabajadas' },
		{ label: 'Tardanza' },
		{ label: 'Horas extra' },
		{ label: 'Estado' },
		{ label: 'Marcas' }
	];
</script>

<svelte:head>
	<title>Asistencia | Personal y Asistencia - Construni ERP</title>
</svelte:head>

{#snippet estado(d: DiaAsistencia)}
	<span class={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${ESTADOS_DIA[d.estado].clase}`}>{ESTADOS_DIA[d.estado].texto}</span>
	{#if d.salidaAnticipada && d.estado !== 'incompleto'}
		<span class="text-[11px] font-medium px-2 py-0.5 rounded-md border bg-orange-50 text-orange-700 border-orange-200" title="Marcó la salida antes de la hora">Salió {duracion(d.salidaAnticipada)} antes</span>
	{/if}
{/snippet}

{#snippet marcasDelDia(d: DiaAsistencia)}
	<span class="text-xs text-slate-500" title={d.marcas.map((m) => `${reloj(m.minuto)} · ${m.huellero}`).join('\n')}>
		{d.marcas.map((m) => reloj(m.minuto)).join(' · ') || '—'}
	</span>
{/snippet}

{#snippet dato(titulo: string, valor: string, color = 'text-slate-800')}
	<span class="text-slate-500 whitespace-nowrap">{titulo} <b class={`font-semibold ${color}`}>{valor}</b></span>
{/snippet}

{#snippet detalleDia(d: DiaAsistencia)}
	<div class="mt-2 border border-blue-100 bg-blue-50/30 rounded-xl p-4 flex flex-col gap-3" transition:fade={{ duration: 150 }}>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<span class="font-semibold text-slate-800">{DIAS_SEMANA[d.dia - 1]} {fechaCorta(d.fecha)}{d.fecha === hoy ? ' · hoy' : ''}</span>
			<div class="flex flex-wrap gap-1">{@render estado(d)}</div>
		</div>
		<div class="grid grid-cols-2 sm:grid-cols-6 gap-3 text-sm">
			<div><div class="text-[11px] text-slate-400">Horario</div><div class="text-slate-700">{programadoTexto(d)}</div></div>
			<div><div class="text-[11px] text-slate-400">Entrada</div><div class={`font-mono ${d.tardanza ? 'text-amber-700 font-semibold' : 'text-slate-700'}`}>{reloj(d.entrada) || '—'}</div></div>
			<div><div class="text-[11px] text-slate-400">Salida</div><div class="font-mono text-slate-700">{reloj(d.salida) || '—'}</div></div>
			<div><div class="text-[11px] text-slate-400">Horas trabajadas</div><div class="text-slate-700">{duracion(d.trabajados)}</div></div>
			{#if libre}
				<div class="col-span-2"><div class="text-[11px] text-slate-400">Tramos</div><div class="font-mono text-slate-700">{tramos(d) || '—'}</div></div>
			{:else}
				<div><div class="text-[11px] text-slate-400">Tardanza</div><div class={d.tardanza ? 'text-amber-700' : 'text-slate-400'}>{duracion(d.tardanza)}</div></div>
				<div><div class="text-[11px] text-slate-400">Horas extra</div><div class={d.extra ? 'text-violet-700' : 'text-slate-400'}>{duracion(d.extra)}</div></div>
			{/if}
		</div>
		<div class="text-xs text-slate-500">
			<span class="font-medium text-slate-600">Marcas:</span>
			{d.marcas.map((m) => `${reloj(m.minuto)} (${m.huellero})`).join(' · ') || 'ninguna'}
		</div>
	</div>
{/snippet}

{#snippet vistaTodos()}
	<div class="rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50 via-white to-violet-50 shadow-sm px-4 py-3 flex flex-col gap-3">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<span class="flex items-center gap-2 font-bold text-indigo-800"><i class="fas fa-users"></i> Todos los trabajadores</span>
			<span class="text-xs text-indigo-700/80">{fechaCorta(desde)} – {fechaCorta(hasta)}{hasta > hoy ? ' · hasta hoy' : ''}</span>
		</div>
		<div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
			{#each [
				{ t: 'Trabajadores', v: `${resumenTodos.trabajadores}`, c: 'text-indigo-700' },
				{ t: 'Asistencias', v: `${resumenTodos.asistieron}`, c: 'text-emerald-700' },
				{ t: 'Faltas', v: `${resumenTodos.faltas}`, c: resumenTodos.faltas ? 'text-rose-600' : 'text-slate-400' },
				{ t: 'Tardanzas', v: `${resumenTodos.tardanzas}`, c: resumenTodos.tardanzas ? 'text-amber-600' : 'text-slate-400' },
				{ t: 'Sin salida', v: `${resumenTodos.sinSalida}`, c: resumenTodos.sinSalida ? 'text-orange-600' : 'text-slate-400' },
				{ t: 'Horas trabajadas', v: duracion(resumenTodos.minutos), c: 'text-teal-700' },
				{ t: 'Horas extra', v: duracion(resumenTodos.extra), c: resumenTodos.extra ? 'text-violet-700' : 'text-slate-400' }
			] as k}
				<div class="rounded-xl bg-white/80 border border-indigo-100 px-3 py-2">
					<div class="text-[11px] text-slate-500">{k.t}</div>
					<div class={`text-lg font-bold ${k.c}`}>{k.v}</div>
				</div>
			{/each}
		</div>
		<div class="flex flex-wrap gap-2">
			{#each FILTROS_TODOS as f}
				<button type="button" onclick={() => (filtroTodos = f.id)} class={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${filtroTodos === f.id ? f.clase : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
					{f.texto} <span class="opacity-80">({f.n()})</span>
				</button>
			{/each}
		</div>
	</div>

	{#if cargando}
		<div class="flex items-center justify-center py-16 text-slate-400 gap-3">
			<i class="fas fa-spinner fa-spin text-xl text-indigo-500"></i>
			<span class="text-sm font-medium">Cargando la asistencia de todos los trabajadores...</span>
		</div>
	{:else if !diasTodos.length}
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm py-12 text-center text-sm text-slate-400">
			{desde > hoy ? 'El periodo aún no empieza.' : filtroTodos === 'todos' ? 'No hay trabajadores con días en este periodo.' : 'Nadie cumple ese filtro en el periodo.'}
		</div>
	{:else}
		{#each diasTodos as dia, i (dia.fecha)}
			{@const abierto = diaAbierto(dia.fecha, i)}
			<section class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
				<button type="button" onclick={() => (diasAbiertos = { ...diasAbiertos, [dia.fecha]: !abierto })} class="w-full flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-slate-50/70">
					<span class="flex items-center gap-2 font-bold text-slate-800">
						<i class={`fas fa-chevron-${abierto ? 'down' : 'right'} text-xs text-slate-400 w-3`}></i>
						{DIAS_SEMANA[diaSemana(dia.fecha) - 1]} {fechaCorta(dia.fecha)}
						{#if dia.fecha === hoy}<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">hoy</span>{/if}
					</span>
					<span class="flex flex-wrap gap-x-4 gap-y-1 text-xs">
						{@render dato('Asistieron', `${dia.asistieron} de ${dia.esperados}`, 'text-emerald-700')}
						{@render dato('Faltas', `${dia.faltas}`, dia.faltas ? 'text-rose-600' : undefined)}
						{@render dato('Tardanzas', `${dia.tardanzas}`, dia.tardanzas ? 'text-amber-600' : undefined)}
					</span>
				</button>
				{#if abierto}
					<!-- Escritorio: tabla -->
					<div class="hidden md:block border-t border-slate-100 overflow-x-auto">
						<table class="w-full text-sm">
							<thead class="bg-slate-50 text-xs text-slate-500 [&_th]:whitespace-nowrap [&_th]:font-semibold">
								<tr>
									<th class="px-4 py-2 text-left">Trabajador</th>
									<th class="px-3 py-2 text-left">Horario</th>
									<th class="px-3 py-2 text-left">Entrada</th>
									<th class="px-3 py-2 text-left">Salida</th>
									<th class="px-3 py-2 text-left">Horas</th>
									<th class="px-3 py-2 text-left">Tardanza</th>
									<th class="px-3 py-2 text-left">Extra</th>
									<th class="px-3 py-2 text-left">Estado</th>
								</tr>
							</thead>
							<tbody>
								{#each dia.grupos as g (g.obra)}
									<tr><td colspan="8" class="px-4 py-1.5 bg-indigo-50/60 border-y border-indigo-100 text-[11px] font-extrabold uppercase tracking-wide text-indigo-800 [overflow-wrap:anywhere]">{g.obra} <span class="font-semibold text-indigo-500 normal-case">· {g.filas.length}</span></td></tr>
									{#each g.filas as f (f.p.id_personal)}
										<tr class="border-b border-slate-100 last:border-b-0 hover:bg-slate-50/60">
											<td class="px-4 py-2">
												<button type="button" onclick={() => elegirTrabajador(String(f.p.id_personal))} class="text-left font-medium text-slate-800 hover:text-blue-700 hover:underline" title="Ver su asistencia">{nombreCompleto(f.p)}</button>
												<div class="text-[11px] text-slate-400">N.º huellero {f.p.pin}</div>
											</td>
											<td class="px-3 py-2 text-slate-500 whitespace-nowrap">{horarioTexto(f)}</td>
											<td class={`px-3 py-2 font-mono ${f.d.tardanza ? 'text-amber-700 font-semibold' : 'text-slate-700'}`}>{reloj(f.d.entrada) || '—'}</td>
											<td class="px-3 py-2 font-mono text-slate-700">{reloj(f.d.salida) || '—'}</td>
											<td class="px-3 py-2 text-slate-700 whitespace-nowrap">{duracion(f.d.trabajados)}</td>
											<td class={`px-3 py-2 whitespace-nowrap ${f.d.tardanza ? 'text-amber-700' : 'text-slate-300'}`}>{duracion(f.d.tardanza)}</td>
											<td class={`px-3 py-2 whitespace-nowrap ${f.d.extra ? 'text-violet-700' : 'text-slate-300'}`}>{duracion(f.d.extra)}</td>
											<td class="px-3 py-2"><div class="flex flex-wrap gap-1">{@render estado(f.d)}</div></td>
										</tr>
									{/each}
								{/each}
							</tbody>
						</table>
					</div>
					<!-- Celular: tarjetas -->
					<div class="md:hidden border-t border-slate-100 flex flex-col">
						{#each dia.grupos as g (g.obra)}
							<div class="px-4 py-1.5 bg-indigo-50/60 border-b border-indigo-100 text-[11px] font-extrabold uppercase tracking-wide text-indigo-800 [overflow-wrap:anywhere]">{g.obra} · {g.filas.length}</div>
							{#each g.filas as f (f.p.id_personal)}
								<button type="button" onclick={() => elegirTrabajador(String(f.p.id_personal))} class="px-4 py-3 border-b border-slate-100 text-left flex flex-col gap-1.5">
									<div class="flex items-start justify-between gap-2">
										<span class="font-semibold text-slate-800 min-w-0 [overflow-wrap:anywhere]">{nombreCompleto(f.p)}</span>
										<div class="flex flex-wrap justify-end gap-1 shrink-0">{@render estado(f.d)}</div>
									</div>
									<div class="grid grid-cols-3 gap-2 text-sm">
										<div><div class="text-[11px] text-slate-400">Entrada</div><div class={`font-mono ${f.d.tardanza ? 'text-amber-700 font-semibold' : 'text-slate-700'}`}>{reloj(f.d.entrada) || '—'}</div></div>
										<div><div class="text-[11px] text-slate-400">Salida</div><div class="font-mono text-slate-700">{reloj(f.d.salida) || '—'}</div></div>
										<div><div class="text-[11px] text-slate-400">Horas</div><div class="text-slate-700">{duracion(f.d.trabajados)}</div></div>
									</div>
									<span class="text-xs text-slate-500">Horario: {horarioTexto(f)}{f.d.extra ? ` · Extra ${duracion(f.d.extra)}` : ''}</span>
								</button>
							{/each}
						{/each}
					</div>
				{/if}
			</section>
		{/each}
		<span class="text-xs text-slate-400 px-1">Toca el nombre de un trabajador para ver su asistencia completa. No se muestran los días fuera de su contrato.</span>
	{/if}
{/snippet}

<div class="flex flex-col md:h-[calc(100vh-80px)] md:overflow-hidden bg-slate-50/50">
	<div class="flex-shrink-0 px-4 sm:px-6 py-5 border-b border-slate-100 bg-white">
		<span class="font-bold text-slate-800 text-2xl">Asistencia</span>
		<p class="text-sm text-slate-500 mt-1">
			{tab === 'tareo'
				? 'Tareo: revisa la asistencia de cada trabajador; su jefe inmediato lo aprueba y lo aprobado se envía a Cuentas por Pagar.'
				: tab === 'config'
					? 'Elige un trabajador para configurar su horario, cómo registra su asistencia y en qué huelleros marca.'
					: 'Elige un trabajador y el periodo: verás cada día con su entrada, salida, horas, tardanzas y horas extra según su horario.'}
		</p>
		<div class="mt-3 -mb-5 flex gap-1" role="tablist">
			{#if !soloTareo}
			<button role="tab" aria-selected={tab === 'trabajador'} onclick={() => elegirTab('trabajador')} class={`px-4 py-2 text-sm font-semibold border-b-2 ${tab === 'trabajador' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}><i class="fas fa-user-clock mr-1"></i> Por trabajador</button>
			<button role="tab" aria-selected={tab === 'config'} onclick={() => elegirTab('config')} class={`px-4 py-2 text-sm font-semibold border-b-2 ${tab === 'config' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}><i class="fas fa-sliders mr-1"></i> Configuración</button>
			{/if}
			<button role="tab" aria-selected={tab === 'tareo'} onclick={() => elegirTab('tareo')} class={`px-4 py-2 text-sm font-semibold border-b-2 ${tab === 'tareo' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}><i class="fas fa-helmet-safety mr-1"></i> Tareo</button>
		</div>
	</div>

	<div class="flex-1 overflow-y-auto p-4 sm:p-6">
		{#if tab === 'tareo'}
		<div class="max-w-[1400px] mx-auto flex flex-col gap-4">
			<div class="flex gap-6 border-b border-slate-200" role="tablist" aria-label="Tipo de tareo">
				{#each tiposVisibles as x (x.t)}
					<button role="tab" aria-selected={tareoTipo === x.t} onclick={() => elegirTareoTipo(x.t)} class={`px-2 pb-2 text-lg font-bold border-b-[3px] -mb-px ${tareoTipo === x.t ? 'border-orange-500 text-orange-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>{x.label}</button>
				{/each}
			</div>
			{#if !permisosState.loaded || !misObras.cargado}
				<p class="py-8 text-center text-sm text-slate-400">Cargando…</p>
			{:else if !tiposVisibles.length}
				<p class="py-8 text-center text-sm text-slate-500">Tu rol no tiene acceso al tareo. Pide a un administrador que te marque «Tareo: ver» en Roles y Permisos.</p>
			{:else if tareoTipo === 'obra'}<TareoSemanal />{:else}{#key tareoTipo}<TareoConsultoria ambito={tareoTipo} />{/key}{/if}
		</div>
		{:else if tab === 'config'}
		<div class="max-w-[1000px] mx-auto flex flex-col gap-4">
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-1.5">
				<label for="trabajador_cfg" class="text-sm font-medium text-slate-700">Trabajador</label>
				<SelectConSaldo id="trabajador_cfg" value={idPersonal} options={opciones} placeholder="Busca por nombre o código" encabezadoNombre="Trabajador" onchange={elegirTrabajador} />
			</div>
			{#if trabajador}
				<ConfiguracionAsistencia {trabajador} onSaved={recargarPersonal} />
			{:else}
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm py-16 flex flex-col items-center gap-2 text-slate-400">
					<i class="fas fa-sliders text-3xl"></i>
					<span class="text-sm">Elige un trabajador para configurar su asistencia.</span>
				</div>
			{/if}
		</div>
		{:else}
		<div class="max-w-[1200px] mx-auto flex flex-col gap-4">
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-4 items-end">
				<div class="flex flex-col gap-1.5 min-w-0">
					<label for="trabajador" class="text-sm font-medium text-slate-700">Trabajador</label>
					<SelectConSaldo id="trabajador" value={idPersonal} options={opcionesConTodos} placeholder="Busca por nombre o código" encabezadoNombre="Trabajador" claseBoton={esTodos ? CLASE_TODOS : undefined} onchange={elegirTrabajador} />
				</div>
				<div class="flex flex-wrap items-end gap-3">
					<div class="flex flex-col gap-1.5">
						<label for="desde" class="text-sm font-medium text-slate-700">Desde</label>
						<input id="desde" type="date" bind:value={desde} onchange={cargar} disabled={!trabajador && !esTodos} class="px-3 py-2 border border-slate-200 rounded-xl text-sm disabled:bg-slate-50" />
					</div>
					<div class="flex flex-col gap-1.5">
						<label for="hasta" class="text-sm font-medium text-slate-700">Hasta</label>
						<input id="hasta" type="date" bind:value={hasta} onchange={cargar} disabled={!trabajador && !esTodos} class="px-3 py-2 border border-slate-200 rounded-xl text-sm disabled:bg-slate-50" />
					</div>
				</div>
				<div class="lg:col-span-2 flex flex-wrap gap-2">
					{#each PERIODOS as p}
						<button
							onclick={() => usarPeriodo(p.id)}
							disabled={!trabajador && !esTodos}
							class={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 ${periodoActivo === p.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
						>
							{p.texto}
						</button>
					{/each}
				</div>
			</div>

			{#if esTodos}
				{@render vistaTodos()}
			{:else if !trabajador}
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm py-16 flex flex-col items-center gap-2 text-slate-400">
					<i class="fas fa-calendar-check text-3xl"></i>
					<span class="text-sm">Elige un trabajador para ver su asistencia.</span>
				</div>
			{:else}
				<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600 px-1">
					<span class="font-semibold text-slate-800">{nombreCompleto(trabajador)}</span>
					<span>N.º en huellero {trabajador.pin}</span>
					{#if trabajador.centro_costo}<span class="[overflow-wrap:anywhere]">{trabajador.centro_costo.nombre}</span>{/if}
					{#if libre && horario}
						<span>Horario: {horario.nombre} · <span class="text-teal-700 font-medium">libre, por horas</span> (se suman las horas entre sus marcas de cada día)</span>
					{:else if horario}
						<span>Horario: {horario.nombre} · {resumenHorario(horario)} · tolerancia {horario.tolerancia_min} min</span>
					{:else}
						<span class="text-amber-700"><i class="fas fa-triangle-exclamation"></i> Sin horario: no se calculan tardanzas, faltas ni horas extra. <button type="button" onclick={() => elegirTab('config')} class="underline font-medium">Asígnale uno en Configuración</button>.</span>
					{/if}
				</div>

				<div class="bg-white border border-slate-100 rounded-xl shadow-sm px-4 py-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
					{#if libre}
						{@render dato('Días trabajados', `${resumen.asistidos}`)}
						{@render dato('Horas trabajadas', duracion(resumen.minutosTrabajados), 'text-teal-700')}
						{@render dato('Promedio por día', diasTrabajados ? duracion(Math.round(resumen.minutosTrabajados / diasTrabajados)) : '—')}
						{#if resumen.incompletos}{@render dato('Sin salida', `${resumen.incompletos}`, 'text-orange-600')}{/if}
					{:else}
						{@render dato('Asistió', horario ? `${resumen.asistidos} de ${resumen.laborables} días` : `${resumen.asistidos} días`)}
						{@render dato('Faltas', `${resumen.faltas}`, resumen.faltas ? 'text-rose-600' : undefined)}
						{#if resumen.incompletos}{@render dato('Sin salida', `${resumen.incompletos}`, 'text-orange-600')}{/if}
						{@render dato('Tardanzas', resumen.tardanzas ? `${resumen.tardanzas} · ${duracion(resumen.minutosTardanza)}` : '0', resumen.tardanzas ? 'text-amber-600' : undefined)}
						{@render dato('Horas', horario ? `${duracion(resumen.minutosTrabajados)} de ${duracion(programados)}` : duracion(resumen.minutosTrabajados))}
						{@render dato('Extra', duracion(resumen.minutosExtra), resumen.minutosExtra ? 'text-violet-600' : undefined)}
					{/if}
					<span class="text-xs text-slate-400 whitespace-nowrap sm:ml-auto">{fechaCorta(desde)} – {fechaCorta(hasta)}{hasta > hoy ? ' · hasta hoy' : ''}</span>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 px-1">
						{#each estadosPresentes as e}
							<span class="flex items-center gap-1.5"><span class={`w-2.5 h-2.5 rounded-full ${ESTADOS_DIA[e].punto}`}></span>{ESTADOS_DIA[e].texto}</span>
						{/each}
					</div>
					<div class="flex rounded-xl border border-slate-200 bg-white p-0.5 text-sm">
						<button onclick={() => (vista = 'calendario')} class={`px-3 py-1.5 rounded-lg flex items-center gap-2 ${vista === 'calendario' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}><i class="fas fa-calendar-days"></i> Calendario</button>
						<button onclick={() => (vista = 'lista')} class={`px-3 py-1.5 rounded-lg flex items-center gap-2 ${vista === 'lista' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}><i class="fas fa-list"></i> Lista</button>
					</div>
				</div>

				<div class={vista === 'calendario' && !cargando ? 'flex flex-col gap-4' : 'bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden'}>
					{#if cargando}
						<div class="flex items-center justify-center py-16 text-slate-400 gap-3">
							<i class="fas fa-spinner fa-spin text-xl text-blue-500"></i>
							<span class="text-sm font-medium">Cargando asistencia...</span>
						</div>
					{:else if vista === 'calendario'}
						{#each meses as mes (mes.ym)}
							<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-2 sm:p-4 flex flex-col gap-1 sm:gap-2">
								<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1 pb-1">
									<h3 class="text-base font-bold text-slate-800">{mes.titulo}</h3>
									{#if mes.resumen.asistidos || mes.resumen.faltas || mes.resumen.tardanzas}
										<div class="flex flex-wrap gap-x-4 text-xs">
											{@render dato(libre ? 'Días trabajados' : 'Asistió', `${mes.resumen.asistidos}`)}
											{#if !libre}
												{@render dato('Faltas', `${mes.resumen.faltas}`, mes.resumen.faltas ? 'text-rose-600' : undefined)}
												{@render dato('Tardanzas', `${mes.resumen.tardanzas}`, mes.resumen.tardanzas ? 'text-amber-600' : undefined)}
											{/if}
											{@render dato('Horas', duracion(mes.resumen.minutosTrabajados))}
										</div>
									{/if}
								</div>
								<div class="grid grid-cols-7 gap-1 sm:gap-2">
									{#each DIAS_SEMANA as nombre}
										<div class="text-center text-[11px] sm:text-xs font-semibold text-slate-500 py-1"><span class="sm:hidden">{nombre.slice(0, 2)}</span><span class="hidden sm:inline">{nombre}</span></div>
									{/each}
								</div>
								{#each mes.semanas as semana}
									<div class="grid grid-cols-7 gap-1 sm:gap-2">
										{#each semana as fecha}
											{@const d = fecha ? porFecha.get(fecha) : undefined}
											{#if !fecha}
												<!-- Día de otro mes: hueco. -->
												<div></div>
											{:else if !d}
												<!-- Fuera del periodo o todavía no llega (después de hoy). -->
												<div class="min-h-12 sm:min-h-24 rounded-lg sm:rounded-xl border border-dashed border-slate-100 p-1.5 sm:p-2">
													<span class="text-xs sm:text-sm font-semibold text-slate-300">{Number(fecha.slice(8))}</span>
												</div>
											{:else}
												<button
													onclick={() => (fechaElegida = fechaElegida === fecha ? null : fecha)}
													title={`${DIAS_SEMANA[d.dia - 1]} ${fechaCorta(fecha)} · ${ESTADOS_DIA[d.estado].texto}`}
													class={`min-h-12 sm:min-h-24 min-w-0 rounded-lg sm:rounded-xl border p-1.5 sm:p-2 flex flex-col items-stretch gap-0.5 sm:gap-1 text-left transition-shadow hover:shadow-md ${ESTADOS_DIA[d.estado].celda} ${fechaElegida === fecha ? 'ring-2 ring-blue-500' : fecha === hoy ? 'ring-2 ring-blue-200' : ''}`}
												>
													<div class="flex items-center justify-between gap-1 min-w-0">
														<span class="text-xs sm:text-sm font-bold text-slate-700">{Number(fecha.slice(8))}</span>
														<span class={`w-2 h-2 rounded-full shrink-0 sm:hidden ${ESTADOS_DIA[d.estado].punto}`}></span>
														<span class={`hidden sm:inline text-[10px] font-bold px-1.5 py-0.5 rounded border truncate ${ESTADOS_DIA[d.estado].clase}`}>{ESTADOS_DIA[d.estado].texto}</span>
													</div>
													{#if d.entrada != null}
														<span class="font-mono text-[10px] sm:text-xs text-slate-700 truncate">{reloj(d.entrada)}<span class="hidden sm:inline">{d.salida != null ? ` → ${reloj(d.salida)}` : ''}</span></span>
													{/if}
													<span class="hidden sm:block text-[11px] text-slate-400 truncate">{programadoTexto(d)}</span>
													{#if d.trabajados}<span class="hidden sm:block text-[11px] text-slate-600 truncate">{duracion(d.trabajados)}</span>{/if}
													{#if d.tardanza}<span class="hidden sm:block text-[11px] text-amber-700 truncate">Tarde {duracion(d.tardanza)}</span>{/if}
													{#if d.extra}<span class="hidden sm:block text-[11px] text-violet-700 truncate">Extra {duracion(d.extra)}</span>{/if}
												</button>
											{/if}
										{/each}
									</div>
								{/each}
								{#if diaElegido && diaElegido.fecha.startsWith(mes.ym)}
									{@render detalleDia(diaElegido)}
								{/if}
							</section>
						{/each}
					{:else}
						<ResponsiveDataView items={filas} keyField="fecha" columns={columnas} emptyMessage={desde > hoy ? 'El periodo aún no empieza.' : 'No hay días en este periodo.'}>
							{#snippet row(d: DiaAsistencia)}
								<td class="px-5 py-3">
									<div class="font-medium text-slate-800">{DIAS_SEMANA[d.dia - 1]}</div>
									<div class="text-xs text-slate-400">{fechaCorta(d.fecha)}{d.fecha === hoy ? ' · hoy' : ''}</div>
								</td>
								<td class="px-5 py-3 text-slate-500">{programadoTexto(d)}</td>
								<td class={`px-5 py-3 font-mono ${d.tardanza ? 'text-amber-700 font-semibold' : 'text-slate-700'}`}>{reloj(d.entrada) || '—'}</td>
								<td class="px-5 py-3 font-mono text-slate-700">{reloj(d.salida) || '—'}</td>
								<td class="px-5 py-3 text-slate-700">{duracion(d.trabajados)}</td>
								<td class={`px-5 py-3 ${d.tardanza ? 'text-amber-700' : 'text-slate-300'}`}>{duracion(d.tardanza)}</td>
								<td class={`px-5 py-3 ${d.extra ? 'text-violet-700' : 'text-slate-300'}`}>{duracion(d.extra)}</td>
								<td class="px-5 py-3"><div class="flex flex-wrap gap-1">{@render estado(d)}</div></td>
								<td class="px-5 py-3">{@render marcasDelDia(d)}</td>
							{/snippet}
							{#snippet card(d: DiaAsistencia)}
								<div class="p-4 flex flex-col gap-2">
									<div class="flex items-center justify-between gap-2">
										<span class="font-semibold text-slate-800">{DIAS_SEMANA[d.dia - 1]} {fechaCorta(d.fecha)}{d.fecha === hoy ? ' · hoy' : ''}</span>
										<div class="flex flex-wrap justify-end gap-1">{@render estado(d)}</div>
									</div>
									<div class="grid grid-cols-3 gap-2 text-sm">
										<div><div class="text-[11px] text-slate-400">Entrada</div><div class={`font-mono ${d.tardanza ? 'text-amber-700 font-semibold' : 'text-slate-700'}`}>{reloj(d.entrada) || '—'}</div></div>
										<div><div class="text-[11px] text-slate-400">Salida</div><div class="font-mono text-slate-700">{reloj(d.salida) || '—'}</div></div>
										<div><div class="text-[11px] text-slate-400">Horas</div><div class="text-slate-700">{duracion(d.trabajados)}</div></div>
									</div>
									<div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
										<span>Horario: {programadoTexto(d)}</span>
										{#if d.tardanza}<span class="text-amber-700">Tardanza {duracion(d.tardanza)}</span>{/if}
										{#if d.extra}<span class="text-violet-700">Extra {duracion(d.extra)}</span>{/if}
									</div>
									{#if d.marcas.length}<div>{@render marcasDelDia(d)}</div>{/if}
								</div>
							{/snippet}
						</ResponsiveDataView>
					{/if}
				</div>
			{/if}
		</div>
		{/if}
	</div>
</div>
