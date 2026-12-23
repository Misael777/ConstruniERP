<script lang="ts">
	// Campanita de notificaciones — antes un botón 100% decorativo (punto rojo hardcodeado, sin
	// backend). Ahora tiene dos modos:
	//  - Admin: ve TODAS las solicitudes de aprobación pendientes (ver aprobaciones.service.ts) y
	//    puede aprobarlas/rechazarlas.
	//  - No-admin (solicitante): ve SUS PROPIAS solicitudes (cualquier estado) para saber si siguen
	//    pendientes o si un admin ya las aprobó/rechazó — sin botones de acción, es solo informativo.
	import { onMount, onDestroy } from 'svelte';
	import type { RealtimeChannel } from '@supabase/supabase-js';
	import { supabase } from '$lib/supabaseClient';
	import { confirmar } from '$lib/stores/confirmDialog.svelte';
	import { isAdmin, hasPermiso, permisosState, esDeveloper } from '$lib/stores/permisos.svelte';
	import {
		getSolicitudesPendientes,
		getSolicitudesResueltas,
		getMisSolicitudes,
		getAvisosInformativos,
		marcarSolicitudesVistas,
		marcarAvisosVistos,
		getEstadosNotificados,
		marcarNotificaciones,
		aprobarSolicitud,
		rechazarSolicitud,
		type SolicitudAprobacion,
		type EstadoSolicitud,
		type CategoriaSolicitud,
		CATEGORIAS_SOLICITUD,
		categoriaSolicitud,
		permisoAprobar
	} from '$lib/modules/aprobaciones/services/aprobaciones.service';
	import { sendNotificacionNativa, ensureNotificacionPermission } from '$lib/modules/aprobaciones/services/notificacionNativa';
	import { guardarArchivoBinario } from '$lib/shared/saveFile';
	import { crearDetectorDeNovedades } from '$lib/shared/sonido';
	// Módulo de Tickets (ver Documentacion/PlanModuloTicketsYReleases.md) — a pedido explícito del
	// usuario: los tickets nuevos deben avisar al rol developer. Se agrega como una sección
	// INDEPENDIENTE dentro de esta misma campanita (propio estado, propio canal Realtime), sin tocar
	// nada del mecanismo de solicitud_aprobacion de arriba — evita el riesgo de mezclar el bookkeeping
	// de "visto" de ambos sistemas, que no comparten esquema. Simplificación consciente: a diferencia
	// de arriba, esta sección no distingue "ya visto"/"no visto" ítem por ítem — solo agrupa por
	// estado, suficiente para que developer/admin y el reportante SEPAN que hay algo pendiente sin
	// tener que abrir el módulo de Tickets a cada rato.
	import { getTicketsDeveloper, getMisTickets, type Ticket } from '$lib/modules/tickets/services/tickets.service';

	// A pedido del usuario ("casi en tiempo real, sin saturar"): el mecanismo PRINCIPAL ya no es
	// polling — es una suscripción de Supabase Realtime (websocket) a solicitud_aprobacion (ver
	// solicitud_aprobacion_realtime_migration.sql, hay que habilitarla en la BD). Apenas se
	// inserta/actualiza una fila, TODOS los clientes conectados se enteran al instante y disparan
	// cargar(). El polling de acá abajo queda solo como RESPALDO cada POLL_INTERVAL_MS por si el
	// websocket se cae (red inestable, dispositivo dormido, etc.) — por eso el intervalo puede ser
	// largo, ya no es lo que hace el trabajo pesado.
	const POLL_INTERVAL_MS = 60000;

	let solicitudesAdmin = $state<SolicitudAprobacion[]>([]);
	// A pedido del usuario: una vez que CUALQUIER admin aprueba/rechaza, el resto debe seguir viendo
	// el resultado (y quién lo resolvió) — de solo lectura, sin botones, esos son exclusivos de las
	// pendientes de arriba.
	let resueltas = $state<SolicitudAprobacion[]>([]);
	let misSolicitudes = $state<SolicitudAprobacion[]>([]);
	// Ticket #99: para quien no es administrador — filtro por estado (empieza en "Pendientes", lo que espera
	// aprobación) y buscador de texto; las pendientes van siempre primero.
	let filtroEstadoMias = $state<'pendiente' | 'aprobado' | 'rechazado' | 'todas'>('pendiente');
	let busquedaMias = $state('');
	const conteoMias = $derived({
		pendiente: misSolicitudes.filter((s) => s.estado === 'pendiente').length,
		aprobado: misSolicitudes.filter((s) => s.estado === 'aprobado').length,
		rechazado: misSolicitudes.filter((s) => s.estado === 'rechazado').length,
		todas: misSolicitudes.length
	});
	// Ticket #131 (rechazado 24/11/2026: "para los demás usuarios que no son administrador no hay"): las mismas
	// pestañas por categoría también en "Mis solicitudes".
	let categoriaMias = $state<'todas' | CategoriaSolicitud>('todas');
	const conteoCategoriaMias = (c: 'todas' | CategoriaSolicitud) =>
		misSolicitudes.filter((s) => (filtroEstadoMias === 'todas' || s.estado === filtroEstadoMias) && (c === 'todas' || categoriaSolicitud(s) === c)).length;
	const misSolicitudesFiltradas = $derived.by(() => {
		const q = busquedaMias.trim().toLowerCase();
		return misSolicitudes
			.filter((s) => filtroEstadoMias === 'todas' || s.estado === filtroEstadoMias)
			.filter((s) => categoriaMias === 'todas' || categoriaSolicitud(s) === categoriaMias)
			.filter((s) => !q || [s.descripcion_entidad, etiquetaEntidad(s.tipo_entidad), etiquetaAccion(s.tipo_accion), descripcionAccion(s), s.resuelto_por].filter(Boolean).join(' ').toLowerCase().includes(q))
			.sort((a, b) => (a.estado === 'pendiente') === (b.estado === 'pendiente') ? (a.created_at < b.created_at ? 1 : -1) : a.estado === 'pendiente' ? -1 : 1);
	});
	// Ticket #99 (rechazado: faltaba en la vista del administrador) — mismo buscador y filtro por estado, en la
	// cabecera del panel. "Pendientes" filtra las por aprobar; "Aprobadas"/"Rechazadas", las resueltas.
	let filtroEstadoAdmin = $state<'todas' | 'pendiente' | 'aprobado' | 'rechazado'>('todas');
	let busquedaAdmin = $state('');
	// Ticket #131: pestañas por categoría (Finanzas, Ventas, Proyectos, Comercial) y permiso de aprobación por
	// categoría en Roles y Permisos (aprobar_solicitudes_<categoría>). El administrador ve y aprueba todas.
	let categoriaAdmin = $state<'todas' | CategoriaSolicitud>('todas');
	const puedeAprobarCategoria = (c: CategoriaSolicitud) => isAdmin() || hasPermiso(permisoAprobar(c));
	const esAprobador = () => isAdmin() || CATEGORIAS_SOLICITUD.some((c) => hasPermiso(permisoAprobar(c.id)));
	const categoriasVisibles = $derived(CATEGORIAS_SOLICITUD.filter((c) => puedeAprobarCategoria(c.id)));
	const deMisCategorias = (s: SolicitudAprobacion) => puedeAprobarCategoria(categoriaSolicitud(s));
	const pendientesAprobables = $derived(solicitudesAdmin.filter(deMisCategorias));
	const conteoCategoria = (c: CategoriaSolicitud) => pendientesAprobables.filter((s) => categoriaSolicitud(s) === c).length;
	function coincideBusqueda(s: SolicitudAprobacion, q: string): boolean {
		if (!deMisCategorias(s)) return false;
		if (categoriaAdmin !== 'todas' && categoriaSolicitud(s) !== categoriaAdmin) return false;
		return !q || [s.descripcion_entidad, etiquetaEntidad(s.tipo_entidad), etiquetaAccion(s.tipo_accion), descripcionAccion(s), s.solicitado_por, s.resuelto_por].filter(Boolean).join(' ').toLowerCase().includes(q);
	}
	const pendientesAdminFiltradas = $derived.by(() => {
		const q = busquedaAdmin.trim().toLowerCase();
		return filtroEstadoAdmin === 'todas' || filtroEstadoAdmin === 'pendiente' ? solicitudesAdmin.filter((s) => coincideBusqueda(s, q)) : [];
	});
	const gruposPendientes = $derived(
		CATEGORIAS_SOLICITUD.map((c) => ({ ...c, items: pendientesAdminFiltradas.filter((s) => categoriaSolicitud(s) === c.id) })).filter((g) => g.items.length)
	);
	const resueltasFiltradas = $derived.by(() => {
		const q = busquedaAdmin.trim().toLowerCase();
		if (filtroEstadoAdmin === 'pendiente') return [];
		return resueltas.filter((s) => (filtroEstadoAdmin === 'todas' || s.estado === filtroEstadoAdmin) && coincideBusqueda(s, q));
	});
	const avisosFiltrados = $derived.by(() => {
		const q = busquedaAdmin.trim().toLowerCase();
		return filtroEstadoAdmin === 'todas' ? avisos.filter((a) => coincideBusqueda(a, q)) : [];
	});
	const hayFiltroAdmin = $derived(filtroEstadoAdmin !== 'todas' || busquedaAdmin.trim() !== '' || categoriaAdmin !== 'todas');

	// Avisos informativos para el admin: ventas cerradas directo por su asesor, sin pasar por
	// aprobación (a pedido del usuario) — de solo lectura, sin Aprobar/Rechazar.
	let avisos = $state<SolicitudAprobacion[]>([]);

	// Módulo de Tickets — ver import de arriba. ticketsPendientes: para developer/admin, lo que
	// necesita su atención (recién reportado o ya resuelto y esperando aprobación). misTicketsAbiertos:
	// para cualquier otro usuario, sus propios tickets que todavía no llegaron a 'cerrado'.
	let ticketsPendientes = $state<Ticket[]>([]);
	let misTicketsAbiertos = $state<Ticket[]>([]);
	let ticketRealtimeChannel: RealtimeChannel | null = null;

	async function cargarTickets() {
		try {
			if (hasPermiso('ver_soporte_developer')) {
				const todos = await getTicketsDeveloper(supabase);
				ticketsPendientes = todos.filter((t) => t.estado === 'abierto' || t.estado === 'resuelto');
			} else {
				const mios = await getMisTickets(supabase);
				misTicketsAbiertos = mios.filter((t) => t.estado !== 'cerrado');
			}
		} catch (err) {
			console.warn('[NotificacionesBell] No se pudieron cargar los tickets:', err);
		}
	}

	let isLoading = $state(false);
	let isOpen = $state(false);
	let processingId = $state<number | null>(null);
	let errorMsg = $state('');

	let audioCtx: AudioContext | null = null;
	let pollIntervalId: ReturnType<typeof setInterval> | null = null;
	let realtimeChannel: RealtimeChannel | null = null;
	// Evita polls superpuestos: si un poll tarda más de POLL_INTERVAL_MS (red lenta, el dispositivo
	// estuvo dormido y el timer se atrasó, etc.), el siguiente tick de setInterval podía arrancar
	// antes de que el anterior terminara. Con este guard, un tick que llega mientras el anterior sigue
	// en curso simplemente se salta (el siguiente tick, unos segundos después, ya encuentra todo al día).
	let isCargando = false;

	/** Chime corto de dos tonos generado con Web Audio (sin archivo externo — funciona igual en la
	 * app web y empaquetada en Tauri). Los navegadores suspenden el AudioContext hasta que hay algún
	 * gesto del usuario en la página; en un ERP donde el admin está navegando/haciendo clic
	 * constantemente esto no es un problema real, así que no se agrega un flujo de fallback. */
	function playChime() {
		try {
			audioCtx ??= new (window.AudioContext || (window as any).webkitAudioContext)();
			if (audioCtx.state === 'suspended') audioCtx.resume();
			const ctx = audioCtx;
			const now = ctx.currentTime;
			[880, 1320].forEach((freq, i) => {
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				osc.type = 'sine';
				osc.frequency.value = freq;
				const start = now + i * 0.12;
				gain.gain.setValueAtTime(0, start);
				gain.gain.linearRampToValueAtTime(0.2, start + 0.02);
				gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
				osc.connect(gain);
				gain.connect(ctx.destination);
				osc.start(start);
				osc.stop(start + 0.3);
			});
		} catch (err) {
			console.warn('[NotificacionesBell] No se pudo reproducir el sonido de notificación:', err);
		}
	}

	// Etiquetas legibles para los campos de payload_cambios (cliente + proyecto) — a pedido del usuario,
	// para que la tarjeta de una solicitud 'editar' muestre "Teléfono: ..." en vez de "telefono: ...".
	// Un campo sin entrada acá simplemente muestra su nombre de columna tal cual (fallback razonable).
	const ETIQUETAS_CAMPO: Record<string, string> = {
		tip_persona: 'Tipo de persona',
		nombre: 'Nombre',
		tipo_doc: 'Tipo de documento',
		num_documento: 'N° de documento',
		direccion: 'Dirección',
		telefono: 'Teléfono',
		email: 'Email',
		id_cliente: 'Cliente',
		nombre_proyecto: 'Código del proyecto',
		fecha_inicio_plan: 'Fecha de inicio',
		precio_venta: 'Precio de venta',
		comision_asesor: 'Comisión asesor',
		responsable: 'Responsable',
		tip_proyecto: 'Tipo de proyecto',
		estado_predio: 'Estado del predio',
		tipo_edifica: 'Tipo de edificación',
		tipo_edificacion2: 'Tipo de edificación (2)',
		nro_pisos: 'N° de pisos',
		tipo_obra: 'Tipo de obra',
		tipo_tramite: 'Tipo de trámite',
		tipo_intervencion: 'Tipo de intervención',
		tipo_edificacion_obra: 'Tipo de edificación (obra)',
		mes_obra: 'Mes',
		anio_obra: 'Año',
		distrito: 'Distrito',
		provincia: 'Provincia',
		departamento: 'Departamento',
		costo_estima: 'Costo estimado',
		tipo_venta: 'Tipo de venta',
		ubicacion: 'Ubicación',
		direccion_predio: 'Dirección del predio',
		descripcion: 'Observaciones'
	};
	function etiquetaCampo(campo: string): string {
		return ETIQUETAS_CAMPO[campo] || campo;
	}

	function formatValor(valor: unknown): string {
		if (valor === null || valor === undefined || valor === '') return '(vacío)';
		return typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
	}

	/** true si `campo` realmente cambió respecto a payload_anterior — false tanto si es igual como si no
	 * hay snapshot anterior disponible (solicitudes creadas antes de esta columna). Normaliza
	 * null/undefined/'' a la misma cosa para no marcar como "cambio" un campo que solo pasó de null a
	 * cadena vacía o viceversa. */
	function campoCambio(s: SolicitudAprobacion, campo: string, valorNuevo: unknown): boolean {
		if (!s.payload_anterior || !(campo in s.payload_anterior)) return false;
		const anterior = s.payload_anterior[campo];
		const norm = (v: unknown) => (v === null || v === undefined ? '' : String(v));
		return norm(anterior) !== norm(valorNuevo);
	}

	function etiquetaAccion(tipo: SolicitudAprobacion['tipo_accion']) {
		if (tipo === 'eliminar') return 'Eliminar';
		if (tipo === 'cerrar_venta') return 'Cerrar venta';
		if (tipo === 'exportar') return 'Exportar';
		if (tipo === 'quitar_aprobacion') return 'Quitar aprobación';
		if (tipo === 'crear') return 'Nuevo';
		return 'Editar';
	}

	function etiquetaEntidad(tipo: SolicitudAprobacion['tipo_entidad']) {
		if (tipo === 'cliente') return 'Cliente';
		if (tipo === 'exportacion') return 'Exportación';
		if (tipo === 'transaccion') return 'Transacción';
		if (tipo === 'proveedor') return 'Proveedor';
		return 'Venta';
	}

	function etiquetaEstado(estado: EstadoSolicitud) {
		if (estado === 'aprobado') return 'Aprobado';
		if (estado === 'rechazado') return 'Rechazado';
		return 'Pendiente';
	}

	function claseEstado(estado: EstadoSolicitud) {
		if (estado === 'aprobado') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
		if (estado === 'rechazado') return 'bg-rose-50 text-rose-700 border-rose-200';
		return 'bg-amber-50 text-amber-700 border-amber-200';
	}

	function fmtFecha(value: string) {
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return '—';
		return date.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
	}

	/** Texto del sonido/toast nativo — distinto según a quién le llega el aviso. Del lado admin incluye
	 * QUIÉN pide y QUÉ pide (a pedido del usuario — antes solo decía la acción, sin el solicitante).
	 * También cubre estado 'pendiente' del lado solicitante: con la detección de flanco (ver
	 * cargarMias), la primera vez que ve su propia solicitud también cuenta como "cambio de estado". */
	function descripcionNotificacion(s: SolicitudAprobacion, paraAdmin: boolean): string {
		const resultadoTexto = (estado: SolicitudAprobacion['estado']) =>
			estado === 'pendiente' ? 'registrada, en espera de aprobación' : estado === 'aprobado' ? 'aprobada' : 'rechazada';
		const solicitante = s.solicitado_por || 'Un usuario';

		if (s.tipo_accion === 'exportar') {
			// descripcion_entidad ya trae "Exportación de ventas"/"Exportación de clientes" (fijado al
			// crear la solicitud) — se reusa acá en vez de hardcodear un solo módulo.
			const que = (s.descripcion_entidad || 'Exportación de datos').toLowerCase();
			if (paraAdmin) return `${solicitante} solicita una ${que}.`;
			return `Tu solicitud de ${que} fue ${resultadoTexto(s.estado)}.`;
		}
		const entidad = etiquetaEntidad(s.tipo_entidad).toLowerCase();
		const accion = etiquetaAccion(s.tipo_accion).toLowerCase();
		const nombre = s.descripcion_entidad || `#${s.id_entidad}`;
		if (s.tipo_accion === 'crear') {
			if (paraAdmin) return `${solicitante} registró el ${entidad} "${nombre}" desde Transacciones. Revísalo.`;
			return `El ${entidad} "${nombre}" que registraste fue ${s.estado === 'pendiente' ? 'enviado a revisión' : s.estado === 'aprobado' ? 'aprobado' : 'rechazado y dado de baja'}.`;
		}
		if (paraAdmin) return `${solicitante} solicita ${accion} ${entidad} "${nombre}".`;
		return `Tu solicitud para ${accion} ${entidad} "${nombre}" fue ${resultadoTexto(s.estado)}.`;
	}

	/** Texto del sonido/toast nativo para un aviso informativo de cierre de venta (ver avisos). */
	function descripcionAviso(s: SolicitudAprobacion): string {
		const nombre = s.descripcion_entidad || `#${s.id_entidad}`;
		return `${s.solicitado_por || 'Un asesor'} cerró la venta "${nombre}".`;
	}

	/** Descripción legible de QUÉ se está pidiendo, para mostrar dentro de cada tarjeta (a pedido
	 * del usuario — antes solo se veían los badges de tipo/acción, sin una frase clara). */
	function descripcionAccion(s: SolicitudAprobacion): string {
		if (s.tipo_accion === 'exportar') return `${s.descripcion_entidad || 'Exportación de datos'} a un archivo Excel descargable.`;
		if (s.tipo_accion === 'crear') {
			const ruc = (s.payload_cambios as any)?.ruc;
			return `Registrado desde Transacciones${ruc ? ` (RUC ${ruc})` : ''}. Apruébalo si los datos son correctos; si lo rechazas, se da de baja.`;
		}
		const entidad = etiquetaEntidad(s.tipo_entidad).toLowerCase();
		const accion = etiquetaAccion(s.tipo_accion).toLowerCase();
		const nombre = s.descripcion_entidad || `#${s.id_entidad}`;
		return `${accion.charAt(0).toUpperCase()}${accion.slice(1)} ${entidad} "${nombre}".`;
	}

	/** Dispara la descarga de un archivo generado y guardado en payload_cambios de una solicitud de
	 * exportación ya aprobada (ver aprobarSolicitud en aprobaciones.service.ts) — genérico: no sabe
	 * nada de Ventas puntualmente, cualquier módulo futuro que guarde archivoContenido/archivoNombre
	 * en el payload de su solicitud de exportación aprobada funciona igual acá, sin tocar la campanita. */
	async function descargarArchivoSolicitud(s: SolicitudAprobacion) {
		// A pedido del usuario: las exportaciones pasaron de CSV a Excel real — el contenido guardado en
		// payload_cambios ahora es el .xlsx codificado en base64 (ver ventasExport/clientesExport
		// .service.ts), no texto plano, así que se decodifica con guardarArchivoBinario.
		const contenido = s.payload_cambios?.archivoContenido as string | undefined;
		const nombre = (s.payload_cambios?.archivoNombre as string | undefined) || 'archivo.xlsx';
		const mime = (s.payload_cambios?.archivoMime as string | undefined) || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
		if (!contenido) return;
		try {
			await guardarArchivoBinario(contenido, nombre, mime);
		} catch (err) {
			console.error('[NotificacionesBell] No se pudo guardar el archivo descargado:', err);
		}
	}

	/** Log con hora local (hh:mm:ss) para poder ubicar cada poll en la consola — a pedido del
	 * usuario, para diagnosticar por qué las notificaciones seguían repitiéndose. */
	function logNotif(msg: string, data?: unknown) {
		const hora = new Date().toLocaleTimeString('es-PE', { hour12: false });
		if (data !== undefined) console.log(`[NotificacionesBell ${hora}] ${msg}`, data);
		else console.log(`[NotificacionesBell ${hora}] ${msg}`);
	}

	async function cargarAdmin() {
		isLoading = true;
		try {
			logNotif('--- poll admin: consultando pendientes + resueltas + avisos ---');
			const [nuevas, nuevasResueltas, nuevosAvisos] = await Promise.all([
				getSolicitudesPendientes(supabase),
				getSolicitudesResueltas(supabase),
				getAvisosInformativos(supabase)
			]);
			logNotif(`Respuesta: ${nuevas.length} pendiente(s), ${nuevosAvisos.length} aviso(s)`, {
				pendientesIds: nuevas.map((s) => s.id_solicitud),
				avisosIds: nuevosAvisos.map((a) => a.id_solicitud)
			});

			// Flanco de subida por USUARIO: getEstadosNotificados trae, para el admin actual, el último
			// estado por el que YA fue notificado de cada fila (tabla solicitud_notificacion — una fila
			// por usuario, no compartida entre admins). Si el estado actual no coincide (incluido nunca
			// haber sido notificado), corresponde notificar de nuevo.
			const todasIds = [...nuevas.map((s) => s.id_solicitud), ...nuevosAvisos.map((a) => a.id_solicitud)];
			const estadosNotificados = await getEstadosNotificados(supabase, todasIds);

			const pendientesParaNotificar = nuevas.filter((s) => estadosNotificados.get(s.id_solicitud) !== s.estado);
			const avisosParaNotificar = nuevosAvisos.filter((a) => estadosNotificados.get(a.id_solicitud) !== a.estado);
			logNotif(`Flanco detectado en: ${pendientesParaNotificar.length} pendiente(s), ${avisosParaNotificar.length} aviso(s)`, {
				pendientesIds: pendientesParaNotificar.map((s) => s.id_solicitud),
				avisosIds: avisosParaNotificar.map((a) => a.id_solicitud)
			});
			if (pendientesParaNotificar.length > 0 || avisosParaNotificar.length > 0) {
				logNotif('>>> SONANDO chime + notificación nativa <<<');
				playChime();
				for (const s of pendientesParaNotificar) sendNotificacionNativa('Construni ERP', descripcionNotificacion(s, true));
				for (const a of avisosParaNotificar) sendNotificacionNativa('Construni ERP', descripcionAviso(a));
				const items = [
					...pendientesParaNotificar.map((s) => ({ idSolicitud: s.id_solicitud, estado: s.estado })),
					...avisosParaNotificar.map((a) => ({ idSolicitud: a.id_solicitud, estado: a.estado }))
				];
				const marcarResult = await marcarNotificaciones(supabase, items);
				if (!marcarResult.success) {
					console.error('[NotificacionesBell] No se pudo registrar la notificación:', marcarResult.message);
				}
			} else {
				logNotif('Sin novedades — no suena.');
			}

			solicitudesAdmin = nuevas;
			resueltas = nuevasResueltas;
			avisos = nuevosAvisos;
		} catch (err) {
			console.error('[NotificacionesBell] Error cargando solicitudes pendientes:', err);
		} finally {
			isLoading = false;
		}
	}

	async function cargarMias() {
		isLoading = true;
		try {
			logNotif('--- poll solicitante: consultando mis solicitudes ---');
			const nuevas = await getMisSolicitudes(supabase);
			logNotif(`Respuesta: ${nuevas.length} solicitud(es) mía(s)`, {
				ids: nuevas.map((s) => `${s.id_solicitud}:${s.estado}`)
			});

			// Mismo flanco de subida que en cargarAdmin, pero acá mirando TODOS los estados (incluido
			// 'pendiente' — ver descripcionNotificacion) porque cualquier cambio de estado de una
			// solicitud propia debe volver a avisar, no solo la resolución final.
			const estadosNotificados = await getEstadosNotificados(supabase, nuevas.map((s) => s.id_solicitud));
			const paraNotificar = nuevas.filter((s) => estadosNotificados.get(s.id_solicitud) !== s.estado);
			logNotif(`Flanco detectado en ${paraNotificar.length} solicitud(es)`, {
				ids: paraNotificar.map((s) => `${s.id_solicitud}:${s.estado}`)
			});
			if (paraNotificar.length > 0) {
				logNotif('>>> SONANDO chime + notificación nativa <<<');
				playChime();
				for (const s of paraNotificar) sendNotificacionNativa('Construni ERP', descripcionNotificacion(s, false));
				const marcarResult = await marcarNotificaciones(supabase, paraNotificar.map((s) => ({ idSolicitud: s.id_solicitud, estado: s.estado })));
				if (!marcarResult.success) {
					console.error('[NotificacionesBell] No se pudo registrar la notificación:', marcarResult.message);
				}
			} else {
				logNotif('Sin novedades — no suena.');
			}

			misSolicitudes = nuevas;
		} catch (err) {
			console.error('[NotificacionesBell] Error cargando mis solicitudes:', err);
		} finally {
			isLoading = false;
		}
	}

	async function cargar() {
		if (isCargando) {
			logNotif('Poll salteado — el anterior todavía no terminó (evita duplicados por solapamiento).');
			return;
		}
		isCargando = true;
		try {
			if (esAprobador()) await cargarAdmin();
			else await cargarMias();
			await cargarTickets();
			cargaInicialHecha = true;
		} finally {
			isCargando = false;
		}
	}

	// Ticket #130: suena cuando llega algo nuevo a la campana (el número sube), no en la primera carga.
	let cargaInicialHecha = $state(false);
	// Ticket #153: las aprobaciones (por aprobar, o la respuesta a mi solicitud) suenan con su propio sonido.
	const detectarNovedad = crearDetectorDeNovedades('aprobacion');
	$effect(() => {
		if (cargaInicialHecha) detectarNovedad(badgeCount);
	});

	onMount(() => {
		logNotif(`Campanita montada — suscribiendo a Realtime + polling de respaldo cada ${POLL_INTERVAL_MS / 1000}s.`);
		// Se pide el permiso de notificaciones del SO apenas carga la app (no en medio de un poll en
		// segundo plano) — en Android 13+ esto dispara el diálogo del sistema mientras el usuario ya
		// está mirando la pantalla.
		ensureNotificacionPermission();
		cargar();

		// Mecanismo principal: Supabase Realtime (websocket) — apenas Postgres inserta/actualiza una
		// fila en solicitud_aprobacion, este callback dispara un cargar() inmediato. Requiere que la
		// tabla esté agregada a la publicación `supabase_realtime` (ver
		// solicitud_aprobacion_realtime_migration.sql) — si esa migración no corrió todavía, este canal
		// simplemente no recibe eventos y el polling de respaldo de abajo sigue cubriendo, más lento.
		realtimeChannel = supabase
			.channel('solicitud_aprobacion_changes')
			.on('postgres_changes', { event: '*', schema: 'public', table: 'solicitud_aprobacion' }, (payload) => {
				logNotif('>>> Evento Realtime recibido <<<', payload.eventType);
				cargar();
			})
			.subscribe((status) => logNotif(`Estado de la suscripción Realtime: ${status}`));

		// Respaldo: si el websocket se corta (red inestable, el dispositivo estuvo dormido, etc.) esto
		// igual termina trayendo lo que se perdió, aunque con más demora.
		pollIntervalId = setInterval(cargar, POLL_INTERVAL_MS);

		// Canal Realtime independiente para el módulo de Tickets (ver ticket_module_migration.sql,
		// sección Realtime) — separado del de solicitud_aprobacion a propósito, mismo criterio de "no
		// mezclar bookkeeping" del import de arriba.
		ticketRealtimeChannel = supabase
			.channel('ticket_changes')
			.on('postgres_changes', { event: '*', schema: 'public', table: 'ticket' }, () => cargarTickets())
			.on('postgres_changes', { event: '*', schema: 'public', table: 'ticket_comentario' }, () => cargarTickets())
			.subscribe();
	});

	onDestroy(() => {
		// Si esto aparece seguido de un nuevo "Campanita montada" en la consola, la campanita se está
		// re-creando (HMR en desarrollo, o algo remontando el layout) — cada remontada resetea la
		// memoria de "ya visto" y puede sentirse como que las notificaciones "vuelven a empezar".
		logNotif('Campanita desmontada — se detiene el polling y la suscripción Realtime.');
		if (pollIntervalId) clearInterval(pollIntervalId);
		if (realtimeChannel) supabase.removeChannel(realtimeChannel);
		if (ticketRealtimeChannel) supabase.removeChannel(ticketRealtimeChannel);
	});

	// Admin: el badge suma pendientes (necesitan acción) + avisos informativos no vistos (no
	// necesitan acción, pero sí que el admin se entere). Solicitante: el badge es solo lo YA resuelto
	// que todavía no vio — lo "pendiente" se lista pero no cuenta como nuevo.
	let badgeCount = $derived(
		esAprobador()
			? pendientesAprobables.length + avisos.filter((a) => !a.visto_por_admin && deMisCategorias(a)).length
			: misSolicitudes.filter((s) => s.estado !== 'pendiente' && !s.visto_por_solicitante).length
	);

	async function toggle() {
		isOpen = !isOpen;
		if (!isOpen) return;
		await cargar();
		if (!esAprobador()) {
			const noVistas = misSolicitudes.filter((s) => s.estado !== 'pendiente' && !s.visto_por_solicitante).map((s) => s.id_solicitud);
			if (noVistas.length > 0) {
				const result = await marcarSolicitudesVistas(supabase, noVistas);
				if (result.success) {
					misSolicitudes = misSolicitudes.map((s) =>
						noVistas.includes(s.id_solicitud) ? { ...s, visto_por_solicitante: true } : s
					);
				} else {
					console.error('[NotificacionesBell] No se pudo marcar como vistas:', result.message);
				}
			}
		} else {
			const avisosNoVistos = avisos.filter((a) => !a.visto_por_admin).map((a) => a.id_solicitud);
			if (avisosNoVistos.length > 0) {
				const result = await marcarAvisosVistos(supabase, avisosNoVistos);
				if (result.success) {
					avisos = avisos.map((a) => (avisosNoVistos.includes(a.id_solicitud) ? { ...a, visto_por_admin: true } : a));
				} else {
					console.error('[NotificacionesBell] No se pudo marcar avisos como vistos:', result.message);
				}
			}
		}
	}

	async function handleAprobar(s: SolicitudAprobacion) {
		errorMsg = '';
		// Ticket #131: quien aprueba por permiso (no administrador) no puede aprobar su propia solicitud.
		if (!isAdmin()) {
			const { data: u } = await supabase.auth.getUser();
			if (u?.user?.id && s.solicitado_por_id === u.user.id) {
				errorMsg = 'No puedes aprobar tu propia solicitud: debe aprobarla otra persona.';
				return;
			}
		}
		processingId = s.id_solicitud;
		try {
			const result = await aprobarSolicitud(supabase, s.id_solicitud, permisosState.userName || null);
			if (!result.success) {
				errorMsg = result.message || 'No se pudo aprobar la solicitud.';
				return;
			}
			await cargarAdmin();
		} finally {
			processingId = null;
		}
	}

	async function handleRechazar(s: SolicitudAprobacion) {
		const mensaje =
			s.tipo_accion === 'crear'
				? `¿Rechazar? El ${etiquetaEntidad(s.tipo_entidad).toLowerCase()} "${s.descripcion_entidad ?? ''}" se dará de baja y dejará de aparecer en las listas. Las transacciones que ya lo usan no cambian.`
				: '¿Rechazar esta solicitud? El registro original no se modifica.';
		if (!(await confirmar({ title: 'Rechazar solicitud', message: mensaje, confirmLabel: 'Rechazar' }))) return;
		processingId = s.id_solicitud;
		errorMsg = '';
		try {
			const result = await rechazarSolicitud(supabase, s.id_solicitud, permisosState.userName || null);
			if (!result.success) {
				errorMsg = result.message || 'No se pudo rechazar la solicitud.';
				return;
			}
			await cargarAdmin();
		} finally {
			processingId = null;
		}
	}
