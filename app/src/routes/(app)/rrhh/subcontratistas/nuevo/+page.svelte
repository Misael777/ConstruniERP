<script lang="ts">
	/**
	 * Recursos Humanos → Subcontratistas → Nuevo Subcontrato (diseño de la clienta, 18/12/2026). Una sola pantalla con
	 * las 7 secciones del diseño; los 6 pasos de arriba llevan a cada parte y marcan lo que ya está completo.
	 *  ?id=<contrato> edita · ?sub=<subcontratista> lo deja elegido.
	 * "Guardar borrador" pide solo subcontratista y fechas; "Registrar" valida todo (faltantesContrato).
	 * El valor del contrato sale de las partidas y/o la planilla (totalesSubcontrato). Migración 20261218110000.
	 */
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { permisosState } from '$lib/stores/permisos.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import InputConLista from '$lib/shared/components/InputConLista.svelte';
	import { OPCIONES_CARGO, hoyLima } from '$lib/modules/personal/services/personal.service';
	import { getUnidades } from '$lib/modules/catalogo/services/catalogo.service';
	import { subirArchivoSub } from '$lib/modules/rrhh/services/subcontratistasArchivos';
	import SubcontratistaModal from '$lib/modules/rrhh/components/subcontratistas/SubcontratistaModal.svelte';
	import {
		CATEGORIAS_PLANILLA,
		CLASES_CONTRATO,
		COMPROBANTES_PAGO,
		ESQUEMAS_PAGO,
		TOPE_CONDICIONES_PAGO,
		TRATAMIENTOS_TRIBUTARIOS,
		suministroVacio,
		NORMAS_BASE,
		RESPONSABILIDADES_BASE,
		TOPE_TEXTO_ALCANCE,
		actividadVacia,
		entregableVacio,
		JORNADAS,
		PERIODICIDADES_PAGO,
		UNIDADES_PENALIDAD,
		UNIDADES_PLAZO,
		calcularFechaFin,
		getSupervisoresSub,
		textoPlazo,
		type UnidadPlazo,
		DOCUMENTOS_CONTRATO,
		FORMAS_PAGO,
		ESPECIALIDADES_SUB,
		MODALIDADES,
		TIPOS_CONTRATO,
		costoMensualFila,
		diasEntre,
		faltantesContrato,
		getContrato,
		getDocumentosContrato,
		getObrasSub,
		getPartidasCatalogo,
		getProveedoresParaSub,
		getSubcontratistasActivos,
		guardarContrato,
		guardarExperiencia,
		nombreSub,
		parcialPartida,
		partidaVacia,
		planillaVacia,
		sincronizarDocumentosContrato,
		totalesSubcontrato,
		usaPartidas as contratoUsaPartidas,
		usaPlanilla as contratoUsaPlanilla,
		type CentroSub,
		type DatosContrato,
		type ProveedorBase,
		type Subcontratista,
		type TipoDocumento
	} from '$lib/modules/rrhh/services/subcontratistas.service';

	const hoy = hoyLima();
	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:bg-slate-50 disabled:text-slate-500';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';

	const nuevo = (): DatosContrato => ({
		id_subcontratista: 0,
		id_centro_costo: null,
		numero: '',
		tipo_contrato: 'acabados',
		modalidad_pago: 'partidas',
		fecha_inicio: '',
		fecha_fin: '',
		moneda: 'PEN',
		monto: 0,
		incluye_igv: true,
		adelanto_pct: 0,
		retencion_pct: 5,
		penalidad_diaria: 0,
		supervisor: '',
		id_supervisor: null,
		alcance: '',
		observacion: '',
		archivo_url: null,
		estado: 'borrador',
		fecha_contrato: hoy,
		igv_pct: 18,
		forma_pago: 'Valorizaciones mensuales',
		garantia_pct: 10,
		valor_referencial: 0,
		partidas: [],
		planilla: [],
		duracion_meses: null,
		clase_contrato: 'ejecucion',
		plazo_ejecucion: null,
		plazo_unidad: 'dias_calendario',
		jornada: 'diurno',
		horario_inicio: '08:00',
		horario_fin: '17:00',
		lugar_ejecucion: '',
		periodicidad_pago: 'Según valorizaciones',
		penalidad_unidad: 'pct_diario',
		otras_penalidades: '',
		clausulas_especiales: '',
		objetivo: '',
		actividades: [],
		entregables: [],
		exclusiones: [],
		responsabilidades: [...RESPONSABILIDADES_BASE],
		normas: [...NORMAS_BASE],
		observacion_alcance: '',
		esquema_pago: 'valorizaciones',
		amortizar_adelanto: true,
		incluye_mano_obra: true,
		incluye_materiales: true,
		incluye_equipos: true,
		suministros: [],
		tratamiento_tributario: 'por_definir',
		comprobante_pago: 'factura',
		condiciones_pago: ''
	});

	let cargando = $state(true);
	let idContrato = $state<number | null>(null);
	let d = $state<DatosContrato>(nuevo());
	let experiencia = $state('');
	let especialidad = $state('');
	let docs = $state<Partial<Record<TipoDocumento, string | null>>>({});
	let subs = $state<Subcontratista[]>([]);
	let obras = $state<CentroSub[]>([]);
	let proveedores = $state<ProveedorBase[]>([]);
	let catalogo = $state<{ codigo: string; nombre: string; unidad: string; precio_referencia: number }[]>([]);
	let inicial = $state('');
	let supervisores = $state<{ value: string; label: string; detalle?: string }[]>([]);

	let unidades = $state<{ value: string; label: string; detalle?: string }[]>([]);

	onMount(async () => {
		const params = new URLSearchParams(window.location.search);
		const id = Number(params.get('id'));
		try {
			[subs, obras] = await Promise.all([getSubcontratistasActivos(supabase), getObrasSub(supabase)]);
			void getProveedoresParaSub(supabase).then((p) => (proveedores = p)).catch(() => {});
			void getPartidasCatalogo(supabase).then((c) => (catalogo = c));
			void getSupervisoresSub(supabase).then((x) => (supervisores = x)).catch(() => {});
			void getUnidades(supabase).then((u) => (unidades = u.map((x) => ({ value: x.codigo, label: x.codigo, detalle: x.descripcion })))).catch(() => {});
			if (id) {
				const c = await getContrato(supabase, id);
				const { id_subcontrato: _i, created_at: _c, centro: _ce, ...resto } = c;
				d = {
					...resto,
					numero: resto.numero ?? '',
					supervisor: resto.supervisor ?? '',
					alcance: resto.alcance ?? '',
					observacion: resto.observacion ?? '',
					lugar_ejecucion: resto.lugar_ejecucion ?? '',
					periodicidad_pago: resto.periodicidad_pago ?? '',
					otras_penalidades: resto.otras_penalidades ?? '',
					clausulas_especiales: resto.clausulas_especiales ?? '',
					horario_inicio: resto.horario_inicio ?? '',
					horario_fin: resto.horario_fin ?? '',
					objetivo: resto.objetivo ?? '',
					observacion_alcance: resto.observacion_alcance ?? '',
					condiciones_pago: resto.condiciones_pago ?? ''
				};
				idContrato = id;
				const documentos = await getDocumentosContrato(supabase, id);
				docs = Object.fromEntries(DOCUMENTOS_CONTRATO.map((x) => [x.tipo, documentos.find((y) => y.tipo === x.tipo)?.archivo_url ?? (x.tipo === 'contrato' ? c.archivo_url : null)]));
			} else {
				const sub = Number(params.get('sub'));
				if (sub && subs.some((s) => s.id_subcontratista === sub)) d.id_subcontratista = sub;
			}
			experiencia = subs.find((s) => s.id_subcontratista === d.id_subcontratista)?.experiencia ?? '';
			especialidad = subs.find((s) => s.id_subcontratista === d.id_subcontratista)?.especialidad ?? '';
		} catch (err) {
			toast.error(`No se pudo cargar el formulario. ${describeError(err)}`);
		} finally {
			conRetencion = Number(d.retencion_pct) > 0;
			inicial = JSON.stringify({ d, docs, experiencia, especialidad });
			cargando = false;
		}
	});

	const sub = $derived(subs.find((s) => s.id_subcontratista === d.id_subcontratista) ?? null);
	const obra = $derived(obras.find((o) => o.id_centro_costo === d.id_centro_costo) ?? null);
	const t = $derived(totalesSubcontrato(d));
	const diasFechas = $derived(d.fecha_inicio && d.fecha_fin && d.fecha_fin >= d.fecha_inicio ? diasEntre(d.fecha_inicio, d.fecha_fin) + 1 : null);
	/** Plazo pactado (paso 2) o, si no se ingresó, los días entre las fechas. */
	const plazoTexto = $derived(d.plazo_ejecucion ? textoPlazo(d.plazo_ejecucion, d.plazo_unidad) : diasFechas != null ? textoPlazo(diasFechas, 'dias_calendario') : '—');

	// ── Plazo ↔ fechas: el plazo (desde el inicio) fija la fecha de fin; si se edita la fecha de fin, el plazo pasa a días calendario. ──
	function recalcularFin() {
		const fin = calcularFechaFin(d.fecha_inicio, Number(d.plazo_ejecucion), d.plazo_unidad);
		if (fin) d.fecha_fin = fin;
		else if (!d.plazo_ejecucion && diasFechas != null) d.plazo_ejecucion = diasFechas;
	}
	function finEditado() {
		if (d.fecha_inicio && d.fecha_fin && d.fecha_fin >= d.fecha_inicio) {
			d.plazo_unidad = 'dias_calendario';
			d.plazo_ejecucion = diasEntre(d.fecha_inicio, d.fecha_fin) + 1;
		}
	}
	function elegirObra(v: string) {
		const anterior = obras.find((o) => o.id_centro_costo === d.id_centro_costo);
		d.id_centro_costo = Number(v);
		const nueva = obras.find((o) => o.id_centro_costo === Number(v));
		// El lugar de ejecución sigue a la obra mientras no se haya escrito otro.
		if (nueva && (!d.lugar_ejecucion || (anterior && d.lugar_ejecucion === lugarDeObra(anterior)))) d.lugar_ejecucion = lugarDeObra(nueva);
	}
	const lugarDeObra = (o: CentroSub) => `${o.codigo} ${o.nombre}`.trim();
	const conActual = (lista: { value: string; label: string; detalle?: string }[], actual: string | null) =>
		actual && !lista.some((x) => x.value === actual) ? [{ value: actual, label: actual }, ...lista] : lista;
	/** Supervisor: persona de Personal (por id). Los contratos antiguos sin enlace conservan el nombre escrito. */
	const TEXTO_SUPERVISOR = 'texto';
	const valorSupervisor = $derived(d.id_supervisor ? String(d.id_supervisor) : d.supervisor ? TEXTO_SUPERVISOR : '');
	const opcionesSupervisor = $derived(
		valorSupervisor && !supervisores.some((x) => x.value === valorSupervisor) ? [{ value: valorSupervisor, label: d.supervisor ?? '' }, ...supervisores] : supervisores
	);
	function elegirSupervisor(v: string) {
		if (v === TEXTO_SUPERVISOR) return;
		d.id_supervisor = v ? Number(v) : null;
		d.supervisor = supervisores.find((x) => x.value === v)?.label ?? '';
	}
	const opcionesLugar = $derived(conActual(obras.map((o) => ({ value: lugarDeObra(o), label: lugarDeObra(o) })), d.lugar_ejecucion));
	const opcionesPeriodicidad = $derived(conActual(PERIODICIDADES_PAGO, d.periodicidad_pago));
	const opcionesFormaPago = $derived(conActual(FORMAS_PAGO, d.forma_pago));
	const sim = $derived(d.moneda === 'USD' ? 'US$' : 'S/');
	const fmt = (n: number) => `${sim} ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	const fmtFecha = (f: string | null | undefined) => (f ? f.split('-').reverse().join('/') : '—');
	const MODALIDADES_FORM = $derived(
		[
			{ value: 'partidas' as const, label: 'Por Partidas (Subcontrato)' },
			{ value: 'planilla' as const, label: 'Por Planilla (Mano de Obra)' },
			{ value: 'mixto' as const, label: 'Mixto' }
		].filter((m) => m.value !== 'mixto' || d.modalidad_pago === 'mixto' || inicial.includes('"modalidad_pago":"mixto"'))
	);
	const usaPartidas = $derived(contratoUsaPartidas(d));
	const usaPlanilla = $derived(contratoUsaPlanilla(d));
	const sucio = $derived(!cargando && JSON.stringify({ d, docs, experiencia, especialidad }) !== inicial);
	const esBorrador = $derived(!idContrato || d.estado === 'borrador');

	const opcionesSub = $derived(subs.map((s) => ({ value: String(s.id_subcontratista), label: nombreSub(s), detalle: `${s.especialidad}${s.proveedor?.ruc ? ` · RUC ${s.proveedor.ruc}` : ''}` })));
	const opcionesObra = $derived(obras.map((o) => ({ value: String(o.id_centro_costo), label: o.nombre, detalle: o.codigo })));
	const opcionesCatalogo = $derived(catalogo.map((p, i) => ({ value: String(i), label: `${p.codigo} ${p.nombre}`, detalle: `${p.unidad} · S/ ${p.precio_referencia.toFixed(2)}` })));

	function elegirSub(v: string) {
		d.id_subcontratista = Number(v);
		experiencia = subs.find((s) => s.id_subcontratista === Number(v))?.experiencia ?? '';
		especialidad = subs.find((s) => s.id_subcontratista === Number(v))?.especialidad ?? '';
	}

	// ── Pasos ──
	const PASOS = [
		{ n: 1, texto: 'Información General', ancla: 'sec-1' },
		{ n: 2, texto: 'Tipo y Condiciones', ancla: 'paso-2' },
		{ n: 3, texto: 'Alcance del Trabajo', ancla: 'paso-3' },
		{ n: 4, texto: 'Pago y Costos', ancla: 'paso-4' },
		{ n: 5, texto: 'Documentos', ancla: 'sec-7' },
		{ n: 6, texto: 'Resumen', ancla: 'sec-resumen' }
	];
	let paso = $state(1);
	const completos = $derived([
		!!d.id_subcontratista && !!d.id_centro_costo && !!d.fecha_inicio && !!d.fecha_fin && d.fecha_fin >= d.fecha_inicio,
		!!d.modalidad_pago && !!d.clase_contrato && !!d.plazo_ejecucion && !!d.fecha_inicio && !!d.fecha_fin && !!d.forma_pago,
		!!d.alcance?.trim() && d.actividades.length > 0,
		t.total > 0,
		!!docs.contrato,
		faltantesContrato(d, t.total).length === 0
	]);
	async function irA(n: number) {
		const vista = (x: number) => (x >= 2 && x <= 4 ? x : 0);
		const cambiaVista = vista(paso) !== vista(n);
		paso = n;
		if (n === 2 && !d.lugar_ejecucion && obra) d.lugar_ejecucion = lugarDeObra(obra);
		await tick();
		if (cambiaVista && n <= 4) window.scrollTo({ top: 0, behavior: 'smooth' });
		else document.getElementById(PASOS[n - 1].ancla)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	// ── Paso 3: alcance ──
	/** Partidas que se pueden relacionar con una actividad: las del contrato (paso 4) y las del catálogo. */
	const partidasRel = $derived([
		...(usaPartidas ? d.partidas : []).filter((p) => p.descripcion.trim()).map((p) => ({ value: `${p.codigo} ${p.descripcion}`.trim(), label: `${p.codigo} ${p.descripcion}`.trim(), unidad: p.unidad, detalle: 'Del contrato' })),
		...catalogo.map((p) => ({ value: `${p.codigo} ${p.nombre}`.trim(), label: `${p.codigo} ${p.nombre}`.trim(), unidad: p.unidad, detalle: 'Catálogo' }))
	].filter((x, i, a) => a.findIndex((y) => y.value === x.value) === i));
	function elegirPartidaRel(i: number, v: string) {
		const a = d.actividades[i];
		a.partida = v;
		if (!a.unidad) a.unidad = partidasRel.find((x) => x.value === v)?.unidad ?? '';
	}
	/** Lista marcable: las de base más las que se agregaron a mano (las marcadas se guardan). */
	const opcionesMarcables = (base: string[], marcadas: string[]) => [...base, ...marcadas.filter((x) => !base.includes(x))];
	function alternar(lista: 'responsabilidades' | 'normas', texto: string) {
		d[lista] = d[lista].includes(texto) ? d[lista].filter((x) => x !== texto) : [...d[lista], texto];
	}
	let nuevaResp = $state('');
	let nuevaNorma = $state('');
	function agregarMarcable(lista: 'responsabilidades' | 'normas') {
		const texto = (lista === 'responsabilidades' ? nuevaResp : nuevaNorma).trim();
		if (!texto) return;
		if (!d[lista].includes(texto)) d[lista] = [...d[lista], texto];
		if (lista === 'responsabilidades') nuevaResp = '';
		else nuevaNorma = '';
	}
	/** Viñeta / numeración al inicio de las líneas seleccionadas de un cuadro de texto. */
	function formatearLineas(campo: 'alcance' | 'objetivo', tipo: 'vineta' | 'numero') {
		const el = document.getElementById(`txt-${campo}`) as HTMLTextAreaElement | null;
		if (!el) return;
		const texto = d[campo] ?? '';
		const ini = texto.lastIndexOf('\n', el.selectionStart - 1) + 1;
		const finSel = texto.indexOf('\n', el.selectionEnd);
		const fin = finSel === -1 ? texto.length : finSel;
		const lineas = texto.slice(ini, fin).split('\n').map((l, k) => `${tipo === 'vineta' ? '• ' : `${k + 1}. `}${l.replace(/^(• |\d+\. )/, '')}`);
		d[campo] = (texto.slice(0, ini) + lineas.join('\n') + texto.slice(fin)).slice(0, TOPE_TEXTO_ALCANCE);
		void tick().then(() => el.focus());
	}

	// ── Partidas y planilla ──
	function agregarDeCatalogo(v: string) {
		const p = catalogo[Number(v)];
		if (p) d.partidas = [...d.partidas, { codigo: p.codigo, descripcion: p.nombre, unidad: p.unidad, metrado: 0, precio_unitario: p.precio_referencia }];
	}
	/** Cargos de Personal, con los de obra primero (la planilla de un subcontrato es de obra). */
	const cargosPlanilla = [...OPCIONES_CARGO.filter((c) => c.grupo.startsWith('Obra')), ...OPCIONES_CARGO.filter((c) => !c.grupo.startsWith('Obra'))];
	const quitar = <T,>(lista: T[], i: number) => lista.filter((_, k) => k !== i);

	// ── Paso 4: pago y costos ──
	let verPrecios = $state(false);
	/** Retención de garantía opcional: apagada deja el % en 0. */
	let conRetencion = $state(true);
	function alternarRetencion() {
		conRetencion = !conRetencion;
		if (!conRetencion) d.retencion_pct = 0;
		else if (!(Number(d.retencion_pct) > 0)) d.retencion_pct = 5;
	}
	const COSTOS_INCLUIDOS = [
		{ k: 'incluye_mano_obra' as const, t: 'Mano de obra', i: 'fa-helmet-safety' },
		{ k: 'incluye_materiales' as const, t: 'Materiales', i: 'fa-boxes-stacked' },
		{ k: 'incluye_equipos' as const, t: 'Herramientas y equipos', i: 'fa-screwdriver-wrench' }
	];
	const CONSIDERACIONES_PAGO = [
		'Las valorizaciones se pagan según la cantidad ejecutada valorizada por el precio unitario contratado.',
		'Cada valorización requiere la conformidad del área responsable.',
		'No se realizan pagos automáticos.',
		'Los pagos realizados se registran en la pestaña «Pagos y valorizaciones» de Subcontratistas.',
		'Aquí solo se definen las condiciones de pago y costos del subcontrato.'
	];
	const saldoTrasAdelanto = $derived(Math.max(0, Math.round((t.total - t.adelanto) * 100) / 100));
	const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
	const origenMonto = $derived.by(() => {
		const partes: string[] = [];
		if (usaPartidas && d.partidas.length) partes.push(d.partidas.length === 1 ? 'la partida' : `las ${d.partidas.length} partidas`);
		if (usaPlanilla && d.planilla.length) partes.push(`la planilla (${plural(d.planilla.length, 'cargo', 'cargos')} × ${Number(d.duracion_meses) || 0} meses)`);
		return partes.length
			? `Calculado automáticamente a partir de ${partes.join(' y ')} del contrato.`
			: 'Sin partidas ni planilla: se usa el valor referencial ingresado en Información General (paso 1). Agrega partidas para calcularlo.';
	});
	const textoEsquema = $derived.by(() => {
		if (d.esquema_pago === 'hitos')
			return {
				titulo: 'Pago por hitos',
				texto: `Los pagos se realizan contra el cumplimiento de los hitos o entregables definidos en el Alcance del Trabajo (${plural(d.entregables.length, 'registrado', 'registrados')}). Cada hito requiere la conformidad del área responsable; no se realizan pagos automáticos.`
			};
		if (d.esquema_pago === 'horas') {
			const jornada = (JORNADAS.find((j) => j.value === d.jornada)?.label ?? '').toLowerCase();
			return {
				titulo: 'Pago por horas',
				texto: `Se paga por las horas efectivamente ejecutadas${d.horario_inicio && d.horario_fin ? ` (jornada ${jornada} de ${d.horario_inicio} a ${d.horario_fin})` : ''}. Las horas se sustentan con el parte diario y requieren la conformidad del área responsable; no se realizan pagos automáticos.`
			};
		}
		return {
			titulo: 'Periodicidad de valorizaciones',
			texto: `Periodicidad pactada en el paso 2: ${d.periodicidad_pago || 'sin definir'}. La valorización considera la cantidad ejecutada por el precio unitario contratado y requiere la conformidad del área responsable. Los pagos se realizan después de aprobada la valorización; no se realizan pagos automáticos.`
		};
	});

	// ── Documentos ──
	let subiendo = $state<TipoDocumento | null>(null);
	async function subirDoc(tipo: TipoDocumento, e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const archivo = input.files?.[0];
		input.value = '';
		if (!archivo) return;
		if (archivo.size > 15 * 1024 * 1024) return toast.error('El archivo supera los 15 MB.');
		subiendo = tipo;
		try {
			docs = { ...docs, [tipo]: await subirArchivoSub(archivo, sub?.proveedor?.ruc ?? '', tipo) };
		} catch (err) {
			toast.error(`No se pudo subir el archivo. ${describeError(err)}`);
		} finally {
			subiendo = null;
		}
	}

	// ── Guardar ──
	let guardando = $state(false);
	function limpiarNumeros(): DatosContrato {
		const n = (x: unknown) => Number(x) || 0;
		return {
			...d,
			// De la modalidad que no se usa se conservan las filas con datos, pero no las vacías.
			partidas: d.partidas.filter((p) => usaPartidas || p.descripcion.trim()).map((p) => ({ codigo: p.codigo.trim(), descripcion: p.descripcion.trim(), unidad: p.unidad.trim(), metrado: n(p.metrado), precio_unitario: n(p.precio_unitario) })),
			planilla: d.planilla.filter((f) => usaPlanilla || f.cargo.trim()).map((f) => ({ cargo: f.cargo.trim(), cantidad: n(f.cantidad), categoria: f.categoria, sueldo: n(f.sueldo), beneficios: n(f.beneficios) })),
			adelanto_pct: n(d.adelanto_pct),
			retencion_pct: n(d.retencion_pct),
			garantia_pct: n(d.garantia_pct),
			igv_pct: n(d.igv_pct),
			penalidad_diaria: n(d.penalidad_diaria),
			duracion_meses: d.duracion_meses ? n(d.duracion_meses) : null,
			plazo_ejecucion: d.plazo_ejecucion ? n(d.plazo_ejecucion) : null,
			actividades: d.actividades.map((a) => ({ descripcion: a.descripcion.trim(), partida: a.partida.trim(), unidad: a.unidad.trim(), cantidad: n(a.cantidad), observacion: a.observacion.trim() })),
			entregables: d.entregables.map((e) => ({ nombre: e.nombre.trim(), descripcion: e.descripcion.trim(), fecha: e.fecha || '' })),
			exclusiones: d.exclusiones.map((e) => ({ descripcion: e.descripcion.trim() })),
			responsabilidades: d.responsabilidades.map((x) => x.trim()).filter(Boolean),
			normas: d.normas.map((x) => x.trim()).filter(Boolean),
			suministros: d.suministros.map((x) => ({ descripcion: x.descripcion.trim(), unidad: x.unidad.trim(), cantidad: n(x.cantidad), observacion: x.observacion.trim() })),
			valor_referencial: t.referencial,
			monto: t.total,
			incluye_igv: n(d.igv_pct) > 0,
			archivo_url: docs.contrato ?? null,
			fecha_contrato: d.fecha_contrato || null
		};
	}
	async function guardar(registrar: boolean) {
		if (subiendo) return toast.error('Espera a que termine de subir el archivo.');
		if (registrar) {
			const faltan = faltantesContrato(d, t.total);
			if (faltan.length) {
				toast.error(`Para registrar falta: ${faltan.join(', ')}.`);
				return;
			}
		} else if (!d.id_subcontratista || !d.fecha_inicio || !d.fecha_fin) {
			toast.error('Para guardar el borrador elige el subcontratista y las fechas de inicio y fin.');
			return;
		}
		guardando = true;
		try {
			const datos = limpiarNumeros();
			datos.estado = registrar ? (d.estado === 'borrador' || !idContrato ? 'activo' : d.estado) : esBorrador ? 'borrador' : d.estado;
			const id = await guardarContrato(supabase, datos, idContrato, permisosState.userName || null);
			idContrato = id;
			d.estado = datos.estado;
			if (experiencia !== (sub?.experiencia ?? '') || especialidad !== (sub?.especialidad ?? '')) await guardarExperiencia(supabase, d.id_subcontratista, experiencia, especialidad);
			await sincronizarDocumentosContrato(supabase, d.id_subcontratista, id, docs, permisosState.userName || null);
			inicial = JSON.stringify({ d, docs, experiencia, especialidad });
			if (registrar) {
				toast.success('Subcontrato registrado.');
				await goto('/rrhh/subcontratistas?tab=contratos');
			} else {
				toast.success('Borrador guardado.');
				history.replaceState(history.state, '', `/rrhh/subcontratistas/nuevo?id=${id}`);
			}
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
	function siguiente() {
		if (paso < 6) void irA(paso + 1);
		else void guardar(true);
	}

	let confirmarSalir = $state(false);
	function cancelar() {
		if (sucio) confirmarSalir = true;
		else void goto('/rrhh/subcontratistas');
	}

	let modalSub = $state<{ open: boolean; sub: Subcontratista | null }>({ open: false, sub: null });
	async function subGuardado(id: number) {
		modalSub = { open: false, sub: null };
		subs = await getSubcontratistasActivos(supabase);
		elegirSub(String(id));
	}
</script>

<svelte:head>
	<title>{idContrato && !esBorrador ? 'Editar Subcontrato' : 'Nuevo Subcontrato'} | Recursos Humanos - Construni ERP</title>
</svelte:head>

{#snippet titulo(numero: string, texto: string, nota = '')}
	<h3 class="text-sm font-bold text-slate-800 mb-3">{numero}. {texto}{#if nota}<span class="font-normal text-slate-400"> {nota}</span>{/if}</h3>
{/snippet}
{#snippet selUnidad(valor: string, onchange: (v: string) => void, disabled = false)}
	<SelectConSaldo options={conActual(unidades, valor)} value={valor} {onchange} {disabled} placeholder="Unidad" encabezadoNombre="Unidad de medida" claseBoton="h-8 w-full min-w-[4.5rem] rounded-lg border border-slate-200 bg-white px-2 text-xs flex items-center gap-1 text-left" />
{/snippet}
{#snippet soloLectura(valor: string)}
	<div class="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 flex items-center text-sm text-slate-700 truncate" title={valor}>{valor || '—'}</div>
{/snippet}
{#snippet detallePrecios()}
			<!-- Fila 6: 6A | 6B (siempre lado a lado desde 1024 px) -->
			<div class={usaPartidas && usaPlanilla ? 'nsc-fila6' : 'flex flex-col gap-4'}>
				{#if usaPartidas}
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 flex flex-col">
					<div class="flex flex-wrap items-center justify-between gap-2 mb-3">
						<h3 class="text-sm font-bold text-slate-800">6A. Estructura del Contrato por Partidas <span class="font-normal text-slate-400">(Solo si es Por Partidas)</span></h3>
						<div class="flex items-center gap-2">
							{#if usaPartidas && opcionesCatalogo.length}<div class="w-44"><SelectConSaldo options={opcionesCatalogo} value="" onchange={agregarDeCatalogo} placeholder="Desde catálogo" /></div>{/if}
							<button type="button" disabled={!usaPartidas} onclick={() => (d.partidas = [...d.partidas, partidaVacia()])} class="h-8 px-3 rounded-lg border border-blue-200 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-40 whitespace-nowrap"><i class="fas fa-plus mr-1"></i>Agregar Partida</button>
						</div>
					</div>
					{#if !usaPartidas && d.partidas.length}<p class="mb-2 text-[11px] text-slate-500"><i class="fas fa-circle-info mr-1 text-blue-500"></i>Estas partidas no se usan ni se suman con la modalidad "Por Planilla". Se conservan por si vuelves a cambiarla.</p>{/if}
					<fieldset disabled={!usaPartidas} class={`flex-1 flex flex-col min-w-0 ${usaPartidas ? '' : 'opacity-50'}`}>
						<div class="overflow-x-auto">
							<table class="w-full text-xs">
								<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-1.5 [&_th]:whitespace-nowrap"><th class="w-7">N°</th><th>Partida / Descripción</th><th class="w-20">Unidad</th><th class="w-20 text-right">Metrado</th><th class="w-24 text-right">Precio Unit. ({sim})</th><th class="w-24 text-right">Parcial ({sim})</th><th class="w-9 text-center">Acc.</th></tr></thead>
								<tbody>
									{#each d.partidas as p, i}
										<tr class="border-t border-slate-100 [&_td]:px-1.5 [&_td]:py-1.5">
											<td class="text-slate-500">{i + 1}</td>
											<td><input class="h-8 w-full min-w-[10rem] rounded-lg border border-slate-200 px-2" bind:value={p.descripcion} placeholder="Descripción de la partida" /></td>
											<td>{@render selUnidad(p.unidad, (v) => (p.unidad = v), !usaPartidas)}</td>
											<td><input class="h-8 w-full rounded-lg border border-slate-200 px-2 text-right tabular-nums" type="number" min="0" step="0.01" bind:value={p.metrado} /></td>
											<td><input class="h-8 w-full rounded-lg border border-slate-200 px-2 text-right tabular-nums" type="number" min="0" step="0.01" bind:value={p.precio_unitario} /></td>
											<td class="text-right tabular-nums font-semibold text-slate-700 whitespace-nowrap">{parcialPartida(p).toLocaleString('es-PE', { minimumFractionDigits: 2 })}</td>
											<td class="text-center"><button type="button" onclick={() => (d.partidas = quitar(d.partidas, i))} class="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Quitar partida"><i class="fas fa-trash-can"></i></button></td>
										</tr>
									{:else}
										<tr><td colspan="7" class="py-6 text-center text-slate-400">{usaPartidas ? 'Sin partidas. Use "Agregar Partida".' : 'No aplica a "Por Planilla".'}</td></tr>
									{/each}
								</tbody>
							</table>
						</div>
						<div class="flex justify-end mt-auto pt-3">
							<div class="w-60 text-xs">
								<div class="flex justify-between py-1"><span class="font-semibold text-slate-500">SUBTOTAL</span><span class="tabular-nums">{fmt(t.subtotalPartidas)}</span></div>
								<div class="flex justify-between py-1"><span class="font-semibold text-slate-500">IGV ({d.igv_pct || 0}%)</span><span class="tabular-nums">{fmt(t.igvPartidas)}</span></div>
								<div class="flex justify-between py-1.5 border-t border-slate-200 text-sm font-bold text-slate-800"><span>TOTAL ({sim})</span><span class="tabular-nums">{fmt(t.totalPartidas)}</span></div>
							</div>
						</div>
					</fieldset>
				</section>
				{/if}

				{#if usaPlanilla}
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 flex flex-col">
					<div class="flex flex-wrap items-center justify-between gap-2 mb-3">
						<h3 class="text-sm font-bold text-slate-800">6B. Costo por Planilla <span class="font-normal text-slate-400">(Solo si es Por Planilla)</span></h3>
						<button type="button" disabled={!usaPlanilla} onclick={() => (d.planilla = [...d.planilla, planillaVacia()])} class="h-8 px-3 rounded-lg border border-blue-200 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-40 whitespace-nowrap"><i class="fas fa-plus mr-1"></i>Agregar Personal</button>
					</div>
					{#if !usaPlanilla && d.planilla.length}<p class="mb-2 text-[11px] text-slate-500"><i class="fas fa-circle-info mr-1 text-blue-500"></i>Este personal no se usa ni se suma con la modalidad "Por Partidas". Se conserva por si vuelves a cambiarla.</p>{/if}
					<fieldset disabled={!usaPlanilla} class={`flex-1 flex flex-col min-w-0 ${usaPlanilla ? '' : 'opacity-50'}`}>
						<div class="overflow-x-auto">
							<table class="w-full text-xs">
								<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-1.5 [&_th]:whitespace-nowrap"><th class="w-7">N°</th><th>Cargo</th><th class="w-16 text-right">Cant.</th><th class="w-28">Categoría</th><th class="w-24 text-right">Sueldo Mensual</th><th class="w-20 text-right">Beneficios</th><th class="w-24 text-right">Costo Mensual</th><th class="w-9 text-center">Acc.</th></tr></thead>
								<tbody>
									{#each d.planilla as f, i}
										<tr class="border-t border-slate-100 [&_td]:px-1.5 [&_td]:py-1.5">
											<td class="text-slate-500">{i + 1}</td>
											<td><InputConLista class="h-8 w-full min-w-[8rem] rounded-lg border border-slate-200 px-2" bind:value={f.cargo} opciones={cargosPlanilla} maxlength={80} disabled={!usaPlanilla} placeholder="Elige el cargo" ariaLabel="Cargo" /></td>
											<td><input class="h-8 w-full min-w-[3.75rem] rounded-lg border border-slate-200 px-1 text-right tabular-nums" type="number" min="1" step="1" bind:value={f.cantidad} /></td>
											<td><SelectConSaldo options={CATEGORIAS_PLANILLA} value={f.categoria} onchange={(v) => (f.categoria = v)} disabled={!usaPlanilla} claseBoton="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs flex items-center gap-1 text-left" /></td>
											<td><input class="h-8 w-full rounded-lg border border-slate-200 px-2 text-right tabular-nums" type="number" min="0" step="0.01" bind:value={f.sueldo} /></td>
											<td><input class="h-8 w-full rounded-lg border border-slate-200 px-2 text-right tabular-nums" type="number" min="0" step="0.01" bind:value={f.beneficios} /></td>
											<td class="text-right tabular-nums font-semibold text-slate-700 whitespace-nowrap">{costoMensualFila(f).toLocaleString('es-PE', { minimumFractionDigits: 2 })}</td>
											<td class="text-center"><button type="button" onclick={() => (d.planilla = quitar(d.planilla, i))} class="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Quitar personal"><i class="fas fa-trash-can"></i></button></td>
										</tr>
									{:else}
										<tr><td colspan="8" class="py-6 text-center text-slate-400">{usaPlanilla ? 'Sin personal. Use "Agregar Personal".' : 'No aplica a "Por Partidas".'}</td></tr>
									{/each}
								</tbody>
							</table>
						</div>
						<div class="flex flex-wrap items-end justify-between gap-3 mt-auto pt-3">
							<label class={`${LB} w-40`}>Duración Estimada (meses)<input class={IN} type="number" min="0.5" step="0.5" bind:value={d.duracion_meses} /></label>
							<div class="w-64 text-xs">
								<div class="flex justify-between py-1"><span class="font-semibold text-slate-500">Costo Mensual Total ({sim})</span><span class="tabular-nums">{fmt(t.costoMensual)}</span></div>
								<div class="flex justify-between py-1.5 border-t border-slate-200 text-sm font-bold text-slate-800"><span>Costo Total Estimado ({sim})</span><span class="tabular-nums">{fmt(t.costoPlanilla)}</span></div>
							</div>
						</div>
					</fieldset>
				</section>
				{/if}
			</div>
{/snippet}
{#snippet calculado(valor: string, fuerte = false)}
	<div class={`h-10 w-full min-w-0 rounded-xl border px-3 flex items-center text-sm tabular-nums truncate ${fuerte ? 'bg-blue-50 border-blue-100 font-bold text-blue-800' : 'bg-slate-50 border-slate-100 text-slate-700'}`}>{valor}</div>
{/snippet}

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<!-- Encabezado -->
	<div class="flex-shrink-0 px-4 sm:px-6 py-4 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-3">
		<div class="min-w-0">
			<div class="text-[11px] text-slate-400"><a href="/rrhh/dashboard" class="hover:text-blue-600">Recursos Humanos</a> / <a href="/rrhh/subcontratistas" class="hover:text-blue-600">Subcontratistas</a> / <span class="text-slate-600">{idContrato && !esBorrador ? 'Editar Subcontrato' : 'Nuevo Subcontrato'}</span></div>
			<h1 class="font-bold text-slate-800 text-2xl leading-tight flex items-center gap-2">
				{idContrato && !esBorrador ? 'Editar Subcontrato' : 'Nuevo Subcontrato'}
				{#if idContrato && esBorrador}<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-violet-50 text-violet-700 border-violet-200">Borrador</span>{/if}
			</h1>
			<p class="text-sm text-slate-500">Registre la información del {idContrato && !esBorrador ? '' : 'nuevo '}subcontrato.</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<button type="button" onclick={cancelar} disabled={guardando} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
			{#if esBorrador}
				<button type="button" onclick={() => guardar(false)} disabled={guardando || cargando} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Guardar Borrador</button>
			{/if}
			<button type="button" onclick={siguiente} disabled={guardando || cargando} class="h-10 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 shadow-sm disabled:opacity-60 flex items-center gap-2">
				{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if}
				{paso < 6 ? 'Siguiente' : esBorrador ? 'Registrar Subcontrato' : 'Guardar cambios'}<i class={`fas ${paso < 6 ? 'fa-arrow-right' : 'fa-check'} text-xs`}></i>
			</button>
		</div>
	</div>

	{#if cargando}
		<div class="flex-1 flex items-center justify-center py-24 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando…</span></div>
	{:else}
		<!-- Pasos: ocupan todo el ancho, como en el diseño -->
		<div class="sticky top-0 z-10 bg-white border-b border-slate-100 px-4 sm:px-6 py-3 overflow-x-auto">
			<ol class="flex items-center w-full min-w-[46rem]">
				{#each PASOS as p, i}
					<li class={`flex items-center ${i < PASOS.length - 1 ? 'flex-1' : ''}`}>
						<button type="button" onclick={() => irA(p.n)} class="flex items-center gap-2 group shrink-0">
							<span class={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold border-2 transition-colors ${paso === p.n ? 'bg-blue-600 border-blue-600 text-white' : completos[i] ? 'bg-emerald-500 border-emerald-500 text-white' : 'bg-white border-slate-300 text-slate-500 group-hover:border-blue-400'}`}>
								{#if completos[i] && paso !== p.n}<i class="fas fa-check text-[9px]"></i>{:else}{p.n}{/if}
							</span>
							<span class={`text-xs whitespace-nowrap ${paso === p.n ? 'font-bold text-blue-700' : 'font-semibold text-slate-500 group-hover:text-slate-700'}`}>{p.texto}</span>
						</button>
						{#if i < PASOS.length - 1}<span class={`flex-1 mx-3 h-px ${completos[i] ? 'bg-emerald-300' : 'bg-slate-200'}`}></span>{/if}
					</li>
				{/each}
			</ol>
		</div>

		{#if paso === 1 || paso >= 5}
		<div class="p-4 sm:p-6 flex flex-col gap-4">
			<!-- Fila 1: [1] [2] [3 + 4] -->
			<div class="nsc-fila1">
				<!-- 1. Información del Subcontratista -->
				<section id="sec-1" class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 scroll-mt-20">
					<div class="flex items-start justify-between gap-2">
						{@render titulo('1', 'Información del Subcontratista')}
						{#if sub}<button type="button" onclick={() => (modalSub = { open: true, sub })} class="text-[11px] font-semibold text-blue-600 hover:underline shrink-0">Editar datos</button>{/if}
					</div>
					<div class="flex flex-col gap-3">
						<div class={LB}>
							<span>Subcontratista *</span>
							<div class="flex gap-2 min-w-0">
								<div class="flex-1 min-w-0"><SelectConSaldo options={opcionesSub} value={d.id_subcontratista ? String(d.id_subcontratista) : ''} onchange={elegirSub} placeholder="Buscar o seleccionar subcontratista" /></div>
								<button type="button" onclick={() => (modalSub = { open: true, sub: null })} title="Nuevo subcontratista" class="h-10 w-10 shrink-0 rounded-xl border border-blue-200 text-blue-600 hover:bg-blue-50"><i class="fas fa-plus"></i></button>
							</div>
						</div>
						<div class={LB}><span>RUC</span>{@render soloLectura(sub?.proveedor?.ruc ?? '')}</div>
						<div class={LB}><span>Representante Legal</span>{@render soloLectura(sub ? `${sub.representante ?? ''}${sub.representante_dni ? ` · DNI ${sub.representante_dni}` : ''}` : '')}</div>
						<div class="grid grid-cols-2 gap-3">
							<div class={LB}><span>Contacto</span>{@render soloLectura(sub ? [sub.proveedor?.contacto, sub.proveedor?.telefono].filter(Boolean).join(' · ') : '')}</div>
							<div class={LB}><span>Correo Electrónico</span>{@render soloLectura(sub?.proveedor?.email ?? '')}</div>
						</div>
						<div class={LB}><span>Especialidad Principal *</span><SelectConSaldo options={ESPECIALIDADES_SUB.map((e) => ({ value: e, label: e }))} value={especialidad} onchange={(v) => (especialidad = v)} placeholder="Seleccione especialidad" disabled={!sub} /></div>
						<label class={LB}>Experiencia en obras similares<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50" rows="3" bind:value={experiencia} disabled={!sub} placeholder="Describa la experiencia del subcontratista en obras similares…"></textarea></label>
					</div>
				</section>

				<!-- 2. Información del Contrato -->
				<section id="sec-2" class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 scroll-mt-20">
					{@render titulo('2', 'Información del Contrato')}
					<div class="grid grid-cols-2 gap-3">
						<div class={LB}><span>Obra / Proyecto *</span><SelectConSaldo options={opcionesObra} value={d.id_centro_costo ? String(d.id_centro_costo) : ''} onchange={elegirObra} placeholder="Seleccione obra / proyecto" /></div>
						<label class={LB}>N° de Contrato<input class={IN} bind:value={d.numero} maxlength="30" placeholder="Ej. SC-2026-001" /></label>
						<label class={LB}>Fecha de Contrato<input class={IN} type="date" bind:value={d.fecha_contrato} /></label>
						<div class={LB}><span>Plazo de Ejecución</span>{@render calculado(plazoTexto)}</div>
						<label class={LB}>Fecha Inicio *<input class={IN} type="date" bind:value={d.fecha_inicio} onchange={recalcularFin} /></label>
						<label class={LB}>Fecha Fin *<input class={IN} type="date" bind:value={d.fecha_fin} min={d.fecha_inicio || undefined} onchange={finEditado} /></label>
						<div class={`${LB} col-span-2`}><span>Supervisor Responsable</span><SelectConSaldo options={opcionesSupervisor} value={valorSupervisor} onchange={elegirSupervisor} placeholder="Seleccione supervisor" /></div>
						<label class={LB}>Garantía Fiel Cumplimiento (%)<input class={IN} type="number" min="0" max="100" step="0.01" bind:value={d.garantia_pct} /></label>
						<div class={LB}><span>Monto de Garantía</span>{@render calculado(fmt(t.garantia))}</div>
						<label class={LB}>Penalidad ({d.penalidad_unidad === 'pct_diario' ? '% diario' : `${sim} por día`})<input class={IN} type="number" min="0" step="0.01" bind:value={d.penalidad_diaria} /></label>
						<div class={LB}><span>Moneda *</span><SelectConSaldo options={[{ value: 'PEN', label: 'Soles (S/)' }, { value: 'USD', label: 'Dólares (US$)' }]} value={d.moneda} onchange={(v) => (d.moneda = v as 'PEN' | 'USD')} /></div>
					</div>
				</section>

				<!-- 3 y 4 (columna ancha) -->
				<div class="flex flex-col gap-4 min-w-0">
					<section id="sec-3" class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 scroll-mt-20">
						{@render titulo('3', 'Tipo de Subcontrato y Modalidad de Pago')}
						<div class="flex flex-col gap-3">
							<div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
								<div class={LB}>
									<span>Modalidad de Pago *</span>
									<div class="flex flex-wrap items-center gap-x-4 gap-y-1 h-10">
										{#each MODALIDADES_FORM as m}
											<label class="flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
												<input type="radio" name="modalidad" value={m.value} checked={d.modalidad_pago === m.value} onchange={() => (d.modalidad_pago = m.value)} class="accent-blue-600 w-4 h-4" />{m.label}
											</label>
										{/each}
									</div>
								</div>
								<div class={LB}><span>Rubro del Subcontrato</span><SelectConSaldo options={TIPOS_CONTRATO} value={d.tipo_contrato} onchange={(v) => (d.tipo_contrato = v as DatosContrato['tipo_contrato'])} /></div>
							</div>
							<p class="rounded-lg bg-blue-50 text-blue-800 text-[11px] px-3 py-2"><i class="fas fa-circle-info mr-1"></i><b>Por Partidas:</b> se paga según el avance de las partidas ejecutadas y valorizadas. <b>Por Planilla:</b> se paga según la planilla del personal asignado a la obra.</p>
							<div class="grid grid-cols-2 gap-3">
								{#each [
									{ v: 'partidas', t: 'Por Partidas (Subcontrato)', s: 'Pago según avance de partidas ejecutadas y valorizadas.', i: 'fa-list-check' },
									{ v: 'planilla', t: 'Por Planilla (Mano de Obra)', s: 'Pago según planilla del personal asignado a la obra.', i: 'fa-users-gear' }
								] as c}
									<button type="button" onclick={() => (d.modalidad_pago = c.v as DatosContrato['modalidad_pago'])} class={`rounded-xl border-2 p-3 flex items-center gap-3 text-left transition-colors min-w-0 ${d.modalidad_pago === c.v || d.modalidad_pago === 'mixto' ? 'border-blue-500 bg-blue-50/60' : 'border-slate-200 hover:bg-slate-50'}`}>
										<span class={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${d.modalidad_pago === c.v || d.modalidad_pago === 'mixto' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'}`}><i class={`fas ${c.i}`}></i></span>
										<span class="min-w-0"><span class="block text-sm font-bold text-slate-800 leading-tight">{c.t}</span><span class="block text-[11px] text-slate-500 leading-tight mt-0.5">{c.s}</span></span>
									</button>
								{/each}
							</div>
						</div>
					</section>

					<section id="sec-4" class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 scroll-mt-20">
						{@render titulo('4', 'Recursos Financieros del Contrato')}
						<div class="grid grid-cols-3 gap-3">
							<label class={LB}>Valor Referencial ({sim})
								{#if t.conDetalle}{@render calculado(fmt(t.referencial))}{:else}<input class={IN} type="number" min="0" step="0.01" bind:value={d.valor_referencial} />{/if}
							</label>
							<label class={LB}>IGV (%)<input class={IN} type="number" min="0" max="100" step="0.01" bind:value={d.igv_pct} /></label>
							<div class={LB}><span>Valor Total del Contrato ({sim})</span>{@render calculado(fmt(t.total), true)}</div>
						</div>
						<div class="grid grid-cols-2 gap-3 mt-3">
							<div class={LB}><span>Forma de Pago</span><SelectConSaldo options={opcionesFormaPago} value={d.forma_pago ?? ''} onchange={(v) => (d.forma_pago = v)} placeholder="Seleccione forma de pago" /></div>
						</div>
						<div class="grid grid-cols-4 gap-3 mt-3">
							<label class={LB}>Adelanto (%)<input class={IN} type="number" min="0" max="100" step="0.01" bind:value={d.adelanto_pct} /></label>
							<div class={LB}><span>Monto Adelanto</span>{@render calculado(fmt(t.adelanto))}</div>
							<label class={LB}>Retención Garantía (%)<input class={IN} type="number" min="0" max="100" step="0.01" bind:value={d.retencion_pct} /></label>
							<div class={LB}><span>Monto Retención</span>{@render calculado(fmt(t.retencion))}</div>
						</div>
					</section>
				</div>
			</div>

			<!-- 5. Alcance (todo el ancho) -->
			<section id="sec-5" class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 scroll-mt-20">
				{@render titulo('5', 'Alcance del Trabajo')}
				<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3">
					<label class={LB}>Descripción del Trabajo<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="3" bind:value={d.alcance} placeholder="Describa el alcance del trabajo, actividades y responsabilidades del subcontratista…"></textarea></label>
					<label class={LB}>Observaciones<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="3" bind:value={d.observacion}></textarea></label>
				</div>
			</section>

			<!-- Fila 7: Documentos | Vista previa del resumen -->
			<div class="nsc-fila7">
				<section id="sec-7" class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 scroll-mt-20">
					{@render titulo('7', 'Documentos del Contrato')}
					<div class="nsc-docs">
						{#each DOCUMENTOS_CONTRATO as doc}
							{@const url = docs[doc.tipo]}
							<div class={`rounded-xl border p-2.5 flex flex-col items-center text-center gap-1.5 min-w-0 ${url ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200'}`}>
								<div class="text-[11px] font-bold text-slate-700 leading-tight min-h-[1.75rem] flex items-center">{doc.titulo}</div>
								<i class={`fas ${url ? 'fa-circle-check text-emerald-500' : 'fa-cloud-arrow-up text-blue-400'} text-lg`}></i>
								{#if url}
									<div class="flex gap-1 w-full">
										<a href={url} target="_blank" rel="noopener noreferrer" class="flex-1 h-7 rounded-lg bg-white border border-emerald-200 text-emerald-700 text-[11px] font-semibold flex items-center justify-center gap-1">Ver</a>
										<button type="button" onclick={() => (docs = { ...docs, [doc.tipo]: null })} class="h-7 w-7 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-rose-600" aria-label={`Quitar ${doc.titulo}`}><i class="fas fa-trash-can text-[10px]"></i></button>
									</div>
								{:else}
									<label class={`w-full h-7 rounded-lg border border-blue-200 text-blue-700 text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer hover:bg-blue-50 ${subiendo ? 'opacity-60 pointer-events-none' : ''}`}>
										{#if subiendo === doc.tipo}<i class="fas fa-spinner fa-spin"></i>Subiendo…{:else}Subir archivo{/if}
										<input type="file" accept=".pdf,image/*,.xlsx,.xls,.doc,.docx" class="hidden" onchange={(e) => subirDoc(doc.tipo, e)} />
									</label>
									<span class="text-[9px] text-slate-400">PDF, máx. 15 MB</span>
								{/if}
							</div>
						{/each}
					</div>
				</section>

				<section id="sec-resumen" class={`bg-white border rounded-2xl shadow-sm p-4 min-w-0 scroll-mt-20 ${paso === 6 ? 'border-blue-300 ring-2 ring-blue-100' : 'border-slate-100'}`}>
					<h3 class="text-sm font-bold text-slate-800 mb-3">Vista Previa del Resumen</h3>
					<dl class="text-xs divide-y divide-slate-100">
						{#each [
							['Modalidad de Pago', MODALIDADES.find((m) => m.value === d.modalidad_pago)?.label ?? '—'],
							['Pago al Subcontratista', ESQUEMAS_PAGO.find((e) => e.value === d.esquema_pago)?.label ?? '—'],
							['Valor del Contrato', fmt(t.total)],
							['Plazo de Ejecución', plazoTexto],
							['Fecha Inicio - Fin', `${fmtFecha(d.fecha_inicio)} - ${fmtFecha(d.fecha_fin)}`]
						] as [k, v]}
							<div class="flex justify-between gap-3 py-2"><dt class="text-slate-500 shrink-0">{k}</dt><dd class="font-semibold text-slate-800 text-right min-w-0 truncate" title={v}>{v}</dd></div>
						{/each}
					</dl>
					{#if paso === 6 && faltantesContrato(d, t.total).length}
						<p class="mt-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800"><b>Falta:</b> {faltantesContrato(d, t.total).join(', ')}.</p>
					{/if}
				</section>
			</div>
		</div>
		{:else if paso === 4}
			<!-- Paso 4: Pago y Costos (diseño de la clienta, 21/12/2026) -->
			<div id="paso-4" class="p-4 sm:p-6 flex flex-col gap-4">
				<h2 class="text-base font-bold text-blue-700">4. Pago y Costos</h2>
				<div class="p4-grid">
					<div class="flex flex-col gap-4 min-w-0">
						<!-- Monto contractual (solo lectura) -->
						<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
							<div class="flex flex-wrap items-center gap-4">
								<div class="flex items-center gap-3 min-w-0">
									<span class="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><i class="fas fa-coins text-xl"></i></span>
									<div class="min-w-0">
										<div class="text-xs font-bold text-slate-700">Monto contractual estimado <span class="font-normal text-slate-400">({Number(d.igv_pct) > 0 ? `incluye IGV ${d.igv_pct}%` : 'sin IGV'})</span></div>
										<div class="text-2xl sm:text-3xl font-bold text-blue-800 tabular-nums">{fmt(t.total)}</div>
									</div>
								</div>
								<div class="flex-1 min-w-[13rem] text-[11px] text-slate-500 leading-snug">
									{origenMonto}
									<button type="button" onclick={() => (verPrecios = !verPrecios)} class="mt-1 flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline">
										<i class={`fas ${verPrecios ? 'fa-eye-slash' : 'fa-eye'}`}></i>{verPrecios ? 'Ocultar partidas y precios' : 'Ver partidas y precios'}
									</button>
								</div>
								<div class="rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2 text-[11px] text-blue-900 w-full sm:w-auto sm:max-w-[15rem] flex gap-2">
									<i class="fas fa-lock text-blue-600 mt-0.5"></i>
									<span><b class="block text-blue-700">Solo lectura</b>Se calcula de las partidas y precios (o la planilla). Para cambiarlo, edítalos en «Ver partidas y precios».</span>
								</div>
							</div>
						</section>
						{#if verPrecios}{@render detallePrecios()}{/if}

						<!-- Modalidad de pago -->
						<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
							<h3 class="text-sm font-bold text-slate-800">Modalidad de pago</h3>
							<p class="text-[11px] text-slate-500 mb-3">Define la forma en que se realizarán los pagos al subcontratista por la ejecución del trabajo.</p>
							<div class="grid grid-cols-1 sm:grid-cols-3 gap-3" role="radiogroup" aria-label="Modalidad de pago">
								{#each ESQUEMAS_PAGO as e}
									{@const activo = d.esquema_pago === e.value}
									<button type="button" role="radio" aria-checked={activo} onclick={() => (d.esquema_pago = e.value)} class={`rounded-xl border-2 p-3 flex items-center gap-3 text-left min-w-0 transition-colors ${activo ? 'border-blue-500 bg-blue-50/60' : 'border-slate-200 hover:bg-slate-50'}`}>
										<span class={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${activo ? 'border-blue-600' : 'border-slate-300'}`}>{#if activo}<span class="w-2 h-2 rounded-full bg-blue-600"></span>{/if}</span>
										<span class={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${activo ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'}`}><i class={`fas ${e.icono}`}></i></span>
										<span class="min-w-0"><span class="block text-xs font-bold text-slate-800">{e.label}</span><span class="block text-[10px] text-slate-500 leading-tight mt-0.5">{e.descripcion}</span></span>
									</button>
								{/each}
							</div>
							<div class="mt-3 rounded-xl bg-blue-50/60 border border-blue-100 px-3 py-2.5 flex gap-2.5">
								<i class="fas fa-circle-info text-blue-600 mt-0.5"></i>
								<div class="text-[11px] text-blue-900 leading-snug"><div class="text-xs font-bold text-blue-700">{textoEsquema.titulo}</div>{textoEsquema.texto}</div>
							</div>
						</section>

						<!-- Adelanto | Retención -->
						<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
							<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
								<div class="flex items-start gap-3">
									<span class="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0"><i class="fas fa-hand-holding-dollar"></i></span>
									<div class="min-w-0"><h3 class="text-sm font-bold text-slate-800">Adelanto al subcontratista</h3><p class="text-[11px] text-slate-500">Porcentaje del monto contractual que se entrega como adelanto.</p></div>
								</div>
								<div class="grid grid-cols-2 gap-3 mt-3">
									<label class={LB}>Adelanto (%)<input class={IN} type="number" min="0" max="100" step="0.01" bind:value={d.adelanto_pct} /></label>
									<div class={LB}><span>Monto del adelanto</span>{@render calculado(fmt(t.adelanto))}</div>
								</div>
								<label class={`mt-3 flex items-start gap-2 ${Number(d.adelanto_pct) > 0 ? 'cursor-pointer' : 'opacity-50'}`}>
									<input type="checkbox" class="accent-blue-600 w-4 h-4 mt-0.5 shrink-0" bind:checked={d.amortizar_adelanto} disabled={!(Number(d.adelanto_pct) > 0)} />
									<span class="min-w-0"><span class="block text-xs font-semibold text-slate-700">Amortizar el adelanto en cada valorización</span><span class="block text-[10px] text-slate-500">El adelanto se descuenta proporcionalmente de cada valorización.</span></span>
								</label>
							</section>
							<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
								<div class="flex items-start gap-3">
									<span class="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0"><i class="fas fa-shield-halved"></i></span>
									<div class="min-w-0 flex-1"><h3 class="text-sm font-bold text-slate-800">Retención de garantía <span class="font-normal text-slate-400">(opcional)</span></h3><p class="text-[11px] text-slate-500">Porcentaje que se retiene de cada pago como garantía.</p></div>
									<label class="flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer shrink-0"><input type="checkbox" class="accent-blue-600 w-4 h-4" checked={conRetencion} onchange={alternarRetencion} />Aplicar</label>
								</div>
								<div class={`grid grid-cols-2 gap-3 mt-3 ${conRetencion ? '' : 'opacity-50'}`}>
									<label class={LB}>Retención (%)<input class={IN} type="number" min="0" max="100" step="0.01" bind:value={d.retencion_pct} disabled={!conRetencion} /></label>
									<div class={LB}><span>Monto de la garantía</span>{@render calculado(fmt(t.retencion))}</div>
								</div>
								<p class="mt-3 text-[10px] text-slate-500 flex gap-1.5"><i class="fas fa-circle-info text-amber-500 mt-0.5"></i>La retención de garantía se devuelve según lo establecido en el contrato. No modifica el monto contractual.</p>
							</section>
						</div>

						<!-- Suministros y costos incluidos -->
						<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
							<h3 class="text-sm font-bold text-slate-800">Suministros y costos incluidos</h3>
							<p class="text-[11px] text-slate-500 mb-3">Define qué conceptos están incluidos en el precio del subcontrato. Desmarca lo que pondrá CONSTRUNI.</p>
							<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
								{#each COSTOS_INCLUIDOS as c}
									<label class={`rounded-xl border p-3 flex items-center gap-2.5 cursor-pointer min-w-0 ${d[c.k] ? 'border-blue-200 bg-blue-50/50' : 'border-amber-200 bg-amber-50/40'}`}>
										<input type="checkbox" class="accent-blue-600 w-4 h-4 shrink-0" bind:checked={d[c.k]} />
										<i class={`fas ${c.i} text-slate-500 shrink-0`}></i>
										<span class="text-xs min-w-0"><b class="text-slate-800">{c.t}:</b> <span class={d[c.k] ? 'text-blue-700' : 'text-amber-700 font-semibold'}>{d[c.k] ? 'contratista' : 'CONSTRUNI'}</span></span>
									</label>
								{/each}
							</div>
							<div class="mt-3 rounded-xl border border-slate-200 p-3 min-w-0">
								<div class="flex flex-wrap items-center justify-between gap-2">
									<div class="flex items-start gap-2.5 min-w-0 flex-1">
										<span class="w-9 h-9 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"><i class="fas fa-truck-ramp-box"></i></span>
										<div class="min-w-0"><div class="text-xs font-bold text-slate-800">Suministro de CONSTRUNI <span class="font-normal text-slate-400">(si aplica)</span></div><p class="text-[10px] text-slate-500">Materiales que la empresa entregará para la ejecución del trabajo. No forman parte del precio del subcontrato.</p></div>
									</div>
									<button type="button" onclick={() => (d.suministros = [...d.suministros, suministroVacio()])} class="h-8 px-3 rounded-lg border border-blue-200 text-xs font-semibold text-blue-700 hover:bg-blue-50 whitespace-nowrap"><i class="fas fa-plus mr-1"></i>Agregar suministro</button>
								</div>
								{#if d.suministros.length}
									<div class="overflow-x-auto mt-3">
										<table class="w-full text-xs">
											<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-1.5 [&_th]:whitespace-nowrap"><th class="w-7">N°</th><th>Descripción</th><th class="w-24">Unidad</th><th class="w-24 text-right">Cantidad</th><th>Observación</th><th class="w-9 text-center">Acc.</th></tr></thead>
											<tbody>
												{#each d.suministros as x, i}
													<tr class="border-t border-slate-100 [&_td]:px-1.5 [&_td]:py-1.5">
														<td class="text-slate-500">{i + 1}</td>
														<td><input class="h-8 w-full min-w-[10rem] rounded-lg border border-slate-200 px-2" bind:value={x.descripcion} maxlength="200" placeholder="Material o insumo" /></td>
														<td>{@render selUnidad(x.unidad, (v) => (x.unidad = v))}</td>
														<td><input class="h-8 w-full min-w-[5rem] rounded-lg border border-slate-200 px-2 text-right tabular-nums" type="number" min="0" step="0.01" bind:value={x.cantidad} /></td>
														<td><input class="h-8 w-full min-w-[8rem] rounded-lg border border-slate-200 px-2" bind:value={x.observacion} maxlength="200" placeholder="Opcional" /></td>
														<td class="text-center"><button type="button" onclick={() => (d.suministros = quitar(d.suministros, i))} class="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Quitar suministro"><i class="fas fa-trash-can"></i></button></td>
													</tr>
												{/each}
											</tbody>
										</table>
									</div>
								{/if}
							</div>
						</section>

						<!-- Tributario, moneda, comprobante y condiciones -->
						<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
							<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
								<div class={LB}><span><i class="fas fa-percent text-slate-400 mr-1"></i>Tratamiento tributario</span><SelectConSaldo options={TRATAMIENTOS_TRIBUTARIOS} value={d.tratamiento_tributario} onchange={(v) => (d.tratamiento_tributario = v as DatosContrato['tratamiento_tributario'])} /></div>
								<div class={LB}><span><i class="fas fa-money-bill-wave text-slate-400 mr-1"></i>Moneda del contrato *</span><SelectConSaldo options={[{ value: 'PEN', label: 'Soles (S/)' }, { value: 'USD', label: 'Dólares (US$)' }]} value={d.moneda} onchange={(v) => (d.moneda = v as 'PEN' | 'USD')} /></div>
								<div class={LB}><span><i class="fas fa-receipt text-slate-400 mr-1"></i>Comprobante de pago</span><SelectConSaldo options={COMPROBANTES_PAGO} value={d.comprobante_pago} onchange={(v) => (d.comprobante_pago = v as DatosContrato['comprobante_pago'])} /></div>
							</div>
							<label class={`${LB} mt-4`}>
								<span>Condiciones especiales y observaciones <span class="block font-normal text-[10px] text-slate-400">Indica condiciones adicionales relacionadas a los pagos, costos u otros aspectos del contrato.</span></span>
								<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal" rows="3" maxlength={TOPE_CONDICIONES_PAGO} bind:value={d.condiciones_pago} placeholder="Ej. Condiciones de valorización, penalidades por retraso, consideraciones específicas, etc."></textarea>
							</label>
							<div class="text-right text-[10px] text-slate-400 mt-1">{(d.condiciones_pago ?? '').length}/{TOPE_CONDICIONES_PAGO}</div>
						</section>
					</div>

					<!-- Resumen de pagos y consideraciones -->
					<aside class="flex flex-col gap-4 min-w-0">
						<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
							<h3 class="text-sm font-bold text-blue-700">Resumen de pagos</h3>
							<p class="text-[10px] text-slate-500 mb-2">Cálculos referenciales en base al monto contractual.</p>
							<dl class="text-xs divide-y divide-slate-100">
								<div class="flex justify-between gap-3 py-2"><dt class="font-semibold text-slate-700">Monto contractual estimado</dt><dd class="font-bold text-slate-800 tabular-nums whitespace-nowrap">{fmt(t.total)}</dd></div>
								<div class="flex justify-between gap-3 py-2"><dt class="min-w-0"><span class="block font-semibold text-slate-700">Adelanto ({Number(d.adelanto_pct) || 0}%)</span><span class="block text-[10px] text-slate-400">Se entrega al inicio del contrato.</span></dt><dd class="font-semibold text-emerald-700 tabular-nums whitespace-nowrap">{fmt(t.adelanto)}</dd></div>
								<div class="flex justify-between gap-3 py-2"><dt class="min-w-0"><span class="block font-semibold text-slate-700">Retención de garantía ({Number(d.retencion_pct) || 0}%)</span><span class="block text-[10px] text-slate-400">Se deduce de cada pago.</span></dt><dd class="font-semibold text-amber-700 tabular-nums whitespace-nowrap">{fmt(t.retencion)}</dd></div>
							</dl>
							<div class="mt-2 rounded-xl bg-blue-50 border border-blue-100 p-3 flex items-center justify-between gap-3">
								<div class="min-w-0"><div class="text-xs font-bold text-slate-800">Saldo contractual después del adelanto</div><div class="text-[10px] text-slate-500">Monto pendiente de valorizar (sin considerar la retención de garantía).</div></div>
								<div class="text-base font-bold text-blue-800 tabular-nums whitespace-nowrap">{fmt(saldoTrasAdelanto)}</div>
							</div>
							<p class="mt-3 text-[10px] text-slate-500 flex gap-1.5"><i class="fas fa-circle-info text-blue-500 mt-0.5"></i>Los montos de adelanto y retención son deducciones sobre los pagos. No modifican el monto contractual del subcontrato.</p>
						</section>
						<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
							<h3 class="text-sm font-bold text-slate-800 mb-2">Consideraciones importantes</h3>
							<ul class="flex flex-col gap-2 text-[11px] text-slate-600">
								{#each CONSIDERACIONES_PAGO as c}
									<li class="flex gap-2"><i class="fas fa-circle-check text-emerald-500 mt-0.5"></i><span class="min-w-0">{c}</span></li>
								{/each}
							</ul>
						</section>
					</aside>
				</div>
			</div>
		{:else if paso === 2}
			<!-- Paso 2: Tipo y Condiciones del Subcontrato (diseño de la clienta) -->
			<div id="paso-2" class="p-4 sm:p-6 flex flex-col gap-4">
				<h2 class="text-base font-bold text-blue-700">2. Tipo y Condiciones del Subcontrato</h2>
				<div class="p2-grid">
					<!-- Columnas 1–3 en una sola tarjeta -->
					<section class="p2-form bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
						<div class="p2-tres">
							<!-- 1. Tipo de Subcontrato -->
							<div class="flex flex-col gap-4 min-w-0">
								<h3 class="text-sm font-bold text-slate-800">1. Tipo de Subcontrato</h3>
								<div class={LB}>
									<span>Modalidad de Pago *</span>
									<div class="grid grid-cols-2 gap-2">
										{#each [
											{ v: 'partidas', t: 'Por Partidas (Subcontrato)', s: 'Pago por avance de partidas según ejecución valorizada.', i: 'fa-list-check', c: 'emerald' },
											{ v: 'planilla', t: 'Por Planilla (Mano de Obra)', s: 'Pago mensual según el personal asignado en obra.', i: 'fa-users', c: 'blue' }
										] as m}
											{@const activo = d.modalidad_pago === m.v || d.modalidad_pago === 'mixto'}
											<button type="button" onclick={() => (d.modalidad_pago = m.v as DatosContrato['modalidad_pago'])} class={`rounded-xl border-2 p-2.5 flex flex-col gap-1.5 text-left min-w-0 transition-colors ${activo ? (m.c === 'emerald' ? 'border-emerald-500 bg-emerald-50/60' : 'border-blue-500 bg-blue-50/60') : 'border-slate-200 hover:bg-slate-50'}`}>
												<span class={`w-8 h-8 rounded-lg flex items-center justify-center ${activo ? (m.c === 'emerald' ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white') : 'bg-slate-100 text-slate-500'}`}><i class={`fas ${m.i} text-sm`}></i></span>
												<span class="text-xs font-bold text-slate-800 leading-tight">{m.t}</span>
												<span class="text-[10px] font-normal text-slate-500 leading-tight">{m.s}</span>
											</button>
										{/each}
									</div>
									{#if d.modalidad_pago === 'mixto'}<span class="text-[10px] font-normal text-violet-700">Este contrato es Mixto (partidas y planilla). Elige una tarjeta para cambiarlo.</span>{/if}
								</div>
								<fieldset class="flex flex-col gap-2 min-w-0">
									<legend class="text-xs font-semibold text-slate-600 mb-1">Tipo de Contrato *</legend>
									{#each CLASES_CONTRATO as c}
										<label class="flex items-start gap-2 cursor-pointer">
											<input type="radio" name="clase" class="accent-blue-600 w-4 h-4 mt-0.5 shrink-0" checked={d.clase_contrato === c.value} onchange={() => (d.clase_contrato = c.value)} />
											<span class="min-w-0"><span class="block text-xs font-semibold text-slate-700">{c.label}</span><span class="block text-[10px] text-slate-500 leading-tight">{c.descripcion}</span></span>
										</label>
									{/each}
								</fieldset>
								<div class={LB}><span>Moneda *</span><SelectConSaldo options={[{ value: 'PEN', label: 'Soles (S/)' }, { value: 'USD', label: 'Dólares (US$)' }]} value={d.moneda} onchange={(v) => (d.moneda = v as 'PEN' | 'USD')} /></div>
							</div>

							<!-- 2. Condiciones Generales -->
							<div class="flex flex-col gap-3 min-w-0">
								<h3 class="text-sm font-bold text-slate-800">2. Condiciones Generales</h3>
								<div class={LB}>
									<span>Plazo de Ejecución</span>
									<div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-2">
										<input class={IN} type="number" min="1" step="1" bind:value={d.plazo_ejecucion} onchange={recalcularFin} placeholder="0" />
										<SelectConSaldo options={UNIDADES_PLAZO} value={d.plazo_unidad} onchange={(v) => { d.plazo_unidad = v as UnidadPlazo; recalcularFin(); }} />
									</div>
									<span class="text-[10px] font-normal text-slate-400">Desde la fecha de inicio hasta la conformidad final.</span>
								</div>
								<div class="grid grid-cols-2 gap-2">
									<label class={LB}>Fecha de Inicio *<input class={IN} type="date" bind:value={d.fecha_inicio} onchange={recalcularFin} /></label>
									<label class={LB}>Fecha de Fin *<input class={IN} type="date" bind:value={d.fecha_fin} min={d.fecha_inicio || undefined} onchange={finEditado} /></label>
								</div>
								<fieldset class="min-w-0">
									<legend class="text-xs font-semibold text-slate-600 mb-1">Jornada de Trabajo *</legend>
									<div class="flex flex-wrap gap-x-4 gap-y-1">
										{#each JORNADAS as j}
											<label class="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer"><input type="radio" name="jornada" class="accent-blue-600 w-4 h-4" checked={d.jornada === j.value} onchange={() => (d.jornada = j.value)} />{j.label}</label>
										{/each}
									</div>
								</fieldset>
								<div class={LB}>
									<span>Horario Referencial</span>
									<div class="grid grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
										<span class="font-normal text-slate-500">De:</span><input class={IN} type="time" bind:value={d.horario_inicio} aria-label="Hora de inicio" />
										<span class="font-normal text-slate-500">A:</span><input class={IN} type="time" bind:value={d.horario_fin} aria-label="Hora de fin" />
									</div>
								</div>
								<div class={LB}><span>Supervisor Responsable (por parte de la empresa)</span><SelectConSaldo options={opcionesSupervisor} value={valorSupervisor} onchange={elegirSupervisor} placeholder="Seleccione supervisor" /></div>
								<div class={LB}><span>Lugar de Ejecución</span><SelectConSaldo options={opcionesLugar} value={d.lugar_ejecucion ?? ''} onchange={(v) => (d.lugar_ejecucion = v)} placeholder="Seleccione obra / lugar" /></div>
							</div>

							<!-- 3. Condiciones Comerciales -->
							<div class="flex flex-col gap-3 min-w-0">
								<h3 class="text-sm font-bold text-slate-800">3. Condiciones Comerciales</h3>
								<div class="grid grid-cols-[minmax(0,1.3fr)_minmax(0,0.8fr)_minmax(0,1.3fr)] gap-2">
									<label class={LB}>Valor Referencial ({sim}) *
										{#if t.conDetalle}{@render calculado(t.referencial.toLocaleString('es-PE', { minimumFractionDigits: 2 }))}{:else}<input class={IN} type="number" min="0" step="0.01" bind:value={d.valor_referencial} />{/if}
									</label>
									<label class={LB}>IGV (%)<input class={IN} type="number" min="0" max="100" step="0.01" bind:value={d.igv_pct} /></label>
									<div class={LB}><span>Valor Total ({sim})</span>{@render calculado(t.total.toLocaleString('es-PE', { minimumFractionDigits: 2 }), true)}</div>
								</div>
								{#if t.conDetalle}<span class="text-[10px] text-slate-400 -mt-2">El valor sale de las partidas / planilla del paso 4.</span>{/if}
								<div class={LB}><span>Forma de Pago</span><SelectConSaldo options={opcionesFormaPago} value={d.forma_pago ?? ''} onchange={(v) => (d.forma_pago = v)} placeholder="Seleccione forma de pago" /></div>
								<div class={LB}><span>Periodicidad de Pago</span><SelectConSaldo options={opcionesPeriodicidad} value={d.periodicidad_pago ?? ''} onchange={(v) => (d.periodicidad_pago = v)} placeholder="Seleccione periodicidad" /></div>
								<div class="grid grid-cols-2 gap-2">
									<label class={LB}>Adelanto (%)<input class={IN} type="number" min="0" max="100" step="0.01" bind:value={d.adelanto_pct} /></label>
									<div class={LB}><span>Monto Adelanto ({sim})</span>{@render calculado(t.adelanto.toLocaleString('es-PE', { minimumFractionDigits: 2 }))}</div>
									<label class={LB}>Retención de Garantía (%)<input class={IN} type="number" min="0" max="100" step="0.01" bind:value={d.retencion_pct} /></label>
									<div class={LB}><span>Monto Retención ({sim})</span>{@render calculado(t.retencion.toLocaleString('es-PE', { minimumFractionDigits: 2 }))}</div>
								</div>
								<div class={LB}>
									<span>Penalidad por Incumplimiento</span>
									<div class="grid grid-cols-2 gap-2">
										<input class={IN} type="number" min="0" max={d.penalidad_unidad === 'pct_diario' ? 100 : undefined} step="0.01" bind:value={d.penalidad_diaria} />
										<SelectConSaldo options={UNIDADES_PENALIDAD.map((u) => (u.value === 'monto_diario' ? { ...u, label: `${sim} por día` } : u))} value={d.penalidad_unidad} onchange={(v) => (d.penalidad_unidad = v as DatosContrato['penalidad_unidad'])} />
									</div>
								</div>
								<label class={LB}>Otras Penalidades<input class={IN} bind:value={d.otras_penalidades} maxlength="500" placeholder="Según cláusula penal del contrato." /></label>
							</div>
						</div>
					</section>

					<!-- Vista previa de condiciones -->
					<aside class="p2-prev bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 flex flex-col gap-3">
						<h3 class="text-sm font-bold text-slate-800">Vista Previa de Condiciones</h3>
						<dl class="text-xs flex flex-col gap-2.5">
							{#each [
								['Modalidad de Pago', MODALIDADES.find((m) => m.value === d.modalidad_pago)?.label ?? '—'],
								['Tipo de Contrato', CLASES_CONTRATO.find((c) => c.value === d.clase_contrato)?.label ?? '—'],
								['Plazo de Ejecución', plazoTexto],
								['Inicio - Fin', `${fmtFecha(d.fecha_inicio)} - ${fmtFecha(d.fecha_fin)}`]
							] as [k, v]}
								<div class="border-b border-slate-100 pb-2"><dt class="text-slate-500">{k}</dt><dd class="font-semibold text-slate-800 break-words">{v}</dd></div>
							{/each}
						</dl>
						<dl class="text-xs flex flex-col gap-1.5">
							{#each [
								['Valor Referencial', fmt(t.referencial)],
								[`IGV (${d.igv_pct || 0}%)`, fmt(t.igv)],
								['Valor Total', fmt(t.total)],
								['Forma de Pago', d.forma_pago || '—'],
								['Periodicidad', d.periodicidad_pago || '—'],
								[`Adelanto (${d.adelanto_pct || 0}%)`, fmt(t.adelanto)],
								[`Retención de Garantía (${d.retencion_pct || 0}%)`, fmt(t.retencion)],
								['Penalidad', d.penalidad_diaria ? (d.penalidad_unidad === 'pct_diario' ? `${d.penalidad_diaria}% diario` : `${fmt(Number(d.penalidad_diaria))} por día`) : '—']
							] as [k, v], i}
								<div class={`flex justify-between gap-2 ${i === 2 ? 'font-bold text-slate-800' : ''}`}><dt class={i === 2 ? '' : 'text-slate-500'}>{k}</dt><dd class="font-semibold text-slate-800 text-right tabular-nums min-w-0 break-words">{v}</dd></div>
							{/each}
						</dl>
						<div class="mt-auto rounded-xl bg-emerald-50 border border-emerald-100 p-3 flex gap-2.5">
							<span class="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0"><i class="fas fa-list-check text-sm"></i></span>
							<div class="min-w-0 text-[11px] text-emerald-900">
								<div class="font-semibold text-emerald-700">Modalidad Seleccionada</div>
								<div class="font-bold text-sm">{MODALIDADES.find((m) => m.value === d.modalidad_pago)?.label ?? '—'}</div>
								<p class="leading-snug mt-0.5">
									{d.modalidad_pago === 'partidas' ? 'El pago se realizará según el avance de partidas ejecutadas y valorizadas.' : d.modalidad_pago === 'planilla' ? 'El pago se realizará según la planilla del personal asignado a la obra.' : 'El pago combina el avance de partidas y la planilla del personal.'}
								</p>
							</div>
						</div>
					</aside>

					<!-- Información sobre las modalidades -->
					<section class="p2-info rounded-2xl border border-blue-100 bg-blue-50/50 p-4 min-w-0">
						<h3 class="text-sm font-bold text-blue-800 mb-3">Información sobre las Modalidades de Pago</h3>
						<div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[11px] text-slate-600">
							{#each [
								{ t: 'Por Partidas (Subcontrato)', i: 'fa-list-check', c: 'bg-emerald-600', s: 'El subcontratista presenta valorizaciones según el avance de las partidas ejecutadas. El pago se realiza por cada valorización aprobada.', inc: ['Análisis de partidas y precios unitarios', 'Valorizaciones periódicas', 'Mayores metrados (de ser el caso)', 'Adelantos y retenciones según contrato'] },
								{ t: 'Por Planilla (Mano de Obra)', i: 'fa-users', c: 'bg-blue-600', s: 'La empresa paga mensualmente por el personal que el subcontratista asigne a la obra, según las condiciones pactadas.', inc: ['Listado de personal y categorías', 'Sueldos y beneficios por categoría', 'Seguro SCTR y otros beneficios', 'Control de asistencia y permanencia'] }
							] as m}
								<div class="flex gap-2.5 min-w-0">
									<span class={`w-8 h-8 rounded-lg ${m.c} text-white flex items-center justify-center shrink-0`}><i class={`fas ${m.i} text-sm`}></i></span>
									<div class="min-w-0">
										<div class="font-bold text-slate-800 text-xs">{m.t}</div>
										<p class="leading-snug mt-0.5">{m.s}</p>
										<div class="font-semibold text-slate-700 mt-2">Incluye:</div>
										<ul class="list-disc pl-4 mt-0.5 space-y-0.5">{#each m.inc as x}<li>{x}</li>{/each}</ul>
									</div>
								</div>
							{/each}
						</div>
					</section>

					<!-- Condiciones adicionales -->
					<section class="p2-adic bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 flex flex-col gap-3">
						<h3 class="text-sm font-bold text-slate-800">Condiciones Adicionales</h3>
						<label class={LB}>Cláusulas Especiales<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="3" bind:value={d.clausulas_especiales} placeholder="Ej. Confidencialidad, propiedad intelectual, seguridad en obra, etc."></textarea></label>
						<label class={LB}>Observaciones<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" rows="3" bind:value={d.observacion} placeholder="Notas o comentarios adicionales sobre las condiciones del contrato."></textarea></label>
					</section>
				</div>

				<!-- Cláusulas clave -->
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-3">Cláusulas Clave del Subcontrato</h3>
					<div class="p2-clausulas">
						{#each [
							{ t: 'Seguridad y Salud', s: 'Cumplimiento estricto de las normas de seguridad y salud en el trabajo.', i: 'fa-helmet-safety', c: 'bg-blue-50 text-blue-600' },
							{ t: 'Calidad de Trabajo', s: 'Cumplimiento de estándares de calidad establecidos por la empresa.', i: 'fa-award', c: 'bg-emerald-50 text-emerald-600' },
							{ t: 'Garantías', s: 'El subcontratista garantiza sus trabajos por el plazo establecido.', i: 'fa-shield-halved', c: 'bg-amber-50 text-amber-600' },
							{ t: 'Confidencialidad', s: 'Información y documentos son confidenciales y de uso restringido.', i: 'fa-lock', c: 'bg-violet-50 text-violet-600' },
							{ t: 'Rescisión', s: 'La empresa puede resolver el contrato por incumplimiento de condiciones.', i: 'fa-file-circle-xmark', c: 'bg-rose-50 text-rose-600' }
						] as c}
							<div class="rounded-xl border border-slate-100 p-3 flex gap-2.5 min-w-0">
								<span class={`w-9 h-9 rounded-lg ${c.c} flex items-center justify-center shrink-0`}><i class={`fas ${c.i}`}></i></span>
								<div class="min-w-0"><div class="text-xs font-bold text-slate-800">{c.t}</div><p class="text-[10px] text-slate-500 leading-snug mt-0.5">{c.s}</p></div>
							</div>
						{/each}
						<div class="rounded-xl border border-blue-100 bg-blue-50/60 p-3 flex gap-2.5 min-w-0">
							<i class="fas fa-circle-info text-blue-600 mt-0.5"></i>
							<div class="min-w-0 text-[10px] text-blue-900 leading-snug"><div class="text-xs font-bold text-blue-700">Importante</div>Las condiciones establecidas en esta sección serán parte del contrato legal con el subcontratista. Asegúrese de revisar toda la información antes de continuar.</div>
						</div>
					</div>
				</section>
			</div>
		{:else}
			<!-- Paso 3: Alcance del Trabajo (diseño de la clienta) -->
			{#snippet textoLargo(campo: 'alcance' | 'objetivo', placeholder: string)}
				<div class="rounded-xl border border-slate-200 overflow-hidden focus-within:ring-2 focus-within:ring-blue-200">
					<div class="flex items-center gap-1 border-b border-slate-100 bg-slate-50 px-2 py-1">
						<button type="button" onclick={() => formatearLineas(campo, 'vineta')} class="h-7 px-2 rounded-md text-slate-500 hover:bg-white hover:text-slate-800 text-xs" title="Viñetas"><i class="fas fa-list-ul"></i></button>
						<button type="button" onclick={() => formatearLineas(campo, 'numero')} class="h-7 px-2 rounded-md text-slate-500 hover:bg-white hover:text-slate-800 text-xs" title="Numeración"><i class="fas fa-list-ol"></i></button>
					</div>
					<textarea id={`txt-${campo}`} class="w-full px-3 py-2 text-sm focus:outline-none resize-y" rows="5" maxlength={TOPE_TEXTO_ALCANCE} bind:value={d[campo]} {placeholder}></textarea>
					<div class="text-right text-[10px] text-slate-400 px-3 pb-1.5">{(d[campo] ?? '').length}/{TOPE_TEXTO_ALCANCE}</div>
				</div>
			{/snippet}
			{#snippet btnAgregar(texto: string, fn: () => void)}
				<button type="button" onclick={fn} class="h-8 px-3 rounded-lg border border-blue-200 text-xs font-semibold text-blue-700 hover:bg-blue-50 whitespace-nowrap"><i class="fas fa-plus mr-1"></i>{texto}</button>
			{/snippet}
			{#snippet btnQuitar(fn: () => void, etiqueta: string)}
				<button type="button" onclick={fn} class="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label={etiqueta}><i class="fas fa-trash-can"></i></button>
			{/snippet}
			{#snippet marcables(lista: 'responsabilidades' | 'normas', base: string[], color: string)}
				<ul class="flex flex-col gap-1.5">
					{#each opcionesMarcables(base, d[lista]) as x}
						<li>
							<label class="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
								<input type="checkbox" class={`w-4 h-4 mt-0.5 shrink-0 ${color}`} checked={d[lista].includes(x)} onchange={() => alternar(lista, x)} />
								<span class="min-w-0">{x}</span>
							</label>
						</li>
					{/each}
				</ul>
			{/snippet}

			<div id="paso-3" class="p-4 sm:p-6 flex flex-col gap-4">
				<h2 class="text-base font-bold text-blue-700">3. Alcance del Trabajo</h2>
				<div class="p3-grid">
					<div class="flex flex-col gap-4 min-w-0">
						<!-- Descripción general | Objetivo -->
						<div class="p3-dos">
							<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
								<h3 class="text-sm font-bold text-slate-800">Descripción General del Alcance</h3>
								<p class="text-[11px] text-slate-500 mb-2">Describa de manera general los trabajos, actividades y responsabilidades que el subcontratista realizará dentro de la obra o proyecto.</p>
								{@render textoLargo('alcance', 'Ej. El subcontratista se compromete a ejecutar los trabajos de…')}
							</section>
							<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
								<h3 class="text-sm font-bold text-slate-800">Objetivo del Servicio / Trabajo</h3>
								<p class="text-[11px] text-slate-500 mb-2">Defina el objetivo principal que se espera lograr con la ejecución del subcontrato.</p>
								{@render textoLargo('objetivo', 'Ej. Ejecutar partidas de acabados en casco gris del proyecto, cumpliendo con los estándares…')}
							</section>
						</div>

						<!-- Actividades -->
						<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
							<div class="flex flex-wrap items-start justify-between gap-2 mb-2">
								<div class="min-w-0">
									<h3 class="text-sm font-bold text-slate-800">Actividades y Trabajos Incluidos</h3>
									<p class="text-[11px] text-slate-500">Lista detallada de las actividades, partidas o trabajos que están comprendidos en el alcance del subcontrato.</p>
								</div>
								{@render btnAgregar('Agregar Actividad', () => (d.actividades = [...d.actividades, actividadVacia()]))}
							</div>
							<div class="overflow-x-auto">
								<table class="w-full text-xs">
									<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-1.5 [&_th]:whitespace-nowrap"><th class="w-7">N°</th><th>Descripción de la Actividad / Trabajo</th><th class="w-56">Partida Relacionada</th><th class="w-20">Unidad</th><th class="w-24 text-right">Cantidad Estimada</th><th class="w-44">Observaciones</th><th class="w-12 text-center">Acciones</th></tr></thead>
									<tbody>
										{#each d.actividades as a, i}
											<tr class="border-t border-slate-100 [&_td]:px-1.5 [&_td]:py-1.5">
												<td class="text-slate-500">{i + 1}</td>
												<td><input class="h-8 w-full min-w-[12rem] rounded-lg border border-slate-200 px-2" bind:value={a.descripcion} maxlength="300" placeholder="Descripción de la actividad" /></td>
												<td><SelectConSaldo options={conActual(partidasRel, a.partida)} value={a.partida} onchange={(v) => elegirPartidaRel(i, v)} placeholder="Seleccione partida" claseBoton="h-8 w-full min-w-[10rem] rounded-lg border border-slate-200 bg-white px-2 text-xs flex items-center gap-1 text-left" /></td>
												<td>{@render selUnidad(a.unidad, (v) => (a.unidad = v))}</td>
												<td><input class="h-8 w-full rounded-lg border border-slate-200 px-2 text-right tabular-nums" type="number" min="0" step="0.01" bind:value={a.cantidad} /></td>
												<td><input class="h-8 w-full min-w-[8rem] rounded-lg border border-slate-200 px-2" bind:value={a.observacion} maxlength="300" /></td>
												<td class="text-center">{@render btnQuitar(() => (d.actividades = quitar(d.actividades, i)), 'Quitar actividad')}</td>
											</tr>
										{:else}
											<tr><td colspan="7" class="py-6 text-center text-slate-400">Sin actividades. Use "Agregar Actividad".</td></tr>
										{/each}
									</tbody>
								</table>
							</div>
						</section>

						<!-- Entregables | Exclusiones -->
						<div class="p3-dos">
							<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
								<div class="flex flex-wrap items-start justify-between gap-2 mb-2">
									<div class="min-w-0">
										<h3 class="text-sm font-bold text-slate-800">Entregables Esperados</h3>
										<p class="text-[11px] text-slate-500">Productos, entregables o hitos que el subcontratista debe entregar.</p>
									</div>
									{@render btnAgregar('Agregar Entregable', () => (d.entregables = [...d.entregables, entregableVacio()]))}
								</div>
								<div class="overflow-x-auto">
									<table class="w-full text-xs">
										<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-1.5 [&_th]:whitespace-nowrap"><th class="w-7">N°</th><th>Entregable / Hito</th><th>Descripción</th><th class="w-36">Fecha Estimada</th><th class="w-12 text-center">Acciones</th></tr></thead>
										<tbody>
											{#each d.entregables as e, i}
												<tr class="border-t border-slate-100 [&_td]:px-1.5 [&_td]:py-1.5">
													<td class="text-slate-500">{i + 1}</td>
													<td><input class="h-8 w-full min-w-[7rem] rounded-lg border border-slate-200 px-2" bind:value={e.nombre} maxlength="150" placeholder="Ej. Avance 50%" /></td>
													<td><input class="h-8 w-full min-w-[9rem] rounded-lg border border-slate-200 px-2" bind:value={e.descripcion} maxlength="300" /></td>
													<td><input class="h-8 w-full rounded-lg border border-slate-200 px-2" type="date" bind:value={e.fecha} /></td>
													<td class="text-center">{@render btnQuitar(() => (d.entregables = quitar(d.entregables, i)), 'Quitar entregable')}</td>
												</tr>
											{:else}
												<tr><td colspan="5" class="py-6 text-center text-slate-400">Sin entregables.</td></tr>
											{/each}
										</tbody>
									</table>
								</div>
							</section>
							<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
								<div class="flex flex-wrap items-start justify-between gap-2 mb-2">
									<div class="min-w-0">
										<h3 class="text-sm font-bold text-slate-800">Exclusiones del Alcance</h3>
										<p class="text-[11px] text-slate-500">Trabajos, actividades o suministros que NO están incluidos en este subcontrato.</p>
									</div>
									{@render btnAgregar('Agregar Exclusión', () => (d.exclusiones = [...d.exclusiones, { descripcion: '' }]))}
								</div>
								<div class="overflow-x-auto">
									<table class="w-full text-xs">
										<thead><tr class="text-left text-slate-500 bg-slate-50 [&_th]:font-semibold [&_th]:py-2 [&_th]:px-1.5"><th class="w-7">N°</th><th>Descripción de la Exclusión</th><th class="w-12 text-center">Acciones</th></tr></thead>
										<tbody>
											{#each d.exclusiones as e, i}
												<tr class="border-t border-slate-100 [&_td]:px-1.5 [&_td]:py-1.5">
													<td class="text-slate-500">{i + 1}</td>
													<td><input class="h-8 w-full min-w-[10rem] rounded-lg border border-slate-200 px-2" bind:value={e.descripcion} maxlength="300" placeholder="Ej. Suministro de materiales (salvo indicación contraria)" /></td>
													<td class="text-center">{@render btnQuitar(() => (d.exclusiones = quitar(d.exclusiones, i)), 'Quitar exclusión')}</td>
												</tr>
											{:else}
												<tr><td colspan="3" class="py-6 text-center text-slate-400">Sin exclusiones.</td></tr>
											{/each}
										</tbody>
									</table>
								</div>
							</section>
						</div>

						<!-- Responsabilidades | Normas | Observaciones -->
						<div class="p3-tres">
							<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
								<h3 class="text-sm font-bold text-slate-800">Responsabilidades del Subcontratista</h3>
								<p class="text-[11px] text-slate-500 mb-2">Principales obligaciones y responsabilidades durante la ejecución del contrato.</p>
								{@render marcables('responsabilidades', RESPONSABILIDADES_BASE, 'accent-emerald-600')}
								<div class="flex gap-1.5 mt-2">
									<input class="h-8 flex-1 min-w-0 rounded-lg border border-slate-200 px-2 text-xs" bind:value={nuevaResp} maxlength="200" placeholder="Otra responsabilidad…" onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), agregarMarcable('responsabilidades'))} />
									<button type="button" onclick={() => agregarMarcable('responsabilidades')} class="h-8 w-8 rounded-lg border border-blue-200 text-blue-600 hover:bg-blue-50" aria-label="Agregar responsabilidad"><i class="fas fa-plus"></i></button>
								</div>
							</section>
							<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
								<h3 class="text-sm font-bold text-slate-800">Normas, Códigos y Estándares Aplicables</h3>
								<p class="text-[11px] text-slate-500 mb-2">Normativas, códigos y estándares que rigen la ejecución del trabajo.</p>
								{@render marcables('normas', NORMAS_BASE, 'accent-blue-600')}
								<div class="flex gap-1.5 mt-2">
									<input class="h-8 flex-1 min-w-0 rounded-lg border border-slate-200 px-2 text-xs" bind:value={nuevaNorma} maxlength="200" placeholder="Otra norma o estándar…" onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), agregarMarcable('normas'))} />
									<button type="button" onclick={() => agregarMarcable('normas')} class="h-8 w-8 rounded-lg border border-blue-200 text-blue-600 hover:bg-blue-50" aria-label="Agregar norma"><i class="fas fa-plus"></i></button>
								</div>
							</section>
							<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0 flex flex-col">
								<h3 class="text-sm font-bold text-slate-800">Observaciones del Alcance</h3>
								<p class="text-[11px] text-slate-500 mb-2">Observaciones adicionales relacionadas al alcance del trabajo.</p>
								<textarea class="w-full flex-1 min-h-[7rem] rounded-xl border border-slate-200 px-3 py-2 text-sm" maxlength={TOPE_TEXTO_ALCANCE} bind:value={d.observacion_alcance} placeholder="Agregar observaciones adicionales (opcional)…"></textarea>
								<div class="text-right text-[10px] text-slate-400 mt-1">{(d.observacion_alcance ?? '').length}/{TOPE_TEXTO_ALCANCE}</div>
							</section>
						</div>
					</div>

					<!-- Vista previa del alcance -->
					<aside class="flex flex-col gap-4 min-w-0">
						<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
							<h3 class="text-sm font-bold text-blue-700 mb-3">Vista Previa del Alcance</h3>
							<div class="rounded-xl bg-emerald-50/70 border border-emerald-100 p-3">
								<div class="text-xs font-bold text-slate-800">Resumen del Alcance del Trabajo</div>
								<p class="text-[10px] text-slate-500 mt-0.5">Vista rápida de los principales elementos incluidos en el subcontrato.</p>
							</div>
							<ul class="mt-3 flex flex-col gap-2 text-xs">
								{#each [
									{ t: 'Actividades Principales', n: d.actividades.length, i: 'fa-list-check', c: 'bg-emerald-50 text-emerald-600' },
									{ t: 'Entregables', n: d.entregables.length, i: 'fa-box-open', c: 'bg-blue-50 text-blue-600' },
									{ t: 'Exclusiones', n: d.exclusiones.length, i: 'fa-ban', c: 'bg-rose-50 text-rose-600' },
									{ t: 'Responsabilidades', n: d.responsabilidades.length, i: 'fa-user-check', c: 'bg-violet-50 text-violet-600' },
									{ t: 'Normas y Estándares', n: d.normas.length, i: 'fa-scale-balanced', c: 'bg-sky-50 text-sky-600' }
								] as r}
									<li class="flex items-center gap-2.5 rounded-lg border border-slate-100 px-2.5 py-2">
										<span class={`w-7 h-7 rounded-lg ${r.c} flex items-center justify-center shrink-0`}><i class={`fas ${r.i} text-xs`}></i></span>
										<span class="flex-1 min-w-0 text-slate-700">{r.t}</span>
										<span class="font-bold text-slate-800 tabular-nums">{r.n}</span>
									</li>
								{/each}
							</ul>
						</section>
						<div class="rounded-2xl border border-blue-100 bg-blue-50/60 p-4 flex gap-2.5">
							<i class="fas fa-circle-info text-blue-600 mt-0.5"></i>
							<div class="text-[11px] text-blue-900 leading-snug"><div class="text-xs font-bold text-blue-700">Importante</div>El alcance debe estar claramente definido para evitar adicionales y retrabajos en la ejecución del contrato.</div>
						</div>
					</aside>
				</div>
			</div>
		{/if}

		<!-- Pie: navegación entre pasos -->
		<div class="px-4 sm:px-6 pb-6 flex flex-wrap items-center justify-between gap-2">
			<button type="button" onclick={() => irA(paso - 1)} disabled={paso === 1 || guardando} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-2"><i class="fas fa-arrow-left text-xs"></i>Anterior</button>
			<div class="flex flex-wrap items-center gap-2">
				<button type="button" onclick={cancelar} disabled={guardando} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
				{#if esBorrador}
					<button type="button" onclick={() => guardar(false)} disabled={guardando} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Guardar Borrador</button>
				{/if}
				<button type="button" onclick={siguiente} disabled={guardando} class="h-10 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 shadow-sm disabled:opacity-60 flex items-center gap-2">
					{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if}
					{paso < 6 ? 'Siguiente' : esBorrador ? 'Registrar Subcontrato' : 'Guardar cambios'}<i class={`fas ${paso < 6 ? 'fa-arrow-right' : 'fa-check'} text-xs`}></i>
				</button>
			</div>
		</div>
	{/if}
</div>

<SubcontratistaModal open={modalSub.open} sub={modalSub.sub} {proveedores} ocupados={new Set(subs.map((s) => s.id_proveedor))} usuario={permisosState.userName || null} onClose={() => (modalSub = { open: false, sub: null })} onSaved={subGuardado} />
<ConfirmModal open={confirmarSalir} title="Salir sin guardar" message="Hay cambios sin guardar. ¿Salir de todas formas? Se perderán." confirmLabel="Salir" onConfirm={() => goto('/rrhh/subcontratistas')} onClose={() => (confirmarSalir = false)} />

<style>
	/* Distribución del diseño con CSS propio (no depende de clases arbitrarias de Tailwind).
	   Desde 1024 px: fila 1 = [1][2][3+4 ancha], 6A|6B lado a lado, documentos (6 en fila) | resumen.
	   Más angosto (celular / tableta): una columna. */
	.nsc-fila1,
	.nsc-fila6,
	.nsc-fila7 {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		align-items: start;
	}
	.nsc-docs {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.5rem;
	}
	@media (min-width: 640px) {
		.nsc-docs {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	/* Paso 2: [1 | 2 | 3] + vista previa; debajo info (1–2) y condiciones adicionales (3); cláusulas en una fila. */
	.p2-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		grid-template-areas: 'form' 'prev' 'info' 'adic';
	}
	.p2-form { grid-area: form; }
	.p2-prev { grid-area: prev; }
	.p2-info { grid-area: info; }
	.p2-adic { grid-area: adic; }
	.p2-tres {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.25rem;
	}
	.p2-clausulas {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
		gap: 0.75rem;
	}
	/* Paso 3: contenido | vista previa; filas de 2 y de 3 tarjetas. */
	.p3-grid,
	.p3-dos,
	.p3-tres {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		align-items: start;
	}
	.p3-dos,
	.p3-tres {
		align-items: stretch;
	}
	@media (min-width: 768px) {
		.p3-dos {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.p3-tres {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (min-width: 1280px) {
		.p3-grid {
			grid-template-columns: minmax(0, 1fr) minmax(15rem, 18rem);
		}
		.p3-tres {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	.p4-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		align-items: start;
	}
	@media (min-width: 1280px) {
		.p4-grid {
			grid-template-columns: minmax(0, 1fr) minmax(16rem, 20rem);
		}
	}
	@media (min-width: 768px) {
		.p2-tres {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@media (min-width: 1280px) {
		.p2-grid {
			grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(15rem, 0.95fr);
			grid-template-areas: 'form form prev' 'info adic prev';
		}
		.p2-tres {
			grid-template-columns: minmax(0, 1fr) minmax(0, 0.85fr) minmax(0, 1.15fr);
		}
		.p2-clausulas {
			grid-template-columns: repeat(6, minmax(0, 1fr));
		}
	}
	@media (min-width: 1024px) {
		.nsc-fila1 {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 2fr);
		}
		.nsc-fila6 {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			align-items: stretch;
		}
		.nsc-fila7 {
			grid-template-columns: minmax(0, 3fr) minmax(16rem, 1fr);
			align-items: stretch;
		}
		.nsc-docs {
			grid-template-columns: repeat(6, minmax(0, 1fr));
		}
	}
</style>
