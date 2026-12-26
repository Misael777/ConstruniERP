<script lang="ts">
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { supabase } from '$lib/supabaseClient';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { ArrowLeft, Wallet, CreditCard, Search, Download, X, Banknote, Landmark, Building2, Smartphone, RotateCcw, TrendingUp, Scale, HandCoins, ArrowRightLeft, Eye, Briefcase, HardHat, Ellipsis, DollarSign, ArrowUpNarrowWide, ArrowDownWideNarrow } from '@lucide/svelte';
	import { toast } from '$lib/stores/toast';
	import { formatCurrency, emptyColumnFilters, isColumnFilterActive, type FieldConfig, type FieldOption, type ColumnFilters } from '$lib/shared/fieldConfig';
	import { getCentroCostoOptions, getCentroCostoTipoMap, labelPorCodigoMedioPago } from '$lib/modules/transacciones/services/transacciones.service';
	import { FIELDS_CONFIG as TRANSACCION_FIELDS_CONFIG } from '$lib/modules/transacciones/config/transaccion.config';
	import type { Transaccion } from '$lib/modules/transacciones/services/transacciones.service';
	import { getMovimientosCaja, type FilaMovimiento, type TipoMovimiento } from '$lib/modules/transacciones/services/movimientosCaja.service';
	import { getCuentaBancoOptions } from '$lib/modules/cuentas-bancarias/services/cuentaBanco.service';
	import { getResumenPagosDashboard, getProyeccionPlanillaPorCuenta } from '$lib/modules/cuentas-pagar/services/cuentasPagar.service';
	import TransaccionModal from '$lib/modules/transacciones/components/TransaccionModal.svelte';
	import ResponsiveDataView from '$lib/shared/components/ResponsiveDataView.svelte';
	import ColumnFilterBar from '$lib/shared/components/ColumnFilterBar.svelte';
	import { exportarTablaXlsx } from '$lib/shared/exportarXlsx';

	// Panel 100% sobre `transaccion` (Supabase anon key, client-side) — a pedido explícito del usuario:
	// "Movimientos de Caja" debe ser solo sobre transacciones, sin ningún dato de cuentas_pagar/cobrar
	// (antes esta pantalla mezclaba ambas fuentes bajo una sola tabla/paneles, ver historial). Toda la
	// agregación real vive en movimientosCaja.service.ts (getMovimientosCaja) — este archivo solo la
	// muestra y la filtra. Mismo criterio del resto del ERP: la BD no tiene RLS real, isAdmin() es solo
	// un guard de UI.

	const TIPO_MOVIMIENTO_LABEL: Record<string, string> = { ingreso: 'Ingreso', egreso: 'Egreso', transferencia: 'Transferencia interna', financiamiento: 'Financiamiento' };
	const TIPO_MOVIMIENTO_BADGE: Record<string, string> = {
		ingreso: 'bg-emerald-100 text-emerald-700',
		egreso: 'bg-red-100 text-red-700',
		transferencia: 'bg-violet-100 text-violet-700',
		financiamiento: 'bg-amber-100 text-amber-700'
	};

	// Íconos + color por Método de Pago — `transaccion.medio_pago` es un código '1'-'4' (ver
	// labelPorCodigoMedioPago), resuelto a uno de estos 4 labels.
	const MEDIO_PAGO_ICON: Record<string, typeof Banknote> = {
		Efectivo: Banknote,
		'Transferencia bancaria': Landmark,
		'Depósito bancario': Building2,
		'Yape o Plin': Smartphone
	};
	const MEDIO_PAGO_COLOR: Record<string, string> = {
		Efectivo: 'text-emerald-600',
		'Transferencia bancaria': 'text-blue-600',
		'Depósito bancario': 'text-violet-600',
		'Yape o Plin': 'text-rose-600'
	};
	// Reusa el catálogo real de `medio_pago` (código '1'-'4' -> label) para el filtro de columna "Método
	// de Pago" (ver REPORT_FIELDS más abajo) — sin duplicar el catálogo a mano.
	const MEDIO_PAGO_FIELD = TRANSACCION_FIELDS_CONFIG.find((f) => f.key === 'medio_pago');

	let saldoActual = $state(0);
	// "Pendiente de pago" sale de Cuentas por Pagar (lo que falta pagar, incluidas las cuotas por vencer) — las
	// transacciones solo registran lo ya ocurrido (pedido de la clienta, 23/12/2026).
	let pendientePagoSoles = $state(0);
	let pendientePagoDolares = $state(0);
	let cuentasPendientesCount = $state(0);
	/** Detalle de las cuentas que suman "Pendiente de pago" — se ve al pasar el cursor sobre la tarjeta
	 * (pedido del usuario, 26/12/2026: la clienta no sabía de dónde salían los montos). */
	let pendientesDetalle = $state<any[]>([]);
	/** Planilla de personal solo estimada (sin tareo enviado): no entra en "Pendiente de pago", se informa aparte. */
	let planillaEstimada = $state(0);
	let planillaEstimadaN = $state(0);
	/** Para explicar el Saldo Actual: saldo antes de "Fecha inicio" y lo que aporta cada tipo de movimiento. */
	let saldoInicialPeriodo = $state(0);
	let desgloseSaldo = $state({ ingresos: 0, egresos: 0, recibido: 0, entregado: 0 });
	/** Saldo Actual, pero solo de transacciones en Dólares (ver saldoActualDolares en
	 * movimientosCaja.service.ts) — a pedido explícito del usuario, cuadro aparte, nunca mezclado con
	 * el saldo en Soles de arriba. */
	let saldoActualDolares = $state(0);
	let loading = $state(true);
	let loadError = $state('');
	// Excluye la fila sintética de "Saldo Inicial" (esSaldoInicial=true) — no es una transacción real.
	let movimientosFilas = $state<FilaMovimiento[]>([]);

	// Botones "Consultoria"/"Obra"/"Corporativo"/"Otros" — mismo diseño/lógica que ya usan Cuentas por
	// Pagar/Cobrar (ver idsParaTipoFiltro ahí), filtran por el TIPO real del centro de costo de cada
	// movimiento (origen O destino, ver idsCentroCosto en movimientosCaja.service.ts). "Otros" es el
	// tipo LITERAL 'otro' (ver el tab "Centros de Costos", que muestra esa etiqueta exacta para
	// OTRO-002/006/007/008, etc.) — bug real reportado con captura: antes era un catch-all "cualquier
	// tipo que no sea uno de los 3 conocidos", que de paso arrastraba Préstamo y Cuentas Internas
	// (cliente/proveedor/empleado/subcontratista), que NUNCA deberían aparecer bajo ninguno de estos 4
	// botones — son una categoría aparte (ver la nota de "IMPORTANTE" en conciliacion.service.ts).
	type TipoFiltroCC = 'proyecto' | 'consultoria' | 'bolsa general' | 'otro';
	let centroCostoTipoMap = $state<Record<string, string>>({});
	let tipoFilterCC = $state<TipoFiltroCC | null>(null);
	function idsParaTipoFiltroCC(tipo: TipoFiltroCC): number[] {
		return Object.entries(centroCostoTipoMap)
			.filter(([, t]) => t === tipo)
			.map(([id]) => Number(id));
	}
	function toggleTipoFilterCC(tipo: TipoFiltroCC) {
		tipoFilterCC = tipoFilterCC === tipo ? null : tipo;
		fetchMovimientos();
	}

	// ── Barrita única de scroll para la columna "Centro de Costo" ──────────────────────────────────
	// A pedido explícito del usuario: antes cada fila tenía su propia barrita de scroll (se veía
	// "cargada" con 8 barritas repetidas); ahora hay UNA sola, que vive en el encabezado (ahí el ancho
	// SIEMPRE coincide exacto con el de la columna, mismo layout de tabla — no hace falta medir
	// posiciones a mano) y mueve el scroll de TODAS las filas a la vez. Las filas ya no son
	// scrolleables por su cuenta (overflow-x-hidden, sin su propia barrita) — el único control es la
	// del encabezado. ANCHO_MAX_CENTRO_COSTO es un ancho de sobra fijo (no el contenido real de cada
	// fila) para no tener que medir el ancho de scroll de cada una; alcanza para los textos más largos
	// que se ven hoy en este panel.
	const ANCHO_MAX_CENTRO_COSTO = 700;
	let masterScrollCentroCostoEl: HTMLDivElement | undefined = $state();
	let filaCentroCostoEls: HTMLDivElement[] = [];
	function registrarFilaCentroCosto(node: HTMLDivElement) {
		filaCentroCostoEls.push(node);
		node.scrollLeft = masterScrollCentroCostoEl?.scrollLeft ?? 0;
		return {
			destroy() {
				filaCentroCostoEls = filaCentroCostoEls.filter((el) => el !== node);
			}
		};
	}
	function onMasterScrollCentroCosto() {
		const left = masterScrollCentroCostoEl?.scrollLeft ?? 0;
		for (const el of filaCentroCostoEls) el.scrollLeft = left;
	}

	async function fetchMovimientos() {
		loading = true;
		try {
			// Mismo criterio que Cuentas por Pagar: "Otros" también incluye las cuentas sin centro de costo.
			const idsCentroCostoCxP = idCentroCosto ? [Number(idCentroCosto)] : tipoFilterCC ? idsParaTipoFiltroCC(tipoFilterCC) : undefined;
			const pendientesPromesa = getResumenPagosDashboard(supabase, {
				idsCentroCosto: idsCentroCostoCxP,
				incluirSinCentroCosto: !idCentroCosto && tipoFilterCC === 'otro',
				desde: desde || undefined,
				hasta: hasta || undefined
			});
			const resultado = await getMovimientosCaja(supabase, {
				desde: desde || '1970-01-01',
				hasta: hasta || new Date().toISOString().slice(0, 10),
				idCentroCosto: idCentroCosto ? Number(idCentroCosto) : undefined,
				idsCentroCosto: tipoFilterCC ? idsParaTipoFiltroCC(tipoFilterCC) : undefined,
				numeroCuentaBanco: numeroCuentaBanco || undefined,
				tipo: tipoFiltro || undefined,
				soloAprobado: estadoFiltro === 'aprobado' ? true : estadoFiltro === 'pendiente' ? false : undefined,
				documentoPendiente: documentoPendienteFiltro || undefined,
				search: search || undefined
			});
			saldoActual = resultado.saldoActual;
			saldoInicialPeriodo = resultado.saldoInicial;
			desgloseSaldo = resultado.desglose;
			// Planillas de personal: la parte estimada ("Proyección de planilla", sin tareo enviado) no se cuenta;
			// la planilla aparece recién cuando se envía el tareo (pedido de la clienta, 26/12/2026).
			const conSaldo = (await pendientesPromesa).filas.filter((c) => Number(c.saldo_pendiente ?? 0) > 0);
			const proyeccion = await getProyeccionPlanillaPorCuenta(supabase, conSaldo.map((c) => c.id_cuenta_pagar));
			let estimado = 0;
			let estimadoN = 0;
			const pendientes: any[] = [];
			for (const c of conSaldo) {
				const saldo = Number(c.saldo_pendiente ?? 0);
				const proy = Math.min(saldo, proyeccion[c.id_cuenta_pagar] ?? 0);
				if (proy > 0 && c.moneda !== 'USD') {
					estimado += proy;
					estimadoN++;
				}
				const real = Math.round((saldo - proy) * 100) / 100;
				if (real > 0) pendientes.push({ ...c, pendienteReal: real, parteEstimada: proy });
			}
			planillaEstimada = estimado;
			planillaEstimadaN = estimadoN;
			pendientePagoSoles = pendientes.filter((c) => c.moneda !== 'USD').reduce((t, c) => t + c.pendienteReal, 0);
			pendientePagoDolares = pendientes.filter((c) => c.moneda === 'USD').reduce((t, c) => t + c.pendienteReal, 0);
			cuentasPendientesCount = pendientes.length;
			pendientesDetalle = pendientes.sort((a, b) => String(a.fecha_vencimiento ?? '').localeCompare(String(b.fecha_vencimiento ?? '')));
			saldoActualDolares = resultado.saldoActualDolares;
			hayFiltroAmbito = !!(idCentroCosto || tipoFilterCC || numeroCuentaBanco);
			movimientosFilas = resultado.filas.filter((f) => !f.esSaldoInicial).reverse();
			loadError = '';
			pageNum = 1;
		} catch (err: any) {
			loadError = err?.message ?? 'No se pudieron cargar los movimientos de caja';
			toast.error(loadError);
		} finally {
			loading = false;
		}
	}

	function montoMovimiento(fila: FilaMovimiento): number {
		return fila.monto;
	}
	function medioPagoDe(fila: FilaMovimiento): string | null {
		return fila.raw?.medio_pago ? labelPorCodigoMedioPago(fila.raw.medio_pago) : null;
	}
	/** Monto/Saldo Acumulado con el símbolo real de `fila.moneda` ('$' Dólares, 'S/' Soles) — a pedido
	 * explícito del usuario: la tabla usaba formatCurrency (siempre Soles) sin importar la moneda real
	 * de esa transacción. Mismo criterio que formatMontoTransaccion en tranzacciones/+page.svelte. */
	function formatMontoFila(valor: number, fila: FilaMovimiento): string {
		const texto = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(valor);
		return fila.moneda === 'dolares' ? `$ ${texto}` : `S/ ${texto}`;
	}

	// ── Filtros de columna estilo Excel (ver ColumnFilterBar.svelte) ───────────────────────────────
	// A diferencia de Cuentas por Pagar/Cobrar (que aplican el ColumnFilters a un query de Supabase vía
	// applyColumnFilters), este reporte ya trae TODO el período a memoria (ver AJUSTAR en
	// movimientosCaja.service.ts) y pagina client-side — así que los filtros de columna también se
	// aplican client-side, con un FieldConfig "de mentira" (nunca se usa para un formulario, solo para
	// que ColumnFilterBar sepa qué tipo de control mostrar por columna).
	const REPORT_FIELDS: FieldConfig[] = [
		{ key: 'codigo', label: 'Código', tipo: 'text', showInTable: true },
		{ key: 'fecha', label: 'Fecha', tipo: 'date', showInTable: true },
		{
			key: 'tipo',
			label: 'Tipo',
			tipo: 'select',
			showInTable: true,
			options: Object.entries(TIPO_MOVIMIENTO_LABEL).map(([value, label]) => ({ value, label }))
		},
		{ key: 'concepto', label: 'Concepto', tipo: 'text', showInTable: true },
		{ key: 'centroCosto', label: 'Centro de Costo', tipo: 'text', showInTable: true },
		{ key: 'medioPago', label: 'Método de Pago', tipo: 'select', showInTable: true, options: MEDIO_PAGO_FIELD?.options ?? [] },
		{ key: 'monto', label: 'Monto', tipo: 'currency', showInTable: true },
		{ key: 'saldoAcumulado', label: 'Saldo Acumulado', tipo: 'currency', showInTable: true },
		{
			key: 'estado',
			label: 'Estado de aprobación',
			tipo: 'select',
			showInTable: true,
			options: [
				{ value: 'aprobado', label: 'Aprobado' },
				{ value: 'pendiente', label: 'Pendiente' }
			]
		},
		{
			key: 'documentoPendiente',
			label: 'Documento pendiente',
			tipo: 'select',
			showInTable: true,
			options: [
				{ value: 'si', label: 'Sí' },
				{ value: 'no', label: 'No' }
			]
		}
	];
	let columnFilters = $state<ColumnFilters>(emptyColumnFilters(REPORT_FIELDS));

	/** true si `fila` pasa TODOS los filtros de columna activos (AND, igual que el autofiltro de
	 * Excel) — evaluado campo por campo con el mismo `ColumnFilterValue` que arma ColumnFilterBar. */
	function cumpleColumnFilters(fila: FilaMovimiento): boolean {
		for (const field of REPORT_FIELDS) {
			const filtro = columnFilters[field.key];
			if (!isColumnFilterActive(filtro)) continue;
			if (filtro.kind === 'text') {
				const valor =
					field.key === 'codigo'
						? fila.codigo
						: field.key === 'concepto'
							? fila.concepto
							: `${fila.centroCostoOrigenLabel} → ${fila.centroCostoDestinoLabel}`;
				if (!valor.toLowerCase().includes(filtro.contains.trim().toLowerCase())) return false;
			} else if (filtro.kind === 'select') {
				const valor =
					field.key === 'tipo'
						? fila.tipo
						: field.key === 'medioPago'
							? (fila.raw?.medio_pago ?? '')
							: field.key === 'documentoPendiente'
								? (fila.raw?.documento_pendiente ?? 'no')
								: fila.aprobado
									? 'aprobado'
									: 'pendiente';
				if (!filtro.values.includes(valor)) return false;
			} else if (filtro.kind === 'range') {
				const valor = field.key === 'monto' ? montoMovimiento(fila) : fila.saldoAcumulado;
				if (filtro.min.trim() !== '' && valor < Number(filtro.min)) return false;
				if (filtro.max.trim() !== '' && valor > Number(filtro.max)) return false;
			} else if (filtro.kind === 'daterange') {
				if (filtro.from.trim() !== '' && fila.fecha < filtro.from) return false;
				if (filtro.to.trim() !== '' && fila.fecha > filtro.to) return false;
			}
		}
		return true;
	}
	/** Ticket #145: orden por fecha aun con filtros — 'asc' = más antigua primero (orden del servicio). */
	let orden = $state<'asc' | 'desc'>('asc');
	const movimientosFiltrados = $derived.by(() => {
		const filtradas = movimientosFilas.filter(cumpleColumnFilters);
		return orden === 'desc' ? filtradas.slice().reverse() : filtradas;
	});
	/** Hay filtro de centro de costo o cuenta: los paneles muestran lo que ENTRA y SALE de eso. Sin filtro,
	 * una transferencia interna no cambia el total de la empresa (solo mueve dinero entre centros propios).
	 * Se fija al cargar (fetchMovimientos), para que siempre corresponda a las filas que se muestran. */
	let hayFiltroAmbito = $state(false);
	/** Paneles de Ingresos / Pagado / Préstamos: suman las filas que se ven en la tabla (todos los filtros,
	 * incluidos los de columna), solo en Soles, con el mismo efecto (+/−) que mueve el Saldo Acumulado —
	 * así los paneles siempre cuadran con la tabla. */
	/** Paneles (26/12/2026, pedido de la clienta): «Egresos» = pagos propios + lo entregado a otros centros de
	 * costo; «Recibido» y «Entregado» van en tarjetas aparte. Saldo = Ingresos − Egresos + Recibido. */
	const kpis = $derived.by(() => {
		const k = { ingresos: 0, ingresosN: 0, pagos: 0, pagosN: 0, recibido: 0, recibidoN: 0, entregado: 0, entregadoN: 0, egresos: 0 };
		for (const f of movimientosFiltrados) {
			if (f.moneda === 'dolares') continue;
			if (f.tipo === 'ingreso') {
				if (f.entrada > 0) {
					k.ingresos += f.entrada;
					k.ingresosN++;
				}
			} else if (f.tipo === 'egreso') {
				if (f.salida > 0) {
					k.pagos += f.salida;
					k.pagosN++;
				}
			} else {
				if (f.entrada > 0) {
					k.recibido += f.entrada;
					k.recibidoN++;
				}
				if (f.salida > 0) {
					k.entregado += f.salida;
					k.entregadoN++;
				}
			}
		}
		k.egresos = k.pagos + k.entregado;
		return k;
	});
	function alternarOrden() {
		orden = orden === 'asc' ? 'desc' : 'asc';
		pageNum = 1;
	}
	function onColumnFiltersChange() {
		pageNum = 1;
	}

	let centroCostoOptions = $state<FieldOption[]>([]);
	let cuentaBancoOptions = $state<FieldOption[]>([]);
	let idCentroCosto = $state('');
	/** N° de cuenta bancaria (cuenta_banco.numero_cuenta) — filtra por Origen O Destino, ver
	 * numeroCuentaBanco en movimientosCaja.service.ts. Un solo estado alimenta DOS controles (el
	 * selector prominente del encabezado y el filtro "Cuenta Bancaria" de la barra), a pedido explícito
	 * del usuario — ambos quedan siempre sincronizados entre sí. */
	let numeroCuentaBanco = $state('');
	let tipoFiltro = $state<TipoMovimiento | ''>('');
	/** Filtra por `transaccion.aprobado` (ver soloAprobado en movimientosCaja.service.ts) — a pedido
	 * explícito del usuario, para encontrar rápido los movimientos con "documento de pago pendiente"
	 * (Estado de aprobación='Pendiente' en la columna de la tabla). */
	let estadoFiltro = $state<'' | 'aprobado' | 'pendiente'>('');
	/** Filtra por `transaccion.documento_pendiente` (ver documentoPendiente en movimientosCaja.service.ts)
	 * — reemplaza al filtro "Cuenta Bancaria" de la barra (redundante con el selector prominente del
	 * encabezado, que ya controla numeroCuentaBanco), a pedido explícito del usuario. */
	let documentoPendienteFiltro = $state<'' | 'si' | 'no'>('');
	let desde = $state('');
	let hasta = $state('');
	let search = $state('');
	let searchInput = $state('');
	let debounceTimer: ReturnType<typeof setTimeout>;

	// Modal de "Ver" (ojito) — abre CUALQUIER transacción en modo de consulta (forceReadOnly, ver
	// TransaccionModal.svelte), sin exponer Editar/Guardar. dynamicOptions reutiliza las listas COMPLETAS
	// ya cargadas para los filtros de esta misma página (centroCostoOptions/cuentaBancoOptions) en vez de
	// replicar las listas especializadas (por proyecto/externos) que sí necesita el alta/edición
	// interactiva en tranzacciones/+page.svelte — de sobra para renderizar bien un formulario 100%
	// deshabilitado, que nunca ofrece elegir un valor nuevo.
	let viewModalOpen = $state(false);
	let viewingTransaccion = $state<Transaccion | null>(null);
	const viewDynamicOptions = $derived({
		id_centro_costo_origen: centroCostoOptions,
		id_centro_costo_destino: centroCostoOptions,
		id_centro_costo_origen_externo: centroCostoOptions,
		id_centro_costo_destino_externo: centroCostoOptions,
		id_centro_costo_destino_solo_centros: centroCostoOptions,
		cuenta_banco: cuentaBancoOptions
	});
	function verTransaccion(fila: FilaMovimiento) {
		if (!fila.raw) return;
		viewingTransaccion = fila.raw;
		viewModalOpen = true;
	}
	function closeViewModal() {
		viewModalOpen = false;
		viewingTransaccion = null;
	}

	onMount(async () => {
		// Ticket #100: respeta el permiso del rol (Roles y Permisos), igual que el menú y el guard de rutas — no solo Administrador.
		if (!hasPermiso('ver_finanzas_transacciones')) {
			goto('/dashboard');
			return;
		}
		try {
			const [centros, cuentas, tipoMap] = await Promise.all([getCentroCostoOptions(supabase), getCuentaBancoOptions(supabase), getCentroCostoTipoMap(supabase)]);
			centroCostoOptions = centros;
			cuentaBancoOptions = cuentas;
			centroCostoTipoMap = tipoMap;
		} catch (err: any) {
			toast.error(err?.message ?? 'No se pudieron cargar los centros de costo/cuentas bancarias');
		}
		await fetchMovimientos();
	});

	$effect(() => {
		void idCentroCosto;
		void numeroCuentaBanco;
		void tipoFiltro;
		void estadoFiltro;
		void documentoPendienteFiltro;
		void desde;
		void hasta;
		void search;
		fetchMovimientos();
	});

	function onSearchInput(value: string) {
		searchInput = value;
		clearTimeout(debounceTimer);
		debounceTimer = setTimeout(() => (search = value), 400);
	}

	function limpiarFiltros() {
		idCentroCosto = '';
		numeroCuentaBanco = '';
		tipoFiltro = '';
		estadoFiltro = '';
		documentoPendienteFiltro = '';
		desde = '';
		hasta = '';
		searchInput = '';
		search = '';
		tipoFilterCC = null;
		columnFilters = emptyColumnFilters(REPORT_FIELDS);
		pageNum = 1;
		// tipoFilterCC no está entre las dependencias del $effect de abajo (se dispara a mano en
		// toggleTipoFilterCC) — se refresca acá explícito para no quedarse con ese filtro aplicado sin
		// ningún botón resaltado. Puede duplicar el fetch que dispare el $effect si además cambió algún
		// otro filtro — inofensivo, es una consulta liviana.
		fetchMovimientos();
	}

	const TARJETA_KPI = 'relative group bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex items-center gap-3 cursor-help focus:outline-none focus:ring-2 focus:ring-slate-300';
	const formatUsd = (n: number) => 'US$ ' + new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
	/** Saldo Actual explicado (pedido de la clienta, 26/12/2026: «saldo = ingresos − egresos, ¿por qué sale otro número?»):
	 * también entran el saldo anterior a «Fecha inicio» y las transferencias recibidas/entregadas a otros centros. */
	const formulaSaldo = $derived((saldoInicialPeriodo !== 0 ? 'Saldo anterior + ' : '') + 'Ingresos − Egresos + Recibido');
	const lineasSaldo = $derived([
		...(saldoInicialPeriodo !== 0 ? [{ label: desde ? `Saldo antes del ${formatDate(desde)}` : 'Saldo anterior', valor: formatCurrency(saldoInicialPeriodo) }] : []),
		{ label: '+ Ingresos', valor: formatCurrency(desgloseSaldo.ingresos) },
		{ label: '− Egresos: pagos propios', valor: formatCurrency(desgloseSaldo.egresos) },
		{ label: '− Egresos: entregado a otros centros', valor: formatCurrency(desgloseSaldo.entregado) },
		{ label: '+ Recibido de otros centros / préstamos', valor: formatCurrency(desgloseSaldo.recibido) },
		{ label: '= Saldo Actual', valor: formatCurrency(saldoActual), total: true }
	]);

	function formatDate(value: string | null | undefined) {
		if (!value) return '—';
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return '—';
		return date.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
	}

	const PAGE_SIZE = 10;
	let pageNum = $state(1);
	// Filtrado client-side (columnFilters, ver más arriba) sobre movimientosFilas — la paginación y el
	// export corren sobre el resultado YA filtrado, mismo criterio que "lo que ves es lo que exportas".
	const totalPages = $derived(Math.max(1, Math.ceil(movimientosFiltrados.length / PAGE_SIZE)));
	const filasPagina = $derived(movimientosFiltrados.slice((pageNum - 1) * PAGE_SIZE, pageNum * PAGE_SIZE));

	function goToPage(p: number) {
		if (p < 1 || p > totalPages) return;
		pageNum = p;
	}

	/** Ticket #145: el CSV por enlace no descargaba en la app de escritorio; ahora genera un Excel con el diálogo
	 * "Guardar como" (exportarTablaXlsx), con las filas tal como se ven: filtradas y en el orden elegido. */
	let exportando = $state(false);
	async function exportarExcel() {
		if (movimientosFiltrados.length === 0) {
			toast.error('No hay movimientos para exportar con estos filtros.');
			return;
		}
		exportando = true;
		try {
			await exportarTablaXlsx({
				nombreArchivo: 'movimientos_caja',
				hoja: 'Movimientos de Caja',
				columnas: [
					{ titulo: 'Código', ancho: 14 },
					{ titulo: 'Fecha', ancho: 12 },
					{ titulo: 'Tipo', ancho: 14 },
					{ titulo: 'Concepto', ancho: 40 },
					{ titulo: 'Centro de Costo Origen', ancho: 32 },
					{ titulo: 'Centro de Costo Destino', ancho: 32 },
					{ titulo: 'Método de Pago', ancho: 16 },
					{ titulo: 'Monto', ancho: 14, formato: 'moneda' },
					{ titulo: 'Moneda', ancho: 10 },
					{ titulo: 'Saldo Acumulado', ancho: 16, formato: 'moneda' },
					{ titulo: 'Estado de aprobación', ancho: 18 },
					{ titulo: 'Documento pendiente', ancho: 18 }
				],
				filas: movimientosFiltrados.map((f) => [
					f.codigo,
					formatDate(f.fecha),
					TIPO_MOVIMIENTO_LABEL[f.tipo] ?? f.tipo,
					f.concepto,
					f.centroCostoOrigenLabel,
					f.centroCostoDestinoLabel,
					medioPagoDe(f) ?? '',
					f.efecto < 0 ? -montoMovimiento(f) : montoMovimiento(f),
					f.moneda === 'dolares' ? 'Dólares' : 'Soles',
					f.saldoAcumulado,
					f.aprobado ? 'Aprobado' : 'Pendiente',
					f.raw?.documento_pendiente === 'si' ? 'Sí' : 'No'
				])
			});
		} catch (err: any) {
			toast.error(err?.message ?? 'No se pudo exportar');
		} finally {
			exportando = false;
		}
	}
