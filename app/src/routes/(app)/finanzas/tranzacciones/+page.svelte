<script lang="ts">
	// Nombre de la cuota (Adelanto, 1er abono, ...) igual que en el Resumen de cobro/pago.
	import { nombreCuotaDeTransaccion } from '$lib/shared/acuerdoDePago';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { onMount, onDestroy, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { permisosState, hasPermiso } from '$lib/stores/permisos.svelte';
	import { pendingShareState } from '$lib/stores/pendingShare.svelte';
	import { setMobileFabActions } from '$lib/stores/mobileFab.svelte';
	import { Plus, Pencil, Trash2, Search, ChevronUp, ChevronDown, X, ArrowLeftRight, ListTree, ShieldCheck, Wallet, LayoutGrid, CalendarDays, Eye, Info, Lock, MessageSquare, Copy, Loader2 } from '@lucide/svelte';
	import { armarMensajeEgreso, armarMensajeIngreso, armarMensajeIngresoEfectivo, armarMensajeEgresoParaProveedor, armarMensajeIngresoParaCliente } from '$lib/shared/mensajeR2';
	import DetalleTransaccionModal from '$lib/modules/transacciones/components/DetalleTransaccionModal.svelte';
	import IconoCuenta from '$lib/components/ui/IconoCuenta.svelte';
	import { getIconosCentrosCosto, type IconoCentro } from '$lib/shared/iconoCentroCosto';
	import { getFacturaEmitidaDocumento } from '$lib/modules/facturacion/services/facturacion.service';
	import DocumentPreviewModal from '$lib/shared/components/DocumentPreviewModal.svelte';
	import AdminConfirmModal from '$lib/shared/components/AdminConfirmModal.svelte';
	import { verifyAdminCredentials } from '$lib/shared/adminAuth';
	import { toast } from '$lib/stores/toast';
	import { confirmar } from '$lib/stores/confirmDialog.svelte';
	import { getOptionLabel, formatCurrency, type FieldOption } from '$lib/shared/fieldConfig';
	import { FIELDS_CONFIG, DEFAULT_SORT_FIELD, DEFAULT_SORT_DIR, DEFAULT_PAGE_SIZE } from '$lib/modules/transacciones/config/transaccion.config';
	import {
		getTransacciones,
		getTransaccionesCalendario,
		actualizarFechasTransacciones,
		deleteTransaccion,
		getTransDetalles,
		deleteTransDetalle,
		getCentroCostoOptions,
		getCentroCostoOptionsProyectos,
		getCentroCostoOptionsExternos,
		getCentroCostoOptionsExternosOrigen,
		getCentroCostoOptionsSoloCentros,
		getCentroCostoProductoLookup,
		getPartidaOptions,
		getComprobantesPago,
		getEmpleadoOptions
	} from '$lib/modules/transacciones/services/transacciones.service';
	import { getCuentaBancoOptions } from '$lib/modules/cuentas-bancarias/services/cuentaBanco.service';
	import TransaccionModal from '$lib/modules/transacciones/components/TransaccionModal.svelte';
	import TransDetalleModal from '$lib/modules/transacciones/components/TransDetalleModal.svelte';
	import TransaccionCalendarView from '$lib/modules/transacciones/components/TransaccionCalendarView.svelte';
	import type { Transaccion, TransDetalle } from '$lib/modules/transacciones/services/transacciones.service';

	// Módulo 100% client-side (Supabase anon key) para funcionar en Tauri Windows/Android sin
	// servidor embebido — ver nota de seguridad en centro-costos/+page.svelte: la BD todavía no
	// tiene RLS real, este guard (isAdmin()) es solo de UI.

	const tableFields = FIELDS_CONFIG.filter((f) => f.showInTable);
	const tipoField = FIELDS_CONFIG.find((f) => f.key === 'tipo')!;
	const estadoField = FIELDS_CONFIG.find((f) => f.key === 'estado')!;
	const tipoDocumentoField = FIELDS_CONFIG.find((f) => f.key === 'tipo_documento')!;
	const tipoBadgeClass: Record<string, string> = {
		ingreso: 'bg-emerald-100 text-emerald-700',
		egreso: 'bg-red-100 text-red-700'
	};
	const estadoBadgeClass: Record<string, string> = {
		activo: 'bg-blue-100 text-blue-700',
		anulado: 'bg-slate-200 text-slate-600'
	};

	let items = $state<Transaccion[]>([]);
	let total = $state(0);
	let pageNum = $state(1);
	let totalPages = $state(1);
	let loading = $state(true);
	let loadError = $state('');

	let search = $state('');
	let searchInput = $state('');
	let sortBy = $state(DEFAULT_SORT_FIELD);
	let sortDir = $state<'asc' | 'desc'>(DEFAULT_SORT_DIR);
	let debounceTimer: ReturnType<typeof setTimeout>;

	// Dropdown "Filtrar por" — a pedido explícito del usuario: un solo criterio a la vez (no combinados
	// entre sí, sí junto con el buscador). 'aprobado'/'desaprobado'/'ingreso'/'egreso' filtran directo al
	// elegirlos — Ingreso y Egreso son opciones DIFERENTES una de la otra (a pedido explícito del
	// usuario), cada una su propia entrada del dropdown, mismo criterio que aprobado/desaprobado, no un
	// sub-selector "Tipo" compartido; 'fecha'/'estado' sí revelan un control secundario (fecha exacta /
	// <select> de estado) — ver onFiltroCriterioChange más abajo.
	// 'documentoPendiente' agregado en ticket #33 (rechazo) — filtra directo al elegirlo, mismo criterio
	// que 'aprobado'/'desaprobado'/'ingreso'/'egreso'.
	// Ticket #138: Ingreso/Egreso pasaron a ser pestañas sobre la lista (se combinan con el resto de filtros).
	type FiltroCriterio = '' | 'aprobado' | 'desaprobado' | 'fecha' | 'estado' | 'documentoPendiente';
	let pestanaTipo = $state<'' | 'ingreso' | 'egreso'>('');
	function elegirPestanaTipo(t: '' | 'ingreso' | 'egreso') {
		if (pestanaTipo === t) return;
		pestanaTipo = t;
		checkedIds = new Set();
		pageNum = 1;
		fetchList();
	}
	let filtroCriterio = $state<FiltroCriterio>('');
	let filtroFecha = $state('');
	let filtroEstado = $state('');

	function onFiltroCriterioChange(value: string) {
		filtroCriterio = value as FiltroCriterio;
		if (filtroCriterio !== 'fecha') filtroFecha = '';
		if (filtroCriterio !== 'estado') filtroEstado = '';
		pageNum = 1;
		fetchList();
	}
	function onFiltroFechaChange(value: string) {
		filtroFecha = value;
		pageNum = 1;
		fetchList();
	}
	function onFiltroEstadoChange(value: string) {
		filtroEstado = value;
		pageNum = 1;
		fetchList();
	}

	// dynamicOptions (Origen/Destino de Transacción en el formulario) solo trae centros de costo
	// vinculados a un PROYECTO (ver getCentroCostoOptionsProyectos) — pero la tabla de abajo puede
	// mostrar transacciones antiguas contra un centro de costo de proveedor/empleado, así que el
	// lookup para pintar esa columna usa la lista COMPLETA por separado, no dynamicOptions.
	let dynamicOptions = $state<Record<string, FieldOption[]>>({ id_centro_costo_origen: [], id_centro_costo_destino: [] });
	let centroCostoOptionsCompleto = $state<FieldOption[]>([]);
	let detalleDynamicOptions = $state<Record<string, FieldOption[]>>({ id_partida: [] });
	const centroCostoLookup = $derived(new Map(centroCostoOptionsCompleto.map((o) => [o.value, o.label])));
	/** numero_cuenta -> "Titular - N° de cuenta" (ver dynamicOptions.cuenta_banco arriba) — para el
	 * mensaje del botón "Msje" (ver mostrarMsjeDe más abajo), que referencia la cuenta de origen desde
	 * la que se pagó. */
	const cuentaBancoLookup = $derived(new Map((dynamicOptions.cuenta_banco ?? []).map((o) => [o.value, o.label])));

	// Producto y Servicio del proveedor vinculado al centro de costo origen/destino de cada
	// transacción (columna real proveedor.vendedor, ver getCentroCostoProductoLookup) — no toda
	// transacción tiene un proveedor de por medio (ej. cobros de cliente), por eso puede no haber dato.
	let centroCostoProductoLookup = $state<Record<string, string>>({});
	function productoProveedorLabel(item: Transaccion): string {
		return (
			centroCostoProductoLookup[String(item.id_centro_costo_destino)] ??
			centroCostoProductoLookup[String(item.id_centro_costo_origen)] ??
			'—'
		);
	}

	let selectedId = $state<number | null>(null);
	let selectedDetalles = $state<TransDetalle[]>([]);

	// Selección múltiple para borrado masivo — reemplaza el tachito de basura por fila (ver
	// handleBulkDelete/AdminConfirmModal más abajo, a pedido del usuario).
	let checkedIds = $state<Set<number>>(new Set());
	const allOnPageChecked = $derived(items.length > 0 && items.every((i) => checkedIds.has(i.id_transaccion)));
	let bulkDeleteModalOpen = $state(false);
	let bulkDeleting = $state(false);

	function toggleChecked(id: number) {
		const next = new Set(checkedIds);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		checkedIds = next;
	}

	function toggleCheckAllOnPage() {
		const next = new Set(checkedIds);
		if (allOnPageChecked) {
			for (const i of items) next.delete(i.id_transaccion);
		} else {
			for (const i of items) next.add(i.id_transaccion);
		}
		checkedIds = next;
	}

	let modalOpen = $state(false);
	let modalMode = $state<'create' | 'edit'>('create');
	let editingTransaccion = $state<Transaccion | null>(null);
	/** Ingreso rápido desde el Share Sheet de Android — ver pendingShareState/shareTarget.ts y el
	 * onMount de abajo. */
	let sharedComprobanteFile = $state<File | null>(null);
	let detalleModalOpen = $state(false);
	let editingDetalle = $state<TransDetalle | null>(null);

	// Previsualización rápida de los documentos (comprobante/boucher + factura vieja si tiene + TODOS
	// los comprobantes de la sección "Comprobantes" del formulario, ver transaccion_comprobante_pago)
	// desde la lista, sin tener que abrir el formulario de edición completo — mismo componente
	// compartido que usa Ventas para contrato/proforma. DocumentPreviewModal muestra un selector en la
	// cabecera para elegir cuál ver/descargar cuando hay más de uno (a pedido del usuario).
	let previewOpen = $state(false);
	let previewTitle = $state('');
	let previewDocuments = $state<{ url: string; label: string; filename: string }[]>([]);
	async function openComprobantePreview(item: Transaccion) {
		previewDocuments = [
			...(item.comprobante_url ? [{ url: item.comprobante_url, label: 'Boucher', filename: nombreArchivoBoucher(item) }] : []),
			...(item.comprobante_autogenerado_url
				? [{ url: item.comprobante_autogenerado_url, label: 'Comprobante autogenerado por el ERP', filename: nombreArchivoBoucher(item) }]
				: []),
			...(item.factura_url ? [{ url: item.factura_url, label: 'Factura o boleta', filename: nombrePdfTransaccion(item) }] : [])
		];
		previewTitle = `Documentos - ${item.num_documento || 'Transacción'}`;
		previewOpen = true;

		try {
			// Factura EMITIDA que facturó esta transacción (submódulo Facturación): su imagen guardada se
			// ve junto al resto de soportes.
			const facturaDoc = item.id_factura != null ? await getFacturaEmitidaDocumento(supabase, item.id_factura) : null;
			const comprobantes = await getComprobantesPago(supabase, item.id_transaccion);
			previewDocuments = [
				...previewDocuments,
				...(facturaDoc ? [{ url: facturaDoc.url, label: facturaDoc.label, filename: facturaDoc.label }] : []),
				...comprobantes.map((c, i) => ({
					url: c.url,
					label:
						[c.tipo_documento ? getOptionLabel(tipoDocumentoField, c.tipo_documento) : null, c.num_documento].filter(Boolean).join(' ') ||
						c.nombre_archivo ||
						`Comprobante ${i + 1}`,
					filename: nombrePdfTransaccion(item, c.num_documento)
				}))
			];
		} catch (err) {
			console.error('[Transacciones] No se pudieron cargar los comprobantes de pago:', err);
		}
	}

	/** `item.fecha` se guarda como 'YYYY-MM-DD' — para el nombre del PDF, a pedido explícito del usuario
	 * (ejemplo: "..._12_01_2026"), se reordena a 'DD_MM_YYYY'. */
	function fechaParaNombreArchivo(fecha: string | null | undefined): string {
		const partes = (fecha ?? '').split('-');
		if (partes.length !== 3) return fecha ?? '';
		const [yyyy, mm, dd] = partes;
		return `${dd}_${mm}_${yyyy}`;
	}

	/** Nombre del PDF al descargar el Boucher (el comprobante principal, área 1 del formulario, y el
	 * Comprobante autogenerado por el ERP, mismo criterio) — a pedido explícito del usuario, estructura
	 * fija: Fecha_OPER_N° de Operación_TRANS_N° de Transacción (ej. "12_01_2026_OPER_01121436_TRANS_117"). */
	function nombreArchivoBoucher(item: Transaccion): string {
		return `${fechaParaNombreArchivo(item.fecha)}_OPER_${item.num_operacion || ''}_TRANS_${item.id_transaccion}`;
	}

	/** Nombre del PDF al descargar una Factura/boleta o un comprobante de la sección "Comprobantes" —
	 * a pedido explícito del usuario, el orden de los segmentos cambia según el tipo de transacción:
	 *  - Ingreso: N° de Documento_TRANS_N° de Transacción_OPER_N° de Operación_Fecha.
	 *  - Egreso: Fecha_N° de Documento_TRANS_N° de Transacción_OPER_N° de Operación.
	 * `numDocumentoOverride` (a pedido explícito del usuario, corrigiendo un bug real): para un
	 * comprobante de la sección "Comprobantes" hay que usar el N° de Documento PROPIO de esa fila (el
	 * que reconoce el OCR o se escribe a mano ahí), no el de la transacción en general — ese campo ya
	 * no se llena desde que Tipo de Documento/N° de Documento se sacaron de "Otros campos", así que
	 * siempre salía vacío (el nombre del PDF quedaba con un guion bajo al inicio). */
	function nombrePdfTransaccion(item: Transaccion, numDocumentoOverride?: string | null): string {
		const fecha = fechaParaNombreArchivo(item.fecha);
		const numDocumento = numDocumentoOverride || item.num_documento || '';
		const numOperacion = item.num_operacion || '';
		if (item.tipo === 'ingreso') return `${numDocumento}_TRANS_${item.id_transaccion}_OPER_${numOperacion}_${fecha}`;
		return `${fecha}_${numDocumento}_TRANS_${item.id_transaccion}_OPER_${numOperacion}`;
	}

	// Tab "Calendario" — muestra las transacciones reales (no las cuotas pendientes de
	// Panoramas de Cobro/Pago) distribuidas por fecha, ver TransaccionCalendarView.svelte.
	let vistaActiva = $state<'tablero' | 'calendario'>('tablero');
	let calendarItems = $state<Transaccion[]>([]);
	let calendarLoading = $state(false);
	let calendarCargado = $state(false);
	/** Fuerza un remonte de <TransaccionCalendarView> (ver {#key} donde se usa) cada vez que
	 * calendarItems cambia por fuera de un arrastre real (fetch inicial, guardar/eliminar una
	 * transacción, o confirmar fechas arrastradas) — mismo motivo que en Panoramas: el estado interno
	 * de drag-and-drop puede desincronizarse si el arreglo se reemplaza de un tirón desde afuera. */
	let calendarVersion = $state(0);

	async function fetchCalendarData() {
		calendarLoading = true;
		try {
			calendarItems = await getTransaccionesCalendario(supabase);
			calendarCargado = true;
			calendarVersion++;
		} catch (err: any) {
			toast.error(err?.message ?? 'No se pudieron cargar las transacciones del calendario');
		} finally {
			calendarLoading = false;
		}
	}

	function abrirVistaCalendario() {
		vistaActiva = 'calendario';
		if (!calendarCargado) fetchCalendarData();
	}

	function handleVerTransaccionCalendario(t: Transaccion) {
		openEdit(t);
	}

	/** Persiste las fechas reprogramadas por drag-and-drop en la vista Calendario y actualiza
	 * calendarItems localmente para no depender de un refetch completo. */
	async function handleGuardarFechasCalendario(cambios: { id: number; fechaNueva: string }[]) {
		const result = await actualizarFechasTransacciones(supabase, cambios.map((c) => ({ id: c.id, fecha: c.fechaNueva })));
		if (!result.success) throw new Error(result.message);
		const mapa = new Map(cambios.map((c) => [c.id, c.fechaNueva]));
		calendarItems = calendarItems.map((t) => (mapa.has(t.id_transaccion) ? { ...t, fecha: mapa.get(t.id_transaccion)! } : t));
		calendarVersion++;
		toast.success('Fechas actualizadas');
	}

	/** Ticket #38: ids de los centros de costo cuyo texto visible ("CLI-48 - WENDY & MARTIN") contiene lo
	 * buscado — sin tildes ni mayúsculas. Los labels ya están precargados (centroCostoLookup). */
	function idsCentrosQueCoinciden(texto: string): number[] {
		const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
		const buscado = normalizar(texto.trim());
		if (!buscado) return [];
		const ids: number[] = [];
		for (const [id, label] of centroCostoLookup) {
			if (normalizar(label).includes(buscado)) ids.push(Number(id));
		}
		return ids;
	}

	let iconosCentro = $state<Map<number, IconoCentro>>(new Map());

	async function fetchList() {
		loading = true;
		try {
			const result = await getTransacciones(supabase, {
				page: pageNum,
				pageSize: DEFAULT_PAGE_SIZE,
				search,
				idsCentroCostoBusqueda: idsCentrosQueCoinciden(search),
				sortBy,
				sortDir,
				aprobado: filtroCriterio === 'aprobado' ? true : filtroCriterio === 'desaprobado' ? false : undefined,
				fecha: filtroCriterio === 'fecha' ? filtroFecha || undefined : undefined,
				// "Consulta" del dropdown de Estado siempre representó, en la práctica, "las Transacciones
				// Internas" (antes eran la única fila con estado='consulta') — ahora que Interna cuenta
				// como 'activo' igual que cualquier transacción (ver resolveEstadoTransaccion en
				// transacciones.service.ts, bug real reportado por el usuario), esa opción filtra por
				// tipo_alcance en vez de por estado; Activo/Anulado siguen filtrando por estado igual que
				// siempre.
				estado: filtroCriterio === 'estado' && filtroEstado !== 'consulta' ? filtroEstado || undefined : undefined,
				tipoAlcance: filtroCriterio === 'estado' && filtroEstado === 'consulta' ? 'interna' : undefined,
				tipo: pestanaTipo || undefined,
				documentoPendiente: filtroCriterio === 'documentoPendiente' ? true : undefined
			});
			items = result.items;
			total = result.total;
			totalPages = result.totalPages;
			loadError = '';
			// Ticket #150: ícono/imagen de la contraparte (centro de costo destino) — mejor esfuerzo, no bloquea la lista.
			getIconosCentrosCosto(supabase, result.items.map((t) => t.id_centro_costo_destino))
				.then((m) => (iconosCentro = m))
				.catch(() => {});
		} catch (err: any) {
			loadError = err.message || 'No se pudo cargar el listado de transacciones';
		} finally {
			loading = false;
		}
	}

	async function fetchSelectedDetalles() {
		if (!selectedId) {
			selectedDetalles = [];
			return;
		}
		try {
			selectedDetalles = await getTransDetalles(supabase, selectedId);
		} catch (err: any) {
			toast.error(err?.message ?? 'No se pudo cargar el detalle');
		}
	}

	// Botón flotante de "+" en móvil (ver mobileFabState/MobileFab.svelte en el layout raíz) — reemplaza
	// a los dos botones "Nueva Transacción"/"Movimientos de Caja" del header, que en pantallas angostas
	// se ocultan (ver hidden md:flex): el segundo desbordaba la pantalla al no caber en la fila. Con dos
	// acciones, el FAB se despliega en un mini-menú al tocarlo en vez de disparar directo.
	onDestroy(
		setMobileFabActions([
			{ label: 'Nueva Transacción', icon: Plus, onclick: openCreate },
			{ label: 'Movimientos de Caja', icon: Wallet, onclick: () => goto('/finanzas/tranzacciones/movimientos-caja') }
		])
	);

	onMount(async () => {
		// Ticket #100: respeta el permiso del rol (Roles y Permisos), igual que el menú y el guard de rutas — no solo Administrador.
		if (!hasPermiso('ver_finanzas_transacciones')) {
			goto('/dashboard');
			return;
		}
		try {
			// Tickets #32/#33: antes un Promise.all — si UN solo catálogo fallaba, TODOS los desplegables quedaban
			// vacíos con un aviso que se perdía. Ahora cada uno es independiente y se avisa cuáles fallaron.
			const catalogos = await Promise.allSettled([
				getCentroCostoOptions(supabase),
				getCentroCostoOptionsProyectos(supabase),
				getCentroCostoOptionsExternos(supabase),
				getCentroCostoOptionsExternosOrigen(supabase),
				getCentroCostoOptionsSoloCentros(supabase),
				getCuentaBancoOptions(supabase),
				getCentroCostoProductoLookup(supabase),
				getEmpleadoOptions(supabase)
			]);
			const nombresCatalogo = ['centros de costo', 'centros (proyectos)', 'centros externos (destino)', 'centros externos (origen)', 'centros propios', 'cuentas bancarias', 'productos', 'responsables'];
			const fallidos = catalogos.flatMap((c, i) => (c.status === 'rejected' ? [nombresCatalogo[i]] : []));
			if (fallidos.length > 0) {
				console.error('[Transacciones] Catálogos que no cargaron:', catalogos.filter((c) => c.status === 'rejected'));
				toast.error(`No se pudieron cargar estas listas: ${fallidos.join(', ')}. Recarga la página; si sigue, cierra sesión y vuelve a ingresar.`);
			}
			const valorDe = <T,>(i: number, vacio: T): T => (catalogos[i].status === 'fulfilled' ? ((catalogos[i] as PromiseFulfilledResult<T>).value as T) : vacio);
			const centroCostoCompleto = valorDe<any[]>(0, []);
			const centroCostoProyectos = valorDe<any[]>(1, []);
			const centroCostoExternosDestino = valorDe<any[]>(2, []);
			const centroCostoExternosOrigen = valorDe<any[]>(3, []);
			const centroCostoSoloCentros = valorDe<any[]>(4, []);
			const cuentaBancoOptions = valorDe<any[]>(5, []);
			const productoLookup = valorDe<any>(6, {});
			const empleadoOptions = valorDe<any[]>(7, []);
			centroCostoOptionsCompleto = centroCostoCompleto;
			centroCostoProductoLookup = productoLookup;
			dynamicOptions = {
				id_centro_costo_origen: centroCostoProyectos,
				id_centro_costo_destino: centroCostoProyectos,
				id_centro_costo_origen_externo: centroCostoExternosOrigen,
				id_centro_costo_destino_externo: centroCostoExternosDestino,
				id_centro_costo_destino_solo_centros: centroCostoSoloCentros,
				cuenta_banco: cuentaBancoOptions,
				// "Responsable" de "Documento pendiente" (ver transaccion_documento_pendiente_migration.sql) —
				// mismo catálogo de empleados que ya usan cuentas por pagar/cobrar.
				responsable_documento_pendiente: empleadoOptions
			};
			detalleDynamicOptions = { id_partida: await getPartidaOptions(supabase) };
		} catch (err: any) {
			toast.error(err?.message ?? 'No se pudieron cargar los catálogos');
		}
		await fetchList();
	});

	// Ingreso rápido desde el Share Sheet de Android (ver +layout.svelte, que detecta la imagen
	// compartida y llega hasta acá navegando a esta página) — a diferencia de un chequeo en onMount
	// (que solo corre una vez, al montar), este $effect reacciona en cualquier momento en que
	// pendingShareState.file cambie, incluido cuando el usuario YA está parado en esta página (el
	// goto() de +layout.svelte a la misma ruta en la que ya está no remonta el componente, así que un
	// chequeo de una sola vez se perdía ese caso — el glitch reportado por el usuario).
	$effect(() => {
		if (pendingShareState.file) {
			const file = pendingShareState.file;
			pendingShareState.file = null;
			openSharedTransaccion(file);
		}
	});

	function onSearchInput(value: string) {
		searchInput = value;
		clearTimeout(debounceTimer);
		debounceTimer = setTimeout(() => {
			search = value;
			pageNum = 1;
			fetchList();
		}, 400);
	}

	function toggleSort(fieldKey: string, sortable?: boolean) {
		if (!sortable) return;
		sortDir = sortBy === fieldKey && sortDir === 'asc' ? 'desc' : 'asc';
		sortBy = fieldKey;
		pageNum = 1;
		fetchList();
	}
	function goToPage(p: number) {
		if (p < 1 || p > totalPages) return;
		pageNum = p;
		fetchList();
	}

	function formatDate(value: string | null | undefined) {
		if (!value) return '—';
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return '—';
		// timeZone: 'UTC' evita el corrimiento de un día que 'new Date("YYYY-MM-DD")' produce en husos
		// horarios detrás de UTC (Perú, UTC-5) al leerse de vuelta en hora local.
		return date.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
	}

	/** Monto formateado con el símbolo real de `item.tipo_moneda` ('$' Dólares, 'S/' Soles) — a pedido
	 * explícito del usuario: la lista usaba formatCurrency (siempre Soles, ver CURRENCY_FORMATTER en
	 * fieldConfig.ts) sin importar la moneda real de la transacción. Mismo criterio que formatMontoTotal
	 * en TransaccionModal.svelte. */
	function formatMontoTransaccion(item: Transaccion): string {
		const num = Number(item.monto_total);
		if (!Number.isFinite(num)) return '—';
		const texto = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num);
		return item.tipo_moneda === 'dolares' ? `$ ${texto}` : `S/ ${texto}`;
	}

	function centroCostoLabel(id: number | null): string {
		if (id === null || id === undefined) return '—';
		return centroCostoLookup.get(String(id)) ?? `#${id}`;
	}

	/** Solo el nombre (después del "código - ") de un centro de costo — para el placeholder "nombre de
	 * proyecto" del mensaje de Ingreso, que pide solo el nombre, no el label completo con el código. */
	function centroCostoNombre(id: number | null): string {
		const label = centroCostoLabel(id);
		const idx = label.indexOf(' - ');
		return idx === -1 ? label : label.slice(idx + 3);
	}

	// Botón "Msje" — a pedido explícito del usuario, se sacó del modal Nueva/Editar Transacción y ahora
	// vive junto a cada proyecto en esta lista (Externa + Egreso o Ingreso, ver template), disponible sin
	// tener que abrir la transacción. `mensajeR2Texto` null = popup cerrado. Tres plantillas fijas según
	// tipo/medio_pago (ver mensajeR2.ts): Egreso, Ingreso (no efectivo) e Ingreso + Efectivo. Para
	// Ingreso, Centro de Costo Origen = cliente y Centro de Costo Destino = proyecto (convención ya
	// usada en el resto del módulo); la cuenta bancaria es la de destino (a la que entró el dinero), a
	// diferencia de Egreso donde es la de origen (desde la que se pagó). Ya no hace ninguna consulta
	// aparte (todo ya está precargado en centroCostoLookup/cuentaBancoLookup), pero se mantiene el mismo
	// `msjeCargandoId` (spinner instantáneo) por si en el futuro vuelve a necesitar una consulta puntual.
	let mensajeR2Texto = $state<string | null>(null);
	let msjeCargandoId = $state<number | null>(null);
	/** Mensaje interno ("Msje") y, para el ticket #83, el mismo dato redactado para el proveedor/cliente. */
	function mensajesDe(item: Transaccion): { propio: string; tercero: string } {
		if (item.tipo === 'ingreso') {
			const datos = {
				monto: item.monto_total,
				fecha: item.fecha,
				cliente: centroCostoLabel(item.id_centro_costo_origen),
				cuentaBancaria: cuentaBancoLookup.get(item.cuente_destino ?? '') ?? item.cuente_destino ?? '—',
				nombreProyecto: centroCostoNombre(item.id_centro_costo_destino)
			};
			return { propio: item.medio_pago === '1' ? armarMensajeIngresoEfectivo(datos) : armarMensajeIngreso(datos), tercero: armarMensajeIngresoParaCliente(datos) };
		}
		const datos = {
			monto: item.monto_total,
			proveedor: centroCostoLabel(item.id_centro_costo_destino),
			cuentaBancaria: cuentaBancoLookup.get(item.cuente_origen ?? '') ?? item.cuente_origen ?? '—',
			fecha: item.fecha
		};
		return { propio: armarMensajeEgreso({ ...datos, usuario: permisosState.userName || 'Usuario' }), tercero: armarMensajeEgresoParaProveedor(datos) };
	}
	function mostrarMsjeDe(item: Transaccion) {
		msjeCargandoId = item.id_transaccion;
		try {
			mensajeR2Texto = mensajesDe(item).propio;
		} catch (err: any) {
			toast.error(err?.message ?? 'No se pudo armar el mensaje');
		} finally {
			msjeCargandoId = null;
		}
	}
	/** Botón "Msje": construye el mensaje y lo copia al portapapeles en un solo clic (a pedido del
	 * usuario), y de paso abre el popup con el texto ya armado por si lo quiere revisar/editar antes de
	 * pegarlo. */
	async function mostrarYCopiarMsjeDe(item: Transaccion) {
		mostrarMsjeDe(item);
		await copiarMensajeR2();
	}
	async function copiarMensajeR2() {
		if (!mensajeR2Texto) return;
		try {
			await navigator.clipboard.writeText(mensajeR2Texto);
			toast.success('Mensaje copiado al portapapeles.');
		} catch (err) {
			console.error('[tranzacciones] No se pudo copiar el mensaje:', err);
			toast.error('No se pudo copiar — selecciona el texto y cópialo manualmente.');
		}
	}

	// "Ver" (ojito) — a pedido explícito del usuario, disponible en CUALQUIER transacción (Ingreso,
	// Egreso o Préstamo, tenga o no comprobante adjunto), a diferencia del ojito de "Ver documentos"
	// (openComprobantePreview más arriba, que solo aparece si hay comprobante_url/factura_url y muestra
	// el archivo en sí, no los datos de la transacción). Abre el mismo TransaccionModal en modo 'edit'
	// pero con forceReadOnly (ver TransaccionModal.svelte) — mismo mecanismo de "modo de consulta" ya
	// usado en movimientos-caja/+page.svelte.
	let viewOnly = $state(false);
	function openCreate() {
		modalMode = 'create';
		editingTransaccion = null;
		viewOnly = false;
		modalOpen = true;
	}
	function openEdit(item: Transaccion) {
		modalMode = 'edit';
		editingTransaccion = item;
		viewOnly = false;
		modalOpen = true;
	}
	function openView(item: Transaccion) {
		modalMode = 'edit';
		editingTransaccion = item;
		viewOnly = true;
		modalOpen = true;
	}
	function closeModal() {
		modalOpen = false;
		editingTransaccion = null;
		sharedComprobanteFile = null;
		viewOnly = false;
	}

	/** Abre "Nueva Transacción" con un comprobante ya adjunto (ver ingreso rápido desde el Share Sheet
	 * de Android más abajo). Si el modal YA estaba abierto (ej. el usuario editando otra transacción
	 * cuando llega el share), se fuerza un cierre + `tick()` antes de reabrir — con `open` ya en `true`,
	 * simplemente volver a poner `true` no dispara el `$effect` de apertura de TransaccionModal (no hay
	 * transición real de false→true), así que el archivo nunca se cargaría en el bloque de "Adjuntar
	 * boucher de pago". */
	async function openSharedTransaccion(file: File) {
		if (modalOpen) {
			modalOpen = false;
			await tick();
		}
		sharedComprobanteFile = file;
		openCreate();
	}

	async function selectRow(item: Transaccion) {
		selectedId = selectedId === item.id_transaccion ? null : item.id_transaccion;
		await fetchSelectedDetalles();
	}

	const selectedTransaccion = $derived(items.find((i) => i.id_transaccion === selectedId) ?? null);

	function openBulkDeleteModal() {
		if (checkedIds.size === 0) return;
		bulkDeleteModalOpen = true;
	}
	function closeBulkDeleteModal() {
		if (bulkDeleting) return;
		bulkDeleteModalOpen = false;
	}

	/** Verifica credenciales de administrador (ver verifyAdminCredentials) y recién ahí elimina las
	 * transacciones marcadas — deleteTransaccion ya se encarga de devolver a 'programado' cualquier
	 * cobro/pago vinculado y de recalcular su cuenta (vuelve a 'pendiente'/'no pagada' si corresponde). */
	async function handleBulkDeleteConfirm(email: string, password: string) {
		const verificacion = await verifyAdminCredentials(email, password);
		if (!verificacion.success) throw new Error(verificacion.message);

		bulkDeleting = true;
		const ids = Array.from(checkedIds);
		console.log('[Transacciones] Borrado masivo: ids marcados =', ids);
		let okCount = 0;
		const errores: string[] = [];
		const idsFallidos: number[] = [];
		try {
			for (const id of ids) {
				try {
					const result = await deleteTransaccion(supabase, id, true);
					console.log('[Transacciones] deleteTransaccion', id, '->', result);
					if (result.success) {
						okCount++;
						if (selectedId === id) selectedId = null;
					} else {
						errores.push(result.message);
						idsFallidos.push(id);
					}
				} catch (err: any) {
					console.error('[Transacciones] Excepción eliminando', id, err);
					errores.push(err?.message ?? 'Error inesperado');
					idsFallidos.push(id);
				}
			}

			console.log('[Transacciones] Borrado masivo terminado: okCount =', okCount, 'errores =', errores);
			if (okCount > 0) toast.success(`${okCount} transacción${okCount === 1 ? '' : 'es'} eliminada${okCount === 1 ? '' : 's'} correctamente`);
			// Se listan los N° de todas las que fallaron (no solo la primera) para que el usuario pueda rastrearlas;
			// el detalle de la vinculación va en el mensaje de la primera.
			if (errores.length === 1) toast.error(errores[0]);
			else if (errores.length > 1)
				toast.error(`${errores.length} no se pudieron eliminar (N° ${idsFallidos.join(', ')}). Primera: ${errores[0]}`);

			checkedIds = new Set();
			bulkDeleteModalOpen = false;
		} finally {
			bulkDeleting = false;
			await fetchList();
			if (calendarCargado) await fetchCalendarData();
		}
	}

	async function handleDeleteDetalle(idTransDetalle: number) {
		if (!(await confirmar({ title: 'Eliminar línea', message: '¿Eliminar esta línea de detalle?', confirmLabel: 'Eliminar' }))) return;
		try {
			const result = await deleteTransDetalle(supabase, idTransDetalle);
			if (result.success) toast.success(result.message);
			else toast.error(result.message);
		} catch (err: any) {
			toast.error(err?.message ?? 'Ocurrió un error inesperado');
		} finally {
			await fetchSelectedDetalles();
		}
	}

	function openCreateDetalle() {
		editingDetalle = null;
		detalleModalOpen = true;
	}
	function openEditDetalle(detalle: TransDetalle) {
		editingDetalle = detalle;
		detalleModalOpen = true;
	}
	function closeDetalleModal() {
		detalleModalOpen = false;
		editingDetalle = null;
	}

	// Ticket #83: al terminar de REGISTRAR un Ingreso o Egreso externo se abre "Detalle de Transacción"
	// (resultado, comprobante, mensaje y botones de compartir). Al editar no se abre.
	let detalleTx = $state<{ tipo: 'ingreso' | 'egreso'; monto: number; fechaHora: string; comprobanteUrl: string | null; mensaje: string; mensajeTercero: string } | null>(null);
	function fechaHoraDe(item: Transaccion): string {
		const [a, m, d] = String(item.fecha).slice(0, 10).split('-');
		const creada = (item as any).created_at ? new Date((item as any).created_at) : new Date();
		const hora = creada.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: true });
		return `${d}/${m}/${a} - ${hora}`;
	}
	async function handleSaved(guardada?: { transaccion: Transaccion | null; creada: boolean }) {
		await fetchList();
		if (calendarCargado) await fetchCalendarData();
		const tx = guardada?.creada ? guardada.transaccion : null;
		if (!tx || tx.tipo_alcance !== 'externa' || (tx.tipo !== 'ingreso' && tx.tipo !== 'egreso')) return;
		// Se prefiere la fila recién leída de la lista (trae todo lo necesario para las etiquetas).
		const item = items.find((t) => t.id_transaccion === tx.id_transaccion) ?? tx;
		try {
			const { propio, tercero } = mensajesDe(item);
			detalleTx = { tipo: item.tipo as 'ingreso' | 'egreso', monto: Number(item.monto_total), fechaHora: fechaHoraDe(item), comprobanteUrl: item.comprobante_url ?? null, mensaje: propio, mensajeTercero: tercero };
		} catch (err) {
			console.error('[tranzacciones] No se pudo armar el Detalle de Transacción:', err);
		}
	}

	async function handleDetalleSaved() {
		await fetchSelectedDetalles();
	}
