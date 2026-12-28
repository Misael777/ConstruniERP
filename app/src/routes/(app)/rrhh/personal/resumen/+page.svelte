<script lang="ts">
	/**
	 * Recursos Humanos → Personal → Resumen (diseño de la clienta, 17/12/2026). Todo con datos reales: fichas de
	 * Personal, sus obras/servicios (personal_obra), contratos (personal_contrato), evaluaciones (rrhh_evaluacion) y la
	 * asistencia de hoy (huelleros). Los filtros de arriba se aplican al Listado y a Contratos próximos a vencer.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { describeError } from '$lib/shared/describeError';
	import { EMPRESA_NOMBRE } from '$lib/shared/empresaConstantes';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import {
		alertasVencimiento,
		etiquetaCategoria,
		etiquetaPeriodicidad,
		getPersonal,
		hoyLima,
		nombreCompleto,
		obrasDe,
		vinculoDe,
		type Personal
	} from '$lib/modules/personal/services/personal.service';
	import { ESCALA, getEvaluaciones, nivelDe, nombreColaborador, nombrePeriodo, periodoDe, type EvaluacionLista } from '$lib/modules/evaluaciones/services/evaluaciones.service';
	import { activoEn, contratosPorVencer, diasEntre, getContratosPersonal, type ContratoPersonal } from '$lib/modules/rrhh/services/dashboardRrhh.service';
	import {
		ESTADOS_FICHA,
		PROFESIONES,
		areaDeCentro,
		cargoDe,
		contratoActual,
		estadoFicha,
		getCentrosInfo,
		nombreDeCentro,
		profesionDe,
		tipoPersonal,
		type CentroInfo,
		type EstadoFicha,
		type TipoPersonal
	} from '$lib/modules/rrhh/services/resumenPersonal.service';
	import { calcularAsistencia, getMarcasVarios } from '$lib/modules/asistencia/services/asistencia.service';
	import type { Horario } from '$lib/modules/personal/services/horarios.service';
	import FranjaResumen from '$lib/modules/evaluaciones/components/FranjaResumen.svelte';
	import Dona from '$lib/modules/evaluaciones/components/Dona.svelte';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';

	const hoy = hoyLima();
	const mesActual = periodoDe('mensual', hoy);

	let cargando = $state(true);
	let personal = $state<Personal[]>([]);
	let contratos = $state<ContratoPersonal[]>([]);
	let evaluaciones = $state<EvaluacionLista[]>([]);
	let centros = $state(new Map<number, CentroInfo>());
	/** Activos que debían marcar hoy y no tienen marcas (null = aún calculando o sin datos). */
	let sinMarcarHoy = $state<number | null>(null);

	onMount(async () => {
		const [p, c, e] = await Promise.allSettled([
			getPersonal(supabase),
			getContratosPersonal(supabase),
			getEvaluaciones(supabase, { desdePeriodo: `${Number(hoy.slice(0, 4)) - 1}-01` })
		]);
		if (p.status === 'fulfilled') personal = p.value;
		if (c.status === 'fulfilled') contratos = c.value;
		if (e.status === 'fulfilled') evaluaciones = e.value;
		try {
			centros = await getCentrosInfo(supabase, personal.flatMap(obrasDe));
		} catch (err) {
			toast.error(`No se pudieron cargar las obras y servicios. ${describeError(err)}`);
		}
		const fallo = [p, c, e].find((r): r is PromiseRejectedResult => r.status === 'rejected');
		if (fallo) toast.error(`Parte del resumen no se pudo cargar. ${describeError(fallo.reason)}`);
		cargando = false;
		void cargarAsistenciaHoy();
	});

	/** Asistencia de hoy: misma regla que Asistencia → Todos (horario de cada uno + sus marcas). */
	async function cargarAsistenciaHoy() {
		try {
			const activos = personal.filter((p) => activoEn(p, hoy) && p.pin);
			const idsHorario = [...new Set(activos.map((p) => p.id_horario).filter((x): x is number => x != null))];
			const [marcas, horarios] = await Promise.all([
				getMarcasVarios(supabase, activos.map((p) => p.pin), hoy, hoy),
				idsHorario.length
					? supabase.from('horario').select('*, horario_dia(*)').in('id_horario', idsHorario).then(({ data, error }) => {
							if (error) throw error;
							return (data ?? []) as Horario[];
						})
					: Promise.resolve([] as Horario[])
			]);
			const porHorario = new Map(horarios.map((h) => [h.id_horario, h]));
			sinMarcarHoy = activos.filter((p) => {
				const d = calcularAsistencia(marcas.get(p.pin) ?? [], p.id_horario ? (porHorario.get(p.id_horario) ?? null) : null, hoy, hoy, hoy, { ingreso: p.fecha_ingreso, cese: p.fecha_cese })[0];
				return d && d.marcas.length === 0 && !['descanso', 'fuera_contrato'].includes(d.estado);
			}).length;
		} catch {
			sinMarcarHoy = null;
		}
	}

	// ── Utilidades ──
	const fmtSoles = (n: number) => n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	const fmtFecha = (f: string | null | undefined) => (f ? f.split('-').reverse().join('/') : '—');
	const iniciales = (n: string) =>
		n
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((x) => x[0]!.toUpperCase())
			.join('') || '?';
	const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
	const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);
	const TIPOS: Record<TipoPersonal, { texto: string; clase: string }> = {
		obra: { texto: 'Obra', clase: 'bg-blue-50 text-blue-700 border-blue-200' },
		consultoria: { texto: 'Consultoría', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
		corporativo: { texto: 'Corporativo', clase: 'bg-violet-50 text-violet-700 border-violet-200' }
	};

	// ── Filas enriquecidas ──
	const contratosPorPersona = $derived.by(() => {
		const m = new Map<number, ContratoPersonal[]>();
		for (const c of contratos) m.set(c.id_personal, [...(m.get(c.id_personal) ?? []), c]);
		return m;
	});
	const filas = $derived(
		personal.map((p) => {
			const ids = obrasDe(p);
			const contrato = contratoActual(contratosPorPersona.get(p.id_personal) ?? [], hoy);
			return {
				p,
				nombre: nombreCompleto(p),
				cargo: cargoDe(p),
				tipo: tipoPersonal(p, centros),
				area: areaDeCentro(p.id_centro_costo ? centros.get(p.id_centro_costo) : null),
				asignados: ids.map((id) => centros.get(id)).filter((c): c is CentroInfo => !!c),
				estado: estadoFicha(p, hoy),
				sub: vinculoDe(p) === 'subcontratista',
				empresa: vinculoDe(p) === 'subcontratista' ? p.empleador_nombre?.trim() || 'Subcontratista sin nombre' : EMPRESA_NOMBRE,
				contrato
			};
		})
	);
	type Fila = (typeof filas)[number];

	// ── Tarjetas ──
	const kpis = $derived.by(() => {
		const total = personal.length;
		const activos = personal.filter((p) => activoEn(p, hoy)).length;
		const venc = contratosPorVencer(contratos, personal, hoy).length;
		const nuevos = personal.filter((p) => p.fecha_ingreso?.startsWith(hoy.slice(0, 7))).length;
		// Ticket #212: contratos vencidos del personal activo (el último contrato ya terminó y no hay otro).
		const vencidos = filas.filter((f) => activoEn(f.p, hoy) && f.contrato?.fecha_fin && f.contrato.fecha_fin < hoy).length;
		const consultoria = filas.filter((f) => f.tipo === 'consultoria' && activoEn(f.p, hoy)).length;
		return { total, activos, venc, nuevos, vencidos, consultoria };
	});

	// ── Filtros ──
	let busqueda = $state('');
	let tipo = $state<'' | TipoPersonal>('');
	let fEmpresa = $state('');
	let fArea = $state('');
	let fCargo = $state('');
	let fEspecialidad = $state('');
	let fEstado = $state<'' | EstadoFicha>('');
	let fDesde = $state('');
	let fHasta = $state('');
	let avanzados = $state(false);
	let fVinculo = $state('');
	let fContrato = $state('');

	const opciones = (valores: string[], todos = 'Todos') => [{ value: '', label: todos }, ...[...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')).map((v) => ({ value: v, label: v }))];
	const opcionesEmpresa = $derived(opciones(filas.map((f) => f.empresa), 'Todas'));
	const opcionesArea = [{ value: '', label: 'Todas' }, ...['Obra', 'Consultoría', 'Corporativo'].map((v) => ({ value: v, label: v }))];
	const opcionesCargo = $derived(opciones(filas.map((f) => f.cargo)));
	const opcionesEspecialidad = $derived(opciones(personal.map((p) => etiquetaCategoria(p.categoria)), 'Todas'));
	const opcionesEstado = [{ value: '', label: 'Todos' }, ...Object.entries(ESTADOS_FICHA).map(([value, e]) => ({ value, label: e.texto }))];
	const opcionesVinculo = [
		{ value: '', label: 'Todos' },
		{ value: 'propia', label: 'Planilla propia' },
		{ value: 'sub', label: 'Subcontratista' }
	];
	const opcionesContrato = [
		{ value: '', label: 'Todos' },
		{ value: 'vigente', label: 'Con contrato vigente' },
		{ value: 'sin', label: 'Sin contrato vigente' }
	];

	const pasa = (f: Fila) => {
		const q = sinTildes(busqueda.trim());
		const vigente = !!f.contrato && (!f.contrato.fecha_fin || f.contrato.fecha_fin >= hoy) && (!f.contrato.fecha_inicio || f.contrato.fecha_inicio <= hoy);
		return (
			(!q || sinTildes(`${f.nombre} ${f.cargo} ${f.p.numero_documento ?? ''} ${f.p.pin} ${f.asignados.map((c) => `${c.codigo} ${nombreDeCentro(c)}`).join(' ')}`).includes(q)) &&
			(!tipo || f.tipo === tipo) &&
			(!fEmpresa || f.empresa === fEmpresa) &&
			(!fArea || f.area === fArea) &&
			(!fCargo || f.cargo === fCargo) &&
			(!fEspecialidad || etiquetaCategoria(f.p.categoria) === fEspecialidad) &&
			(!fEstado || f.estado === fEstado) &&
			(!fDesde || (!!f.p.fecha_ingreso && f.p.fecha_ingreso >= fDesde)) &&
			(!fHasta || (!!f.p.fecha_ingreso && f.p.fecha_ingreso <= fHasta)) &&
			(!fVinculo || (fVinculo === 'sub') === f.sub) &&
			(!fContrato || (fContrato === 'vigente') === vigente)
		);
	};
	const filtradas = $derived(filas.filter(pasa));
	const hayFiltros = $derived(!!(busqueda || tipo || fEmpresa || fArea || fCargo || fEspecialidad || fEstado || fDesde || fHasta || fVinculo || fContrato));
	function limpiar() {
		busqueda = fEmpresa = fArea = fCargo = fEspecialidad = fDesde = fHasta = fVinculo = fContrato = '';
		tipo = '';
		fEstado = '';
	}

	// ── Paginación del listado ──
	const POR_PAGINA = 8;
	let pagina = $state(1);
	const paginas = $derived(Math.max(1, Math.ceil(filtradas.length / POR_PAGINA)));
	$effect(() => {
		if (pagina > paginas) pagina = paginas;
	});
	// Al cambiar un filtro se vuelve a la primera página.
	$effect(() => {
		void [busqueda, tipo, fEmpresa, fArea, fCargo, fEspecialidad, fEstado, fDesde, fHasta, fVinculo, fContrato];
		pagina = 1;
	});
	const visibles = $derived(filtradas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA));
	const botonesPagina = $derived.by(() => {
		const set = new Set([1, paginas, pagina - 1, pagina, pagina + 1].filter((n) => n >= 1 && n <= paginas));
		const lista = [...set].sort((a, b) => a - b);
		const out: (number | '…')[] = [];
		lista.forEach((n, i) => {
			if (i && n - lista[i - 1] > 1) out.push('…');
			out.push(n);
		});
		return out;
	});
	let menuFila = $state<number | null>(null);

	// ── Contratos próximos a vencer (con los filtros) ──
	const idsFiltrados = $derived(new Set(filtradas.map((f) => f.p.id_personal)));
	const filaPorId = $derived(new Map(filas.map((f) => [f.p.id_personal, f])));
	const porVencer = $derived(
		contratosPorVencer(contratos, personal, hoy)
			.filter((c) => idsFiltrados.has(c.id_personal))
			.map((c) => ({ c, f: filaPorId.get(c.id_personal)!, dias: diasEntre(hoy, c.fecha_fin!) }))
	);
	const claseDias = (d: number) => (d <= 7 ? 'text-rose-600' : d <= 15 ? 'text-amber-600' : 'text-emerald-600');

	// ── Evaluaciones ──
	const realizada = (e: EvaluacionLista) => e.estado === 'en_revision' || e.estado === 'aprobada';
	const evalMes = $derived.by(() => {
		const mensuales = evaluaciones.filter((e) => e.tipo === 'mensual' && realizada(e) && e.puntaje_final != null);
		const periodo = mensuales.some((e) => e.periodo === mesActual) ? mesActual : [...new Set(mensuales.map((e) => e.periodo))].sort().at(-1);
		const lista = mensuales.filter((e) => e.periodo === periodo);
		const promedio = lista.length ? Math.round(lista.reduce((t, e) => t + e.puntaje_final!, 0) / lista.length) : null;
		const top = (campo: 'puntaje_final' | 'puntaje_competencias' | 'puntaje_kpis', excluir: number[] = []) =>
			[...lista].filter((e) => e[campo] != null && !excluir.includes(e.id_personal!)).sort((a, b) => b[campo]! - a[campo]!)[0] ?? null;
		const mes = top('puntaje_final');
		const desempeno = top('puntaje_competencias', mes ? [mes.id_personal!] : []);
		const metas = top('puntaje_kpis', [mes?.id_personal, desempeno?.id_personal].filter((x): x is number => x != null));
		return {
			periodo: periodo ? nombrePeriodo('mensual', periodo) : '',
			total: lista.length,
			promedio,
			niveles: ESCALA.map((n) => ({ ...n, cantidad: lista.filter((e) => nivelDe(e.puntaje_final)?.nivel === n.nivel).length })),
			destacados: [
				{ e: mes, titulo: 'Profesional del Mes', icono: 'fa-trophy text-amber-500', valor: mes?.puntaje_final, texto: 'Nota final' },
				{ e: desempeno, titulo: 'Mejor Desempeño', icono: 'fa-star text-blue-500', valor: desempeno?.puntaje_competencias, texto: 'Competencias' },
				{ e: metas, titulo: 'Mayor Cumplimiento de Metas', icono: 'fa-bullseye text-emerald-500', valor: metas?.puntaje_kpis, texto: 'Metas alcanzadas' }
			]
		};
	});
	const pendientesEval = $derived.by(() => {
		const evaluados = new Set(evaluaciones.filter((e) => e.tipo === 'mensual' && e.periodo === mesActual && realizada(e)).map((e) => e.id_personal));
		return personal.filter((p) => activoEn(p, hoy) && !evaluados.has(p.id_personal)).length;
	});

	// ── Gráficos de abajo (personal activo) ──
	const activas = $derived(filas.filter((f) => f.estado === 'activo'));
	function conteoPorCentro(area: 'Obra' | 'Consultoría') {
		const m = new Map<number, { c: CentroInfo; n: number }>();
		for (const f of activas) for (const c of f.asignados) if (areaDeCentro(c) === area) m.set(c.id_centro_costo, { c, n: (m.get(c.id_centro_costo)?.n ?? 0) + 1 });
		return [...m.values()].sort((a, b) => b.n - a.n);
	}
	const porObra = $derived(conteoPorCentro('Obra'));
	const porServicio = $derived(conteoPorCentro('Consultoría'));
	const profesiones = $derived(PROFESIONES.map((pr) => ({ ...pr, n: activas.filter((f) => profesionDe(f.p) === pr.id).length })).filter((pr) => pr.n > 0));
	const asignaciones = $derived.by(() => {
		const enObra = activas.filter((f) => f.asignados.some((c) => areaDeCentro(c) === 'Obra')).length;
		const enConsultoria = activas.filter((f) => f.asignados.some((c) => areaDeCentro(c) === 'Consultoría')).length;
		return {
			obras: porObra.length,
			enObra,
			promObra: porObra.length ? Math.round((porObra.reduce((t, x) => t + x.n, 0) / porObra.length) * 10) / 10 : 0,
			servicios: porServicio.length,
			enConsultoria,
			promServicio: porServicio.length ? Math.round((porServicio.reduce((t, x) => t + x.n, 0) / porServicio.length) * 10) / 10 : 0
		};
	});
	const alertas = $derived.by(() => {
		const activos = personal.filter((p) => activoEn(p, hoy));
		const docs = activos.map((p) => alertasVencimiento(p, hoy));
		return [
			{ icono: 'fa-file-contract text-orange-500', texto: 'Contratos por vencer', valor: kpis.venc, href: '#contratos' },
			{ icono: 'fa-file-circle-exclamation text-rose-500', texto: 'Documentos vencidos (SCTR / examen médico)', valor: docs.filter((a) => a.some((x) => x.vencido)).length, href: '/rrhh/personal' },
			{ icono: 'fa-certificate text-amber-500', texto: 'Certificados por vencer', valor: docs.filter((a) => a.some((x) => !x.vencido)).length, href: '/rrhh/personal' },
			{ icono: 'fa-clipboard-list text-violet-500', texto: 'Evaluaciones pendientes del mes', valor: pendientesEval, href: '/rrhh/evaluaciones/pendientes' },
			{ icono: 'fa-user-clock text-blue-500', texto: 'Asistencias sin registrar hoy', valor: sinMarcarHoy, href: '/rrhh/asistencia' }
		];
	});

	// ── Mapa de asignaciones ──
	let verMapa = $state(false);
	const mapa = $derived.by(() => {
		const m = new Map<number, { c: CentroInfo; personas: Fila[] }>();
		for (const f of filtradas) for (const c of f.asignados) m.set(c.id_centro_costo, { c, personas: [...(m.get(c.id_centro_costo)?.personas ?? []), f] });
		return [...m.values()].sort((a, b) => b.personas.length - a.personas.length);
	});

	// ── Exportar a Excel (listado filtrado) ──
	let exportando = $state(false);
	async function exportarExcel() {
		exportando = true;
		try {
			const ExcelJS = (await import('exceljs')).default;
			const wb = new ExcelJS.Workbook();
			wb.creator = 'Construni ERP';
			const ws = wb.addWorksheet('Personal', { views: [{ state: 'frozen', ySplit: 1 }] });
			ws.columns = [
				{ header: 'Código', width: 10 },
				{ header: 'Nombre', width: 32 },
				{ header: 'Documento', width: 14 },
				{ header: 'Cargo', width: 26 },
				{ header: 'Tipo', width: 13 },
				{ header: 'Empresa', width: 28 },
				{ header: 'Proyecto / Servicio asignado', width: 40 },
				{ header: 'Estado', width: 12 },
				{ header: 'Sueldo (S/)', width: 13 },
				{ header: 'Periodicidad', width: 13 },
				{ header: 'F. ingreso', width: 12 },
				{ header: 'Venc. contrato', width: 14 }
			];
			ws.getRow(1).eachCell((c) => {
				c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
				c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
			});
			for (const f of filtradas)
				ws.addRow([
					f.p.pin,
					f.nombre,
					f.p.numero_documento ?? '',
					f.cargo,
					TIPOS[f.tipo].texto,
					f.empresa,
					f.asignados.map((c) => `${c.codigo} ${nombreDeCentro(c)}`).join(' | '),
					ESTADOS_FICHA[f.estado].texto,
					f.p.monto_pago != null ? Number(f.p.monto_pago) : '',
					etiquetaPeriodicidad(f.p.periodicidad_pago),
					fmtFecha(f.p.fecha_ingreso),
					fmtFecha(f.contrato?.fecha_fin)
				]);
			ws.getColumn(9).numFmt = '#,##0.00';
			const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
			const [{ guardarArchivoBinario }, { arrayBufferToBase64 }] = await Promise.all([import('$lib/shared/saveFile'), import('$lib/shared/base64')]);
			await guardarArchivoBinario(arrayBufferToBase64(buffer), `Personal_${hoy}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
		} catch (err) {
			toast.error(`No se pudo exportar el Excel. ${describeError(err)}`);
		} finally {
			exportando = false;
		}
	}

	const verContratos = hasPermiso('ver_rrhh_contratos');
	const ACCIONES = [
		{ href: '/rrhh/personal?nuevo=1', icono: 'fa-user-plus', texto: 'Nuevo Colaborador' },
		{ href: '/rrhh/personal', icono: 'fa-diagram-project', texto: 'Asignar a Proyecto / Servicio' },
		{ href: verContratos ? '/rrhh/contratos?estado=por_vencer' : '#contratos', icono: 'fa-file-signature', texto: 'Renovar Contrato' },
		{ href: '/rrhh/evaluaciones?nueva=1', icono: 'fa-clipboard-check', texto: 'Registrar Evaluación' },
		{ href: '/rrhh/bonos', icono: 'fa-gift', texto: 'Asignar Bono' },
		{ href: '/rrhh/personal', icono: 'fa-file-arrow-up', texto: 'Subir Documento' }
	];
</script>

<svelte:head>
	<title>Personal | Recursos Humanos - Construni ERP</title>
</svelte:head>

{#snippet avatar(nombre: string, foto: string | null | undefined, tam = 'w-8 h-8')}
	<span class={`${tam} rounded-full bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center text-[10px] font-bold text-slate-500`}>
		{#if foto}<img src={toDriveThumbnailUrl(foto, 80)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}{iniciales(nombre)}{/if}
	</span>
{/snippet}

{#snippet cabecera(texto: string, accion?: { texto: string; href?: string; onclick?: () => void })}
	<div class="flex items-center justify-between gap-2 mb-3">
		<h3 class="text-sm font-bold text-slate-800">{texto}</h3>
		{#if accion?.href}<a href={accion.href} class="text-xs font-semibold text-blue-600 hover:underline shrink-0">{accion.texto}</a>
		{:else if accion?.onclick}<button type="button" onclick={accion.onclick} class="text-xs font-semibold text-blue-600 hover:underline shrink-0">{accion.texto}</button>{/if}
	</div>
{/snippet}

{#snippet barras(lista: { c: CentroInfo; n: number }[], color: string, vacioTexto: string)}
	{#if lista.length}
		{@const max = Math.max(...lista.map((x) => x.n))}
		<div class="flex flex-col gap-2">
			{#each lista as x}
				<div class="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-2 text-[11px]">
					<span class="text-slate-600 truncate" title={nombreDeCentro(x.c)}>{x.c.codigo} {nombreDeCentro(x.c)}</span>
					<div class="h-3 rounded bg-slate-100 overflow-hidden"><div class={`h-full rounded ${color}`} style:width={`${(x.n / max) * 100}%`}></div></div>
					<b class="text-slate-700 w-5 text-right">{x.n}</b>
				</div>
			{/each}
		</div>
		<div class="text-[10px] text-slate-400 text-center mt-2">Colaboradores</div>
	{:else}
		<div class="py-8 text-center text-xs text-slate-400">{vacioTexto}</div>
	{/if}
{/snippet}

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Personal" subtitulo="Gestión y administración de colaboradores">
		{#snippet acciones()}
			<div class="relative">
				<i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400"></i>
				<input bind:value={busqueda} placeholder="Buscar colaborador (nombre, DNI, cargo…)" class="h-10 w-60 sm:w-72 rounded-xl border border-slate-200 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
			</div>
			<a href="/rrhh/personal?nuevo=1" class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm"><i class="fas fa-plus"></i> Nuevo Colaborador</a>
		{/snippet}
	</Encabezado>

	{#if cargando}
		<div class="flex-1 flex items-center justify-center py-24 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando el resumen del personal…</span></div>
	{:else}
		<div class="p-4 sm:p-6 flex flex-col gap-4">
			<!-- Ticket #212: franja Resumen (diseño de Romina) en lugar de las tarjetas. -->
			<FranjaResumen titulo="Resumen de Personal" icono="fa-id-card" items={[
				{ icono: 'fa-users', color: 'bg-blue-50 text-blue-600', valor: String(kpis.total), texto: 'Total colaboradores', detalle: kpis.nuevos ? `${kpis.nuevos} ingreso${kpis.nuevos === 1 ? '' : 's'} este mes` : 'Registrados' },
				{ icono: 'fa-user-check', color: 'bg-emerald-50 text-emerald-600', valor: String(kpis.activos), texto: 'Personal activo', detalle: `${pct(kpis.activos, kpis.total)}% del total` },
				{ icono: 'fa-compass-drafting', color: 'bg-amber-50 text-amber-500', valor: String(kpis.consultoria), texto: 'Servicios de consultoría', detalle: 'Personal activo' },
				{ icono: 'fa-briefcase-medical', color: 'bg-rose-50 text-rose-500', valor: '—', texto: 'Descanso médico', detalle: 'Se registrará en Vacaciones y Permisos' },
				{ icono: 'fa-triangle-exclamation', color: 'bg-orange-50 text-orange-500', valor: String(kpis.venc), texto: 'Contratos por vencer', detalle: 'En 30 días' },
				{ icono: 'fa-user-xmark', color: 'bg-violet-50 text-violet-600', valor: String(kpis.vencidos), texto: 'Contratos vencidos', detalle: 'Personal activo sin contrato vigente' }
			]} />

			<!-- Filtros -->
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
				<!-- Una sola fila en pantallas anchas (xl): Tipo y el botón a su medida, los desplegables con el mismo ancho y
				     la fecha un poco más ancha. En pantallas menores pasa a 2 o 4 columnas, sin montarse. -->
				<div class="filtros-fila">
					<div class="flex flex-col gap-1 min-w-0 f-tipo">
						<span class="text-xs font-semibold text-slate-600 truncate">Tipo de Personal</span>
						<div class="grid grid-cols-4 rounded-xl border border-slate-200 overflow-hidden h-10 bg-white">
							{#each [{ v: '', t: 'Todos' }, { v: 'obra', t: 'Obra' }, { v: 'consultoria', t: 'Consultoría' }, { v: 'corporativo', t: 'Corporativo' }] as op}
								<button type="button" onclick={() => (tipo = op.v as '' | TipoPersonal)} class={`px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${tipo === op.v ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{op.t}</button>
							{/each}
						</div>
					</div>
					<div class="flex flex-col gap-1 min-w-0">
						<span class="text-xs font-semibold text-slate-600 truncate">Empresa</span>
						<SelectConSaldo options={opcionesEmpresa} value={fEmpresa} onchange={(v) => (fEmpresa = v as typeof fEmpresa)} />
					</div>
					{#each [{ t: 'Área', o: opcionesArea, k: 'area' }, { t: 'Cargo', o: opcionesCargo, k: 'cargo' }, { t: 'Especialidad', o: opcionesEspecialidad, k: 'esp' }, { t: 'Estado', o: opcionesEstado, k: 'estado' }] as q (q.k)}
						<div class="flex flex-col gap-1 min-w-0">
							<span class="text-xs font-semibold text-slate-600 truncate">{q.t}</span>
							{#if q.k === 'area'}<SelectConSaldo options={q.o} value={fArea} onchange={(v) => (fArea = v as typeof fArea)} />
							{:else if q.k === 'cargo'}<SelectConSaldo options={q.o} value={fCargo} onchange={(v) => (fCargo = v as typeof fCargo)} />
							{:else if q.k === 'esp'}<SelectConSaldo options={q.o} value={fEspecialidad} onchange={(v) => (fEspecialidad = v as typeof fEspecialidad)} />
							{:else}<SelectConSaldo options={q.o} value={fEstado} onchange={(v) => (fEstado = v as typeof fEstado)} />{/if}
						</div>
					{/each}
					<div class="flex flex-col gap-1 min-w-0 f-ancho">
						<span class="text-xs font-semibold text-slate-600 truncate">Fecha de ingreso</span>
						<div class="grid items-center gap-1.5" style="grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)">
							<input type="date" bind:value={fDesde} class="h-10 w-full min-w-0 rounded-xl border border-slate-200 px-2 text-xs" aria-label="Ingreso desde" />
							<span class="text-slate-400 text-xs">a</span>
							<input type="date" bind:value={fHasta} class="h-10 w-full min-w-0 rounded-xl border border-slate-200 px-2 text-xs" aria-label="Ingreso hasta" />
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
						<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Vínculo laboral</span><SelectConSaldo options={opcionesVinculo} value={fVinculo} onchange={(v) => (fVinculo = v as typeof fVinculo)} /></div>
						<div class="flex flex-col gap-1"><span class="text-xs font-semibold text-slate-600">Contrato</span><SelectConSaldo options={opcionesContrato} value={fContrato} onchange={(v) => (fContrato = v as typeof fContrato)} /></div>
					</div>
				{/if}
				<div class="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
					<div class="rounded-lg bg-blue-50 text-blue-800 px-3 py-2"><i class="fas fa-helmet-safety mr-1"></i><b>Personal de Obra:</b> asignado a una o más obras de construcción.</div>
					<div class="rounded-lg bg-emerald-50 text-emerald-800 px-3 py-2"><i class="fas fa-compass-drafting mr-1"></i><b>Personal de Consultoría:</b> puede participar en varios servicios; su área principal es de consultoría o corporativa.</div>
				</div>
			</div>

			<div class="grid grid-cols-1 2xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-4 items-start">
				<!-- Listado -->
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<div class="flex items-center justify-between gap-2 mb-3">
						<h3 class="text-sm font-bold text-slate-800">Listado de Personal</h3>
						<div class="flex items-center gap-2">
							<button type="button" onclick={() => (verMapa = !verMapa)} class={`h-8 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 ${verMapa ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
								<i class="fas fa-sitemap"></i> {verMapa ? 'Ver listado' : 'Ver mapa de asignaciones'}
							</button>
						</div>
					</div>
					{#if verMapa}
						{#if mapa.length}
							<div class="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[34rem] overflow-y-auto pr-1">
								{#each mapa as m}
									{@const area = areaDeCentro(m.c)}
									<div class="rounded-xl border border-slate-100 p-3">
										<div class="flex items-center gap-2 mb-2">
											<span class={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${area === 'Obra' ? TIPOS.obra.clase : area === 'Consultoría' ? TIPOS.consultoria.clase : 'bg-slate-50 text-slate-600 border-slate-200'}`}>{area}</span>
											<span class="text-xs font-bold text-slate-700 truncate">{m.c.codigo} {nombreDeCentro(m.c)}</span>
											<span class="ml-auto text-[11px] text-slate-400 shrink-0">{m.personas.length}</span>
										</div>
										<div class="flex flex-wrap gap-1.5">
											{#each m.personas as f}
												<a href={`/rrhh/personal?ver=${f.p.id_personal}`} class="flex items-center gap-1.5 rounded-full border border-slate-100 pl-0.5 pr-2 py-0.5 hover:bg-blue-50" title={f.cargo}>
													{@render avatar(f.nombre, f.p.foto_url, 'w-5 h-5')}<span class="text-[11px] text-slate-600">{f.nombre}</span>
												</a>
											{/each}
										</div>
									</div>
								{/each}
							</div>
						{:else}
							<div class="py-10 text-center text-xs text-slate-400">Nadie del listado filtrado tiene obra o servicio asignado.</div>
						{/if}
					{:else}
						<div class="overflow-x-auto">
							<table class="w-full text-xs">
								<thead>
									<tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-2 [&_th]:whitespace-nowrap">
										<th>Foto</th><th>Código</th><th>Nombre</th><th>Cargo</th><th>Tipo</th><th>Proyecto / Servicio Asignado</th><th>Estado</th><th class="text-right"><span class="pr-3">Sueldo (S/)</span></th><th><span class="pl-3">F. Ingreso</span></th><th>Venc. Contrato</th><th></th>
									</tr>
								</thead>
								<tbody>
									{#each visibles as f (f.p.id_personal)}
										{@const fin = f.contrato?.fecha_fin}
										<tr class="border-t border-slate-100 hover:bg-slate-50/60 [&_td]:px-2 [&_td]:py-2">
											<td>{@render avatar(f.nombre, f.p.foto_url)}</td>
											<td class="whitespace-nowrap font-semibold text-blue-700">{f.p.pin}</td>
											<td class="font-semibold text-slate-700 min-w-[9rem]">{f.nombre}</td>
											<td class="text-slate-600 min-w-[7rem]">{f.cargo || '—'}</td>
											<td><span class={`px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${TIPOS[f.tipo].clase}`}>{TIPOS[f.tipo].texto}</span></td>
											<td class="text-slate-600 min-w-[8rem]" title={f.asignados.map((c) => `${c.codigo} ${nombreDeCentro(c)}`).join('\n')}>{f.asignados.map((c) => c.codigo).join(', ') || '—'}</td>
											<td><span class={`px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${ESTADOS_FICHA[f.estado].clase}`}>{ESTADOS_FICHA[f.estado].texto}</span></td>
											<td class="text-right whitespace-nowrap text-slate-700 tabular-nums"><div class="pr-3">
												{f.p.monto_pago != null ? fmtSoles(Number(f.p.monto_pago)) : '—'}
												{#if f.p.monto_pago != null && f.p.periodicidad_pago && f.p.periodicidad_pago !== 'mensual'}<div class="text-[10px] text-slate-400">{etiquetaPeriodicidad(f.p.periodicidad_pago)}</div>{/if}
												</div>
											</td>
											<td class="whitespace-nowrap text-slate-600"><span class="pl-3">{fmtFecha(f.p.fecha_ingreso)}</span></td>
											<td class={`whitespace-nowrap ${fin && fin < hoy ? 'text-rose-600 font-semibold' : fin && diasEntre(hoy, fin) <= 30 ? 'text-orange-600 font-semibold' : 'text-slate-600'}`}>{fmtFecha(fin)}</td>
											<td class="relative">
												<button type="button" aria-label="Acciones" onclick={() => (menuFila = menuFila === f.p.id_personal ? null : f.p.id_personal)} class="w-7 h-7 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><i class="fas fa-ellipsis-vertical"></i></button>
												{#if menuFila === f.p.id_personal}
													<button type="button" class="fixed inset-0 z-20 cursor-default" aria-label="Cerrar menú" onclick={() => (menuFila = null)}></button>
													<div class="absolute right-2 top-9 z-30 w-44 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
														<a href={`/rrhh/personal?ver=${f.p.id_personal}`} class="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-blue-50"><i class="fas fa-id-card w-4 text-blue-600"></i>Ver ficha</a>
														<a href={`/rrhh/personal?ficha=${f.p.id_personal}&seccion=cargo&evaluar=1`} class="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-blue-50"><i class="fas fa-clipboard-check w-4 text-blue-600"></i>Evaluar</a>
														<a href={`/rrhh/evaluaciones/historial?personal=${f.p.id_personal}`} class="flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-blue-50"><i class="fas fa-clock-rotate-left w-4 text-blue-600"></i>Evaluaciones</a>
													</div>
												{/if}
											</td>
										</tr>
									{:else}
										<tr><td colspan="11" class="py-10 text-center text-slate-400">{hayFiltros ? 'Nadie coincide con los filtros.' : 'No hay personal registrado.'}</td></tr>
									{/each}
								</tbody>
							</table>
						</div>
						<div class="flex flex-wrap items-center justify-between gap-2 mt-3 text-[11px] text-slate-500">
							<span>Mostrando {filtradas.length ? (pagina - 1) * POR_PAGINA + 1 : 0} a {Math.min(pagina * POR_PAGINA, filtradas.length)} de {filtradas.length} colaboradores</span>
							<div class="flex items-center gap-1">
								<button type="button" disabled={pagina === 1} onclick={() => pagina--} class="w-7 h-7 rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Anterior"><i class="fas fa-chevron-left text-[10px]"></i></button>
								{#each botonesPagina as b}
									{#if b === '…'}<span class="px-1">…</span>
									{:else}<button type="button" onclick={() => (pagina = b)} class={`min-w-7 h-7 px-1 rounded-lg border text-xs ${pagina === b ? 'bg-blue-600 border-blue-600 text-white font-bold' : 'border-slate-200 hover:bg-slate-50'}`}>{b}</button>{/if}
								{/each}
								<button type="button" disabled={pagina === paginas} onclick={() => pagina++} class="w-7 h-7 rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Siguiente"><i class="fas fa-chevron-right text-[10px]"></i></button>
							</div>
						</div>
					{/if}
				</div>

				<div class="flex flex-col gap-4 min-w-0">
					<!-- Contratos próximos a vencer -->
					<div id="contratos" class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 scroll-mt-4">
						{@render cabecera('Contratos próximos a vencer')}
						{#if porVencer.length}
							<div class="overflow-x-auto max-h-72 overflow-y-auto">
								<table class="w-full text-xs">
									<thead class="sticky top-0 bg-white">
										<tr class="text-left text-slate-400 [&_th]:font-semibold [&_th]:pb-2 [&_th]:pr-2 [&_th]:whitespace-nowrap"><th>Colaborador</th><th>Tipo</th><th>Cargo</th><th>Proyecto / Servicio</th><th>Vence en</th><th>Acción</th></tr>
									</thead>
									<tbody>
										{#each porVencer as v}
											<tr class="border-t border-slate-100 [&_td]:py-2 [&_td]:pr-2">
												<td class="font-semibold text-slate-700 min-w-[8rem]">{v.f.nombre}</td>
												<td><span class={`px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${TIPOS[v.f.tipo].clase}`}>{TIPOS[v.f.tipo].texto}</span></td>
												<td class="text-slate-600">{v.f.cargo || '—'}</td>
												<td class="text-slate-600">{v.f.asignados[0] ? nombreDeCentro(v.f.asignados[0]) : '—'}</td>
												<td class={`whitespace-nowrap font-bold ${claseDias(v.dias)}`}>{v.dias === 0 ? 'Hoy' : `${v.dias} días`}</td>
												<td><a href={verContratos ? `/rrhh/contratos/nuevo?renovar=${v.c.id_contrato}` : `/rrhh/personal?ver=${v.f.p.id_personal}`} class="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 font-semibold whitespace-nowrap hover:bg-blue-100">Ver / Renovar</a></td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{:else}
							<div class="py-8 text-center text-xs text-slate-400">Ningún contrato vence en los próximos 30 días.</div>
						{/if}
					</div>

					<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
						<!-- Cumplimiento de evaluaciones -->
						<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
							{@render cabecera(`Cumplimiento de Evaluaciones${evalMes.periodo ? ` - ${evalMes.periodo}` : ''}`, { texto: 'Ver reporte', href: '/rrhh/evaluaciones/reportes' })}
							<div class="flex flex-col items-center gap-3">
								<Dona segmentos={evalMes.niveles.map((n) => ({ valor: n.cantidad, color: n.color }))} centro={evalMes.promedio != null ? `${evalMes.promedio}%` : '—'} subtitulo="Cumplimiento general" size={130} />
								<div class="w-full flex flex-col gap-1.5 text-xs">
									{#each evalMes.niveles as n}
										<div class="flex items-center gap-2">
											<span class="w-2.5 h-2.5 rounded-full shrink-0" style:background-color={n.color}></span>
											<span class="flex-1 text-slate-600">{n.texto}</span>
											<span class="text-slate-400">({evalMes.total ? Math.round((n.cantidad / evalMes.total) * 100) : 0}%)</span>
											<b class="text-slate-800 w-5 text-right">{n.cantidad}</b>
										</div>
									{/each}
								</div>
							</div>
						</div>

						<!-- Profesionales destacados -->
						<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
							{@render cabecera('Profesionales Destacados', { texto: 'Ver ranking', href: '/rrhh/evaluaciones#ranking' })}
							<div class="flex flex-col gap-3">
								{#each evalMes.destacados as d}
									<div class="flex items-center gap-3">
										<i class={`fas ${d.icono} w-5 text-center`}></i>
										<div class="min-w-0 flex-1">
											<div class="text-[11px] font-bold text-slate-700">{d.titulo}</div>
											{#if d.e}
												<div class="flex items-center gap-2 mt-0.5">
													{@render avatar(nombreColaborador(d.e.personal), d.e.personal?.foto_url, 'w-7 h-7')}
													<div class="min-w-0"><div class="text-xs text-slate-700 truncate">{nombreColaborador(d.e.personal)}</div><div class="text-[10px] text-slate-400">{d.texto}: {Math.round(d.valor ?? 0)}%</div></div>
												</div>
											{:else}
												<div class="text-[11px] text-slate-400">Sin evaluaciones realizadas</div>
											{/if}
										</div>
									</div>
								{/each}
							</div>
						</div>
					</div>
				</div>
			</div>

			<!-- Fila de gráficos -->
			<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5 gap-4">
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Personal por Proyecto (Obra)')}
					{@render barras(porObra.slice(0, 6), 'bg-blue-500', 'No hay personal asignado a obras.')}
				</div>
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Servicios de Consultoría (Top 5)')}
					{@render barras(porServicio.slice(0, 5), 'bg-emerald-500', 'No hay personal asignado a servicios de consultoría.')}
				</div>
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Distribución por Profesión')}
					<div class="flex flex-col sm:flex-row 2xl:flex-col items-center gap-3">
						<Dona segmentos={profesiones.map((p) => ({ valor: p.n, color: p.color }))} centro={String(activas.length)} subtitulo="Activos" size={110} grosor={18} />
						<div class="w-full flex flex-col gap-1 text-[11px]">
							{#each profesiones as p}
								<div class="flex items-center gap-2">
									<span class="w-2 h-2 rounded-full shrink-0" style:background-color={p.color}></span>
									<span class="flex-1 text-slate-600 truncate">{p.texto}</span>
									<span class="text-slate-400">{pct(p.n, activas.length)}%</span>
									<b class="text-slate-700 w-5 text-right">{p.n}</b>
								</div>
							{/each}
						</div>
					</div>
				</div>
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Resumen de Asignaciones')}
					{#each [
						{ t: 'Obra', i: 'fa-helmet-safety text-blue-600 bg-blue-50', filas: [['Proyectos activos', asignaciones.obras], ['Colaboradores en obra', asignaciones.enObra], ['Promedio por proyecto', asignaciones.promObra]] },
						{ t: 'Consultoría', i: 'fa-compass-drafting text-emerald-600 bg-emerald-50', filas: [['Servicios activos', asignaciones.servicios], ['Colaboradores en consultoría', asignaciones.enConsultoria], ['Promedio por servicio', asignaciones.promServicio]] }
					] as g}
						<div class="flex gap-3 py-2 first:pt-0 border-b last:border-0 border-slate-100">
							<span class={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 fas ${g.i}`}></span>
							<div class="flex-1 min-w-0">
								<div class="text-xs font-bold text-slate-700 mb-1">{g.t}</div>
								{#each g.filas as [k, v]}
									<div class="flex justify-between text-[11px]"><span class="text-slate-500">{k}</span><b class="text-slate-700">{v}</b></div>
								{/each}
							</div>
						</div>
					{/each}
				</div>
				<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					{@render cabecera('Alertas y Pendientes')}
					<div class="flex flex-col gap-1">
						{#each alertas as a}
							<a href={a.href} class="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 text-[11px]">
								<i class={`fas ${a.icono} w-4 text-center`}></i>
								<span class="flex-1 text-slate-600">{a.texto}</span>
								{#if a.valor == null}<i class="fas fa-spinner fa-spin text-slate-300"></i>
								{:else}<span class={`min-w-6 text-center px-1.5 py-0.5 rounded-full font-bold ${a.valor ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-500'}`}>{a.valor}</span>{/if}
							</a>
						{/each}
					</div>
				</div>
			</div>

			<!-- Acciones rápidas -->
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-4 py-3">
				<div class="text-sm font-bold text-slate-800 mb-2">Acciones Rápidas</div>
				<div class="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
					{#each ACCIONES as a}
						<a href={a.href} class="flex items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs text-slate-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-100 transition-colors">
							<i class={`fas ${a.icono} text-blue-600`}></i><span class="leading-tight">{a.texto}</span>
						</a>
					{/each}
					<button type="button" onclick={exportarExcel} disabled={exportando} class="flex items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-100 transition-colors disabled:opacity-60">
						<i class={`fas ${exportando ? 'fa-spinner fa-spin' : 'fa-file-excel'} text-emerald-600`}></i><span class="leading-tight">Exportar Excel</span>
					</button>
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	/* Filtros: CSS propio (no clases arbitrarias de Tailwind) para que la grilla se aplique siempre.
	   Celular: 2 columnas · tableta: 4 · desde 1024 px: todo en UNA fila (Tipo y botón a su medida,
	   los 5 desplegables repartidos y la fecha más ancha). Ninguna celda baja de su contenido mínimo. */
	.filtros-fila {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem 0.625rem;
		align-items: end;
	}
	.filtros-fila > .f-tipo,
	.filtros-fila > .f-ancho {
		grid-column: span 2;
	}
	@media (min-width: 768px) {
		.filtros-fila {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
		.filtros-fila > .f-tipo {
			grid-column: span 1;
		}
	}
	@media (min-width: 1024px) {
		.filtros-fila {
			grid-template-columns: auto minmax(0, 1.2fr) repeat(4, minmax(0, 1fr)) minmax(14rem, 1.8fr) auto;
		}
		.filtros-fila > .f-tipo,
		.filtros-fila > .f-ancho {
			grid-column: auto;
		}
	}
</style>