</script>

<div class="relative">
	<button
		type="button"
		onclick={toggle}
		class="text-slate-400 hover:text-brand-orange relative"
		aria-label="Notificaciones"
	>
		<i class="fas fa-bell"></i>
		{#if badgeCount > 0}
			<span class="absolute -top-1 -right-1 min-w-[14px] h-3.5 px-0.5 bg-red-500 rounded-full border-2 border-white text-[8px] leading-none text-white font-bold flex items-center justify-center">
				{badgeCount > 9 ? '9+' : badgeCount}
			</span>
		{/if}
	</button>

	{#if isOpen}
		<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
		<div class="fixed inset-0 z-30" onclick={() => (isOpen = false)}></div>
		<!-- Responsive: en pantallas angostas (celular) se ancla al viewport completo (fixed + left/right
		     con margen) en vez de al botón de la campanita — con `w-96` fijo y `absolute right-0`, el
		     panel se salía por la izquierda de la pantalla en un teléfono porque la campanita no está
		     pegada al borde derecho real del header (hay avatar/nombre/logout después de ella). Desde
		     `sm:` para arriba vuelve al comportamiento de dropdown anclado al botón. -->
		<div class="fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96 max-h-[70vh] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-slate-100 z-40">
			<div class="p-4 border-b border-slate-100 sticky top-0 bg-white rounded-t-2xl">
				<h3 class="text-sm font-bold text-slate-800">{esAprobador() ? 'Solicitudes de aprobación' : 'Mis solicitudes'}</h3>
				<p class="text-xs text-slate-400 mt-0.5">
					{esAprobador()
						? 'Ediciones/eliminaciones pedidas por usuarios sin rango de administrador.'
						: 'Estado de tus solicitudes enviadas para aprobación de un administrador.'}
				</p>
				{#if esAprobador()}
					<div class="mt-2.5 flex gap-2">
						<div class="relative flex-1 min-w-0">
							<i class="fas fa-search absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[11px]"></i>
							<input type="text" bind:value={busquedaAdmin} placeholder="Buscar solicitud..." class="w-full pl-7 pr-2 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-200" />
						</div>
						<select bind:value={filtroEstadoAdmin} aria-label="Filtrar por estado" class="shrink-0 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-200">
							<option value="todas">Todas</option>
							<option value="pendiente">Pendientes ({solicitudesAdmin.length})</option>
							<option value="aprobado">Aprobadas</option>
							<option value="rechazado">Rechazadas</option>
						</select>
					</div>
					{#if categoriasVisibles.length > 1}
						<div class="mt-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Categoría">
							{#each [{ id: 'todas', label: 'Todas' }, ...categoriasVisibles] as c (c.id)}
								{@const n = c.id === 'todas' ? pendientesAprobables.length : conteoCategoria(c.id as CategoriaSolicitud)}
								<button type="button" role="tab" aria-selected={categoriaAdmin === c.id} onclick={() => (categoriaAdmin = c.id as typeof categoriaAdmin)} class={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${categoriaAdmin === c.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
									{c.label}{n ? ` (${n})` : ''}
								</button>
							{/each}
						</div>
					{/if}
				{/if}
			</div>

			{#if errorMsg}
				<div class="mx-4 mt-3 p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">{errorMsg}</div>
			{/if}

			<!-- Módulo de Tickets (ver Documentacion/PlanModuloTicketsYReleases.md) — sección propia,
			     independiente de solicitud_aprobacion de arriba/abajo, visible tanto para developer
			     (que no es isAdmin()) como para admin, y para cualquier otro usuario con sus propios
			     tickets. -->
			{#if esDeveloper() && ticketsPendientes.length > 0}
				<a href="/soporte/developer" class="block mx-4 mt-3 p-2.5 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700 hover:bg-blue-100 transition-colors">
					<span class="font-semibold">{ticketsPendientes.length} ticket{ticketsPendientes.length === 1 ? '' : 's'}</span> pendiente{ticketsPendientes.length === 1 ? '' : 's'} en el Panel Developer.
				</a>
			{:else if !hasPermiso('ver_soporte_developer') && misTicketsAbiertos.length > 0}
				<a href="/soporte/tickets" class="block mx-4 mt-3 p-2.5 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700 hover:bg-blue-100 transition-colors">
					Tienes <span class="font-semibold">{misTicketsAbiertos.length} ticket{misTicketsAbiertos.length === 1 ? '' : 's'}</span> en seguimiento — clic para ver el progreso.
				</a>
			{/if}

			{#if isLoading}
				<div class="p-8 text-center text-slate-400 text-sm">
					<i class="fas fa-spinner fa-spin"></i> Cargando...
				</div>
			{:else if esAprobador()}
				{#if pendientesAdminFiltradas.length === 0 && resueltasFiltradas.length === 0 && avisosFiltrados.length === 0}
					<div class="p-8 text-center text-slate-400 text-sm">
						<i class="fas fa-check-circle text-2xl mb-2 block"></i>
						{hayFiltroAdmin ? 'No hay solicitudes que coincidan con el filtro.' : 'No hay novedades.'}
					</div>
				{:else}
					{#if pendientesAdminFiltradas.length > 0}
						{#each gruposPendientes as g (g.id)}
						<p class="mx-3 mt-3 px-2.5 py-1 rounded-md bg-slate-100 text-[11px] font-bold uppercase tracking-wide text-[#0f3b5e]">{g.label} · {g.items.length} pendiente{g.items.length === 1 ? '' : 's'}</p>
						<div class="divide-y divide-slate-100">
							{#each g.items as s (s.id_solicitud)}
								<div class="p-4">
									<div class="flex items-start justify-between gap-2 mb-1.5">
										<div class="min-w-0">
											<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-slate-100 text-slate-600 border border-slate-200 mr-1.5">
												{etiquetaEntidad(s.tipo_entidad)}
											</span>
											<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-amber-50 text-amber-700 border border-amber-200">
												{etiquetaAccion(s.tipo_accion)}
											</span>
											<p class="text-sm font-semibold text-slate-800 truncate mt-1">{s.descripcion_entidad || `#${s.id_entidad}`}</p>
										</div>
									</div>
									<p class="text-xs text-slate-600 mb-1.5">{descripcionAccion(s)}</p>
									<p class="text-[11px] text-slate-400 mb-2">
										Pedido por <span class="font-medium text-slate-500">{s.solicitado_por || 'Usuario'}</span> · {fmtFecha(s.created_at)}
									</p>

									{#if s.tipo_accion === 'editar' && s.payload_cambios && Object.keys(s.payload_cambios).length > 0}
										<!-- A pedido del usuario: no solo se lista el registro afectado, se resaltan los
										     campos que REALMENTE cambian (comparados contra payload_anterior) — los que
										     quedan igual se muestran atenuados, sin resaltar. -->
										<div class="mb-2 p-2 bg-slate-50 rounded-lg border border-slate-100 space-y-1 max-h-40 overflow-y-auto">
											{#each Object.entries(s.payload_cambios).filter(([campo]) => campo !== 'updated_at') as [campo, valor]}
												{@const cambio = campoCambio(s, campo, valor)}
												<div class="text-[11px] rounded-md {cambio ? 'bg-amber-50 border border-amber-200 px-1.5 py-1' : 'px-1.5 py-0.5'}">
													<span class="text-slate-400">{etiquetaCampo(campo)}:</span>
													{#if cambio}
														<span class="text-slate-400 line-through ml-1">{formatValor(s.payload_anterior?.[campo])}</span>
														<i class="fas fa-arrow-right text-amber-500 mx-1 text-[9px]"></i>
														<span class="text-amber-800 font-semibold">{formatValor(valor)}</span>
													{:else}
														<span class="text-slate-600 ml-1">{formatValor(valor)}</span>
													{/if}
												</div>
											{/each}
										</div>
									{:else if s.payload_cambios && Object.keys(s.payload_cambios).length > 0}
										<div class="mb-2 p-2 bg-slate-50 rounded-lg border border-slate-100 space-y-0.5 max-h-28 overflow-y-auto">
											{#each Object.entries(s.payload_cambios) as [campo, valor]}
												<div class="flex items-start gap-2 text-[11px]">
													<span class="text-slate-400 shrink-0">{campo}:</span>
													<span class="text-slate-700 truncate">{typeof valor === 'object' ? JSON.stringify(valor) : String(valor)}</span>
												</div>
											{/each}
										</div>
									{/if}

									<div class="flex gap-2">
										<button
											type="button"
											onclick={() => handleAprobar(s)}
											disabled={processingId === s.id_solicitud}
											class="flex-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
										>
											{#if processingId === s.id_solicitud}
												<i class="fas fa-spinner fa-spin"></i>
											{:else}
												<i class="fas fa-check"></i> Aprobar
											{/if}
										</button>
										<button
											type="button"
											onclick={() => handleRechazar(s)}
											disabled={processingId === s.id_solicitud}
											class="flex-1 px-3 py-1.5 bg-white border border-slate-200 hover:border-rose-300 hover:text-rose-600 text-slate-500 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
										>
											Rechazar
										</button>
									</div>
								</div>
							{/each}
						</div>
						{/each}
					{/if}

					{#if resueltasFiltradas.length > 0}
						<p class="px-4 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Resueltas recientemente</p>
						<div class="divide-y divide-slate-100">
							{#each resueltasFiltradas as s (s.id_solicitud)}
								<div class="p-4">
									<div class="flex items-start justify-between gap-2 mb-1.5">
										<div class="min-w-0">
											<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-slate-100 text-slate-600 border border-slate-200 mr-1.5">
												{etiquetaEntidad(s.tipo_entidad)}
											</span>
											<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-slate-100 text-slate-600 border border-slate-200 mr-1.5">
												{etiquetaAccion(s.tipo_accion)}
											</span>
											<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border {claseEstado(s.estado)}">
												{etiquetaEstado(s.estado)}
											</span>
											<p class="text-sm font-semibold text-slate-800 truncate mt-1">{s.descripcion_entidad || `#${s.id_entidad}`}</p>
										</div>
									</div>
									<p class="text-xs text-slate-600 mb-1.5">{descripcionAccion(s)}</p>
									<p class="text-[11px] text-slate-400">
										Pedido por <span class="font-medium text-slate-500">{s.solicitado_por || 'Usuario'}</span>
										{#if s.resuelto_por}
											· <span class="font-medium {s.estado === 'aprobado' ? 'text-emerald-600' : 'text-rose-600'}">{etiquetaEstado(s.estado)} por {s.resuelto_por}</span>
										{/if}
										· {fmtFecha(s.resuelto_en || s.created_at)}
									</p>
								</div>
							{/each}
						</div>
					{/if}

					{#if avisosFiltrados.length > 0}
						<p class="px-4 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Avisos</p>
						<div class="divide-y divide-slate-100">
							{#each avisosFiltrados as a (a.id_solicitud)}
								<div class="p-4 flex items-start gap-2.5">
									<i class="fas fa-circle-info text-blue-500 mt-0.5 shrink-0"></i>
									<div class="min-w-0">
										<p class="text-sm text-slate-700">
											<span class="font-semibold">{a.solicitado_por || 'Un asesor'}</span> cerró la venta
											<span class="font-semibold">"{a.descripcion_entidad || `#${a.id_entidad}`}"</span>.
										</p>
										<p class="text-[11px] text-slate-400 mt-0.5">{fmtFecha(a.resuelto_en || a.created_at)}</p>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				{/if}
			{:else if misSolicitudes.length === 0}
				<div class="p-8 text-center text-slate-400 text-sm">
					<i class="fas fa-inbox text-2xl mb-2 block"></i>
					No tienes solicitudes enviadas.
				</div>
			{:else}
				<div class="px-4 pt-3 pb-2 space-y-2 border-b border-slate-100">
					<div class="flex flex-wrap gap-1.5">
						{#each [['pendiente', 'Pendientes'], ['aprobado', 'Aprobadas'], ['rechazado', 'Rechazadas'], ['todas', 'Todas']] as [valor, etiqueta] (valor)}
							<button type="button" onclick={() => (filtroEstadoMias = valor as typeof filtroEstadoMias)} class={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${filtroEstadoMias === valor ? 'bg-[#0f3b5e] text-white border-[#0f3b5e]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
								{etiqueta} ({conteoMias[valor as keyof typeof conteoMias]})
							</button>
						{/each}
					</div>
					<div class="flex flex-wrap gap-1.5" role="tablist" aria-label="Categoría">
						{#each [{ id: 'todas', label: 'Todas' }, ...CATEGORIAS_SOLICITUD] as c (c.id)}
							{@const n = conteoCategoriaMias(c.id as 'todas' | CategoriaSolicitud)}
							<button type="button" role="tab" aria-selected={categoriaMias === c.id} onclick={() => (categoriaMias = c.id as typeof categoriaMias)} class={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${categoriaMias === c.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
								{c.label}{n ? ` (${n})` : ''}
							</button>
						{/each}
					</div>
					<div class="relative">
						<i class="fas fa-search absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
						<input type="text" bind:value={busquedaMias} placeholder="Buscar solicitud..." class="w-full pl-7 pr-2 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-200" />
					</div>
				</div>
				<div class="divide-y divide-slate-100">
					{#each misSolicitudesFiltradas as s (s.id_solicitud)}
						<div class="p-4">
							<div class="flex items-start justify-between gap-2 mb-1.5">
								<div class="min-w-0">
									<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-blue-50 text-blue-700 border border-blue-100 mr-1.5">
										{CATEGORIAS_SOLICITUD.find((c) => c.id === categoriaSolicitud(s))?.label ?? ''}
									</span>
									<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-slate-100 text-slate-600 border border-slate-200 mr-1.5">
										{etiquetaEntidad(s.tipo_entidad)}
									</span>
									<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-slate-100 text-slate-600 border border-slate-200 mr-1.5">
										{etiquetaAccion(s.tipo_accion)}
									</span>
									<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border {claseEstado(s.estado)}">
										{etiquetaEstado(s.estado)}
									</span>
									<p class="text-sm font-semibold text-slate-800 truncate mt-1">{s.descripcion_entidad || `#${s.id_entidad}`}</p>
								</div>
							</div>
							<p class="text-xs text-slate-600 mb-1.5">{descripcionAccion(s)}</p>
							<p class="text-[11px] text-slate-400">
								{fmtFecha(s.created_at)}
								{#if s.estado !== 'pendiente' && s.resuelto_por}
									· Resuelto por <span class="font-medium text-slate-500">{s.resuelto_por}</span>
								{/if}
							</p>

							{#if s.tipo_accion === 'exportar' && s.estado === 'aprobado' && s.payload_cambios?.archivoContenido}
								<button
									type="button"
									onclick={() => descargarArchivoSolicitud(s)}
									class="mt-2 w-full px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
								>
									<i class="fas fa-download"></i> Descargar archivo
								</button>
							{/if}
						</div>
					{:else}
						<p class="p-6 text-center text-xs text-slate-400">No hay solicitudes {filtroEstadoMias === 'todas' ? '' : filtroEstadoMias === 'pendiente' ? 'pendientes' : filtroEstadoMias === 'aprobado' ? 'aprobadas' : 'rechazadas'}{busquedaMias.trim() ? ' que coincidan con la búsqueda' : ''}.</p>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