</script>

<div class="max-w-6xl mx-auto">
	<div class="flex items-center justify-between mb-6">
		<div class="flex items-center gap-3">
			<ArrowLeftRight class="text-[#0f3b5e]" size={28} />
			<div>
				<h1 class="text-xl font-bold text-[#0f3b5e]">Transacciones</h1>
				<p class="text-sm text-slate-500">Movimientos económicos entre centros de costo y su detalle</p>
			</div>
		</div>
		<div class="flex items-center gap-2">
			<div class="flex rounded-lg border border-slate-200 overflow-hidden">
				<button
					type="button"
					onclick={() => (vistaActiva = 'tablero')}
					class="flex items-center gap-1.5 px-3 h-[38px] text-sm font-medium {vistaActiva === 'tablero' ? 'bg-blue-600 text-white' : 'bg-white text-slate-500 hover:bg-slate-50'}"
				>
					<LayoutGrid size={14} /> Tablero
				</button>
				<button
					type="button"
					onclick={abrirVistaCalendario}
					class="flex items-center gap-1.5 px-3 h-[38px] text-sm font-medium {vistaActiva === 'calendario' ? 'bg-blue-600 text-white' : 'bg-white text-slate-500 hover:bg-slate-50'}"
				>
					<CalendarDays size={14} /> Calendario
				</button>
			</div>
			<button type="button" onclick={() => goto('/finanzas/tranzacciones/movimientos-caja')} class="hidden md:flex items-center gap-2 px-4 py-2 rounded-lg border border-[#0f3b5e] text-[#0f3b5e] text-sm font-medium hover:bg-slate-50">
				<Wallet size={16} /> Movimientos de Caja
			</button>
			<button type="button" onclick={openCreate} class="hidden md:flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0f3b5e] text-white text-sm font-medium hover:bg-[#0c2f4c]">
				<Plus size={16} /> Nueva Transacción
			</button>
		</div>
	</div>

	{#if loadError}
		<div class="mb-4 bg-red-100 text-red-700 px-4 py-2 rounded-lg text-sm">{loadError}</div>
	{/if}

	{#if vistaActiva === 'calendario'}
		{#if calendarLoading && !calendarCargado}
			<div class="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-400">Cargando calendario…</div>
		{:else}
			{#key calendarVersion}
				<TransaccionCalendarView transacciones={calendarItems} onVer={handleVerTransaccionCalendario} onGuardarFechas={handleGuardarFechasCalendario} />
			{/key}
		{/if}
	{:else}

	<div class="mb-4 flex flex-wrap items-center gap-3">
		<div class="relative flex-1 min-w-[220px] max-w-sm">
			<Search size={16} class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
			<input
				type="text"
				value={searchInput}
				oninput={(e) => onSearchInput((e.target as HTMLInputElement).value)}
				placeholder="Buscar por N° documento, descripción..."
				class="w-full pl-9 pr-8 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200"
			/>
			{#if searchInput}
				<button type="button" onclick={() => onSearchInput('')} class="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" aria-label="Limpiar búsqueda">
					<X size={14} />
				</button>
			{/if}
		</div>

		<div class="relative">
			<SelectConSaldo
				value={sortBy}
				options={tableFields.filter((f) => f.sortable).map((f) => ({ value: f.key, label: `Ordenar: ${f.label}` }))}
				onchange={(v) => toggleSort(v, true)}
			/>
		</div>
		<button
			type="button"
			onclick={() => { sortDir = sortDir === 'asc' ? 'desc' : 'asc'; pageNum = 1; fetchList(); }}
			class="p-2 rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-50"
			title={sortDir === 'asc' ? 'Ascendente' : 'Descendente'}
			aria-label="Cambiar dirección de orden"
		>
			{#if sortDir === 'asc'}<ChevronUp size={16} />{:else}<ChevronDown size={16} />{/if}
		</button>

		<div class="relative">
			<SelectConSaldo
				value={filtroCriterio}
				options={[{ value: '', label: 'Todos' }, { value: 'aprobado', label: 'Aprobado' }, { value: 'desaprobado', label: 'Desaprobado' }, { value: 'fecha', label: 'Fecha' }, { value: 'estado', label: 'Estado' }, { value: 'documentoPendiente', label: 'Documento pendiente' }]}
				placeholder="Todos"
				onchange={(v) => (onFiltroCriterioChange(v))}
			/>
		</div>
		{#if filtroCriterio === 'fecha'}
			<input
				type="date"
				value={filtroFecha}
				onchange={(e) => onFiltroFechaChange((e.target as HTMLInputElement).value)}
				class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
			/>
		{:else if filtroCriterio === 'estado'}
			<div class="relative">
				<SelectConSaldo
					value={filtroEstado}
					options={[{ value: '', label: 'Todos los estados' }, { value: 'activo', label: 'Activo' }, { value: 'anulado', label: 'Anulado' }, { value: 'consulta', label: 'Consulta' }]}
					placeholder="Todos los estados"
					onchange={(v) => (onFiltroEstadoChange(v))}
				/>
			</div>
		{/if}

		<div class="flex-1"></div>
		<button
			type="button"
			onclick={openBulkDeleteModal}
			disabled={checkedIds.size === 0}
			class="flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed"
		>
			<Trash2 size={16} /> Eliminar seleccionadas{checkedIds.size > 0 ? ` (${checkedIds.size})` : ''}
		</button>
	</div>

	<div class="mb-3 flex gap-1 border-b border-slate-200" role="tablist" aria-label="Tipo de transacción">
		{#each [{ v: '', t: 'Todas' }, { v: 'ingreso', t: 'Ingresos' }, { v: 'egreso', t: 'Egresos' }] as tab (tab.v)}
			<button
				type="button"
				role="tab"
				aria-selected={pestanaTipo === tab.v}
				onclick={() => elegirPestanaTipo(tab.v as '' | 'ingreso' | 'egreso')}
				class="px-4 py-2 -mb-px text-sm font-semibold border-b-2 transition-colors {pestanaTipo === tab.v ? (tab.v === 'ingreso' ? 'border-emerald-600 text-emerald-700' : tab.v === 'egreso' ? 'border-red-600 text-red-700' : 'border-blue-600 text-blue-700') : 'border-transparent text-slate-500 hover:text-slate-700'}"
			>
				{tab.t}{pestanaTipo === tab.v && !loading ? ` (${total})` : ''}
			</button>
		{/each}
	</div>

	<div class="bg-white rounded-xl border border-slate-200 overflow-hidden">
		{#if items.length > 0}
			<div class="flex items-center gap-3 px-4 py-2 border-b border-slate-100 bg-slate-50 text-xs text-slate-500">
				<input
					type="checkbox"
					checked={allOnPageChecked}
					onclick={(e) => e.stopPropagation()}
					onchange={toggleCheckAllOnPage}
					class="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 shrink-0"
					aria-label="Seleccionar todas las transacciones de esta página"
				/>
				Seleccionar todo en esta página
			</div>
		{/if}
		{#each items as item (item.id_transaccion)}
			<div
				class={`flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 p-4 border-b border-slate-100 last:border-b-0 hover:bg-slate-50 cursor-pointer transition-colors ${selectedId === item.id_transaccion ? 'bg-blue-50 hover:bg-blue-50' : ''}`}
				onclick={() => selectRow(item)}
			>
				<div class="flex items-center gap-3 min-w-0 flex-1">
					<input
						type="checkbox"
						checked={checkedIds.has(item.id_transaccion)}
						onclick={(e) => e.stopPropagation()}
						onchange={() => toggleChecked(item.id_transaccion)}
						class="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 shrink-0"
						aria-label={`Seleccionar transacción ${item.num_documento || item.id_transaccion}`}
					/>
					<!-- Ticket #150: mismo ícono por tipo que Cuentas por Pagar/Cobrar, de la contraparte (centro de costo destino). -->
					<!-- Ticket #193: la transferencia interna lleva siempre el ícono ⇄ en celeste. -->
					{#if item.tipo_alcance === 'interna'}
						<div class="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 bg-sky-100 text-blue-700" title="Transferencia interna"><ArrowLeftRight size={22} strokeWidth={2.5} /></div>
					{:else}
						<IconoCuenta {...(iconosCentro.get(Number(item.id_centro_costo_destino)) ?? { tipo: 'otro', imagen: null })} alt={centroCostoLabel(item.id_centro_costo_destino)} />
					{/if}
					<div class="flex-1 min-w-0">
						<div class="flex items-center gap-1.5">
							<p class="font-semibold text-slate-800 truncate min-w-0">
								{centroCostoLabel(item.id_centro_costo_origen)} → {centroCostoLabel(item.id_centro_costo_destino)}
							</p>
							{#if item.aprobado}
								<ShieldCheck size={14} class="text-emerald-600 shrink-0" title={`Aprobado por ${item.aprobado_por ?? 'un administrador'}`} />
							{/if}
						</div>
						<p class="text-xs text-slate-500 truncate">{item.num_documento || 'Sin N° documento'} · N° {item.id_transaccion}</p>
						<p class="text-[11px] text-slate-400 mt-0.5">Fecha: {formatDate(item.fecha)}</p>
						<p class="text-[11px] text-slate-400 mt-0.5 truncate">
							Producto: {productoProveedorLabel(item)}
							{#if item.tipo_transaccion}· Cuota: {nombreCuotaDeTransaccion(item.tipo_transaccion)}{/if}
						</p>
					</div>
				</div>
				<!-- Monto + badges: fila propia a lo ancho completo en móvil (antes compartía fila con el
				     bloque de arriba, lo que dejaba muy poco espacio al título y hacía que los badges, al
				     envolver, se superpusieran visualmente con el texto de Fecha/Producto). Los badges se
				     apilan verticalmente en móvil (a pedido del usuario) y vuelven a la fila horizontal de
				     siempre desde sm: en adelante. -->
				<div class="flex items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-start sm:shrink-0 sm:gap-0">
					<p class="font-bold text-slate-800 text-sm">{formatMontoTransaccion(item)}</p>
					<div class="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-1 sm:mt-1">
						{#if item.tipo}
							<span class={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${tipoBadgeClass[item.tipo] ?? 'bg-slate-100 text-slate-600'}`}>
								{getOptionLabel(tipoField, item.tipo)}
							</span>
						{/if}
						{#if item.tipo_alcance === 'interna' && item.estado !== 'anulado'}
							<!-- "Consulta" es un badge puramente visual para distinguir una Transacción Interna —
							     ya NO se lee de item.estado (ese campo pasó a significar solo activo/anulado, ver
							     resolveEstadoTransaccion en transacciones.service.ts, bug real reportado por el
							     usuario: antes item.estado SÍ era 'consulta' para toda Interna, y por eso su
							     dinero quedaba excluido de todos los saldos del ERP). Mismo estilo gris que
							     mostraba por default (estadoBadgeClass no tiene entrada propia para 'consulta'). -->
							<span class="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600">
								Consulta
							</span>
						{:else if item.estado}
							<span class={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${estadoBadgeClass[item.estado] ?? 'bg-slate-100 text-slate-600'}`}>
								{getOptionLabel(estadoField, item.estado)}
							</span>
						{/if}
						{#if item.aprobado}
							<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-700">
								<ShieldCheck size={11} /> Aprobado
							</span>
						{/if}
						{#if item.documento_pendiente === 'si'}
							<!-- Ticket #33 (rechazo): antes "Documento pendiente" solo se veía dentro del formulario
							     de edición — a pedido del usuario, ahora también se marca afuera, en la lista, con
							     el mismo estilo de badge que Tipo/Estado/Aprobado. -->
							<span class="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-700">
								Documento pendiente
							</span>
						{/if}
					</div>
				</div>
				<!-- Columna de acciones apilada verticalmente: Ver transacción y Ver documentos (los dos
				     ojitos, SIEMPRE disponibles ambos — a pedido explícito del usuario, para cualquier
				     transacción sea Ingreso/Egreso/Préstamo, tenga o no comprobante adjunto: antes "Ver
				     documentos" se ocultaba sin comprobante_url/factura_url, dejando a las transacciones de
				     Préstamo — que se autogeneran sin ningún archivo — sin este botón; openComprobantePreview
				     ya maneja el caso sin ningún documento, ver el aviso "Sin documentos" en
				     DocumentPreviewModal), Msje justo debajo (a pedido del usuario) y luego Editar/Bloqueado. -->
				<div class="flex flex-row items-center justify-end gap-1 sm:flex-col sm:shrink-0 sm:ml-2">
					<button type="button" onclick={(e) => { e.stopPropagation(); openView(item); }} class="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600" title="Ver transacción" aria-label="Ver transacción">
						<Info size={16} />
					</button>
					<button type="button" onclick={(e) => { e.stopPropagation(); openComprobantePreview(item); }} class="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600" title="Ver documentos" aria-label="Ver documentos">
						<Eye size={16} />
					</button>
					{#if item.tipo_alcance === 'externa' && (item.tipo === 'egreso' || item.tipo === 'ingreso')}
						<button
							type="button"
							onclick={(e) => { e.stopPropagation(); mostrarYCopiarMsjeDe(item); }}
							disabled={msjeCargandoId === item.id_transaccion}
							title="Elaborar mensaje y copiarlo al portapapeles"
							aria-label="Elaborar mensaje y copiarlo al portapapeles"
							class="p-1.5 rounded-lg text-[#1c5f8f] hover:bg-[#e8f1f8] hover:text-[#0f3b5e] disabled:opacity-60 transition-colors"
						>
							{#if msjeCargandoId === item.id_transaccion}
								<Loader2 size={16} class="animate-spin" />
							{:else}
								<MessageSquare size={16} />
							{/if}
						</button>
					{/if}
					{#if item.aprobado}
						<button type="button" onclick={(e) => { e.stopPropagation(); openEdit(item); }} class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600" title="Ver (bloqueada: transacción aprobada, ya no se puede editar)" aria-label="Ver transacción aprobada">
							<Lock size={16} />
						</button>
					{:else}
						<button type="button" onclick={(e) => { e.stopPropagation(); openEdit(item); }} class="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600" title="Editar" aria-label="Editar">
							<Pencil size={16} />
						</button>
					{/if}
				</div>
			</div>
		{:else}
			<p class="px-4 py-10 text-center text-slate-400">{loading ? 'Cargando...' : 'No se encontraron transacciones.'}</p>
		{/each}

		<div class="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-sm text-slate-500">
			<span>{total} resultado{total === 1 ? '' : 's'} · Página {pageNum} de {totalPages}</span>
			<div class="flex items-center gap-2">
				<button type="button" onclick={() => goToPage(pageNum - 1)} disabled={pageNum <= 1} class="px-3 py-1.5 rounded-lg border border-slate-300 disabled:opacity-40 hover:bg-slate-50">Anterior</button>
				<button type="button" onclick={() => goToPage(pageNum + 1)} disabled={pageNum >= totalPages} class="px-3 py-1.5 rounded-lg border border-slate-300 disabled:opacity-40 hover:bg-slate-50">Siguiente</button>
			</div>
		</div>
	</div>

	{#if selectedTransaccion}
		<div class="mt-6 bg-white rounded-xl border border-slate-200 p-6">
			<div class="flex items-center justify-between mb-4">
				<div class="flex items-center gap-2">
					<ListTree class="text-amber-500" size={20} />
					<h2 class="text-lg font-semibold text-[#0f3b5e]">
						Detalle de la Transacción #{selectedTransaccion.id_transaccion}
						{#if selectedTransaccion.num_documento}— {selectedTransaccion.num_documento}{/if}
						— {formatMontoTransaccion(selectedTransaccion)}
					</h2>
				</div>
				<button type="button" onclick={openCreateDetalle} class="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500 text-white text-sm font-medium hover:bg-amber-600">
					<Plus size={14} /> Agregar Detalle
				</button>
			</div>

			{#if selectedDetalles.length === 0}
				<p class="text-sm text-slate-400 text-center py-6">Sin detalle registrado todavía.</p>
			{:else}
				<table class="w-full text-sm">
					<thead class="bg-slate-50 border-b border-slate-200">
						<tr>
							<th class="text-left px-3 py-2 font-semibold text-slate-600">Partida</th>
							<th class="text-left px-3 py-2 font-semibold text-slate-600">Cantidad</th>
							<th class="text-left px-3 py-2 font-semibold text-slate-600">P. Unitario</th>
							<th class="text-left px-3 py-2 font-semibold text-slate-600">Subtotal</th>
							<th class="text-right px-3 py-2 font-semibold text-slate-600">Acciones</th>
						</tr>
					</thead>
					<tbody>
						{#each selectedDetalles as detalle (detalle.id_trans_detalle)}
							<tr class="border-b border-slate-100">
								<td class="px-3 py-2">
									{detalle.id_partida
										? (detalleDynamicOptions.id_partida ?? []).find((o) => o.value === String(detalle.id_partida))?.label ?? `#${detalle.id_partida}`
										: '—'}
								</td>
								<td class="px-3 py-2">{detalle.cantidad ?? '—'}</td>
								<td class="px-3 py-2">{formatCurrency(detalle.precio_unitario)}</td>
								<td class="px-3 py-2">{formatCurrency(detalle.subtotal)}</td>
								<td class="px-3 py-2 text-right">
									<button type="button" onclick={() => openEditDetalle(detalle)} class="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600" title="Editar detalle" aria-label="Editar detalle">
										<Pencil size={16} />
									</button>
									<button type="button" onclick={() => handleDeleteDetalle(detalle.id_trans_detalle)} class="p-1.5 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600" title="Eliminar detalle" aria-label="Eliminar detalle">
										<Trash2 size={16} />
									</button>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</div>
	{/if}
	{/if}
</div>

<TransaccionModal
	open={modalOpen}
	mode={modalMode}
	transaccion={editingTransaccion}
	dynamicOptions={dynamicOptions}
	initialComprobanteFile={sharedComprobanteFile}
	forceReadOnly={viewOnly}
	onClose={closeModal}
	onSaved={handleSaved}
/>
<DetalleTransaccionModal
	open={detalleTx !== null}
	tipo={detalleTx?.tipo ?? 'egreso'}
	monto={detalleTx?.monto ?? 0}
	fechaHora={detalleTx?.fechaHora ?? ''}
	comprobanteUrl={detalleTx?.comprobanteUrl ?? null}
	mensaje={detalleTx?.mensaje ?? ''}
	mensajeTercero={detalleTx?.mensajeTercero ?? ''}
	tercero={detalleTx?.tipo === 'ingreso' ? 'cliente' : 'proveedor'}
	onClose={() => (detalleTx = null)}
/>
<TransDetalleModal open={detalleModalOpen} idTransaccion={selectedId} detalle={editingDetalle} dynamicOptions={detalleDynamicOptions} onClose={closeDetalleModal} onSaved={handleDetalleSaved} />
<DocumentPreviewModal open={previewOpen} documents={previewDocuments} title={previewTitle} onClose={() => (previewOpen = false)} />
<AdminConfirmModal
	open={bulkDeleteModalOpen}
	title="Confirmar eliminación"
	message={`Vas a eliminar ${checkedIds.size} transacción${checkedIds.size === 1 ? '' : 'es'} y todo su detalle. Si alguna está vinculada a un cobro/pago, ese cobro/pago volverá a quedar pendiente. Esta acción no se puede deshacer. Ingresa el correo y la contraseña de un administrador para continuar.`}
	confirmLabel="Eliminar"
	onConfirm={handleBulkDeleteConfirm}
	onClose={closeBulkDeleteModal}
/>

<!-- Popup del botón "Msje" (ver mostrarMsjeDe/mensajeR2Texto arriba) — muestra el mensaje en pantalla
     con un botón "Copiar" (Clipboard API) para que el usuario lo pegue donde quiera (WhatsApp, correo,
     etc.). Mismo diseño que tenía dentro del modal, ahora accesible por fila sin abrir la transacción. -->
{#if mensajeR2Texto !== null}
	<div class="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
		<div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg flex flex-col overflow-hidden">
			<div class="flex items-center justify-between px-5 py-4 border-b border-slate-200">
				<h2 class="text-base font-bold text-[#0f3b5e]">Msje</h2>
				<button type="button" onclick={() => (mensajeR2Texto = null)} class="text-slate-400 hover:text-slate-600" aria-label="Cerrar">
					<X size={20} />
				</button>
			</div>
			<div class="p-5">
				<textarea
					readonly
					rows="8"
					value={mensajeR2Texto}
					class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm resize-none bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-200"
				></textarea>
			</div>
			<div class="flex items-center justify-end gap-3 px-5 py-4 border-t border-slate-200">
				<button
					type="button"
					onclick={() => (mensajeR2Texto = null)}
					class="px-4 py-2 rounded-lg border border-slate-300 text-slate-600 text-sm font-semibold hover:bg-slate-50"
				>
					Cerrar
				</button>
				<button
					type="button"
					onclick={copiarMensajeR2}
					class="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
				>
					<Copy size={16} /> Copiar
				</button>
			</div>
		</div>
	</div>
{/if}