</script>

<div class="w-full max-w-none">
	<div class="flex items-center justify-between mb-6 flex-wrap gap-3">
		<div class="flex items-center gap-3">
			<button type="button" onclick={() => goto('/finanzas/tranzacciones')} class="p-2 rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-50" aria-label="Volver a Transacciones">
				<ArrowLeft size={18} />
			</button>
			<Wallet class="text-[#0f3b5e]" size={26} />
			<div>
				<h1 class="text-xl font-bold text-[#0f3b5e]">Movimientos de Caja y Financiamiento</h1>
				<p class="text-sm text-slate-500">Ingresos, egresos y transferencias internas reales, sobre las transacciones registradas</p>
			</div>
		</div>

		<!-- Cuenta bancaria: un solo selector (antes había una tarjeta decorativa encima que se veía como un
		     segundo "Todas las cuentas"). Filtra movimientos donde la cuenta sea origen o destino. -->
		<div class="w-full sm:w-auto sm:min-w-[260px]">
			<label for="mc-cuenta" class="flex items-center gap-1.5 text-xs font-medium text-slate-500 mb-1"><Landmark size={14} class="text-[#0f3b5e]" /> Cuenta bancaria</label>
			<SelectConSaldo
				id="mc-cuenta"
				value={numeroCuentaBanco}
				options={[{ value: '', label: 'Todas las cuentas' }, ...cuentaBancoOptions.map((opt) => ({ value: String(opt.value), label: opt.label }))]}
				placeholder="Todas las cuentas"
				onchange={(v) => (numeroCuentaBanco = v)}
			/>
		</div>
	</div>

	{#if loadError}
		<div class="mb-4 bg-red-100 text-red-700 px-4 py-2 rounded-lg text-sm">{loadError}</div>
	{/if}

	<!-- Botones "Consultoria"/"Obra"/"Corporativo"/"Otros" — mismo diseño/lógica que ya usan Cuentas por
	     Pagar/Cobrar (ver toggleTipoFilterCC más arriba), filtran por el TIPO real del centro de costo
	     de cada movimiento (origen O destino). -->
	<div class="flex flex-wrap gap-3 mb-6">
		<button
			type="button"
			onclick={() => toggleTipoFilterCC('consultoria')}
			class={`flex items-center gap-2 pl-2 pr-4 py-2 rounded-full border text-left transition-colors ${tipoFilterCC === 'consultoria' ? 'border-blue-300 bg-blue-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
		>
			<div class="w-7 h-7 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
				<Briefcase size={14} />
			</div>
			<span class="font-semibold text-slate-700 text-sm">Consultoria</span>
		</button>
		<button
			type="button"
			onclick={() => toggleTipoFilterCC('proyecto')}
			class={`flex items-center gap-2 pl-2 pr-4 py-2 rounded-full border text-left transition-colors ${tipoFilterCC === 'proyecto' ? 'border-orange-300 bg-orange-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
		>
			<div class="w-7 h-7 rounded-full bg-orange-100 text-orange-500 flex items-center justify-center shrink-0">
				<HardHat size={14} />
			</div>
			<span class="font-semibold text-slate-700 text-sm">Obra</span>
		</button>
		<button
			type="button"
			onclick={() => toggleTipoFilterCC('bolsa general')}
			class={`flex items-center gap-2 pl-2 pr-4 py-2 rounded-full border text-left transition-colors ${tipoFilterCC === 'bolsa general' ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
		>
			<div class="w-7 h-7 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
				<Building2 size={14} />
			</div>
			<span class="font-semibold text-slate-700 text-sm">Corporativo</span>
		</button>
		<button
			type="button"
			onclick={() => toggleTipoFilterCC('otro')}
			class={`flex items-center gap-2 pl-2 pr-4 py-2 rounded-full border text-left transition-colors ${tipoFilterCC === 'otro' ? 'border-slate-400 bg-slate-100' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
		>
			<div class="w-7 h-7 rounded-full bg-slate-700 text-white flex items-center justify-center shrink-0">
				<Ellipsis size={14} />
			</div>
			<span class="font-semibold text-slate-700 text-sm">Otros</span>
		</button>
	</div>

	<!-- KPIs (23/12/2026, coherentes con los filtros; 26/12/2026: fórmula debajo de cada número y, al pasar el
	     cursor o enfocar la tarjeta, un desplegable con qué es y cómo se calcula — pedido de la clienta):
	     - Ingresos / Egresos (pagos propios + entregado) / Recibido / Entregado: suman las filas visibles (ver kpis).
	     - Pendiente de pago: Cuentas por Pagar del mismo centro/tipo y vencimiento en el período, sin la parte
	       estimada de las planillas (cuentan recién cuando se envía el tareo).
	     - Saldo Actual: saldo anterior + ingresos − egresos + recibido (ver desglose en
	       movimientosCaja.service.ts); no cambia con Tipo, Estado, Documento, Búsqueda ni filtros de columna.
	     Ticket #114: 3 por fila y el monto nunca se trunca. -->
	{#snippet ayuda(id: string, alinear: 'izq' | 'der', titulo: string, descripcion: string, lineas: { label: string; valor: string; total?: boolean }[], nota?: string)}
		<div {id} role="tooltip" class={`hidden group-hover:block group-focus-within:block absolute top-full mt-2 z-40 left-0 right-0 lg:w-[26rem] ${alinear === 'der' ? 'lg:left-auto' : 'lg:right-auto'} bg-white rounded-xl border border-slate-200 shadow-xl p-3 text-left cursor-default`}>
			<p class="text-xs font-semibold text-slate-700">{titulo}</p>
			<p class="text-[11px] text-slate-500 mt-1 leading-snug">{descripcion}</p>
			{#if lineas.length}
				<div class="mt-2 pt-2 border-t border-slate-100 space-y-0.5">
					{#each lineas as l, i (i)}
						<div class={`flex justify-between gap-3 text-[11px] tabular-nums ${l.total ? 'font-semibold text-slate-800 border-t border-slate-100 pt-1 mt-1' : 'text-slate-600'}`}>
							<span>{l.label}</span><span class="whitespace-nowrap">{l.valor}</span>
						</div>
					{/each}
				</div>
			{/if}
			{#if nota}<p class="mt-2 text-[10px] text-slate-400 leading-snug">{nota}</p>{/if}
		</div>
	{/snippet}
	<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class={TARJETA_KPI} tabindex="0" aria-describedby="mc-ayuda-ingresos">
			<div class="w-11 h-11 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0"><TrendingUp size={22} /></div>
			<div class="min-w-0">
				<p class="text-xs font-medium text-slate-500 leading-tight">Total Ingresos</p>
				<p class="text-2xl font-bold text-slate-800 whitespace-nowrap tabular-nums">{loading ? '…' : formatCurrency(kpis.ingresos)}</p>
				<p class="text-[11px] text-slate-400 leading-tight">{kpis.ingresosN} ingreso{kpis.ingresosN === 1 ? '' : 's'} recibido{kpis.ingresosN === 1 ? '' : 's'}</p>
				<p class="text-[11px] text-slate-500 leading-tight mt-0.5">= Suma de los ingresos de la tabla</p>
			</div>
			{@render ayuda(
				'mc-ayuda-ingresos',
				'izq',
				'Total Ingresos',
				'Todo el dinero que entró como ingreso (cobros a clientes, adelantos, valorizaciones) según los filtros elegidos. Si filtras por Tipo, Estado, Documento o Búsqueda, también cambia.',
				[{ label: `${kpis.ingresosN} ingreso${kpis.ingresosN === 1 ? '' : 's'}`, valor: formatCurrency(kpis.ingresos), total: true }]
			)}
		</div>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class={TARJETA_KPI} tabindex="0" aria-describedby="mc-ayuda-pagado">
			<div class="w-11 h-11 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center shrink-0"><CreditCard size={22} /></div>
			<div class="min-w-0">
				<p class="text-xs font-medium text-slate-500 leading-tight">Egresos</p>
				<p class="text-2xl font-bold text-slate-800 whitespace-nowrap tabular-nums">{loading ? '…' : formatCurrency(kpis.egresos)}</p>
				<p class="text-[11px] text-slate-400 leading-tight">Pagos propios {formatCurrency(kpis.pagos)} · Entregado a otros {formatCurrency(kpis.entregado)}</p>
				<p class="text-[11px] text-slate-500 leading-tight mt-0.5">= Pagos propios + Entregado a otros centros</p>
			</div>
			{@render ayuda(
				'mc-ayuda-pagado',
				'izq',
				'Egresos',
				'Todo el dinero que salió: los pagos propios (proveedores, planilla, servicios) y lo que se entregó a otros centros de costo por transferencia interna, según los filtros elegidos. Lo que todavía falta pagar está en «Pendiente de pago».',
				[
					{ label: `Pagos propios (${kpis.pagosN})`, valor: formatCurrency(kpis.pagos) },
					{ label: `+ Entregado a otros centros (${kpis.entregadoN})`, valor: formatCurrency(kpis.entregado) },
					{ label: '= Egresos', valor: formatCurrency(kpis.egresos), total: true }
				]
			)}
		</div>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class={TARJETA_KPI} tabindex="0" aria-describedby="mc-pendiente-detalle">
			<div class="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 bg-orange-100 text-orange-600"><Scale size={22} /></div>
			<div class="min-w-0">
				<p class="text-xs font-medium text-slate-500 leading-tight">Pendiente de pago</p>
				<p class="text-2xl font-bold whitespace-nowrap tabular-nums text-orange-700">{loading ? '…' : formatCurrency(pendientePagoSoles)}</p>
				<p class="text-[11px] text-slate-400 leading-tight">
					Saldo de {cuentasPendientesCount} cuenta{cuentasPendientesCount === 1 ? '' : 's'} por pagar{desde || hasta ? ' con vencimiento en el período' : ''}{numeroCuentaBanco ? ' (no depende de la cuenta bancaria)' : ''}{#if pendientePagoDolares > 0}{' '}· {formatUsd(pendientePagoDolares)}{/if}
				</p>
				<p class="text-[11px] text-slate-500 leading-tight mt-0.5">= Suma de lo que falta pagar en Cuentas por Pagar</p>
			</div>
			<!-- Detalle al pasar el cursor (o al enfocar con teclado/tocar en pantallas táctiles). -->
			<div id="mc-pendiente-detalle" role="tooltip" class="hidden group-hover:block group-focus-within:block absolute left-0 right-0 lg:left-auto lg:w-[30rem] top-full mt-2 z-40 bg-white rounded-xl border border-slate-200 shadow-xl p-3 text-left cursor-default">
				<p class="text-xs font-semibold text-slate-700">Pendiente de pago</p>
				<p class="text-[11px] text-slate-500 mt-1 mb-2 leading-snug">Lo que falta pagar de las Cuentas por Pagar del filtro elegido (incluidas las cuotas por vencer). Las planillas de personal cuentan recién cuando se envía el tareo.</p>
				{#if loading}
					<p class="text-xs text-slate-400">Cargando…</p>
				{:else if pendientesDetalle.length === 0}
					<p class="text-xs text-slate-400">No hay cuentas por pagar con saldo para estos filtros.</p>
				{:else}
					<ul class="max-h-72 overflow-y-auto divide-y divide-slate-100 pr-1 border-t border-slate-100">
						{#each pendientesDetalle as c (c.id_cuenta_pagar)}
							<li class="py-2 flex items-start justify-between gap-3">
								<div class="min-w-0">
									<p class="text-xs font-medium text-slate-800 truncate">{c.proveedor?.razon_social ?? 'Sin proveedor'} <span class="text-slate-400 font-normal">· CxP N° {c.id_cuenta_pagar}</span></p>
									<p class="text-[11px] text-slate-500 truncate">{c.observacion || c.num_documento || c.centro_costo?.nombre || '—'}</p>
									<p class="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
										{#if c.fecha_vencimiento}<span>Vence {formatDate(c.fecha_vencimiento)}</span>{/if}
										{#if c.estado === 'vencido'}<span class="px-1.5 rounded bg-red-50 text-red-600">Vencido</span>{/if}
										{#if c.parteEstimada > 0}<span class="px-1.5 rounded bg-amber-50 text-amber-700">Solo lo enviado del tareo</span>{/if}
									</p>
								</div>
								<p class="text-xs font-semibold tabular-nums whitespace-nowrap text-orange-700">{c.moneda === 'USD' ? formatUsd(c.pendienteReal) : formatCurrency(c.pendienteReal)}</p>
							</li>
						{/each}
					</ul>
				{/if}
				{#if !loading && planillaEstimada > 0}
					<p class="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500 leading-snug">
						No se cuentan {formatCurrency(planillaEstimada)} de planilla estimada ({planillaEstimadaN} planilla{planillaEstimadaN === 1 ? '' : 's'} sin tareo enviado). Se suman cuando se envíe el tareo.
					</p>
				{/if}
			</div>
		</div>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class={TARJETA_KPI} tabindex="0" aria-describedby="mc-ayuda-recibido">
			<div class="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0"><HandCoins size={22} /></div>
			<div class="min-w-0">
				<p class="text-xs font-medium text-slate-500 leading-tight">Recibido de otros centros</p>
				<p class="text-2xl font-bold text-slate-800 whitespace-nowrap tabular-nums">{loading ? '…' : formatCurrency(kpis.recibido)}</p>
				<p class="text-[11px] text-slate-400 leading-tight">{kpis.recibidoN} transferencia{kpis.recibidoN === 1 ? '' : 's'} o préstamo{kpis.recibidoN === 1 ? '' : 's'} recibido{kpis.recibidoN === 1 ? '' : 's'}</p>
				<p class="text-[11px] text-slate-500 leading-tight mt-0.5">= Suma de lo recibido de otros centros de costo</p>
			</div>
			{@render ayuda(
				'mc-ayuda-recibido',
				'izq',
				'Recibido de otros centros',
				hayFiltroAmbito
					? 'Dinero que llegó desde otro centro de costo o cuenta: transferencias internas, préstamos y aportes de socios. Suma en el Saldo Actual.'
					: 'Dinero que llegó a un centro de costo desde otro (transferencias internas, préstamos). Sin filtro, lo recibido y lo entregado entre centros propios se compensan y no cambian el saldo total. Elige Obra, Consultoría, un proyecto o una cuenta para verlo por centro.',
				[{ label: `${kpis.recibidoN} recibido${kpis.recibidoN === 1 ? '' : 's'}`, valor: formatCurrency(kpis.recibido), total: true }]
			)}
		</div>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class={TARJETA_KPI} tabindex="0" aria-describedby="mc-ayuda-entregado">
			<div class="w-11 h-11 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0"><ArrowRightLeft size={22} /></div>
			<div class="min-w-0">
				<p class="text-xs font-medium text-slate-500 leading-tight">Entregado a otros centros</p>
				<p class="text-2xl font-bold text-slate-800 whitespace-nowrap tabular-nums">{loading ? '…' : formatCurrency(kpis.entregado)}</p>
				<p class="text-[11px] text-slate-400 leading-tight">{kpis.entregadoN} transferencia{kpis.entregadoN === 1 ? '' : 's'} entregada{kpis.entregadoN === 1 ? '' : 's'} · ya incluido en Egresos</p>
				<p class="text-[11px] text-slate-500 leading-tight mt-0.5">= Suma de lo entregado a otros centros de costo</p>
			</div>
			{@render ayuda(
				'mc-ayuda-entregado',
				'izq',
				'Entregado a otros centros',
				hayFiltroAmbito
					? 'Dinero que salió de aquí hacia otro centro de costo por transferencia interna, por ejemplo para financiar el pago de otra obra. Ya está sumado dentro de «Egresos».'
					: 'Dinero que salió de un centro de costo hacia otro por transferencia interna. Ya está sumado dentro de «Egresos». Sin filtro se compensa con «Recibido de otros centros» y no cambia el saldo total.',
				[{ label: `${kpis.entregadoN} entregado${kpis.entregadoN === 1 ? '' : 's'}`, valor: formatCurrency(kpis.entregado), total: true }]
			)}
		</div>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class={TARJETA_KPI} tabindex="0" aria-describedby="mc-ayuda-saldo">
			<div class={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${saldoActual >= 0 ? 'bg-blue-100 text-blue-600' : 'bg-red-100 text-red-600'}`}><Wallet size={22} /></div>
			<div class="min-w-0">
				<p class="text-xs font-medium text-slate-500 leading-tight">Saldo Actual</p>
				<p class={`text-2xl font-bold whitespace-nowrap tabular-nums ${saldoActual >= 0 ? 'text-slate-800' : 'text-red-700'}`}>{loading ? '…' : formatCurrency(saldoActual)}</p>
				<p class="text-[11px] text-slate-400 leading-tight">Al {formatDate(hasta || new Date().toISOString().slice(0, 10))}</p>
				<p class="text-[11px] text-slate-500 leading-tight mt-0.5">= {formulaSaldo}</p>
			</div>
			{@render ayuda('mc-ayuda-saldo', 'der', 'Saldo Actual', 'El dinero que queda a la fecha. Se calcula con todos los movimientos hasta la Fecha fin del centro, proyecto o cuenta filtrado. Egresos ya incluye lo entregado a otros centros; además se suma lo recibido de ellos.', lineasSaldo, 'No cambia con los filtros Tipo, Estado, Documento ni Búsqueda: esos solo ocultan filas de la tabla.')}
		</div>
		<!-- Saldo Actual en Dólares — a pedido explícito del usuario, cuadro aparte del Saldo Actual en
		     Soles de arriba (nunca mezclados, ver saldoActualDolares en movimientosCaja.service.ts). -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class={TARJETA_KPI} tabindex="0" aria-describedby="mc-ayuda-dolares">
			<div class={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${saldoActualDolares >= 0 ? 'bg-teal-100 text-teal-600' : 'bg-red-100 text-red-600'}`}><DollarSign size={22} /></div>
			<div class="min-w-0">
				<p class="text-xs font-medium text-slate-500 leading-tight">Saldo Actual en Dólares</p>
				<p class={`text-2xl font-bold whitespace-nowrap tabular-nums ${saldoActualDolares >= 0 ? 'text-slate-800' : 'text-red-700'}`}>{loading ? '…' : `$ ${new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(saldoActualDolares)}`}</p>
				<p class="text-[11px] text-slate-400 leading-tight">Al {formatDate(hasta || new Date().toISOString().slice(0, 10))}</p>
				<p class="text-[11px] text-slate-500 leading-tight mt-0.5">= Mismo cálculo, solo movimientos en dólares</p>
			</div>
			{@render ayuda('mc-ayuda-dolares', 'izq', 'Saldo Actual en Dólares', 'Las transacciones registradas en dólares se suman aparte, con el mismo cálculo que el Saldo Actual, y nunca se mezclan con los soles. Las demás tarjetas son solo en soles.', [])}
		</div>
	</div>

	<!-- Filtros -->
	<div class="bg-white rounded-xl border border-slate-200 p-4 mb-4">
		<div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 items-end">
			<div>
				<!-- Reemplaza al filtro "Cuenta Bancaria" (redundante con el selector prominente del
				     encabezado, que ya controla numeroCuentaBanco) — a pedido explícito del usuario. -->
				<label for="mc-documento-pendiente" class="block text-xs font-medium text-slate-500 mb-1">Documento pendiente</label>
				<SelectConSaldo
					id="mc-documento-pendiente"
					value={documentoPendienteFiltro}
					options={[{ value: '', label: 'Todos' }, { value: 'si', label: 'Sí' }, { value: 'no', label: 'No' }]}
					placeholder="Todos"
					onchange={(v) => (documentoPendienteFiltro = v as typeof documentoPendienteFiltro)}
				/>
			</div>
			<div>
				<label for="mc-tipo" class="block text-xs font-medium text-slate-500 mb-1">Tipo</label>
				<SelectConSaldo
					id="mc-tipo"
					value={tipoFiltro}
					options={[{ value: '', label: 'Todos' }, { value: 'ingreso', label: 'Ingreso' }, { value: 'egreso', label: 'Egreso' }, { value: 'transferencia', label: 'Transferencia interna' }]}
					placeholder="Todos"
					onchange={(v) => (tipoFiltro = v as typeof tipoFiltro)}
				/>
			</div>
			<div>
				<label for="mc-desde" class="block text-xs font-medium text-slate-500 mb-1">Fecha inicio</label>
				<input id="mc-desde" type="date" bind:value={desde} max={hasta || undefined} class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-200" />
			</div>
			<div>
				<label for="mc-hasta" class="block text-xs font-medium text-slate-500 mb-1">Fecha fin</label>
				<input id="mc-hasta" type="date" bind:value={hasta} min={desde || undefined} class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-200" />
			</div>
			<div>
				<label for="mc-centro-costo" class="block text-xs font-medium text-slate-500 mb-1">Proyecto/Servicio</label>
				<SelectConSaldo
					id="mc-centro-costo"
					value={idCentroCosto}
					options={[{ value: '', label: 'Todos' }, ...centroCostoOptions.map((opt) => ({ value: String(opt.value), label: `${opt.label}` }))]}
					placeholder="Todos"
					onchange={(v) => (idCentroCosto = v)}
				/>
			</div>
			<div>
				<label for="mc-estado" class="block text-xs font-medium text-slate-500 mb-1">Estado de aprobación</label>
				<SelectConSaldo
					id="mc-estado"
					value={estadoFiltro}
					options={[{ value: '', label: 'Todos' }, { value: 'aprobado', label: 'Aprobado' }, { value: 'pendiente', label: 'Pendiente' }]}
					placeholder="Todos"
					onchange={(v) => (estadoFiltro = v as typeof estadoFiltro)}
				/>
			</div>
		</div>
		<div class="flex flex-wrap items-end gap-3 mt-3">
			<div class="relative flex-1 min-w-[220px]">
				<label for="mc-buscar" class="block text-xs font-medium text-slate-500 mb-1">Buscar</label>
				<Search size={16} class="absolute left-3 top-[calc(50%+0.5rem)] -translate-y-1/2 text-slate-400" />
				<input
					id="mc-buscar"
					type="text"
					value={searchInput}
					oninput={(e) => onSearchInput((e.target as HTMLInputElement).value)}
					placeholder="Buscar por descripción o N° de documento..."
					class="w-full pl-9 pr-8 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200"
				/>
				{#if searchInput}
					<button type="button" onclick={() => onSearchInput('')} class="absolute right-2 top-[calc(50%+0.5rem)] -translate-y-1/2 text-slate-400 hover:text-slate-600" aria-label="Limpiar búsqueda">
						<X size={14} />
					</button>
				{/if}
			</div>
			<button type="button" onclick={limpiarFiltros} class="flex items-center gap-1.5 px-3 py-2 rounded-lg text-blue-600 text-sm font-medium hover:bg-blue-50" title="Limpiar filtros">
				<RotateCcw size={15} /> Limpiar filtros
			</button>
			<button type="button" onclick={alternarOrden} class="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 text-slate-600 text-sm font-medium hover:bg-slate-50" title="Cambiar el orden por fecha">
				{#if orden === 'asc'}<ArrowUpNarrowWide size={16} /> Más antiguas primero{:else}<ArrowDownWideNarrow size={16} /> Más recientes primero{/if}
			</button>
			<button type="button" onclick={exportarExcel} disabled={exportando} class="flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-slate-600 text-sm font-medium hover:bg-slate-50 disabled:opacity-60">
				<Download size={16} /> {exportando ? 'Exportando…' : 'Exportar'}
			</button>
		</div>
	</div>

	<!-- Filtros de columna estilo Excel — a pedido explícito del usuario, mismo componente/patrón que ya
	     usan Cuentas por Pagar/Cobrar (ColumnFilterBar), aplicado client-side sobre movimientosFilas (ver
	     cumpleColumnFilters/movimientosFiltrados más arriba). -->
	<ColumnFilterBar fields={REPORT_FIELDS} bind:filters={columnFilters} onChange={onColumnFiltersChange} />

	<!-- Tabla / Tarjetas -->
	<div class="bg-white rounded-xl border border-slate-200 overflow-hidden">
		<div class="overflow-x-auto">
			<ResponsiveDataView items={filasPagina} keyField="id_transaccion" colspan={11} emptyMessage={loading ? 'Cargando...' : 'Sin movimientos que coincidan con los filtros.'}>
				{#snippet header()}
					<th class="text-left px-3 py-3.5 font-semibold text-slate-600 whitespace-nowrap">Código</th>
					<th class="text-left px-3 py-3.5 font-semibold text-slate-600 whitespace-nowrap">Fecha</th>
					<th class="text-left px-3 py-3.5 font-semibold text-slate-600 whitespace-nowrap">Tipo</th>
					<th class="text-left px-3 py-3.5 font-semibold text-slate-600">Concepto</th>
					<th class="text-left px-3 py-3.5 font-semibold text-slate-600 whitespace-nowrap align-top">
						Centro de Costo
						<!-- Barrita ÚNICA para toda la columna (ver registrarFilaCentroCosto/onMasterScrollCentroCosto
						     más arriba) — vive acá porque el ancho de un <th> siempre coincide exacto con el de su
						     columna, sin necesitar medir nada a mano. Arrastrarla mueve las 8 filas a la vez. -->
						<div
							bind:this={masterScrollCentroCostoEl}
							onscroll={onMasterScrollCentroCosto}
							class="mt-1.5 max-w-[300px] h-2 overflow-x-auto scroll-fino"
							title="Desliza para ver el Centro de Costo completo de cada fila"
						>
							<div style={`width:${ANCHO_MAX_CENTRO_COSTO}px; height:1px;`}></div>
						</div>
					</th>
					<th class="text-left px-3 py-3.5 font-semibold text-slate-600 whitespace-nowrap">Método de Pago</th>
					<th class="text-right px-3 py-3.5 font-semibold text-slate-600 whitespace-nowrap">Monto</th>
					<th class="text-right px-3 py-3.5 font-semibold text-slate-600 whitespace-nowrap">Saldo Acumulado</th>
					<th class="text-left px-3 py-3.5 font-semibold text-slate-600 whitespace-nowrap">Estado de aprobación</th>
					<th class="text-left px-3 py-3.5 font-semibold text-slate-600 whitespace-nowrap">Documento pendiente</th>
					<th class="text-right px-3 py-3.5 font-semibold text-slate-600 whitespace-nowrap">Ver</th>
				{/snippet}
				{#snippet row(fila)}
					{@const medioPago = medioPagoDe(fila)}
					<td class="px-3 py-3.5 whitespace-nowrap font-mono text-xs text-slate-500">{fila.codigo}</td>
					<td class="px-3 py-3.5 whitespace-nowrap">{formatDate(fila.fecha)}</td>
					<td class="px-3 py-3.5 whitespace-nowrap">
						<span class={`inline-block px-2.5 py-1 rounded-full text-[11px] font-medium ${TIPO_MOVIMIENTO_BADGE[fila.tipo] ?? 'bg-slate-100 text-slate-600'}`}>
							{TIPO_MOVIMIENTO_LABEL[fila.tipo] ?? fila.tipo}
						</span>
					</td>
					<td class="px-3 py-3.5 max-w-[220px] truncate">{fila.concepto}</td>
					<td class="px-3 py-3.5 text-slate-700">
						<!-- Sin barrita propia (a pedido explícito del usuario: 8 barritas repetidas, una por
						     fila, se veían "cargadas") — la única barrita vive en el encabezado de la columna y
						     mueve el scroll de todas las filas a la vez, ver registrarFilaCentroCosto. -->
						<div class="max-w-[300px] overflow-x-hidden whitespace-nowrap" use:registrarFilaCentroCosto>
							{fila.centroCostoOrigenLabel} → {fila.centroCostoDestinoLabel}
						</div>
					</td>
					<td class="px-3 py-3.5 whitespace-nowrap">
						{#if medioPago}
							{@const MedioPagoIcon = MEDIO_PAGO_ICON[medioPago] ?? Wallet}
							<span class={`inline-flex items-center gap-1.5 ${MEDIO_PAGO_COLOR[medioPago] ?? 'text-slate-500'}`}>
								<MedioPagoIcon size={14} />
								<span class="text-slate-700">{medioPago}</span>
							</span>
						{:else}
							—
						{/if}
					</td>
					<td class="px-3 py-3.5 text-right whitespace-nowrap font-semibold">
						{#if fila.efecto < 0}
							<span class="text-red-700">-{formatMontoFila(montoMovimiento(fila), fila)}</span>
						{:else if fila.efecto > 0}
							<span class="text-emerald-700">+{formatMontoFila(montoMovimiento(fila), fila)}</span>
						{:else}
							<span class="text-slate-500" title="No cambia el saldo de lo filtrado">{formatMontoFila(montoMovimiento(fila), fila)}</span>
						{/if}
					</td>
					<td class={`px-3 py-3.5 text-right whitespace-nowrap ${fila.saldoAcumulado >= 0 ? 'text-slate-700' : 'text-red-700'}`}>{formatMontoFila(fila.saldoAcumulado, fila)}</td>
					<td class="px-3 py-3.5 whitespace-nowrap">
						<span class={`inline-block px-2.5 py-1 rounded-full text-[11px] font-medium ${fila.aprobado ? 'bg-emerald-100 text-emerald-700' : 'bg-orange-100 text-orange-700'}`}>
							{fila.aprobado ? 'Aprobado' : 'Pendiente'}
						</span>
					</td>
					<td class="px-3 py-3.5 whitespace-nowrap">
						<span class={`inline-block px-2.5 py-1 rounded-full text-[11px] font-medium ${fila.raw?.documento_pendiente === 'si' ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-slate-600'}`}>
							{fila.raw?.documento_pendiente === 'si' ? 'Sí' : 'No'}
						</span>
					</td>
					<td class="px-3 py-3.5 text-right whitespace-nowrap">
						{#if fila.raw}
							<button type="button" onclick={() => verTransaccion(fila)} class="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600" title="Ver transacción" aria-label="Ver transacción">
								<Eye size={16} />
							</button>
						{/if}
					</td>
				{/snippet}
				{#snippet card(fila)}
					{@const medioPago = medioPagoDe(fila)}
					<div class="flex items-start justify-between gap-3 mb-2">
						<div class="min-w-0">
							<span class={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${TIPO_MOVIMIENTO_BADGE[fila.tipo] ?? 'bg-slate-100 text-slate-600'}`}>
								{TIPO_MOVIMIENTO_LABEL[fila.tipo] ?? fila.tipo}
							</span>
							<div class="font-semibold text-slate-800 truncate mt-1">{fila.centroCostoOrigenLabel} → {fila.centroCostoDestinoLabel}</div>
							<div class="text-[11px] text-slate-400 truncate">{fila.concepto}</div>
						</div>
						<div class="text-right shrink-0">
							{#if fila.efecto < 0}
								<div class="font-bold text-red-700">-{formatMontoFila(montoMovimiento(fila), fila)}</div>
							{:else if fila.efecto > 0}
								<div class="font-bold text-emerald-700">+{formatMontoFila(montoMovimiento(fila), fila)}</div>
							{:else}
								<div class="font-bold text-slate-500">{formatMontoFila(montoMovimiento(fila), fila)}</div>
							{/if}
							<div class="text-[11px] text-slate-400">{formatDate(fila.fecha)}</div>
						</div>
					</div>
					<div class="grid grid-cols-2 gap-x-3 gap-y-1 text-xs mb-1">
						<span class="text-slate-400">Método de Pago</span>
						<span class="text-right text-slate-700">{medioPago ?? '—'}</span>
						<span class="text-slate-400">Saldo Acumulado</span>
						<span class={`text-right ${fila.saldoAcumulado >= 0 ? 'text-slate-700' : 'text-red-700'}`}>{formatMontoFila(fila.saldoAcumulado, fila)}</span>
						<span class="text-slate-400">Estado de aprobación</span>
						<span class="text-right">
							<span class={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${fila.aprobado ? 'bg-emerald-100 text-emerald-700' : 'bg-orange-100 text-orange-700'}`}>
								{fila.aprobado ? 'Aprobado' : 'Pendiente'}
							</span>
						</span>
						<span class="text-slate-400">Documento pendiente</span>
						<span class="text-right">
							<span class={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${fila.raw?.documento_pendiente === 'si' ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-slate-600'}`}>
								{fila.raw?.documento_pendiente === 'si' ? 'Sí' : 'No'}
							</span>
						</span>
					</div>
					{#if fila.raw}
						<button type="button" onclick={() => verTransaccion(fila)} class="mt-2 flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline">
							<Eye size={14} /> Ver transacción
						</button>
					{/if}
				{/snippet}
			</ResponsiveDataView>
		</div>

		<div class="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-sm text-slate-500">
			<span>
				Mostrando {movimientosFiltrados.length === 0 ? 0 : (pageNum - 1) * PAGE_SIZE + 1} a {Math.min(pageNum * PAGE_SIZE, movimientosFiltrados.length)} de {movimientosFiltrados.length} registros
			</span>
			<div class="flex items-center gap-2">
				<button type="button" onclick={() => goToPage(pageNum - 1)} disabled={pageNum <= 1} class="px-3 py-1.5 rounded-lg border border-slate-300 disabled:opacity-40 hover:bg-slate-50">Anterior</button>
				{#each Array(totalPages) as _, i}
					{#if i + 1 === pageNum || i === 0 || i === totalPages - 1 || Math.abs(i + 1 - pageNum) <= 1}
						<button
							type="button"
							onclick={() => goToPage(i + 1)}
							class={`w-8 h-8 rounded-lg text-xs font-medium ${pageNum === i + 1 ? 'bg-[#0f3b5e] text-white' : 'border border-slate-300 hover:bg-slate-50'}`}
						>
							{i + 1}
						</button>
					{:else if Math.abs(i + 1 - pageNum) === 2}
						<span class="text-slate-400">…</span>
					{/if}
				{/each}
				<button type="button" onclick={() => goToPage(pageNum + 1)} disabled={pageNum >= totalPages} class="px-3 py-1.5 rounded-lg border border-slate-300 disabled:opacity-40 hover:bg-slate-50">Siguiente</button>
			</div>
		</div>
	</div>
</div>

<TransaccionModal
	open={viewModalOpen}
	mode="edit"
	transaccion={viewingTransaccion}
	dynamicOptions={viewDynamicOptions}
	forceReadOnly
	onClose={closeViewModal}
	onSaved={() => {}}
/>

<style>
	/* Barrita de scroll fina para la celda "Centro de Costo" (ver arriba) — más discreta que la barra de
	   scroll por defecto del navegador, para que no domine visualmente una celda tan angosta. */
	.scroll-fino {
		scrollbar-width: thin;
		scrollbar-color: #cbd5e1 transparent;
	}
	.scroll-fino::-webkit-scrollbar {
		height: 5px;
	}
	.scroll-fino::-webkit-scrollbar-track {
		background: transparent;
	}
	.scroll-fino::-webkit-scrollbar-thumb {
		background-color: #cbd5e1;
		border-radius: 9999px;
	}
</style>
