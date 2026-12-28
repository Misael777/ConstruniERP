<script lang="ts">
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	/**
	 * Recursos Humanos → Subcontratistas (diseño de la clienta, 18/12/2026). Datos: rrhh_subcontratista (+ proveedor),
	 * rrhh_subcontrato, rrhh_valorizacion, rrhh_subcontratista_evaluacion, rrhh_subcontrato_incidencia y
	 * rrhh_subcontratista_documento (migración 20261218100000). Los filtros se aplican a todas las pestañas.
	 * Dar de baja / Ver eliminados / eliminar permanente: skill dar-de-baja-pattern.
	 * Valorizaciones: quien ve el módulo las registra; aprobar, observar, pagar y eliminar es de aprobar_subcontratistas.
	 * Los montos en soles y en dólares se muestran por separado (nunca se suman).
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, isAdmin, permisosState } from '$lib/stores/permisos.svelte';
	import { verifyAdminCredentials } from '$lib/shared/adminAuth';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import AdminConfirmModal from '$lib/shared/components/AdminConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import SubcontratistaModal from '$lib/modules/rrhh/components/subcontratistas/SubcontratistaModal.svelte';
	import ValorizacionModal from '$lib/modules/rrhh/components/subcontratistas/ValorizacionModal.svelte';
	import ObservarModal from '$lib/modules/rrhh/components/subcontratistas/ObservarModal.svelte';
	import PagoModal from '$lib/modules/rrhh/components/subcontratistas/PagoModal.svelte';
	import EvaluacionSubModal from '$lib/modules/rrhh/components/subcontratistas/EvaluacionSubModal.svelte';
	import IncidenciaModal from '$lib/modules/rrhh/components/subcontratistas/IncidenciaModal.svelte';
	import DocumentoModal from '$lib/modules/rrhh/components/subcontratistas/DocumentoModal.svelte';
	import MapaSubcontratistas, { type EstadoMapa, type NodoMapa } from '$lib/modules/rrhh/components/subcontratistas/MapaSubcontratistas.svelte';
	import TransaccionModal from '$lib/modules/transacciones/components/TransaccionModal.svelte';
	import {
		construirPayloadTransaccionPorPago,
		getCentroCostoOptions,
		getCentroCostoOptionsExternos,
		getCentroCostoOptionsExternosOrigen
	} from '$lib/modules/transacciones/services/transacciones.service';
	import { getCuentaBancoOptions } from '$lib/modules/cuentas-bancarias/services/cuentaBanco.service';
	import { registrarPagoDesdeTransaccion } from '$lib/modules/cuentas-pagar/services/cuentasPagar.service';
	import type { FieldOption } from '$lib/shared/fieldConfig';
	import {
		DIAS_POR_VENCER,
		ESPECIALIDADES_SUB,
		ESTADOS_SUBCONTRATO,
		ESTADOS_VALORIZACION,
		GRAVEDADES,
		MODALIDADES,
		TIPOS_CONTRATO,
		TIPOS_DOCUMENTO,
		TIPOS_INCIDENCIA,
		anularPago,
		aprobarValorizacion,
		cambiarEstadoContrato,
		cambiarEstadoSubcontratista,
		contratoPorVencer,
		contratoVigente,
		diasEntre,
		eliminarContratoPermanente,
		eliminarDetalle,
		eliminarSubcontratistaPermanente,
		estadoAlRestaurar,
		estadoVisible,
		etiquetaDe,
		faltaMigracion,
		fmtMonto,
		getDatosSubcontratistas,
		getObrasSub,
		getPagosTransaccionesSub,
		getTareoSub,
		pagadoPorValorizacion,
		getProveedoresParaSub,
		getTrabajadoresPorRuc,
		guardarIncidencia,
		nombreCentroSub,
		nombreSub,
		pagosPorMes,
		simboloMoneda,
		sumarPorMoneda,
		textoMontos,
		valorizacionEditable,
		areaDeContrato,
		ambitoEval,
		desempenoDe,
		AREAS_SUB,
		type AreaSub,
		type CentroSub,
		type DatosSubcontratistas,
		type DocumentoSub,
		type EvaluacionSub,
		type PagoTransaccionSub,
		type TareoSub,
		type Incidencia,
		type Moneda,
		type ProveedorBase,
		type Subcontratista,
		type Subcontrato,
		type Valorizacion
	} from '$lib/modules/rrhh/services/subcontratistas.service';

	const hoy = hoyLima();
	const mesActual = hoy.slice(0, 7);
	const esAdmin = isAdmin();
	const puedeAprobar = hasPermiso('aprobar_subcontratistas');
	const usuario = () => permisosState.userName || null;

	let cargando = $state(true);
	let sinMigracion = $state(false);
	let datos = $state<DatosSubcontratistas>({ subcontratistas: [], contratos: [], valorizaciones: [], evaluaciones: [], incidencias: [], documentos: [] });
	let proveedores = $state<ProveedorBase[]>([]);
	let obras = $state<CentroSub[]>([]);
	let trabajadoresPorRuc = $state(new Map<string, number>());

	async function cargar() {
		try {
			datos = await getDatosSubcontratistas(supabase);
			sinMigracion = false;
		} catch (err) {
			if (faltaMigracion(err)) sinMigracion = true;
			else toast.error(`No se pudieron cargar los subcontratistas. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}
	onMount(() => {
		const t = new URLSearchParams(window.location.search).get('tab');
		if (t && TABS.some((x) => x.id === t)) tab = t as Tab;
		void cargar();
		void cargarPagos();
		void getProveedoresParaSub(supabase).then((p) => (proveedores = p)).catch(() => {});
		void getObrasSub(supabase).then((o) => (obras = o)).catch(() => {});
		void getTrabajadoresPorRuc(supabase, hoy).then((m) => (trabajadoresPorRuc = m));
	});

	// ── Utilidades ──
	const fmt = fmtMonto;
	const fmtFecha = (f: string | null | undefined) => (f ? f.split('-').reverse().join('/') : '—');
	const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
	const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

	// ── Vista normal / eliminados ──
	let verEliminados = $state(false);
	const subsActivos = $derived(datos.subcontratistas.filter((s) => s.estado !== 'baja'));
	const idsSubsActivos = $derived(new Set(subsActivos.map((s) => s.id_subcontratista)));
	/** Contratos visibles: no dados de baja y de subcontratistas no dados de baja. */
	const contratosActivos = $derived(datos.contratos.filter((c) => c.estado !== 'baja' && idsSubsActivos.has(c.id_subcontratista)));
	const subPorId = $derived(new Map(datos.subcontratistas.map((s) => [s.id_subcontratista, s])));
	const contratoPorId = $derived(new Map(datos.contratos.map((c) => [c.id_subcontrato, c])));
	const idsContratosActivos = $derived(new Set(contratosActivos.map((c) => c.id_subcontrato)));
	/** Contratos que ya pueden valorizarse o tener incidencias (no borradores). */
	const contratosOperativos = $derived(contratosActivos.filter((c) => c.estado !== 'borrador'));

	const etiquetaContrato = (c: Subcontrato) => ({
		label: `${c.numero || `Contrato #${c.id_subcontrato}`} · ${nombreSub(subPorId.get(c.id_subcontratista))}`,
		detalle: `${nombreCentroSub(c.centro)} · ${fmtFecha(c.fecha_inicio)} – ${fmtFecha(c.fecha_fin)}`
	});
	const rucDeContrato = (id: number) => subPorId.get(contratoPorId.get(id)?.id_subcontratista ?? 0)?.proveedor?.ruc ?? '';
	const monedaDe = (v: Valorizacion): Moneda => contratoPorId.get(v.id_subcontrato)?.moneda ?? 'PEN';
	/** Suma de valorizaciones separada por moneda, lista para mostrar. */
	const montos = (vals: Valorizacion[], campo: 'monto_neto' | 'monto_bruto' | 'retencion' = 'monto_neto') => textoMontos(sumarPorMoneda(vals, monedaDe, (v) => v[campo]));
	const etiquetaValorizacion = (v: Valorizacion) => {
		const c = contratoPorId.get(v.id_subcontrato);
		return { label: `Val. N° ${v.numero} · ${c ? etiquetaContrato(c).label : ''}`, detalle: `${fmt(v.monto_neto, monedaDe(v))} · ${ESTADOS_VALORIZACION[v.estado].texto}` };
	};

	/** Ticket #181: área del centro del contrato (botones arriba de las tarjetas; no lo borra "Limpiar filtros"). */
	let fArea = $state<'' | AreaSub>('');
	// ── Tarjetas (respetan el área elegida, ticket #181) ──
	const contratosDelArea = $derived(fArea ? contratosActivos.filter((c) => areaDeContrato(c) === fArea) : contratosActivos);
	const idsContratosDelArea = $derived(new Set(contratosDelArea.map((c) => c.id_subcontrato)));
	const valsActivas = $derived(datos.valorizaciones.filter((v) => idsContratosDelArea.has(v.id_subcontrato)));
	/** Por pagar = aprobadas; las pendientes aún no se pueden pagar. */
	const porPagar = $derived(valsActivas.filter((v) => v.estado === 'aprobada'));
	const kpis = $derived.by(() => {
		const vigentes = contratosDelArea.filter((c) => contratoVigente(c, hoy));
		return {
			total: fArea ? new Set(contratosDelArea.map((c) => c.id_subcontratista)).size : subsActivos.length,
			conContrato: new Set(vigentes.map((c) => c.id_subcontratista)).size,
			activos: vigentes.length,
			porVencer: contratosDelArea.filter((c) => contratoPorVencer(c, hoy)).length,
			vencidos: contratosDelArea.filter((c) => estadoVisible(c, hoy) === 'vencido').length,
			porPagar: montos(porPagar),
			porAprobar: valsActivas.filter((v) => v.estado === 'pendiente').length,
			pagosMes: textoMontos({ PEN: sumaSoles(pagosTx.filter((p) => p.fecha.startsWith(mesActual) && (!fArea || contratosDelArea.some((c) => c.id_centro_costo === p.id_centro_costo_origen)))), USD: 0 }) || 'S/ 0.00'
		};
	});

	// ── Pestañas ──
	type Tab = 'lista' | 'contratos' | 'pagos' | 'evaluaciones' | 'incidencias' | 'documentos';
	const TABS: { id: Tab; texto: string }[] = [
		{ id: 'lista', texto: 'Lista de Subcontratistas' },
		{ id: 'contratos', texto: 'Contratos' },
		{ id: 'pagos', texto: 'Pagos y Valorizaciones' },
		{ id: 'evaluaciones', texto: 'Evaluaciones de Desempeño' },
		{ id: 'incidencias', texto: 'Incidencias y Penalidades' },
		{ id: 'documentos', texto: 'Documentos' }
	];
	let tab = $state<Tab>('lista');

	// ── Filtros (todas las pestañas) ──
	let busqueda = $state('');
	let fTipo = $state('');
	let fModalidad = $state('');
	let fEspecialidad = $state('');
	let fEstado = $state('');
	let fObra = $state('');
	let fDesde = $state('');
	let fHasta = $state('');
	let avanzados = $state(false);
	let fMoneda = $state('');
	let fIncidencias = $state('');
	const hayFiltros = $derived(!!(busqueda || fTipo || fModalidad || fEspecialidad || fEstado || fObra || fDesde || fHasta || fMoneda || fIncidencias));
	function limpiar() {
		busqueda = fTipo = fModalidad = fEspecialidad = fEstado = fObra = fDesde = fHasta = fMoneda = fIncidencias = '';
	}
	const OPC_ESTADO = [
		{ value: '', label: 'Todos' },
		{ value: 'activo', label: 'Activo' },
		{ value: 'por_vencer', label: 'Por vencer (30 días)' },
		{ value: 'vencido', label: 'Vencido' },
		{ value: 'finalizado', label: 'Finalizado' },
		{ value: 'resuelto', label: 'Resuelto' },
		{ value: 'sin_contrato', label: 'Sin contrato' }
	];
	const opcionesObra = $derived([
		{ value: '', label: 'Todas' },
		...[...new Map(contratosActivos.filter((c) => c.centro && (!fArea || areaDeContrato(c) === fArea)).map((c) => [String(c.id_centro_costo), c.centro!.nombre])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')).map(([value, label]) => ({ value, label }))
	]);
	const opcionesEspecialidad = $derived([{ value: '', label: 'Todas' }, ...[...new Set([...ESPECIALIDADES_SUB, ...subsActivos.map((s) => s.especialidad)])].map((e) => ({ value: e, label: e }))]);
	const incidenciasAbiertasPorContrato = $derived(new Set(datos.incidencias.filter((i) => i.estado === 'abierta').map((i) => i.id_subcontrato)));

	const textoSub = (s: Subcontratista) => sinTildes(`${nombreSub(s)} ${s.proveedor?.ruc ?? ''} ${s.proveedor?.contacto ?? ''} ${s.representante ?? ''} ${s.especialidad}`);
	const hayFiltroContrato = $derived(!!(fArea || fTipo || fModalidad || fObra || fDesde || fHasta || fMoneda || fIncidencias || (fEstado && fEstado !== 'sin_contrato')));
	/** ¿El contrato pasa los filtros propios de contrato? */
	function contratoPasa(c: Subcontrato): boolean {
		const est = estadoVisible(c, hoy);
		return (
			(!fArea || areaDeContrato(c) === fArea) &&
			(!fTipo || c.tipo_contrato === fTipo) &&
			(!fModalidad || c.modalidad_pago === fModalidad) &&
			(!fObra || String(c.id_centro_costo) === fObra) &&
			(!fDesde || c.fecha_fin >= fDesde) &&
			(!fHasta || c.fecha_inicio <= fHasta) &&
			(!fMoneda || c.moneda === fMoneda) &&
			(!fIncidencias || incidenciasAbiertasPorContrato.has(c.id_subcontrato)) &&
			(!fEstado || fEstado === 'sin_contrato' || (fEstado === 'por_vencer' ? contratoPorVencer(c, hoy) : est === fEstado))
		);
	}
	const contratosDeSub = $derived.by(() => {
		const m = new Map<number, Subcontrato[]>();
		for (const c of contratosActivos) m.set(c.id_subcontratista, [...(m.get(c.id_subcontratista) ?? []), c]);
		return m;
	});
	const q = $derived(sinTildes(busqueda.trim()));
	const subPasa = (s: Subcontratista) => {
		const cs = contratosDeSub.get(s.id_subcontratista) ?? [];
		if (fEspecialidad && s.especialidad !== fEspecialidad) return false;
		if (fEstado === 'sin_contrato' && cs.some((c) => contratoVigente(c, hoy))) return false;
		if (hayFiltroContrato && !cs.some(contratoPasa)) return false;
		if (q && !textoSub(s).includes(q) && !cs.some((c) => sinTildes(`${nombreCentroSub(c.centro)} ${c.numero ?? ''}`).includes(q))) return false;
		return true;
	};
	const subsFiltrados = $derived(subsActivos.filter(subPasa));
	const contratosFiltrados = $derived(
		contratosActivos.filter((c) => {
			const s = subPorId.get(c.id_subcontratista)!;
			if (fEstado === 'sin_contrato') return false;
			if (fEspecialidad && s.especialidad !== fEspecialidad) return false;
			if (!contratoPasa(c)) return false;
			return !q || textoSub(s).includes(q) || sinTildes(`${nombreCentroSub(c.centro)} ${c.numero ?? ''}`).includes(q);
		})
	);
	const idsContratosFiltrados = $derived(new Set(contratosFiltrados.map((c) => c.id_subcontrato)));
	const idsSubsFiltrados = $derived(new Set(subsFiltrados.map((s) => s.id_subcontratista)));
	const valsFiltradas = $derived(datos.valorizaciones.filter((v) => idsContratosFiltrados.has(v.id_subcontrato)));
	const incFiltradas = $derived(datos.incidencias.filter((i) => idsContratosFiltrados.has(i.id_subcontrato)));
	const evalFiltradas = $derived(datos.evaluaciones.filter((e) => idsSubsFiltrados.has(e.id_subcontratista) && (!e.id_subcontrato || !hayFiltroContrato || idsContratosFiltrados.has(e.id_subcontrato))));
	const docsFiltrados = $derived(datos.documentos.filter((d) => idsSubsFiltrados.has(d.id_subcontratista) && (!d.id_subcontrato || !hayFiltroContrato || idsContratosFiltrados.has(d.id_subcontrato))));

	// ── Lista de subcontratistas ──
	function resumenSub(s: Subcontratista) {
		const cs = contratosDeSub.get(s.id_subcontratista) ?? [];
		const vigentes = cs.filter((c) => contratoVigente(c, hoy));
		const ref = vigentes[0] ?? cs[0] ?? null;
		const estado: keyof typeof ESTADOS_SUBCONTRATO | 'sin_contrato' | 'por_vencer' = vigentes.length ? (vigentes.every((c) => contratoPorVencer(c, hoy)) ? 'por_vencer' : 'activo') : cs.some((c) => estadoVisible(c, hoy) === 'vencido') ? 'vencido' : 'sin_contrato';
		return {
			obras: [...new Set((vigentes.length ? vigentes : cs.slice(0, 1)).map((c) => nombreCentroSub(c.centro)))],
			tipo: ref ? etiquetaDe(TIPOS_CONTRATO, ref.tipo_contrato) : '—',
			modalidad: ref ? (MODALIDADES.find((m) => m.value === ref.modalidad_pago)?.label ?? '—') : '—',
			estado,
			activos: vigentes.length,
			montos: sumarPorMoneda(vigentes, (c) => c.moneda, (c) => c.monto),
			trabajadores: s.proveedor?.ruc ? (trabajadoresPorRuc.get(s.proveedor.ruc) ?? 0) : 0
		};
	}
	const ESTADO_SUB: Record<string, { texto: string; clase: string }> = { ...ESTADOS_SUBCONTRATO, por_vencer: { texto: 'Por vencer', clase: 'bg-amber-50 text-amber-700 border-amber-200' }, sin_contrato:{ texto: 'Sin contrato', clase: 'bg-slate-50 text-slate-500 border-slate-200' } };
	const POR_PAGINA = 8;
	let pagina = $state(1);
	$effect(() => {
		void [busqueda, fTipo, fModalidad, fEspecialidad, fEstado, fObra, fDesde, fHasta, fMoneda, fIncidencias, tab];
		pagina = 1;
	});
	function paginar<T>(lista: T[]) {
		const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
		const p = Math.min(pagina, paginas);
		return { filas: lista.slice((p - 1) * POR_PAGINA, p * POR_PAGINA), paginas, desde: lista.length ? (p - 1) * POR_PAGINA + 1 : 0, hasta: Math.min(p * POR_PAGINA, lista.length), total: lista.length, p };
	}
	let menuFila = $state<string | null>(null);
	/** El menú de la fila va con posición fija: dentro de la tabla (con scroll horizontal) quedaba cortado. */
	let menuEstilo = $state('');
	function alternarMenu(id: string, e: MouseEvent, opciones: number) {
		if (menuFila === id) return void (menuFila = null);
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const alto = opciones * 34 + 10;
		const arriba = r.bottom + alto > window.innerHeight && r.top > alto;
		menuEstilo = `right:${Math.max(8, window.innerWidth - r.right)}px;${arriba ? `bottom:${window.innerHeight - r.top + 4}px` : `top:${r.bottom + 4}px`}`;
		menuFila = id;
	}
	let verMapa = $state(false);

	// ── Contratos próximos a vencer ──
	const proximos = $derived(contratosFiltrados.filter((c) => contratoPorVencer(c, hoy)).sort((a, b) => a.fecha_fin.localeCompare(b.fecha_fin)));

	// ── Gráficos ──
	const vigentesFiltrados = $derived(contratosFiltrados.filter((c) => contratoVigente(c, hoy)));
	const modalidades = $derived(MODALIDADES.map((m) => ({ ...m, n: vigentesFiltrados.filter((c) => c.modalidad_pago === m.value).length })));
	/** El gráfico muestra una moneda a la vez; si hay pagos en ambas se puede cambiar. */
	const monedasPagadas = $derived((['PEN', 'USD'] as const).filter((m) => valsFiltradas.some((v) => v.estado === 'pagada' && monedaDe(v) === m)));
	let monedaElegida = $state<Moneda>('PEN');
	const monedaGrafico = $derived<Moneda>(monedasPagadas.includes(monedaElegida) ? monedaElegida : (monedasPagadas[0] ?? 'PEN'));
	const pagos = $derived(pagosPorMes(valsFiltradas.filter((v) => monedaDe(v) === monedaGrafico), hoy, 6));
	const pagosResumen = $derived({
		anio: montos(valsFiltradas.filter((v) => v.estado === 'pagada' && v.fecha_pago?.startsWith(hoy.slice(0, 4)))),
		mes: montos(valsFiltradas.filter((v) => v.estado === 'pagada' && v.fecha_pago?.startsWith(mesActual))),
		pendiente: montos(valsFiltradas.filter((v) => v.estado === 'aprobada'))
	});
	const linea = $derived.by(() => {
		const max = Math.max(1, ...pagos.map((p) => p.monto));
		const W = 300, H = 90, X0 = 10, Y0 = 8;
		const pts = pagos.map((p, i) => ({ x: X0 + (i * (W - 2 * X0)) / Math.max(1, pagos.length - 1), y: Y0 + (H - Y0) * (1 - p.monto / max), ...p }));
		return { pts, d: pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '), area: `M${pts[0].x},${H} ${pts.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} L${pts[pts.length - 1].x},${H} Z`, H };
	});
	function contar<T>(lista: T[], clave: (x: T) => string | null) {
		const m = new Map<string, number>();
		for (const x of lista) {
			const k = clave(x);
			if (k) m.set(k, (m.get(k) ?? 0) + 1);
		}
		return [...m.entries()].map(([texto, n]) => ({ texto, n })).sort((a, b) => b.n - a.n);
	}
	const porEspecialidad = $derived(contar(subsFiltrados, (s) => s.especialidad).slice(0, 10));
	const porObra = $derived(contar(vigentesFiltrados, (c) => nombreCentroSub(c.centro)).slice(0, 8));
	const rendimiento = $derived.by(() => {
		const desde = `${Number(hoy.slice(0, 4)) - 1}${hoy.slice(4)}`;
		const m = new Map<number, number[]>();
		for (const e of evalFiltradas) if (e.fecha >= desde) m.set(e.id_subcontratista, [...(m.get(e.id_subcontratista) ?? []), e.puntaje]);
		return [...m.entries()]
			.map(([id, ns]) => ({ texto: nombreSub(subPorId.get(id)), n: Math.round(ns.reduce((t, x) => t + x, 0) / ns.length) }))
			.sort((a, b) => b.n - a.n)
			.slice(0, 6);
	});

	// ── Alertas ──
	const docsVencimiento = $derived(docsFiltrados.filter((d) => d.fecha_vencimiento));
	const alertas = $derived.by(() => {
		const evaluadosMes = new Set(datos.evaluaciones.filter((e) => e.fecha.startsWith(mesActual)).map((e) => e.id_subcontratista));
		return [
			{ icono: 'fa-calendar-xmark text-orange-500', texto: `Contratos por vencer en ${DIAS_POR_VENCER} días`, n: proximos.length, ir: () => { tab = 'contratos'; fEstado = 'por_vencer'; } },
			{ icono: 'fa-file-circle-xmark text-rose-500', texto: 'Contratos vencidos', n: contratosFiltrados.filter((c) => estadoVisible(c, hoy) === 'vencido').length, ir: () => { tab = 'contratos'; fEstado = 'vencido'; } },
			{ icono: 'fa-shield-halved text-amber-500', texto: 'SCTR por vencer o vencidos', n: docsVencimiento.filter((d) => d.tipo === 'sctr' && diasEntre(hoy, d.fecha_vencimiento!) <= 7).length, ir: () => (tab = 'documentos') },
			{ icono: 'fa-file-signature text-blue-500', texto: 'Valorizaciones por aprobar', n: valsFiltradas.filter((v) => v.estado === 'pendiente').length, ir: () => (tab = 'pagos') },
			{ icono: 'fa-money-check-dollar text-teal-600', texto: 'Valorizaciones por pagar', n: valsFiltradas.filter((v) => v.estado === 'aprobada').length, ir: () => (tab = 'pagos') },
			{ icono: 'fa-triangle-exclamation text-violet-500', texto: 'Incidencias abiertas', n: incFiltradas.filter((i) => i.estado === 'abierta').length, ir: () => (tab = 'incidencias') },
			{ icono: 'fa-clipboard-list text-emerald-600', texto: 'Evaluaciones pendientes del mes', n: [...new Set(vigentesFiltrados.map((c) => c.id_subcontratista))].filter((id) => !evaluadosMes.has(id)).length, ir: () => (tab = 'evaluaciones') }
		];
	});
	const claseVence = (f: string | null) => {
		if (!f) return 'text-slate-400';
		const d = diasEntre(hoy, f);
		return d < 0 ? 'text-rose-600 font-semibold' : d <= 7 ? 'text-rose-600 font-semibold' : d <= 30 ? 'text-amber-600 font-semibold' : 'text-slate-600';
	};
	const textoVence = (f: string) => {
		const d = diasEntre(hoy, f);
		return d < 0 ? `Venció hace ${-d} d` : d === 0 ? 'Vence hoy' : `${d} días`;
	};

	// ── Ticket #187: resúmenes por pestaña, paneles y mapa (diseño de la clienta) ──
	/** Valorizado (bruto, sin observadas) de cada contrato. */
	const valorizadoPorContrato = $derived.by(() => {
		const m = new Map<number, number>();
		for (const v of datos.valorizaciones) if (v.estado !== 'observada') m.set(v.id_subcontrato, (m.get(v.id_subcontrato) ?? 0) + v.monto_bruto);
		return m;
	});
	const avanceDe = (c: Subcontrato) => (c.monto ? Math.min(100, Math.round(((valorizadoPorContrato.get(c.id_subcontrato) ?? 0) / c.monto) * 100)) : 0);
	const resumenContratos = $derived.by(() => {
		const conMonto = contratosFiltrados.filter((c) => c.estado !== 'borrador');
		const total = sumarPorMoneda(conMonto, (c) => c.moneda, (c) => c.monto);
		const valorizado = sumarPorMoneda(conMonto, (c) => c.moneda, (c) => valorizadoPorContrato.get(c.id_subcontrato) ?? 0);
		const unaMoneda = !(total.PEN && total.USD);
		const t = total.PEN + total.USD;
		return {
			registrados: contratosFiltrados.length,
			activos: vigentesFiltrados.length,
			cerrados: contratosFiltrados.filter((c) => c.estado === 'finalizado' || c.estado === 'resuelto').length,
			porVencer: proximos.length,
			total: textoMontos(total) || 'S/ 0.00',
			valorizado: textoMontos(valorizado) || 'S/ 0.00',
			pct: unaMoneda && t ? Math.round(((valorizado.PEN + valorizado.USD) / t) * 100) : null
		};
	});
	const textoVenceEn = (f: string) => {
		const d = diasEntre(hoy, f);
		return d < 0 ? `Venció (${fmtFecha(f)})` : d === 0 ? `Hoy (${fmtFecha(f)})` : `${d} día${d === 1 ? '' : 's'} (${fmtFecha(f)})`;
	};

	// Evaluaciones
	const DESEMPENOS = [
		{ texto: 'Excelente', rango: '≥ 90', color: '#10b981' },
		{ texto: 'Bueno', rango: '75 – 89', color: '#3b82f6' },
		{ texto: 'Regular', rango: '60 – 74', color: '#f59e0b' },
		{ texto: 'Deficiente', rango: '< 60', color: '#f43f5e' }
	];
	const resumenEval = $derived.by(() => {
		const n = evalFiltradas.length;
		const prom = n ? Math.round(evalFiltradas.reduce((t, e) => t + e.puntaje, 0) / n) : 0;
		const dist = DESEMPENOS.map((d) => ({ ...d, n: evalFiltradas.filter((e) => desempenoDe(e.puntaje).texto === d.texto).length }));
		const porSub = new Map<number, number[]>();
		for (const e of evalFiltradas) porSub.set(e.id_subcontratista, [...(porSub.get(e.id_subcontratista) ?? []), e.puntaje]);
		const porCriterio = new Map<string, number[]>();
		for (const e of evalFiltradas) for (const c of criteriosDe(e)) porCriterio.set(c.nombre, [...(porCriterio.get(c.nombre) ?? []), c.puntaje]);
		const prom2 = (xs: number[]) => Math.round(xs.reduce((t, x) => t + x, 0) / xs.length);
		return {
			n,
			prom,
			dist,
			porSub: [...porSub.entries()].map(([id, xs]) => ({ texto: nombreSub(subPorId.get(id)), n: prom2(xs) })).sort((a, b) => b.n - a.n).slice(0, 8),
			porCriterio: [...porCriterio.entries()].map(([texto, xs]) => ({ texto, n: prom2(xs) })).slice(0, 8)
		};
	});
	/** Criterios evaluados: los del ámbito o, en las evaluaciones antiguas, los 4 fijos. */
	function criteriosDe(e: EvaluacionSub): { nombre: string; puntaje: number }[] {
		if (e.criterios.length) return e.criterios.map((c) => ({ nombre: c.nombre, puntaje: c.puntaje }));
		return (
			[
				['Calidad', e.calidad],
				['Plazo', e.plazo],
				['Seguridad', e.seguridad],
				['Orden', e.orden]
			] as const
		)
			.filter(([, v]) => v != null)
			.map(([nombre, v]) => ({ nombre, puntaje: v as number }));
	}

	// Incidencias
	const resumenInc = $derived.by(() => {
		const conPen = incFiltradas.filter((i) => i.monto_penalidad);
		const monedaInc = (i: Incidencia) => contratoPorId.get(i.id_subcontrato)?.moneda ?? 'PEN';
		const porSub = new Map<string, { texto: string; moneda: Moneda; monto: number }>();
		for (const i of conPen) {
			const c = contratoPorId.get(i.id_subcontrato);
			const k = `${c?.id_subcontratista}-${monedaInc(i)}`;
			const prev = porSub.get(k) ?? { texto: nombreSub(subPorId.get(c?.id_subcontratista ?? 0)), moneda: monedaInc(i), monto: 0 };
			porSub.set(k, { ...prev, monto: prev.monto + (i.monto_penalidad ?? 0) });
		}
		const abiertas = incFiltradas.filter((i) => i.estado === 'abierta').length;
		return {
			total: incFiltradas.length,
			conPenalidad: conPen.length,
			montoPenalidad: textoMontos(sumarPorMoneda(conPen, monedaInc, (i) => i.monto_penalidad ?? 0)) || 'S/ 0.00',
			abiertas,
			cerradas: incFiltradas.length - abiertas,
			porTipo: contar(incFiltradas, (i) => etiquetaDe(TIPOS_INCIDENCIA, i.tipo)),
			porSub: [...porSub.values()].sort((a, b) => b.monto - a.monto).slice(0, 6)
		};
	});

	// Documentos
	type EstadoDoc = 'vigente' | 'por_vencer' | 'vencido';
	const ESTADO_DOC: Record<EstadoDoc, { texto: string; clase: string }> = {
		vigente: { texto: 'Vigente', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
		por_vencer: { texto: 'Por vencer', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
		vencido: { texto: 'Vencido', clase: 'bg-rose-50 text-rose-700 border-rose-200' }
	};
	const estadoDoc = (d: DocumentoSub): EstadoDoc => {
		if (!d.fecha_vencimiento) return 'vigente';
		const n = diasEntre(hoy, d.fecha_vencimiento);
		return n < 0 ? 'vencido' : n <= DIAS_POR_VENCER ? 'por_vencer' : 'vigente';
	};
	const resumenDocs = $derived.by(() => {
		const tipos = [...new Set(docsFiltrados.map((d) => etiquetaDe(TIPOS_DOCUMENTO, d.tipo)))];
		return {
			total: docsFiltrados.length,
			vigentes: docsFiltrados.filter((d) => estadoDoc(d) === 'vigente').length,
			porVencer: docsFiltrados.filter((d) => estadoDoc(d) === 'por_vencer').length,
			vencidos: docsFiltrados.filter((d) => estadoDoc(d) === 'vencido').length,
			tipos
		};
	});
	const COLOR_TIPO_DOC: Record<string, string> = {
		sctr: 'bg-sky-50 text-sky-700 border-sky-200',
		poliza: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200',
		contrato: 'bg-slate-100 text-slate-700 border-slate-200',
		carta_fianza: 'bg-indigo-50 text-indigo-700 border-indigo-200',
		garantia: 'bg-indigo-50 text-indigo-700 border-indigo-200'
	};

	// Mapa (respeta los filtros, área incluida)
	const nodosMapa = $derived.by<NodoMapa[]>(() => {
		const porSub = new Map<number, Subcontrato[]>();
		for (const c of contratosFiltrados) if (c.estado !== 'borrador') porSub.set(c.id_subcontratista, [...(porSub.get(c.id_subcontratista) ?? []), c]);
		const estadoMapa = (c: Subcontrato): EstadoMapa => {
			const e = estadoVisible(c, hoy);
			return e === 'vencido' ? 'vencido' : contratoPorVencer(c, hoy) ? 'por_vencer' : e === 'activo' ? 'activo' : 'otro';
		};
		return subsFiltrados
			.filter((s) => porSub.has(s.id_subcontratista) || !hayFiltroContrato)
			.map((s) => {
				const cs = porSub.get(s.id_subcontratista) ?? [];
				const obras = [...new Map(cs.map((c) => { const o = { nombre: nombreCentroSub(c.centro), estado: estadoMapa(c) }; return [`${o.nombre}|${o.estado}`, o]; })).values()];
				return { id: s.id_subcontratista, nombre: nombreSub(s), logo: s.proveedor?.logo_url ?? null, contratos: cs.length, obras };
			});
	});

	// ── Modales ──
	let mSub = $state<{ open: boolean; sub: Subcontratista | null }>({ open: false, sub: null });
	/** Nuevo / editar contrato: formulario completo en /rrhh/subcontratistas/nuevo. */
	const abrirContrato = (args: { contrato?: Subcontrato | null; idSub?: number | null }) =>
		goto(args.contrato ? `/rrhh/subcontratistas/nuevo?id=${args.contrato.id_subcontrato}` : `/rrhh/subcontratistas/nuevo${args.idSub ? `?sub=${args.idSub}` : ''}`);
	let mVal = $state<{ open: boolean; val: Valorizacion | null; idContrato: number | null }>({ open: false, val: null, idContrato: null });
	let mPago = $state<{ open: boolean; val: Valorizacion | null }>({ open: false, val: null });

	// ── Tickets #194/#190: pagos hechos en Transacciones y tareo enviado del personal de cada subcontratista ──
	let pagosTx = $state<PagoTransaccionSub[]>([]);
	let tareoSub = $state<TareoSub[]>([]);
	async function cargarPagos() {
		try {
			[pagosTx, tareoSub] = await Promise.all([getPagosTransaccionesSub(supabase), getTareoSub(supabase)]);
		} catch (err) {
			toast.error(`No se pudieron cargar los pagos de Transacciones. ${describeError(err)}`);
		}
	}
	/** Pagado (soles) de cada valorización con cuenta por pagar, según sus transacciones vinculadas. */
	const pagadoVal = $derived(pagadoPorValorizacion(pagosTx));
	const obraPorId = $derived(new Map(obras.map((o) => [o.id_centro_costo, o])));
	const nombreObra = (id: number | null) => (id == null ? 'Sin obra' : (obraPorId.get(id)?.nombre ?? `Centro de costo N° ${id}`));
	const subPorProveedor = $derived(new Map(datos.subcontratistas.map((s) => [s.id_proveedor, s])));
	const valPorId = $derived(new Map(datos.valorizaciones.map((v) => [v.id_valorizacion, v])));
	const pagosTxFiltrados = $derived(
		pagosTx.filter((p) => {
			const s = subPorProveedor.get(p.id_proveedor);
			return !!s && idsSubsFiltrados.has(s.id_subcontratista) && (!fObra || String(p.id_centro_costo_origen) === fObra) && (!fDesde || p.fecha >= fDesde) && (!fHasta || p.fecha <= fHasta);
		})
	);
	const tareoFiltrado = $derived(
		tareoSub.filter((t) => idsSubsFiltrados.has(t.id_subcontratista) && (!fObra || String(t.id_centro_costo) === fObra) && (!fDesde || t.fin >= fDesde) && (!fHasta || t.inicio <= fHasta))
	);
	const sumaSoles = (xs: { monto_soles: number }[]) => Math.round(xs.reduce((t, x) => t + x.monto_soles, 0) * 100) / 100;

	// ── Tickets #188/#189: el pago de una valorización con cuenta por pagar se registra en Transacciones ──
	let mTx = $state<{ open: boolean; prefill: Record<string, unknown> | null; val: Valorizacion | null }>({ open: false, prefill: null, val: null });
	let opcionesTx = $state<Record<string, FieldOption[]>>({});
	const saldoVal = (v: Valorizacion) => Math.max(0, Math.round((v.monto_neto - (pagadoVal.get(v.id_valorizacion) ?? 0)) * 100) / 100);
	async function pagarEnTransaccion(v: Valorizacion) {
		menuFila = null;
		mPago = { open: false, val: null };
		const c = contratoPorId.get(v.id_subcontrato);
		const s = c ? subPorId.get(c.id_subcontratista) : undefined;
		if (!c || !s || !v.id_cuenta_pagar) return;
		const texto = `Pago de la valorización N° ${String(v.numero).padStart(2, '0')} del subcontrato ${c.numero || `#${c.id_subcontrato}`}`;
		try {
			const [base, origen, externos, externosOrigen, cuentas] = await Promise.all([
				construirPayloadTransaccionPorPago(
					supabase,
					{ id_cuenta_pagar: v.id_cuenta_pagar, id_centro_costo: c.id_centro_costo, id_proveedor: s.id_proveedor, proveedorNombre: nombreSub(s), tipo_documento: null, num_documento: null, fotma_pago: null },
					{ monto: saldoVal(v), fecha_pago: hoy, medio_pago: null, referencia: null }
				),
				getCentroCostoOptions(supabase),
				getCentroCostoOptionsExternos(supabase),
				getCentroCostoOptionsExternosOrigen(supabase),
				getCuentaBancoOptions(supabase)
			]);
			opcionesTx = { id_centro_costo_origen: origen, id_centro_costo_destino: origen, id_centro_costo_origen_externo: externosOrigen, id_centro_costo_destino_externo: externos, cuenta_banco: cuentas };
			const prefill = base ?? { tipo: 'egreso', fecha: hoy, monto_total: saldoVal(v), estado: 'activo' };
			mTx = { open: true, val: v, prefill: { ...prefill, tipo_moneda: 'soles', descripcion: `${texto} - cuenta por pagar #${v.id_cuenta_pagar}` } };
		} catch (err) {
			toast.error(`No se pudo abrir la transacción de pago. ${describeError(err)}`);
		}
	}
	/** Tipo, obra y subcontratista los decide la cuenta por pagar; el monto queda editable (pagos parciales). */
	const bloqueadosTx = $derived(['tipo', 'id_centro_costo_origen', 'id_centro_costo_destino'].filter((k) => mTx.prefill?.[k] != null && mTx.prefill?.[k] !== ''));
	async function confirmarPagoTx(payload: Record<string, unknown>, idempotencyKey: string) {
		const v = mTx.val;
		if (!v?.id_cuenta_pagar) return { success: false, message: 'La valorización no tiene cuenta por pagar.' };
		const { data: u } = await supabase.auth.getUser();
		const r = await registrarPagoDesdeTransaccion(supabase, v.id_cuenta_pagar, payload, u?.user?.email ?? null, permisosState.userName || null, idempotencyKey);
		if (r.success) toast.success('Pago registrado en Transacciones y vinculado a la valorización.');
		return r;
	}
	function cerrarTx() {
		mTx = { open: false, prefill: null, val: null };
		void cargar();
		void cargarPagos();
	}
	function pagarValorizacion(v: Valorizacion) {
		if (v.id_cuenta_pagar) void pagarEnTransaccion(v);
		else mPago = { open: true, val: v };
	}
	let observar = $state<Valorizacion | null>(null);
	let mEval = $state<{ open: boolean; ev: EvaluacionSub | null; idSub: number | null }>({ open: false, ev: null, idSub: null });
	let mInc = $state<{ open: boolean; inc: Incidencia | null }>({ open: false, inc: null });
	let mDoc = $state<{ open: boolean; doc: DocumentoSub | null; idSub: number | null }>({ open: false, doc: null, idSub: null });
	/** Los dados de baja se pueden volver a registrar: se restaura su ficha (ticket #178). */
	const ocupados = $derived(new Set(subsActivos.map((s) => s.id_proveedor)));
	function guardado(cerrar: () => void) {
		cerrar();
		void cargar();
		void getProveedoresParaSub(supabase).then((p) => (proveedores = p)).catch(() => {});
	}

	// ── Confirmaciones ──
	let confirmar = $state<{ titulo: string; mensaje: string; texto: string; peligro: boolean; accion: () => Promise<void> } | null>(null);
	let confirmarAdmin = $state<{ titulo: string; mensaje: string; accion: () => Promise<void> } | null>(null);
	function pedir(titulo: string, mensaje: string, texto: string, accion: () => Promise<void>, peligro = true) {
		menuFila = null;
		confirmar = { titulo, mensaje, texto, peligro, accion };
	}
	async function ejecutar() {
		if (!confirmar) return;
		try {
			await confirmar.accion();
			confirmar = null;
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	async function ejecutarAdmin(email: string, password: string) {
		if (!confirmarAdmin) return;
		const v = await verifyAdminCredentials(email, password);
		if (!v.success) {
			toast.error(v.message);
			return;
		}
		try {
			await confirmarAdmin.accion();
			confirmarAdmin = null;
			toast.success('Eliminado permanentemente.');
			await cargar();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	const darDeBajaSub = (s: Subcontratista) =>
		pedir('Dar de baja subcontratista', `¿Dar de baja a ${nombreSub(s)}? Dejará de aparecer junto con sus contratos; un administrador puede restaurarlo desde "Ver eliminados". El proveedor se conserva.`, 'Dar de baja', async () => {
			await cambiarEstadoSubcontratista(supabase, s.id_subcontratista, 'baja');
			toast.success('Subcontratista dado de baja.');
		});
	const darDeBajaContrato = (c: Subcontrato) =>
		pedir('Dar de baja contrato', `¿Dar de baja el contrato ${c.numero || `#${c.id_subcontrato}`}? Un administrador puede restaurarlo desde "Ver eliminados".`, 'Dar de baja', async () => {
			await cambiarEstadoContrato(supabase, c.id_subcontrato, 'baja');
			toast.success('Contrato dado de baja.');
		});
	const borrarDetalle = (tabla: Parameters<typeof eliminarDetalle>[1], id: number, que: string) =>
		pedir(`Eliminar ${que}`, `¿Eliminar ${que}? Esta acción no se puede deshacer.`, 'Eliminar', async () => {
			await eliminarDetalle(supabase, tabla, id);
			toast.success('Eliminado.');
		});
	const aprobar = (v: Valorizacion) =>
		pedir('Aprobar valorización', `¿Aprobar la ${etiquetaValorizacion(v).label} por ${fmt(v.monto_neto, monedaDe(v))}? Quedará lista para pagar y ya no se podrán cambiar sus montos.`, 'Aprobar', async () => {
			await aprobarValorizacion(supabase, v.id_valorizacion);
			toast.success('Valorización aprobada.');
		}, false);
	const deshacerPago = (v: Valorizacion) =>
		pedir('Anular pago', `¿Anular el pago de la ${etiquetaValorizacion(v).label}? Volverá a "Aprobada" y se borrarán la fecha y la referencia del pago.`, 'Anular pago', async () => {
			await anularPago(supabase, v.id_valorizacion);
			toast.success('Pago anulado.');
		});
	const restaurarContrato = (c: Subcontrato) => {
		const estado = estadoAlRestaurar(c);
		pedir('Restaurar contrato', `El contrato volverá como "${ESTADOS_SUBCONTRATO[estado].texto}". ¿Restaurarlo?`, 'Restaurar', async () => {
			await cambiarEstadoContrato(supabase, c.id_subcontrato, estado);
			toast.success('Contrato restaurado.');
		}, false);
	};
	const cerrarIncidencia = (i: Incidencia) =>
		pedir('Cerrar incidencia', '¿Marcar la incidencia como cerrada con fecha de hoy?', 'Cerrar', async () => {
			const { id_incidencia: _i, created_at: _c, ...resto } = i;
			await guardarIncidencia(supabase, { ...resto, estado: 'cerrada', fecha_cierre: hoy }, i.id_incidencia, usuario());
			toast.success('Incidencia cerrada.');
		}, false);

	// Eliminados (admin)
	const subsBaja = $derived(datos.subcontratistas.filter((s) => s.estado === 'baja'));
	const contratosBaja = $derived(datos.contratos.filter((c) => c.estado === 'baja'));

	const TODAS_ACCIONES = [
		{ icono: 'fa-user-plus', texto: 'Nuevo Subcontratista', fn: () => (mSub = { open: true, sub: null }) },
		{ icono: 'fa-file-signature', texto: 'Nuevo Contrato', fn: () => abrirContrato({ contrato: null, idSub: null }) },
		{ icono: 'fa-file-invoice-dollar', texto: 'Registrar Valorización', fn: () => (mVal = { open: true, val: null, idContrato: null }) },
		{ icono: 'fa-star-half-stroke', texto: 'Evaluar Desempeño', fn: () => (mEval = { open: true, ev: null, idSub: null }) },
		{ icono: 'fa-triangle-exclamation', texto: 'Registrar Incidencia', fn: () => (mInc = { open: true, inc: null }) },
		{ icono: 'fa-file-arrow-up', texto: 'Subir Documento', fn: () => (mDoc = { open: true, doc: null, idSub: null }) },
		{ icono: 'fa-file-excel', texto: 'Generar Reporte', fn: () => void exportarExcel() }
	];
	/** Ticket #187: aquí no se paga; las valorizaciones aprobadas se pagan en Finanzas → Transacciones. */
	const ACCIONES = TODAS_ACCIONES;

	// ── Reporte Excel (lo filtrado) ──
	let exportando = $state(false);
	async function exportarExcel() {
		exportando = true;
		try {
			const ExcelJS = (await import('exceljs')).default;
			const wb = new ExcelJS.Workbook();
			wb.creator = 'Construni ERP';
			const hoja = (nombre: string, cols: [string, number][], filas: (string | number)[][]) => {
				const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
				ws.columns = cols.map(([header, width]) => ({ header, width }));
				ws.getRow(1).eachCell((c) => {
					c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
					c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
				});
				filas.forEach((f) => ws.addRow(f));
			};
			hoja('Subcontratistas', [['RUC', 14], ['Subcontratista', 34], ['Especialidad', 20], ['Representante', 26], ['Contacto', 22], ['Teléfono', 14], ['Obras', 36], ['Estado', 12], ['Contratos activos', 10], ['Monto vigente (S/)', 16], ['Monto vigente (US$)', 16], ['Trabajadores', 10]],
				subsFiltrados.map((s) => { const r = resumenSub(s); return [s.proveedor?.ruc ?? '', nombreSub(s), s.especialidad, s.representante ?? '', s.proveedor?.contacto ?? '', s.proveedor?.telefono ?? '', r.obras.join(' | '), ESTADO_SUB[r.estado].texto, r.activos, r.montos.PEN, r.montos.USD, r.trabajadores]; }));
			hoja('Contratos', [['N°', 14], ['Subcontratista', 34], ['Obra / Proyecto', 30], ['Tipo', 14], ['Modalidad', 22], ['Inicio', 12], ['Fin', 12], ['Moneda', 8], ['Monto', 14], ['Estado', 12]],
				contratosFiltrados.map((c) => [c.numero ?? '', nombreSub(subPorId.get(c.id_subcontratista)), nombreCentroSub(c.centro), etiquetaDe(TIPOS_CONTRATO, c.tipo_contrato), MODALIDADES.find((m) => m.value === c.modalidad_pago)?.label ?? '', fmtFecha(c.fecha_inicio), fmtFecha(c.fecha_fin), c.moneda, c.monto, ESTADOS_SUBCONTRATO[estadoVisible(c, hoy)].texto]));
			hoja('Valorizaciones', [['Contrato', 16], ['Subcontratista', 34], ['N°', 6], ['Fecha', 12], ['Moneda', 8], ['Bruto', 14], ['Amortización', 14], ['Retención', 14], ['Penalidad', 12], ['Neto', 14], ['Estado', 12], ['Revisado por', 24], ['Fecha de pago', 13], ['Referencia', 18]],
				valsFiltradas.map((v) => { const c = contratoPorId.get(v.id_subcontrato)!; return [c.numero ?? '', nombreSub(subPorId.get(c.id_subcontratista)), v.numero, fmtFecha(v.fecha), c.moneda, v.monto_bruto, v.amortizacion, v.retencion, v.penalidad, v.monto_neto, ESTADOS_VALORIZACION[v.estado].texto, v.revisado_por ?? '', fmtFecha(v.fecha_pago), v.referencia_pago ?? '']; }));
			const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
			const [{ guardarArchivoBinario }, { arrayBufferToBase64 }] = await Promise.all([import('$lib/shared/saveFile'), import('$lib/shared/base64')]);
			await guardarArchivoBinario(arrayBufferToBase64(buffer), `Subcontratistas_${hoy}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
		} catch (err) {
			toast.error(`No se pudo generar el reporte. ${describeError(err)}`);
		} finally {
			exportando = false;
		}
	}
</script>

<svelte:window onresize={() => (menuFila = null)} onscrollcapture={() => (menuFila = null)} />

<svelte:head>
	<title>Subcontratistas | Recursos Humanos - Construni ERP</title>
</svelte:head>

<!-- Ticket #187: franja "Resumen" al pie de cada pestaña (diseño de la clienta). -->
{#snippet resumen(titulo: string, icono: string, items: { icono: string; color: string; valor: string; texto: string; detalle?: string }[])}
	<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden flex flex-col lg:flex-row min-w-0">
		<div class="relative shrink-0 lg:w-48">
			<div class="absolute inset-0 bg-orange-500 resumen-corte"></div>
			<div class="relative h-full bg-slate-900 text-white flex items-center gap-3 px-5 py-4 resumen-corte-int">
				<i class={`fas ${icono} text-2xl`}></i><span class="text-sm font-semibold leading-tight">{titulo}</span>
			</div>
		</div>
		<div class="flex-1 grid grid-cols-2 md:grid-cols-3 xl:grid-flow-col xl:auto-cols-[minmax(min-content,1fr)] gap-y-2 py-2 min-w-0">
			{#each items as it}
				{@const compacto = it.valor.includes(' + ') || it.valor.length > 11}
				<div class="flex items-center gap-3 px-4 py-1.5 min-w-0 xl:border-l xl:first:border-l-0 border-slate-100">
					<span class={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${it.color}`}><i class={`fas ${it.icono} text-lg`}></i></span>
					<span class="min-w-0">
						{#each it.valor.split(' + ') as v, i}<b class={`block text-slate-800 leading-tight tabular-nums whitespace-nowrap ${compacto ? 'text-base' : 'text-xl'}`} title={it.valor}>{i ? '+ ' : ''}{v}</b>{/each}
						<span class="block text-[11px] text-slate-600 leading-tight">{it.texto}</span>
						{#if it.detalle}<span class="block text-[10px] text-slate-400 leading-tight">{it.detalle}</span>{/if}
					</span>
				</div>
			{/each}
		</div>
	</div>
{/snippet}

{#snippet logo(s: Subcontratista | undefined)}
	{#if s?.proveedor?.logo_url}
		<img src={toDriveThumbnailUrl(s.proveedor.logo_url)} alt="" class="w-8 h-8 rounded-full object-cover bg-slate-100 shrink-0" referrerpolicy="no-referrer" />
	{:else}
		<span class="w-8 h-8 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center shrink-0"><i class="fas fa-helmet-safety text-xs"></i></span>
	{/if}
{/snippet}

{#snippet subCelda(s: Subcontratista | undefined, extra?: string)}
	<div class="flex items-center gap-2 min-w-[11rem]">
		{@render logo(s)}
		<span class="min-w-0"><span class="block font-semibold text-slate-700 leading-tight">{nombreSub(s)}</span>{#if extra}<span class="block text-[10px] text-slate-400 font-normal">{extra}</span>{/if}</span>
	</div>
{/snippet}

{#snippet avance(pct: number)}
	<div class="flex items-center gap-2 min-w-[7rem]"><div class="h-1.5 flex-1 rounded bg-slate-100 overflow-hidden"><div class="h-full rounded bg-blue-600" style:width={`${pct}%`}></div></div><span class="text-[11px] font-semibold text-slate-700 tabular-nums w-9 text-right">{pct}%</span></div>
{/snippet}

{#snippet cabecera(texto: string, accion?: { texto: string; fn: () => void })}
	<div class="flex items-center justify-between gap-2 mb-3">
		<h3 class="text-sm font-bold text-slate-800">{texto}</h3>
		{#if accion}<button type="button" onclick={accion.fn} class="text-xs font-semibold text-blue-600 hover:underline shrink-0">{accion.texto}</button>{/if}
	</div>
{/snippet}

{#snippet barras(lista: { texto: string; n: number }[], color: string, vacio: string, sufijo = '', max: number | null = null)}
	{#if lista.length}
		{@const tope = max ?? Math.max(...lista.map((x) => x.n))}
		<div class="flex flex-col gap-2">
			{#each lista as x}
				<div class="grid items-center gap-2 text-[11px]" style="grid-template-columns: minmax(0, 8.5rem) minmax(0, 1fr) auto">
					<span class="text-slate-600 truncate" title={x.texto}>{x.texto}</span>
					<div class="h-3 rounded bg-slate-100 overflow-hidden"><div class={`h-full rounded ${color}`} style:width={`${tope ? (x.n / tope) * 100 : 0}%`}></div></div>
					<b class="text-slate-700 text-right whitespace-nowrap">{x.n}{sufijo}</b>
				</div>
			{/each}
		</div>
	{:else}
		<div class="py-8 text-center text-xs text-slate-400">{vacio}</div>
	{/if}
{/snippet}

{#snippet paginacion(pg: { paginas: number; desde: number; hasta: number; total: number; p: number }, unidad: string)}
	<div class="flex flex-wrap items-center justify-between gap-2 mt-3 text-[11px] text-slate-500">
		<span>Mostrando {pg.desde} a {pg.hasta} de {pg.total} {unidad}</span>
		{#if pg.paginas > 1}
			<div class="flex items-center gap-1">
				<button type="button" disabled={pg.p === 1} onclick={() => (pagina = pg.p - 1)} class="w-7 h-7 rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Anterior"><i class="fas fa-chevron-left text-[10px]"></i></button>
				{#each Array.from({ length: pg.paginas }, (_, i) => i + 1).filter((n) => n === 1 || n === pg.paginas || Math.abs(n - pg.p) <= 1) as n, i (n)}
					{#if i && n - (Array.from({ length: pg.paginas }, (_, k) => k + 1).filter((m) => m === 1 || m === pg.paginas || Math.abs(m - pg.p) <= 1)[i - 1]) > 1}<span class="px-1">…</span>{/if}
					<button type="button" onclick={() => (pagina = n)} class={`min-w-7 h-7 px-1 rounded-lg border text-xs ${pg.p === n ? 'bg-blue-600 border-blue-600 text-white font-bold' : 'border-slate-200 hover:bg-slate-50'}`}>{n}</button>
				{/each}
				<button type="button" disabled={pg.p === pg.paginas} onclick={() => (pagina = pg.p + 1)} class="w-7 h-7 rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Siguiente"><i class="fas fa-chevron-right text-[10px]"></i></button>
			</div>
		{/if}
	</div>
{/snippet}

{#snippet badge(texto: string, clase: string)}
	<span class={`px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${clase}`}>{texto}</span>
{/snippet}

{#snippet menu(id: string, opciones: { texto: string; icono: string; fn: () => void; peligro?: boolean; href?: string | null }[])}
	<div class="relative">
		<button type="button" aria-label="Acciones" aria-haspopup="menu" aria-expanded={menuFila === id} onclick={(e) => alternarMenu(id, e, opciones.length)} class="w-7 h-7 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><i class="fas fa-ellipsis-vertical"></i></button>
		{#if menuFila === id}
			<button type="button" class="fixed inset-0 z-20 cursor-default" aria-label="Cerrar menú" onclick={() => (menuFila = null)}></button>
			<div style={menuEstilo} class="fixed z-30 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
				{#each opciones as o}
					{#if o.href}
						<a href={o.href} target="_blank" rel="noopener noreferrer" onclick={() => (menuFila = null)} class="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-blue-50"><i class={`fas ${o.icono} w-4 text-blue-600`}></i>{o.texto}</a>
					{:else if o.href !== null}
						<button type="button" onclick={() => { menuFila = null; o.fn(); }} class={`w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-blue-50 ${o.peligro ? 'text-rose-600' : 'text-slate-700'}`}><i class={`fas ${o.icono} w-4 ${o.peligro ? 'text-rose-500' : 'text-blue-600'}`}></i>{o.texto}</button>
					{/if}
				{/each}
			</div>
		{/if}
	</div>
{/snippet}

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo={verEliminados ? 'Subcontratistas eliminados' : 'Subcontratistas'} subtitulo={verEliminados ? 'Solo administradores: restaurar o eliminar permanentemente' : 'Gestión y control de subcontratistas y sus contratos'}>
		{#snippet acciones()}
			{#if !verEliminados}
				<div class="relative">
					<i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400"></i>
					<input bind:value={busqueda} placeholder="Buscar subcontratista, RUC, contacto, obra…" class="h-10 w-60 sm:w-72 rounded-xl border border-slate-200 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
				</div>
				<button type="button" onclick={() => (mSub = { open: true, sub: null })} disabled={sinMigracion} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm disabled:opacity-50"><i class="fas fa-plus"></i> Nuevo Subcontratista</button>
			{/if}
			{#if esAdmin}
				<button type="button" onclick={() => (verEliminados = !verEliminados)} class={`h-10 px-3 rounded-xl border text-sm font-semibold flex items-center gap-2 ${verEliminados ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
					<i class={`fas ${verEliminados ? 'fa-arrow-left' : 'fa-trash-can-arrow-up'}`}></i>{verEliminados ? 'Volver' : 'Ver eliminados'}
				</button>
			{/if}
		{/snippet}
	</Encabezado>

	{#if cargando}
		<div class="flex-1 flex items-center justify-center py-24 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando subcontratistas…</span></div>
	{:else if sinMigracion}
		<div class="m-6 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800"><i class="fas fa-database mr-2"></i>Falta aplicar la migración <b>20261218100000_rrhh_subcontratistas.sql</b> en esta base de datos.</div>
	{:else if verEliminados}
		<div class="p-4 sm:p-6 flex flex-col gap-4">
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4">
				{@render cabecera(`Subcontratistas dados de baja (${subsBaja.length})`)}
				<div class="overflow-x-auto">
					<table class="w-full text-xs">
						<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2"><th>RUC</th><th>Subcontratista</th><th>Especialidad</th><th>Contratos</th><th class="text-right">Acciones</th></tr></thead>
						<tbody>
							{#each subsBaja as s (s.id_subcontratista)}
								<tr class="border-t border-slate-100 [&_td]:px-2 [&_td]:py-2">
									<td>{s.proveedor?.ruc ?? '—'}</td><td class="font-semibold text-slate-700">{nombreSub(s)}</td><td>{s.especialidad}</td><td>{datos.contratos.filter((c) => c.id_subcontratista === s.id_subcontratista).length}</td>
									<td class="text-right whitespace-nowrap">
										<button type="button" onclick={() => pedir('Restaurar subcontratista', `¿Restaurar a ${nombreSub(s)}?`, 'Restaurar', async () => { await cambiarEstadoSubcontratista(supabase, s.id_subcontratista, 'activo'); toast.success('Restaurado.'); }, false)} class="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100">Restaurar</button>
										<button type="button" onclick={() => (confirmarAdmin = { titulo: 'Eliminar subcontratista permanentemente', mensaje: `Se borrará la ficha de ${nombreSub(s)} con TODOS sus contratos, valorizaciones, evaluaciones, incidencias y documentos. El proveedor se conserva. Ingresa el correo y la contraseña de un administrador.`, accion: () => eliminarSubcontratistaPermanente(supabase, s.id_subcontratista) })} class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100 ml-1">Eliminar permanentemente</button>
									</td>
								</tr>
							{:else}
								<tr><td colspan="5" class="py-8 text-center text-slate-400">No hay subcontratistas dados de baja.</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			</div>
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4">
				{@render cabecera(`Contratos dados de baja (${contratosBaja.length})`)}
				<div class="overflow-x-auto">
					<table class="w-full text-xs">
						<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2"><th>N°</th><th>Subcontratista</th><th>Obra / Proyecto</th><th>Vigencia</th><th class="text-right">Monto</th><th class="text-right">Acciones</th></tr></thead>
						<tbody>
							{#each contratosBaja as c (c.id_subcontrato)}
								<tr class="border-t border-slate-100 [&_td]:px-2 [&_td]:py-2">
									<td>{c.numero || `#${c.id_subcontrato}`}</td><td class="font-semibold text-slate-700">{nombreSub(subPorId.get(c.id_subcontratista))}</td><td>{nombreCentroSub(c.centro)}</td><td>{fmtFecha(c.fecha_inicio)} – {fmtFecha(c.fecha_fin)}</td><td class="text-right tabular-nums">{fmt(c.monto, c.moneda)}</td>
									<td class="text-right whitespace-nowrap">
										<button type="button" onclick={() => restaurarContrato(c)} class="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100">Restaurar</button>
										<button type="button" onclick={() => (confirmarAdmin = { titulo: 'Eliminar contrato permanentemente', mensaje: 'Se borrará el contrato con sus valorizaciones e incidencias. Ingresa el correo y la contraseña de un administrador.', accion: () => eliminarContratoPermanente(supabase, c.id_subcontrato) })} class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100 ml-1">Eliminar permanentemente</button>
									</td>
								</tr>
							{:else}
								<tr><td colspan="6" class="py-8 text-center text-slate-400">No hay contratos dados de baja.</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			</div>
		</div>
	{:else}
		<div class="p-4 sm:p-6 flex flex-col gap-4">
			<!-- Ticket #181: área del contrato; filtra tarjetas y todas las pestañas. -->
			<div class="flex flex-wrap items-center gap-2">
				<div class="inline-flex gap-1 p-1 rounded-xl bg-slate-100" role="group" aria-label="Área">
					{#each [{ v: '', t: 'Todas' }, ...AREAS_SUB.map((a) => ({ v: a, t: a === 'Obra' ? 'Obras' : a }))] as op (op.v)}
						<button type="button" aria-pressed={fArea === op.v} onclick={() => { fArea = op.v as '' | AreaSub; fObra = ''; }} class={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors ${fArea === op.v ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-white'}`}>{op.t}</button>
					{/each}
				</div>
				{#if fArea}<span class="text-xs text-slate-500">Solo contratos de {fArea === 'Obra' ? 'obras' : fArea.toLowerCase()}.</span>{/if}
			</div>
			<!-- Pestañas -->
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-2 overflow-x-auto">
				<div class="flex gap-1 min-w-max" role="tablist">
					{#each TABS as t}
						<button type="button" role="tab" aria-selected={tab === t.id} onclick={() => (tab = t.id)} class={`px-4 py-3 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${tab === t.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>{t.texto}</button>
					{/each}
				</div>
			</div>

			<!-- Filtros -->
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
				<div class="filtros-sub">
					<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600 truncate">Tipo de Contrato</span><SelectConSaldo options={[{ value: '', label: 'Todos' }, ...TIPOS_CONTRATO]} value={fTipo} onchange={(v) => (fTipo = v)} /></div>
					<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600 truncate">Modalidad de Pago</span><SelectConSaldo options={[{ value: '', label: 'Todas' }, ...MODALIDADES.map((m) => ({ value: m.value, label: m.corto }))]} value={fModalidad} onchange={(v) => (fModalidad = v)} /></div>
					<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600 truncate">Especialidad</span><SelectConSaldo options={opcionesEspecialidad} value={fEspecialidad} onchange={(v) => (fEspecialidad = v)} /></div>
					<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600 truncate">Estado</span><SelectConSaldo options={OPC_ESTADO} value={fEstado} onchange={(v) => (fEstado = v)} /></div>
					<div class="flex flex-col gap-1 min-w-0"><span class="text-xs font-semibold text-slate-600 truncate">Obra / Proyecto</span><SelectConSaldo options={opcionesObra} value={fObra} onchange={(v) => (fObra = v)} /></div>
					<div class="flex flex-col gap-1 min-w-0 f-ancho">
						<span class="text-xs font-semibold text-slate-600 truncate">Vigencia entre</span>
						<div class="grid items-center gap-1.5" style="grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)">
							<input type="date" bind:value={fDesde} class="h-10 w-full min-w-0 rounded-xl border border-slate-200 px-2 text-xs" aria-label="Desde" />
							<span class="text-slate-400 text-xs">a</span>
							<input type="date" bind:value={fHasta} class="h-10 w-full min-w-0 rounded-xl border border-slate-200 px-2 text-xs" aria-label="Hasta" />
						</div>
					</div>
					<div class="flex items-center gap-1.5 f-ancho">
						<button type="button" onclick={() => (avanzados = !avanzados)} title="Filtros avanzados" class={`h-10 px-3 rounded-xl border text-sm font-semibold flex items-center gap-2 whitespace-nowrap ${avanzados ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
							<i class="fas fa-sliders"></i><span class="lg:hidden 2xl:inline">Filtros avanzados</span>
						</button>
						{#if hayFiltros}<button type="button" onclick={limpiar} title="Limpiar filtros" class="h-10 w-10 shrink-0 rounded-xl border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200"><i class="fas fa-xmark"></i></button>{/if}
					</div>
				</div>
				{#if avanzados}
					<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 border-t border-slate-100 pt-3">
						<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Moneda</span><SelectConSaldo options={[{ value: '', label: 'Todas' }, { value: 'PEN', label: 'Soles' }, { value: 'USD', label: 'Dólares' }]} value={fMoneda} onchange={(v) => (fMoneda = v)} /></div>
						<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Incidencias</span><SelectConSaldo options={[{ value: '', label: 'Todas' }, { value: 'abiertas', label: 'Con incidencias abiertas' }]} value={fIncidencias} onchange={(v) => (fIncidencias = v)} /></div>
					</div>
				{/if}
			</div>

			{#if tab === 'lista'}
				{@const pg = paginar(subsFiltrados)}
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<div class="flex items-center justify-between gap-2 mb-3">
						<h3 class="text-sm font-bold text-slate-800"><i class="fas fa-users text-slate-500 mr-1.5"></i>Lista de Subcontratistas</h3>
						<button type="button" onclick={() => (verMapa = true)} class="h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 flex items-center gap-1.5"><i class="fas fa-location-dot"></i>Ver mapa</button>
					</div>
					<div class="overflow-x-auto">
						<table class="w-full text-xs">
							<thead>
								<tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:whitespace-nowrap">
									<th class="text-center">#</th><th>Foto</th><th>RUC</th><th>Subcontratista</th><th>Especialidad</th><th>Obra / Proyecto</th><th class="text-center">Contratos</th><th>Estado</th><th class="text-right">Monto Vigente</th><th class="text-center">Acciones</th>
								</tr>
							</thead>
							<tbody>
								{#each pg.filas as s, idx (s.id_subcontratista)}
									{@const r = resumenSub(s)}
									<tr class="border-t border-slate-100 hover:bg-slate-50/60 [&_td]:px-2 [&_td]:py-2">
										<td class="text-center text-slate-500">{pg.desde + idx}</td>
										<td>{@render logo(s)}</td>
										<td class="whitespace-nowrap text-slate-600 tabular-nums">{s.proveedor?.ruc ?? '—'}</td>
										<td class="min-w-[11rem]"><span class="block font-semibold text-slate-700">{nombreSub(s)}</span>{#if r.trabajadores}<span class="block text-[10px] text-slate-400">{r.trabajadores} trabajador{r.trabajadores === 1 ? '' : 'es'} en Personal</span>{/if}</td>
										<td class="text-slate-600 whitespace-nowrap">{s.especialidad}</td>
										<td class="text-slate-600 min-w-[9rem]">{r.obras.join(', ') || '—'}</td>
										<td class="text-center font-semibold text-slate-700" title="Contratos vigentes">{r.activos}</td>
										<td>{@render badge(ESTADO_SUB[r.estado].texto, ESTADO_SUB[r.estado].clase)}</td>
										<td class="text-right tabular-nums text-slate-700 whitespace-nowrap">{#if r.activos}{#each textoMontos(r.montos).split(' + ') as m}<div>{m}</div>{/each}{:else}—{/if}</td>
										<td class="text-center">
											{@render menu(`s${s.id_subcontratista}`, [
												{ texto: 'Editar', icono: 'fa-pen', fn: () => (mSub = { open: true, sub: s }) },
												{ texto: 'Nuevo contrato', icono: 'fa-file-signature', fn: () => abrirContrato({ contrato: null, idSub: s.id_subcontratista }) },
												{ texto: 'Evaluar desempeño', icono: 'fa-star-half-stroke', fn: () => (mEval = { open: true, ev: null, idSub: s.id_subcontratista }) },
												{ texto: 'Subir documento', icono: 'fa-file-arrow-up', fn: () => (mDoc = { open: true, doc: null, idSub: s.id_subcontratista }) },
												{ texto: 'Ver contratos', icono: 'fa-list', fn: () => { busqueda = s.proveedor?.ruc || nombreSub(s); tab = 'contratos'; } },
												{ texto: 'Dar de baja', icono: 'fa-trash-can', fn: () => darDeBajaSub(s), peligro: true }
											])}
										</td>
									</tr>
								{:else}
									<tr><td colspan="10" class="py-10 text-center text-slate-400">{hayFiltros ? 'Ningún subcontratista coincide con los filtros.' : 'Aún no hay subcontratistas. Registra el primero con "+ Nuevo Subcontratista".'}</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
					{@render paginacion(pg, 'subcontratistas')}
				</div>

				{@render resumen('Resumen Subcontratistas', 'fa-chart-simple', [
					{ icono: 'fa-users', color: 'bg-orange-50 text-orange-500', valor: String(kpis.total), texto: 'Subcontratistas', detalle: `(${kpis.conContrato} con contrato vigente)` },
					{ icono: 'fa-file-circle-check', color: 'bg-emerald-50 text-emerald-600', valor: String(kpis.activos), texto: 'Contratos activos', detalle: 'En ejecución' },
					{ icono: 'fa-triangle-exclamation', color: 'bg-amber-50 text-amber-500', valor: String(kpis.porVencer), texto: 'Por vencer', detalle: `(≤ ${DIAS_POR_VENCER} días)` },
					{ icono: 'fa-calendar-xmark', color: 'bg-rose-50 text-rose-500', valor: String(kpis.vencidos), texto: 'Vencidos', detalle: 'Requieren atención' },
					{ icono: 'fa-sack-dollar', color: 'bg-teal-50 text-teal-600', valor: kpis.porPagar || 'S/ 0.00', texto: 'Total por pagar', detalle: kpis.porAprobar ? `Aprobadas · ${kpis.porAprobar} por aprobar` : '(Valorizaciones aprobadas)' },
					{ icono: 'fa-money-check-dollar', color: 'bg-violet-50 text-violet-600', valor: kpis.pagosMes, texto: 'Pagos del mes', detalle: 'A subcontratistas' }
				])}

				<!-- Fila de gráficos -->
				<div class="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-4">
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Subcontratistas por Especialidad')}
						{@render barras(porEspecialidad, 'bg-blue-500', 'Sin subcontratistas registrados.')}
					</div>
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Contratos por Obra / Proyecto', { texto: 'Ver contratos', fn: () => (tab = 'contratos') })}
						{@render barras(porObra, 'bg-indigo-500', 'Sin contratos vigentes.')}
					</div>
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Rendimiento Promedio en Obra', { texto: 'Ver evaluaciones', fn: () => (tab = 'evaluaciones') })}
						{@render barras(rendimiento, 'bg-emerald-500', 'Aún no hay evaluaciones en los últimos 12 meses.', '/100', 100)}
						{#if rendimiento.length}<p class="text-[10px] text-slate-400 mt-2">Promedio de las evaluaciones de desempeño (últimos 12 meses).</p>{/if}
					</div>
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Alertas y Control')}
						<div class="flex flex-col gap-1">
							{#each alertas as a}
								<button type="button" onclick={a.ir} class="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 text-[11px] text-left">
									<i class={`fas ${a.icono} w-4 text-center`}></i>
									<span class="flex-1 text-slate-600">{a.texto}</span>
									<span class={`min-w-6 text-center px-1.5 py-0.5 rounded-full font-bold ${a.n ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-500'}`}>{a.n}</span>
								</button>
							{/each}
						</div>
					</div>
				</div>

				<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
					<!-- Modalidad de pago -->
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Modalidad de Pago')}
						<div class="flex flex-col sm:flex-row items-center gap-4">
							<Dona segmentos={modalidades.map((m) => ({ valor: m.n, color: m.color }))} centro={String(vigentesFiltrados.length)} subtitulo="Contratos activos" size={120} />
							<div class="w-full flex flex-col gap-1.5 text-[11px]">
								{#each modalidades as m}
									<div class="flex items-center gap-2">
										<span class="w-2.5 h-2.5 rounded-full shrink-0" style:background-color={m.color}></span>
										<span class="flex-1 text-slate-600 truncate">{m.label}</span>
										<b class="text-slate-800">{m.n}</b>
										<span class="text-slate-400 w-9 text-right">({vigentesFiltrados.length ? Math.round((m.n / vigentesFiltrados.length) * 100) : 0}%)</span>
									</div>
								{/each}
							</div>
						</div>
					</div>
					<!-- Pagos -->
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Pagos a Subcontratistas', { texto: 'Ver reporte', fn: () => (tab = 'pagos') })}
						<div class="grid grid-cols-3 gap-1 text-center mb-2">
							<div><div class="text-[10px] text-slate-400">Total pagado {hoy.slice(0, 4)}</div><div class="text-xs font-bold text-slate-800">{pagosResumen.anio}</div></div>
							<div><div class="text-[10px] text-slate-400">Pagado este mes</div><div class="text-xs font-bold text-emerald-600">{pagosResumen.mes}</div></div>
							<div><div class="text-[10px] text-slate-400">Por pagar</div><div class="text-xs font-bold text-amber-600">{pagosResumen.pendiente}</div></div>
						</div>
						<div class="flex items-center justify-between text-[10px] text-slate-400 mb-1">
							<span>Últimos 6 meses ({simboloMoneda(monedaGrafico)})</span>
							{#if monedasPagadas.length > 1}
								<span class="flex rounded-lg border border-slate-200 overflow-hidden" role="group" aria-label="Moneda del gráfico">
									{#each monedasPagadas as m}<button type="button" aria-pressed={m === monedaGrafico} onclick={() => (monedaElegida = m)} class={`px-2 py-0.5 font-semibold ${m === monedaGrafico ? 'bg-blue-600 text-white' : 'text-slate-500 hover:bg-slate-50'}`}>{simboloMoneda(m)}</button>{/each}
								</span>
							{/if}
						</div>
						<svg viewBox={`0 0 300 ${linea.H + 16}`} class="w-full h-auto" role="img" aria-label={`Pagos de los últimos 6 meses en ${monedaGrafico === 'USD' ? 'dólares' : 'soles'}`}>
							<path d={linea.area} fill="#3b82f6" fill-opacity="0.08" />
							<path d={linea.d} fill="none" stroke="#3b82f6" stroke-width="2" stroke-linejoin="round" />
							{#each linea.pts as p}
								<circle cx={p.x} cy={p.y} r="3" fill="#fff" stroke="#3b82f6" stroke-width="2"><title>{MESES[Number(p.mes.slice(5)) - 1]} {p.mes.slice(0, 4)}: {fmt(p.monto, monedaGrafico)}</title></circle>
								<text x={p.x} y={linea.H + 13} text-anchor="middle" class="fill-slate-400" font-size="9">{MESES[Number(p.mes.slice(5)) - 1]}</text>
							{/each}
						</svg>
					</div>
				</div>
			{:else if tab === 'contratos'}
				{@const pg = paginar(contratosFiltrados)}
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<div class="flex items-center justify-between gap-2 mb-3">
						<h3 class="text-sm font-bold text-slate-800"><i class="far fa-file-lines text-slate-500 mr-1.5"></i>Contratos</h3>
						<button type="button" onclick={() => abrirContrato({ contrato: null, idSub: null })} class="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"><i class="fas fa-plus mr-1"></i>Nuevo contrato</button>
					</div>
					<div class="overflow-x-auto">
						<table class="w-full text-xs">
							<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:whitespace-nowrap"><th class="text-center">#</th><th>Subcontratista</th><th>Obra / Proyecto</th><th>Tipo</th><th>Modalidad</th><th>Inicio</th><th>Vencimiento</th><th class="text-right">Monto</th><th class="text-right">Valorizado</th><th>Avance</th><th>Estado</th><th class="text-center">Acciones</th></tr></thead>
							<tbody>
								{#each pg.filas as c, idx (c.id_subcontrato)}
									{@const est = estadoVisible(c, hoy)}
									{@const alerta = contratoPorVencer(c, hoy) || est === 'vencido'}
									<tr class="border-t border-slate-100 hover:bg-slate-50/60 [&_td]:px-2 [&_td]:py-2">
										<td class="text-center text-slate-500">{pg.desde + idx}</td>
										<td>{@render subCelda(subPorId.get(c.id_subcontratista), c.numero || `Contrato #${c.id_subcontrato}`)}</td>
										<td class="text-slate-600 min-w-[9rem]">{nombreCentroSub(c.centro)}</td>
										<td class="text-slate-600 whitespace-nowrap">{etiquetaDe(TIPOS_CONTRATO, c.tipo_contrato)}</td>
										<td class="text-slate-600 whitespace-nowrap">{MODALIDADES.find((m) => m.value === c.modalidad_pago)?.corto}</td>
										<td class="whitespace-nowrap text-slate-600">{fmtFecha(c.fecha_inicio)}</td>
										<td class="whitespace-nowrap">{#if alerta}<span class="px-2 py-0.5 rounded-md bg-rose-50 text-rose-600 font-semibold" title={textoVence(c.fecha_fin)}>{fmtFecha(c.fecha_fin)}</span>{:else}<span class="text-slate-600">{fmtFecha(c.fecha_fin)}</span>{/if}</td>
										<td class="text-right tabular-nums whitespace-nowrap">{fmt(c.monto, c.moneda)}</td>
										<td class="text-right tabular-nums whitespace-nowrap">{fmt(valorizadoPorContrato.get(c.id_subcontrato) ?? 0, c.moneda)}</td>
										<td>{@render avance(avanceDe(c))}</td>
										<td>{@render badge(ESTADOS_SUBCONTRATO[est].texto, ESTADOS_SUBCONTRATO[est].clase)}</td>
										<td class="text-center">
											{@render menu(`c${c.id_subcontrato}`, [
												{ texto: c.estado === 'borrador' ? 'Continuar borrador' : 'Editar', icono: 'fa-pen', fn: () => abrirContrato({ contrato: c, idSub: null }) },
												{ texto: 'Ver contrato firmado', icono: 'fa-paperclip', fn: () => {}, href: c.archivo_url },
												...(c.estado === 'borrador'
													? []
													: [
															{ texto: 'Registrar valorización', icono: 'fa-file-invoice-dollar', fn: () => (mVal = { open: true, val: null, idContrato: c.id_subcontrato }) },
															{ texto: 'Registrar incidencia', icono: 'fa-triangle-exclamation', fn: () => (mInc = { open: true, inc: null }) }
														]),
												{ texto: 'Dar de baja', icono: 'fa-trash-can', fn: () => darDeBajaContrato(c), peligro: true }
											])}
										</td>
									</tr>
								{:else}
									<tr><td colspan="12" class="py-10 text-center text-slate-400">{hayFiltros ? 'Ningún contrato coincide con los filtros.' : 'Aún no hay contratos.'}</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
					{@render paginacion(pg, 'contratos')}
				</div>

				{@render resumen('Resumen de Contratos', 'fa-chart-simple', [
					{ icono: 'fa-users', color: 'bg-orange-50 text-orange-500', valor: String(resumenContratos.registrados), texto: 'Contratos registrados' },
					{ icono: 'fa-file-lines', color: 'bg-slate-100 text-slate-600', valor: String(resumenContratos.activos), texto: 'Contratos activos' },
					{ icono: 'fa-circle-check', color: 'bg-emerald-50 text-emerald-600', valor: String(resumenContratos.cerrados), texto: 'Contratos cerrados', detalle: 'Finalizados o resueltos' },
					{ icono: 'fa-triangle-exclamation', color: 'bg-amber-50 text-amber-500', valor: String(resumenContratos.porVencer), texto: 'Por vencer', detalle: `(≤ ${DIAS_POR_VENCER} días)` },
					{ icono: 'fa-sack-dollar', color: 'bg-slate-100 text-slate-700', valor: resumenContratos.total, texto: 'Monto contractual total' },
					{ icono: 'fa-layer-group', color: 'bg-orange-50 text-orange-500', valor: resumenContratos.valorizado, texto: `Monto valorizado${resumenContratos.pct != null ? ` (${resumenContratos.pct}%)` : ''}` }
				])}

				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Contratos próximos a vencer', { texto: 'Ver todos →', fn: () => (fEstado = 'por_vencer') })}
					{#if proximos.length}
						<div class="overflow-x-auto">
							<table class="w-full text-xs">
								<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:whitespace-nowrap"><th class="text-center">#</th><th>Subcontratista</th><th>Obra / Proyecto</th><th>Vence en</th><th class="text-right">Monto</th><th>Avance</th><th>Estado</th><th class="text-center">Acción</th></tr></thead>
								<tbody>
									{#each proximos as c, idx (c.id_subcontrato)}
										{@const est = estadoVisible(c, hoy)}
										<tr class="border-t border-slate-100 [&_td]:px-2 [&_td]:py-2">
											<td class="text-center text-slate-500">{idx + 1}</td>
											<td>{@render subCelda(subPorId.get(c.id_subcontratista))}</td>
											<td class="text-slate-600 min-w-[9rem]">{nombreCentroSub(c.centro)}</td>
											<td class="whitespace-nowrap"><span class="px-2 py-0.5 rounded-md bg-rose-50 text-rose-600 font-semibold">{textoVenceEn(c.fecha_fin)}</span></td>
											<td class="text-right tabular-nums whitespace-nowrap">{fmt(c.monto, c.moneda)}</td>
											<td>{@render avance(avanceDe(c))}</td>
											<td>{@render badge(ESTADOS_SUBCONTRATO[est].texto, ESTADOS_SUBCONTRATO[est].clase)}</td>
											<td class="text-center"><button type="button" onclick={() => abrirContrato({ contrato: c, idSub: null })} aria-label="Abrir contrato" class="w-7 h-7 rounded-full border-2 border-orange-400 text-orange-500 hover:bg-orange-50"><i class="fas fa-arrow-right text-[11px]"></i></button></td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{:else}
						<div class="py-6 text-center text-xs text-slate-400">Ningún contrato vence en los próximos {DIAS_POR_VENCER} días.</div>
					{/if}
				</div>
			{:else if tab === 'pagos'}
				{@const pg = paginar(valsFiltradas)}
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<div class="flex flex-wrap items-center justify-between gap-2 mb-3">
						<h3 class="text-sm font-bold text-slate-800"><i class="fas fa-coins text-slate-500 mr-1.5"></i>Pagos y Valorizaciones</h3>
						<button type="button" onclick={() => (mVal = { open: true, val: null, idContrato: null })} class="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"><i class="fas fa-plus mr-1"></i>Registrar valorización</button>
					</div>
					<p class="text-[11px] text-slate-500 -mt-1 mb-2">Al aprobarse, la valorización pasa a Cuentas por Pagar; el pago se registra en Finanzas → Transacciones.</p>
					<div class="overflow-x-auto">
						<table class="w-full text-xs">
							<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:whitespace-nowrap"><th class="text-center">#</th><th>Contrato</th><th>Subcontratista</th><th>Obra / Proyecto</th><th class="text-center">Val. N°</th><th>Fecha</th><th class="text-right">Bruto</th><th class="text-right">Descuentos</th><th class="text-right">Neto</th><th>Estado</th><th>Fecha de pago</th><th class="text-center">Acciones</th></tr></thead>
							<tbody>
								{#each pg.filas as v, idx (v.id_valorizacion)}
									{@const c = contratoPorId.get(v.id_subcontrato)!}
									<tr class="border-t border-slate-100 hover:bg-slate-50/60 [&_td]:px-2 [&_td]:py-2">
										<td class="text-center text-slate-500">{pg.desde + idx}</td>
										<td class="whitespace-nowrap font-semibold text-blue-700">{c.numero || `#${c.id_subcontrato}`}</td>
										<td>{@render subCelda(subPorId.get(c.id_subcontratista))}</td>
										<td class="text-slate-600 min-w-[9rem]">{nombreCentroSub(c.centro)}</td>
										<td class="text-center">V-{String(v.numero).padStart(2, '0')}</td>
										<td class="whitespace-nowrap">{fmtFecha(v.fecha)}</td>
										<td class="text-right tabular-nums whitespace-nowrap">{fmt(v.monto_bruto, c.moneda)}</td>
										<td class="text-right tabular-nums whitespace-nowrap text-rose-600" title={`Adelanto ${fmt(v.amortizacion, c.moneda)} · Retención ${fmt(v.retencion, c.moneda)} · Penalidad ${fmt(v.penalidad, c.moneda)}`}>− {fmt(v.amortizacion + v.retencion + v.penalidad, c.moneda)}</td>
										<td class="text-right tabular-nums whitespace-nowrap font-bold text-slate-800">{fmt(v.monto_neto, c.moneda)}</td>
										<td>
											{@render badge(ESTADOS_VALORIZACION[v.estado].texto, ESTADOS_VALORIZACION[v.estado].clase)}
											{#if v.estado === 'observada' && v.comentario_revision}<div class="text-[10px] text-rose-600 mt-0.5 max-w-[11rem] line-clamp-2" title={v.comentario_revision}>{v.comentario_revision}</div>
											{:else if v.revisado_por && v.estado !== 'pendiente'}<div class="text-[10px] text-slate-400 mt-0.5 truncate max-w-[11rem]" title={`Aprobó ${v.revisado_por}`}>Aprobó {v.revisado_por}</div>{/if}
											{#if v.estado === 'aprobada' && v.id_cuenta_pagar}
												{@const pagadoV = pagadoVal.get(v.id_valorizacion) ?? 0}
												<div class="text-[10px] mt-0.5 font-semibold {pagadoV > 0 ? 'text-emerald-700' : 'text-amber-700'}" title="Cuenta por pagar N° {v.id_cuenta_pagar}. Se paga en Finanzas → Transacciones.">{pagadoV > 0 ? `Pagado ${fmt(pagadoV, 'PEN')} · saldo ${fmt(saldoVal(v), 'PEN')}` : `En Cuentas por Pagar N° ${v.id_cuenta_pagar}`}</div>
											{/if}
										</td>
										<td class="whitespace-nowrap">{fmtFecha(v.fecha_pago)}{#if v.referencia_pago}<div class="text-[10px] text-slate-400">{v.referencia_pago}</div>{/if}</td>
										<td class="text-center">
											{@render menu(`v${v.id_valorizacion}`, [
												...(puedeAprobar && v.estado === 'pendiente' ? [{ texto: 'Aprobar', icono: 'fa-circle-check', fn: () => aprobar(v) }] : []),
												...(puedeAprobar && v.estado === 'aprobada' ? [{ texto: v.id_cuenta_pagar ? 'Registrar pago (transacción)' : 'Registrar pago', icono: 'fa-money-bill-wave', fn: () => pagarValorizacion(v) }] : []),
												...(puedeAprobar && (v.estado === 'pendiente' || v.estado === 'aprobada') ? [{ texto: 'Observar', icono: 'fa-comment-dots', fn: () => (observar = v) }] : []),
												...(valorizacionEditable(v) ? [{ texto: v.estado === 'observada' ? 'Corregir' : 'Editar', icono: 'fa-pen', fn: () => (mVal = { open: true, val: v, idContrato: null }) }] : []),
												{ texto: 'Ver sustento', icono: 'fa-paperclip', fn: () => {}, href: v.archivo_url },
												...(puedeAprobar && v.estado === 'pagada' && !v.id_cuenta_pagar ? [{ texto: 'Anular pago', icono: 'fa-rotate-left', fn: () => deshacerPago(v), peligro: true }] : []),
												...(puedeAprobar && v.estado !== 'pagada' ? [{ texto: 'Eliminar', icono: 'fa-trash-can', fn: () => borrarDetalle('rrhh_valorizacion', v.id_valorizacion, `la valorización N° ${v.numero}`), peligro: true }] : [])
											])}
										</td>
									</tr>
								{:else}
									<tr><td colspan="12" class="py-10 text-center text-slate-400">No hay valorizaciones{hayFiltros ? ' con los filtros elegidos' : ''}.</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
					{@render paginacion(pg, 'valorizaciones')}
				</div>

				{@render resumen('Resumen Pagos y Valorizaciones', 'fa-chart-simple', [
					{ icono: 'fa-layer-group', color: 'bg-orange-50 text-orange-500', valor: montos(valsFiltradas.filter((v) => v.estado !== 'observada'), 'monto_bruto') || 'S/ 0.00', texto: 'Total valorizado', detalle: 'Monto bruto, sin observadas' },
					{ icono: 'fa-circle-check', color: 'bg-emerald-50 text-emerald-600', valor: textoMontos({ PEN: sumaSoles(pagosTxFiltrados), USD: 0 }) || 'S/ 0.00', texto: 'Pagado', detalle: `${pagosTxFiltrados.length} egreso${pagosTxFiltrados.length === 1 ? '' : 's'} en Transacciones` },
					{ icono: 'fa-hourglass-half', color: 'bg-amber-50 text-amber-500', valor: textoMontos(sumarPorMoneda(valsFiltradas.filter((v) => v.estado === 'aprobada'), monedaDe, (v) => (v.id_cuenta_pagar ? saldoVal(v) : v.monto_neto))) || 'S/ 0.00', texto: 'Por pagar', detalle: `Aprobadas · ${valsFiltradas.filter((v) => v.estado === 'pendiente').length} por aprobar` },
					{ icono: 'fa-vault', color: 'bg-violet-50 text-violet-600', valor: montos(valsFiltradas.filter((v) => v.estado !== 'observada'), 'retencion') || 'S/ 0.00', texto: 'Retenciones acumuladas', detalle: 'Garantía retenida' }
				])}

				<!-- Ticket #194: lo que de verdad se le pagó, registrado en Finanzas → Transacciones (cualquier obra). -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h3 class="text-sm font-bold text-slate-800">Pagos registrados en Transacciones</h3>
						<span class="text-xs font-bold text-emerald-700 tabular-nums">{fmt(sumaSoles(pagosTxFiltrados), 'PEN')}</span>
					</div>
					<p class="text-[11px] text-slate-500 mt-0.5 mb-2">Egresos hechos a los subcontratistas en Finanzas → Transacciones, de cualquier obra. Respetan los filtros de arriba (subcontratista, obra y fechas).</p>
					<div class="overflow-x-auto max-h-[26rem] overflow-y-auto">
						<table class="w-full text-xs">
							<thead class="sticky top-0"><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:whitespace-nowrap"><th>Fecha</th><th>Transacción</th><th>Subcontratista</th><th>Obra (de dónde sale)</th><th>Categoría</th><th class="text-right">Monto</th><th>Valorización</th></tr></thead>
							<tbody>
								{#each pagosTxFiltrados as p (p.id_transaccion)}
									{@const val = p.id_valorizacion ? valPorId.get(p.id_valorizacion) : undefined}
									<tr class="border-t border-slate-100 hover:bg-slate-50/60 [&_td]:px-2 [&_td]:py-2">
										<td class="whitespace-nowrap">{fmtFecha(p.fecha)}</td>
										<td class="whitespace-nowrap font-semibold text-blue-700">N° {p.id_transaccion}</td>
										<td>{@render subCelda(subPorProveedor.get(p.id_proveedor), p.descripcion ?? undefined)}</td>
										<td class="min-w-[9rem]">{nombreObra(p.id_centro_costo_origen)}</td>
										<td class="whitespace-nowrap">{p.categoria ?? '—'}</td>
										<td class="text-right tabular-nums whitespace-nowrap font-bold text-slate-800" title={p.tipo_moneda === 'dolares' ? `US$ ${p.monto_total.toLocaleString('es-PE', { minimumFractionDigits: 2 })}` : undefined}>{fmt(p.monto_soles, 'PEN')}</td>
										<td class="whitespace-nowrap">{#if val}{@render badge(`Val. N° ${val.numero}`, 'bg-blue-50 text-blue-700 border-blue-200')}{:else}<span class="text-slate-400">—</span>{/if}</td>
									</tr>
								{:else}
									<tr><td colspan="7" class="py-8 text-center text-slate-400">No hay egresos a subcontratistas{hayFiltros ? ' con los filtros elegidos' : ''}.</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
				</div>
				<!-- Ticket #190: lo aprobado y enviado del tareo de los trabajadores de cada subcontratista (por días asistidos). -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h3 class="text-sm font-bold text-slate-800">Tareo enviado del personal del subcontratista</h3>
						<span class="text-xs font-bold text-slate-700 tabular-nums">{fmt(Math.round(tareoFiltrado.reduce((t, x) => t + x.enviado, 0) * 100) / 100, 'PEN')}</span>
					</div>
					<p class="text-[11px] text-slate-500 mt-0.5 mb-2">Trabajadores cuyo empleador (ficha de Personal → Vínculo) es el subcontratista. Es lo enviado desde Asistencia → Tareo semanal, por obra y periodo; se paga en Cuentas por Pagar como planilla.</p>
					<div class="overflow-x-auto max-h-[26rem] overflow-y-auto">
						<table class="w-full text-xs">
							<thead class="sticky top-0"><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:whitespace-nowrap"><th>Subcontratista</th><th>Obra</th><th>Periodo</th><th class="text-center">Trabajadores</th><th class="text-right">Enviado</th><th class="text-right">Pagado</th><th>Estado</th></tr></thead>
							<tbody>
								{#each tareoFiltrado as t (`${t.id_subcontratista}-${t.id_centro_costo}-${t.inicio}`)}
									<tr class="border-t border-slate-100 hover:bg-slate-50/60 [&_td]:px-2 [&_td]:py-2">
										<td>{@render subCelda(subPorId.get(t.id_subcontratista))}</td>
										<td class="min-w-[9rem]">{nombreObra(t.id_centro_costo)}</td>
										<td class="whitespace-nowrap">{fmtFecha(t.inicio)} – {fmtFecha(t.fin)}</td>
										<td class="text-center">{t.trabajadores}</td>
										<td class="text-right tabular-nums whitespace-nowrap font-bold text-slate-800">{fmt(t.enviado, 'PEN')}</td>
										<td class="text-right tabular-nums whitespace-nowrap">{fmt(t.pagado, 'PEN')}</td>
										<td>{@render badge(t.pagado >= t.enviado - 0.005 ? 'Pagado' : t.pagado > 0 ? 'Pago parcial' : 'Por pagar', t.pagado >= t.enviado - 0.005 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : t.pagado > 0 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-600 border-slate-200')}</td>
									</tr>
								{:else}
									<tr><td colspan="7" class="py-8 text-center text-slate-400">No hay tareo enviado de personal de subcontratistas{hayFiltros ? ' con los filtros elegidos' : ''}. Para que aparezca, en la ficha del trabajador indica como empleador el RUC del subcontratista.</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
				</div>
			{:else if tab === 'evaluaciones'}
				{@const pg = paginar(evalFiltradas)}
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<div class="flex items-center justify-between gap-2 mb-3">
						<h3 class="text-sm font-bold text-slate-800"><i class="fas fa-chart-column text-slate-500 mr-1.5"></i>Evaluaciones de Desempeño</h3>
						<button type="button" onclick={() => (mEval = { open: true, ev: null, idSub: null })} class="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"><i class="fas fa-plus mr-1"></i>Evaluar desempeño</button>
					</div>
					<div class="overflow-x-auto">
						<table class="w-full text-xs">
							<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:whitespace-nowrap"><th>Fecha</th><th>Subcontratista</th><th>Contrato / Obra</th><th>Ámbito</th><th>Criterios</th><th class="text-center">Nota final</th><th>Evaluador</th><th class="text-center">Acciones</th></tr></thead>
							<tbody>
								{#each pg.filas as e (e.id_evaluacion)}
									{@const c = e.id_subcontrato ? contratoPorId.get(e.id_subcontrato) : null}
									<tr class="border-t border-slate-100 hover:bg-slate-50/60 [&_td]:px-2 [&_td]:py-2">
										<td class="whitespace-nowrap">{fmtFecha(e.fecha)}</td>
										<td>{@render subCelda(subPorId.get(e.id_subcontratista))}</td>
										<td class="text-slate-600 min-w-[9rem]">{c ? `${c.numero || `#${c.id_subcontrato}`} / ${nombreCentroSub(c.centro)}` : 'General'}</td>
										<td class="whitespace-nowrap text-slate-600"><i class={`fas ${ambitoEval(e.ambito).icono} text-blue-500 mr-1`}></i>{ambitoEval(e.ambito).label}</td>
										<td class="min-w-[12rem]"><div class="flex flex-wrap gap-1">{#each criteriosDe(e) as cr}<span class="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-slate-600 whitespace-nowrap">{cr.nombre} <b class="text-slate-800">{cr.puntaje}</b></span>{/each}</div></td>
										<td class="text-center"><span class={`px-2 py-0.5 rounded-full border font-bold ${desempenoDe(e.puntaje).clase}`} title={desempenoDe(e.puntaje).texto}>{e.puntaje}</span></td>
										<td class="text-slate-600">{e.evaluador ?? '—'}</td>
										<td class="text-center">
											{@render menu(`e${e.id_evaluacion}`, [
												{ texto: 'Editar', icono: 'fa-pen', fn: () => (mEval = { open: true, ev: e, idSub: null }) },
												{ texto: 'Eliminar', icono: 'fa-trash-can', fn: () => borrarDetalle('rrhh_subcontratista_evaluacion', e.id_evaluacion, 'la evaluación'), peligro: true }
											])}
										</td>
									</tr>
								{:else}
									<tr><td colspan="8" class="py-10 text-center text-slate-400">No hay evaluaciones{hayFiltros ? ' con los filtros elegidos' : ''}.</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
					{@render paginacion(pg, 'evaluaciones')}
				</div>

				{@render resumen('Resumen Evaluaciones', 'fa-chart-simple', [
					{ icono: 'fa-clipboard-list', color: 'bg-blue-50 text-blue-600', valor: String(resumenEval.n), texto: 'Evaluaciones realizadas' },
					...resumenEval.dist.map((d, i) => ({ icono: ['fa-circle-check', 'fa-thumbs-up', 'fa-circle-exclamation', 'fa-triangle-exclamation'][i], color: ['bg-emerald-50 text-emerald-600', 'bg-blue-50 text-blue-600', 'bg-amber-50 text-amber-500', 'bg-rose-50 text-rose-500'][i], valor: String(d.n), texto: d.texto, detalle: `(${d.rango} puntos)` })),
					{ icono: 'fa-star', color: 'bg-yellow-50 text-yellow-500', valor: resumenEval.n ? `${resumenEval.prom}/100` : '—', texto: 'Nota promedio general' }
				])}

				<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Nota Promedio por Subcontratista')}
						{@render barras(resumenEval.porSub, 'bg-blue-500', 'Aún no hay evaluaciones.', '', 100)}
					</div>
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Distribución de Evaluaciones')}
						<div class="flex flex-col sm:flex-row items-center gap-4">
							<Dona segmentos={resumenEval.dist.map((d) => ({ valor: d.n, color: d.color }))} centro={String(resumenEval.n)} subtitulo="Evaluaciones" size={120} />
							<div class="w-full flex flex-col gap-1.5 text-[11px]">
								{#each resumenEval.dist as d}
									<div class="flex items-center gap-2">
										<span class="w-2.5 h-2.5 rounded-sm shrink-0" style:background-color={d.color}></span>
										<span class="flex-1 text-slate-600">{d.texto} ({d.rango})</span>
										<b class="text-slate-800">{d.n}</b>
										<span class="text-slate-400 w-10 text-right">({resumenEval.n ? Math.round((d.n / resumenEval.n) * 100) : 0}%)</span>
									</div>
								{/each}
							</div>
						</div>
					</div>
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Promedio por Criterio')}
						{#if resumenEval.porCriterio.length}
							<div class="flex items-end justify-around gap-2 h-40 pt-4">
								{#each resumenEval.porCriterio as cr}
									<div class="flex flex-col items-center justify-end gap-1 h-full min-w-0 flex-1">
										<b class="text-sm text-slate-800">{cr.n}</b>
										<div class="w-full max-w-12 rounded-md bg-blue-400" style:height={`${Math.max(4, cr.n)}%`}></div>
										<span class="text-[10px] text-slate-600 text-center leading-tight line-clamp-2" title={cr.texto}>{cr.texto}</span>
									</div>
								{/each}
							</div>
						{:else}
							<div class="py-8 text-center text-xs text-slate-400">Aún no hay evaluaciones.</div>
						{/if}
					</div>
				</div>
			{:else if tab === 'incidencias'}
				{@const pg = paginar(incFiltradas)}
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<div class="flex items-center justify-between gap-2 mb-3">
						<h3 class="text-sm font-bold text-slate-800"><i class="fas fa-triangle-exclamation text-slate-500 mr-1.5"></i>Incidencias y Penalidades</h3>
						<button type="button" onclick={() => (mInc = { open: true, inc: null })} class="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"><i class="fas fa-plus mr-1"></i>Registrar incidencia</button>
					</div>
					<div class="overflow-x-auto">
						<table class="w-full text-xs">
							<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:whitespace-nowrap"><th class="text-center">#</th><th>Fecha</th><th>Subcontratista</th><th>Contrato / Obra</th><th>Tipo</th><th>Gravedad</th><th>Descripción</th><th class="text-right">Penalidad</th><th>Estado</th><th class="text-center">Acciones</th></tr></thead>
							<tbody>
								{#each pg.filas as i, idx (i.id_incidencia)}
									{@const c = contratoPorId.get(i.id_subcontrato)!}
									{@const g = GRAVEDADES.find((x) => x.value === i.gravedad)!}
									<tr class="border-t border-slate-100 hover:bg-slate-50/60 [&_td]:px-2 [&_td]:py-2">
										<td class="text-center text-slate-500">{pg.desde + idx}</td>
										<td class="whitespace-nowrap">{fmtFecha(i.fecha)}</td>
										<td>{@render subCelda(subPorId.get(c.id_subcontratista))}</td>
										<td class="text-slate-600 min-w-[9rem]">{c.numero || `#${c.id_subcontrato}`} / {nombreCentroSub(c.centro)}</td>
										<td>{@render badge(etiquetaDe(TIPOS_INCIDENCIA, i.tipo), i.tipo === 'penalidad' ? 'bg-orange-50 text-orange-700 border-orange-200' : 'bg-blue-50 text-blue-700 border-blue-200')}</td>
										<td>{@render badge(g.label, g.clase)}</td>
										<td class="text-slate-600 min-w-[14rem]"><div class="line-clamp-2" title={i.descripcion}>{i.descripcion}</div></td>
										<td class="text-right tabular-nums whitespace-nowrap font-semibold">{i.monto_penalidad ? fmt(i.monto_penalidad, c.moneda) : '—'}</td>
										<td>{@render badge(i.estado === 'abierta' ? 'Abierta' : 'Cerrada', i.estado === 'abierta' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200')}</td>
										<td class="text-center">
											{@render menu(`i${i.id_incidencia}`, [
												...(i.estado === 'abierta' ? [{ texto: 'Cerrar', icono: 'fa-circle-check', fn: () => cerrarIncidencia(i) }] : []),
												{ texto: 'Editar', icono: 'fa-pen', fn: () => (mInc = { open: true, inc: i }) },
												{ texto: 'Eliminar', icono: 'fa-trash-can', fn: () => borrarDetalle('rrhh_subcontrato_incidencia', i.id_incidencia, 'la incidencia'), peligro: true }
											])}
										</td>
									</tr>
								{:else}
									<tr><td colspan="10" class="py-10 text-center text-slate-400">No hay incidencias{hayFiltros ? ' con los filtros elegidos' : ''}.</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
					{@render paginacion(pg, 'registros')}
				</div>

				{@render resumen('Resumen Incidencias y Penalidades', 'fa-triangle-exclamation', [
					{ icono: 'fa-briefcase-medical', color: 'bg-rose-50 text-rose-500', valor: String(resumenInc.total), texto: 'Total incidencias' },
					{ icono: 'fa-gavel', color: 'bg-orange-50 text-orange-500', valor: String(resumenInc.conPenalidad), texto: 'Con penalidad', detalle: resumenInc.montoPenalidad },
					{ icono: 'fa-circle-check', color: 'bg-emerald-50 text-emerald-600', valor: String(resumenInc.cerradas), texto: 'Cerradas' },
					{ icono: 'fa-clock', color: 'bg-blue-50 text-blue-600', valor: String(resumenInc.abiertas), texto: 'Abiertas' }
				])}

				<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Incidencias por Estado')}
						<div class="flex flex-col sm:flex-row items-center gap-4">
							<Dona segmentos={[{ valor: resumenInc.abiertas, color: '#f43f5e' }, { valor: resumenInc.cerradas, color: '#10b981' }]} centro={String(resumenInc.total)} subtitulo="Incidencias" size={120} />
							<div class="w-full flex flex-col gap-1.5 text-[11px]">
								{#each [{ t: 'Abiertas', n: resumenInc.abiertas, c: '#f43f5e' }, { t: 'Cerradas', n: resumenInc.cerradas, c: '#10b981' }] as x}
									<div class="flex items-center gap-2">
										<span class="w-2.5 h-2.5 rounded-full shrink-0" style:background-color={x.c}></span>
										<span class="flex-1 text-slate-600">{x.t}</span>
										<b class="text-slate-800">{x.n}</b>
										<span class="text-slate-400 w-10 text-right">({resumenInc.total ? Math.round((x.n / resumenInc.total) * 100) : 0}%)</span>
									</div>
								{/each}
							</div>
						</div>
					</div>
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Incidencias por Causa')}
						{@render barras(resumenInc.porTipo, 'bg-blue-500', 'Sin incidencias.')}
					</div>
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						{@render cabecera('Penalidades por Subcontratista')}
						{#if resumenInc.porSub.length}
							{@const tope = Math.max(...resumenInc.porSub.map((x) => x.monto))}
							<div class="flex flex-col gap-2">
								{#each resumenInc.porSub as x}
									<div class="grid items-center gap-2 text-[11px]" style="grid-template-columns: minmax(0, 8.5rem) minmax(0, 1fr) auto">
										<span class="text-slate-600 truncate" title={x.texto}>{x.texto}</span>
										<div class="h-3 rounded bg-slate-100 overflow-hidden"><div class="h-full rounded bg-blue-600" style:width={`${tope ? (x.monto / tope) * 100 : 0}%`}></div></div>
										<b class="text-slate-700 text-right whitespace-nowrap tabular-nums">{fmt(x.monto, x.moneda)}</b>
									</div>
								{/each}
							</div>
						{:else}
							<div class="py-8 text-center text-xs text-slate-400">Sin penalidades.</div>
						{/if}
					</div>
				</div>
			{:else if tab === 'documentos'}
				{@const pg = paginar(docsFiltrados)}
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<div class="flex items-center justify-between gap-2 mb-3">
						<h3 class="text-sm font-bold text-slate-800"><i class="far fa-folder text-slate-500 mr-1.5"></i>Documentos</h3>
						<button type="button" onclick={() => (mDoc = { open: true, doc: null, idSub: null })} class="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"><i class="fas fa-plus mr-1"></i>Subir documento</button>
					</div>
					<div class="overflow-x-auto">
						<table class="w-full text-xs">
							<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:whitespace-nowrap"><th class="text-center">#</th><th>Subcontratista</th><th>Tipo</th><th>Documento</th><th>Contrato / Obra</th><th>Emisión</th><th>Vencimiento</th><th>Archivo</th><th>Estado</th><th class="text-center">Acciones</th></tr></thead>
							<tbody>
								{#each pg.filas as d, idx (d.id_documento)}
									{@const c = d.id_subcontrato ? contratoPorId.get(d.id_subcontrato) : null}
									{@const ed = estadoDoc(d)}
									<tr class="border-t border-slate-100 hover:bg-slate-50/60 [&_td]:px-2 [&_td]:py-2">
										<td class="text-center text-slate-500">{pg.desde + idx}</td>
										<td>{@render subCelda(subPorId.get(d.id_subcontratista))}</td>
										<td>{@render badge(etiquetaDe(TIPOS_DOCUMENTO, d.tipo), COLOR_TIPO_DOC[d.tipo] ?? 'bg-cyan-50 text-cyan-700 border-cyan-200')}</td>
										<td class="text-slate-700 min-w-[10rem]">{d.nombre}</td>
										<td class="text-slate-600 min-w-[9rem]">{c ? `${c.numero || `#${c.id_subcontrato}`} / ${nombreCentroSub(c.centro)}` : 'General'}</td>
										<td class="whitespace-nowrap">{fmtFecha(d.fecha_emision)}</td>
										<td class={`whitespace-nowrap ${claseVence(d.fecha_vencimiento)}`}>{fmtFecha(d.fecha_vencimiento)}{#if d.fecha_vencimiento && diasEntre(hoy, d.fecha_vencimiento) <= 30}<div class="text-[10px]">{textoVence(d.fecha_vencimiento)}</div>{/if}</td>
										<td class="whitespace-nowrap">{#if d.archivo_url}<a href={d.archivo_url} target="_blank" rel="noopener noreferrer" class="text-slate-700 hover:text-blue-600 hover:underline"><i class="fas fa-file-pdf text-rose-500 mr-1"></i>Ver archivo</a>{:else}<span class="text-slate-300">—</span>{/if}</td>
										<td>{@render badge(ESTADO_DOC[ed].texto, ESTADO_DOC[ed].clase)}</td>
										<td class="text-center">
											{@render menu(`d${d.id_documento}`, [
												{ texto: 'Editar', icono: 'fa-pen', fn: () => (mDoc = { open: true, doc: d, idSub: null }) },
												{ texto: 'Eliminar', icono: 'fa-trash-can', fn: () => borrarDetalle('rrhh_subcontratista_documento', d.id_documento, `el documento "${d.nombre}"`), peligro: true }
											])}
										</td>
									</tr>
								{:else}
									<tr><td colspan="10" class="py-10 text-center text-slate-400">No hay documentos{hayFiltros ? ' con los filtros elegidos' : ''}.</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
					{@render paginacion(pg, 'documentos')}
				</div>

				{@render resumen('Resumen Documentos', 'fa-folder-open', [
					{ icono: 'fa-file-lines', color: 'bg-blue-50 text-blue-600', valor: String(resumenDocs.total), texto: 'Total documentos' },
					{ icono: 'fa-circle-check', color: 'bg-emerald-50 text-emerald-600', valor: String(resumenDocs.vigentes), texto: 'Vigentes' },
					{ icono: 'fa-clock', color: 'bg-amber-50 text-amber-500', valor: String(resumenDocs.porVencer), texto: 'Por vencer', detalle: `(≤ ${DIAS_POR_VENCER} días)` },
					{ icono: 'fa-calendar-xmark', color: 'bg-rose-50 text-rose-500', valor: String(resumenDocs.vencidos), texto: 'Vencidos' },
					{ icono: 'fa-layer-group', color: 'bg-orange-50 text-orange-500', valor: String(resumenDocs.tipos.length), texto: 'Tipos de documento', detalle: resumenDocs.tipos.length ? `(${resumenDocs.tipos.slice(0, 4).join(', ')}${resumenDocs.tipos.length > 4 ? '…' : ''})` : undefined }
				])}
			{/if}

			<!-- Acciones rápidas -->
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-4 py-3">
				<div class="text-sm font-bold text-slate-800 mb-2">Acciones Rápidas</div>
				<div class="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2">
					{#each ACCIONES as a}
						<button type="button" onclick={a.fn} disabled={a.texto === 'Generar Reporte' && exportando} class="flex items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs text-slate-600 text-left hover:bg-blue-50 hover:text-blue-700 hover:border-blue-100 transition-colors disabled:opacity-60">
							<i class={`fas ${a.texto === 'Generar Reporte' && exportando ? 'fa-spinner fa-spin' : a.icono} text-blue-600`}></i><span class="leading-tight">{a.texto}</span>
						</button>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</div>

<SubcontratistaModal open={mSub.open} sub={mSub.sub} {proveedores} {ocupados} usuario={usuario()} onClose={() => (mSub = { open: false, sub: null })} onSaved={() => guardado(() => (mSub = { open: false, sub: null }))} />
<ValorizacionModal open={mVal.open} valorizacion={mVal.val} idContrato={mVal.idContrato} contratos={contratosOperativos} valorizaciones={datos.valorizaciones} {etiquetaContrato} {rucDeContrato} {hoy} usuario={usuario()} onClose={() => (mVal = { open: false, val: null, idContrato: null })} onSaved={() => guardado(() => (mVal = { open: false, val: null, idContrato: null }))} />
<PagoModal open={mPago.open} valorizacion={mPago.val} pendientes={porPagar} etiqueta={etiquetaValorizacion} {monedaDe} {hoy} pagado={pagadoVal} onPagarEnTransaccion={(v) => void pagarEnTransaccion(v)} onClose={() => (mPago = { open: false, val: null })} onSaved={() => guardado(() => (mPago = { open: false, val: null }))} />
<TransaccionModal
	open={mTx.open}
	mode="create"
	transaccion={mTx.prefill as any}
	dynamicOptions={opcionesTx}
	onClose={cerrarTx}
	onSaved={cerrarTx}
	onConfirm={confirmarPagoTx}
	confirmTitle={mTx.val ? `Pago de la valorización N° ${String(mTx.val.numero).padStart(2, '0')}` : null}
	confirmButtonLabel="Registrar pago"
	lockedFields={bloqueadosTx}
/>
<MapaSubcontratistas open={verMapa} nodos={nodosMapa} onClose={() => (verMapa = false)} />
<ObservarModal valorizacion={observar} etiqueta={etiquetaValorizacion} onClose={() => (observar = null)} onSaved={() => guardado(() => (observar = null))} />
<EvaluacionSubModal open={mEval.open} evaluacion={mEval.ev} idSubcontratista={mEval.idSub} subcontratistas={subsActivos} contratos={contratosActivos} {etiquetaContrato} {hoy} usuario={usuario()} onClose={() => (mEval = { open: false, ev: null, idSub: null })} onSaved={() => guardado(() => (mEval = { open: false, ev: null, idSub: null }))} />
<IncidenciaModal open={mInc.open} incidencia={mInc.inc} contratos={contratosOperativos} {etiquetaContrato} {hoy} usuario={usuario()} onClose={() => (mInc = { open: false, inc: null })} onSaved={() => guardado(() => (mInc = { open: false, inc: null }))} />
<DocumentoModal open={mDoc.open} documento={mDoc.doc} idSubcontratista={mDoc.idSub} subcontratistas={subsActivos} contratos={contratosActivos} {etiquetaContrato} usuario={usuario()} onClose={() => (mDoc = { open: false, doc: null, idSub: null })} onSaved={() => guardado(() => (mDoc = { open: false, doc: null, idSub: null }))} />

<ConfirmModal open={!!confirmar} title={confirmar?.titulo} message={confirmar?.mensaje} confirmLabel={confirmar?.texto} danger={confirmar?.peligro ?? true} onConfirm={ejecutar} onClose={() => (confirmar = null)} />
<AdminConfirmModal open={!!confirmarAdmin} title={confirmarAdmin?.titulo ?? ''} message={confirmarAdmin?.mensaje ?? ''} confirmLabel="Eliminar permanentemente" onConfirm={ejecutarAdmin} onClose={() => (confirmarAdmin = null)} />

<style>
	/* Filtros: CSS propio para que la grilla se aplique siempre (ver Personal → Resumen).
	   Celular: 2 columnas · tableta: 4 · desde 1024 px: todo en una fila. */
	.filtros-sub {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem 0.625rem;
		align-items: end;
	}
	.filtros-sub > .f-ancho {
		grid-column: span 2;
	}
	/* Ticket #187: corte diagonal con borde naranja del título de la franja Resumen. */
	.resumen-corte {
		clip-path: polygon(0 0, 100% 0, calc(100% - 22px) 100%, 0 100%);
	}
	.resumen-corte-int {
		clip-path: polygon(0 0, calc(100% - 8px) 0, calc(100% - 30px) 100%, 0 100%);
	}
	@media (min-width: 768px) {
		.filtros-sub {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
	@media (min-width: 1024px) {
		.filtros-sub {
			grid-template-columns: repeat(5, minmax(0, 1fr)) minmax(14rem, 1.6fr) auto;
		}
		.filtros-sub > .f-ancho {
			grid-column: auto;
		}
	}
</style>
