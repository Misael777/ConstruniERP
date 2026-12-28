/**
 * Recursos Humanos → Subcontratistas (diseño de la clienta, 18/12/2026). Migración 20261218100000.
 *  - Un subcontratista ES un proveedor (razón social, RUC, contacto y banco están en `proveedor`); su ficha RR. HH.
 *    (rrhh_subcontratista) guarda especialidad y representante.
 *  - Contratos (rrhh_subcontrato) con una obra / proyecto; "vencido" = activo con fecha_fin pasada.
 *  - Valorizaciones, evaluaciones en obra, incidencias / penalidades y documentos.
 *  - Sus trabajadores son las fichas de Personal con vínculo subcontratista y el mismo RUC de empleador.
 * Dar de baja / restaurar / eliminar permanente (subcontratista y contrato): skill dar-de-baja-pattern.
 * Valorización: pendiente → aprobada → pagada (u observada → corregida → pendiente). Aprobar, observar y pagar es de
 * aprobar_subcontratistas; la base hace cumplir el orden (migración 20261219100000).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { VENDEDOR_SUBCONTRATISTA, getOrCrearCentroCostoParaEntidad, sincronizarTipoCentroCostoProveedor } from '$lib/modules/centro-costos/services/centroCostos.service';

// ─────────────────────────── Tipos ───────────────────────────

export interface ProveedorBase {
	id_proveedor: number;
	razon_social: string;
	ruc: string | null;
	contacto: string | null;
	telefono: string | null;
	email: string | null;
	banco: string | null;
	cci: string | null;
	cuenta_banco: string | null;
	logo_url?: string | null;
	/** "Producto y Servicio" en Proveedores; VENDEDOR_SUBCONTRATISTA lo clasifica como subcontratista en Finanzas. */
	vendedor?: string | null;
}

export interface Subcontratista {
	id_subcontratista: number;
	id_proveedor: number;
	especialidad: string;
	representante: string | null;
	representante_dni: string | null;
	direccion: string | null;
	observacion: string | null;
	/** Experiencia en obras similares (migración 20261218110000; undefined sin ella). */
	experiencia?: string | null;
	estado: 'activo' | 'baja';
	created_at: string;
	proveedor: ProveedorBase | null;
}

export type TipoContrato = 'casco_gris' | 'acabados' | 'instalaciones' | 'estructuras' | 'servicio' | 'consultoria' | 'otro';
export type ModalidadPago = 'partidas' | 'planilla' | 'mixto';
export type EstadoSubcontrato = 'borrador' | 'activo' | 'finalizado' | 'resuelto' | 'baja';

export interface CentroSub {
	id_centro_costo: number;
	codigo: string;
	nombre: string;
	/** Ticket #181: Obra, Consultoría o Corporativo (misma regla que Personal y Evaluaciones). */
	area: AreaSub;
}
export type AreaSub = 'Obra' | 'Consultoría' | 'Corporativo';
export const AREAS_SUB: AreaSub[] = ['Corporativo', 'Obra', 'Consultoría'];
/** Área de un contrato por su centro; sin centro, Corporativo. */
export const areaDeContrato = (c: { centro: CentroSub | null }): AreaSub => c.centro?.area ?? 'Corporativo';

export interface Subcontrato {
	id_subcontrato: number;
	id_subcontratista: number;
	id_centro_costo: number | null;
	numero: string | null;
	tipo_contrato: TipoContrato;
	modalidad_pago: ModalidadPago;
	fecha_inicio: string;
	fecha_fin: string;
	moneda: 'PEN' | 'USD';
	monto: number;
	incluye_igv: boolean;
	adelanto_pct: number;
	retencion_pct: number;
	penalidad_diaria: number;
	/** Nombre del supervisor al guardar; el enlace a Personal es id_supervisor (migración 20261219110000). */
	supervisor: string | null;
	id_supervisor?: number | null;
	alcance: string | null;
	observacion: string | null;
	archivo_url: string | null;
	estado: EstadoSubcontrato;
	/** Estado antes de dar de baja (lo guarda la base; migración 20261219100000). */
	estado_previo?: EstadoSubcontrato | null;
	created_at: string;
	centro: CentroSub | null;
	// ── Formulario completo "Nuevo Subcontrato" (migración 20261218110000) ──
	fecha_contrato: string | null;
	igv_pct: number;
	forma_pago: string | null;
	garantia_pct: number;
	/** Valor sin IGV (de las partidas, o ingresado a mano si no se detallan). */
	valor_referencial: number;
	partidas: PartidaSub[];
	planilla: PlanillaSub[];
	/** Migración 20261223110000 (ticket #180). */
	equipos: EquipoSub[];
	duracion_meses: number | null;
	// ── Paso 2 "Tipo y Condiciones" (migración 20261218120000) ──
	clase_contrato: ClaseContrato;
	/** Plazo pactado, contado desde la fecha de inicio (la fecha de fin se calcula con calcularFechaFin). */
	plazo_ejecucion: number | null;
	plazo_unidad: UnidadPlazo;
	jornada: Jornada;
	horario_inicio: string | null;
	horario_fin: string | null;
	lugar_ejecucion: string | null;
	periodicidad_pago: string | null;
	/** Cómo se lee penalidad_diaria: monto por día o % diario del valor total. */
	penalidad_unidad: 'monto_diario' | 'pct_diario';
	otras_penalidades: string | null;
	clausulas_especiales: string | null;
	// ── Paso 3 "Alcance del Trabajo" (migración 20261218130000); la descripción general va en alcance ──
	objetivo: string | null;
	actividades: ActividadSub[];
	entregables: EntregableSub[];
	exclusiones: { descripcion: string }[];
	/** Responsabilidades marcadas (texto). */
	responsabilidades: string[];
	/** Normas, códigos y estándares marcados (texto). */
	normas: string[];
	observacion_alcance: string | null;
	// ── Paso 4 "Pago y Costos" (migración 20261221100000) ──
	/** Cómo se paga (modalidad_pago dice cómo se calcula el precio). */
	esquema_pago: EsquemaPago;
	/** El adelanto se descuenta proporcionalmente en cada valorización. */
	amortizar_adelanto: boolean;
	/** true = a cargo del subcontratista (incluido en el precio); false = lo pone CONSTRUNI. */
	incluye_mano_obra: boolean;
	incluye_materiales: boolean;
	incluye_equipos: boolean;
	/** Materiales que entrega CONSTRUNI (no forman parte del precio). */
	suministros: SuministroSub[];
	tratamiento_tributario: TratamientoTributario;
	comprobante_pago: ComprobantePago;
	condiciones_pago: string | null;
}
export type EsquemaPago = 'valorizaciones' | 'hitos' | 'horas';
export type TratamientoTributario = 'por_definir' | 'detraccion' | 'retencion_igv' | 'renta_4ta' | 'no_afecto';
export type ComprobantePago = 'factura' | 'recibo_honorarios' | 'boleta' | 'otro';
export interface SuministroSub {
	descripcion: string;
	unidad: string;
	cantidad: number;
	observacion: string;
}
export interface ActividadSub {
	descripcion: string;
	/** Partida relacionada (código y nombre, del paso 4 o del catálogo). */
	partida: string;
	unidad: string;
	cantidad: number;
	observacion: string;
}
export interface EntregableSub {
	nombre: string;
	descripcion: string;
	fecha: string;
}
export type ClaseContrato = 'ejecucion' | 'servicios' | 'suministro_instalacion';
export type UnidadPlazo = 'dias_calendario' | 'dias_habiles' | 'meses';
export type Jornada = 'diurno' | 'nocturno' | 'mixta';

export interface PartidaSub {
	codigo: string;
	descripcion: string;
	unidad: string;
	metrado: number;
	precio_unitario: number;
}
export type Periodicidad = 'mensual' | 'quincenal' | 'semanal' | 'diaria';
export const PERIODICIDADES: { value: Periodicidad; label: string }[] = [
	{ value: 'mensual', label: 'Mensual' },
	{ value: 'quincenal', label: 'Quincenal' },
	{ value: 'semanal', label: 'Semanal' },
	{ value: 'diaria', label: 'Diaria' }
];
/**
 * Ticket #180 "Costos de personal y equipos": costo unitario referencial por cargo. Las filas antiguas traen
 * cantidad y categoría (se conservan, ya no se piden).
 */
export interface PlanillaSub {
	cargo: string;
	/** Sin dato (filas antiguas) = mensual. */
	periodicidad?: Periodicidad;
	sueldo: number;
	/** Beneficios por periodo (gratificación, CTS, EsSalud… prorrateados). */
	beneficios: number;
	cantidad?: number;
	categoria?: string;
}
export type UnidadEquipo = 'hora' | 'dia' | 'semana' | 'mes';
export const UNIDADES_EQUIPO: { value: UnidadEquipo; label: string }[] = [
	{ value: 'hora', label: 'Hora' },
	{ value: 'dia', label: 'Día' },
	{ value: 'semana', label: 'Semana' },
	{ value: 'mes', label: 'Mes' }
];
/** Alquiler de herramienta o maquinaria: tarifa referencial por unidad de tiempo. */
export interface EquipoSub {
	nombre: string;
	unidad: UnidadEquipo;
	tarifa: number;
}

export type EstadoValorizacion = 'pendiente' | 'aprobada' | 'pagada' | 'observada';
export interface Valorizacion {
	id_valorizacion: number;
	id_subcontrato: number;
	numero: number;
	fecha: string;
	periodo_inicio: string | null;
	periodo_fin: string | null;
	avance_pct: number | null;
	monto_bruto: number;
	amortizacion: number;
	retencion: number;
	penalidad: number;
	monto_neto: number;
	estado: EstadoValorizacion;
	fecha_pago: string | null;
	referencia_pago: string | null;
	observacion: string | null;
	archivo_url: string | null;
	/** Última revisión (aprobar / observar) y quién registró el pago: los pone la base. */
	revisado_por?: string | null;
	fecha_revision?: string | null;
	comentario_revision?: string | null;
	pagado_por?: string | null;
	/** Ticket #191: cuenta por pagar que nace al aprobarla (contratos en soles). Con ella, el pago se registra en
	 * Transacciones y la base la marca "pagada" sola al quedar en saldo 0. */
	id_cuenta_pagar?: number | null;
	created_at: string;
}

/** Ticket #194: egreso de Transacciones hecho a un subcontratista (fn_rrhh_subcontratista_pagos). */
export interface PagoTransaccionSub {
	id_transaccion: number;
	fecha: string;
	id_proveedor: number;
	id_centro_costo_origen: number | null;
	categoria: string | null;
	descripcion: string | null;
	tipo_moneda: string;
	monto_total: number;
	monto_soles: number;
	/** Valorización que paga (si la transacción está vinculada a su cuenta por pagar). */
	id_valorizacion: number | null;
}

/** Ticket #190: lo enviado del tareo de los trabajadores de un subcontratista, por obra y periodo. */
export interface TareoSub {
	id_subcontratista: number;
	id_centro_costo: number;
	inicio: string;
	fin: string;
	trabajadores: number;
	enviado: number;
	pagado: number;
}

export interface EvaluacionSub {
	id_evaluacion: number;
	id_subcontratista: number;
	id_subcontrato: number | null;
	fecha: string;
	/** Migración 20261226110000: Obra, Consultoría o Corporativo (las anteriores, Obra). */
	ambito: AmbitoEval;
	/** Una fila por criterio del ámbito; vacío en las evaluaciones anteriores (solo los 4 de abajo). */
	criterios: CriterioEvaluado[];
	calidad: number | null;
	plazo: number | null;
	seguridad: number | null;
	orden: number | null;
	puntaje: number;
	comentario: string | null;
	evaluador: string | null;
	created_at: string;
}
export type AmbitoEval = 'obra' | 'consultoria' | 'corporativo';
export interface CriterioEvaluado {
	clave: string;
	nombre: string;
	peso: number;
	puntaje: number;
}

export type TipoIncidencia = 'incidencia' | 'penalidad' | 'accidente' | 'calidad' | 'retraso';
export interface Incidencia {
	id_incidencia: number;
	id_subcontrato: number;
	fecha: string;
	tipo: TipoIncidencia;
	gravedad: 'leve' | 'moderada' | 'grave';
	descripcion: string;
	monto_penalidad: number;
	estado: 'abierta' | 'cerrada';
	accion: string | null;
	fecha_cierre: string | null;
	created_at: string;
}

export type TipoDocumento = 'contrato' | 'sctr' | 'poliza' | 'carta_fianza' | 'ficha_ruc' | 'vigencia_poder' | 'cronograma' | 'presupuesto' | 'garantia' | 'otro';
export interface DocumentoSub {
	id_documento: number;
	id_subcontratista: number;
	id_subcontrato: number | null;
	tipo: TipoDocumento;
	nombre: string;
	archivo_url: string | null;
	fecha_emision: string | null;
	fecha_vencimiento: string | null;
	created_at: string;
}

// ─────────────────────────── Catálogos de presentación ───────────────────────────

export const ESPECIALIDADES_SUB = [
	'Albañilería',
	'Acabados',
	'Estructuras',
	'Instalaciones eléctricas',
	'Instalaciones sanitarias',
	'Instalaciones mecánicas',
	'Carpintería',
	'Drywall',
	'Pintura',
	'Movimiento de tierras',
	'Topografía',
	'Seguridad y SSOMA',
	'Servicios generales',
	'Otros'
];
/** Colores por especialidad (gráfico "Subcontratistas por Especialidad"). */
export const COLOR_BARRA = '#3b82f6';

export const TIPOS_CONTRATO: { value: TipoContrato; label: string }[] = [
	{ value: 'casco_gris', label: 'Casco gris' },
	{ value: 'acabados', label: 'Acabados' },
	{ value: 'instalaciones', label: 'Instalaciones' },
	{ value: 'estructuras', label: 'Estructuras' },
	{ value: 'servicio', label: 'Servicio' },
	{ value: 'consultoria', label: 'Consultoría' },
	{ value: 'otro', label: 'Otro' }
];
export const MODALIDADES: { value: ModalidadPago; label: string; corto: string; color: string; descripcion: string }[] = [
	{ value: 'partidas', label: 'Por Partidas (Subcontrato)', corto: 'Por Partidas', color: '#3b82f6', descripcion: 'Se paga por el avance valorizado de las partidas.' },
	{ value: 'planilla', label: 'Por Planilla', corto: 'Por Planilla', color: '#22c55e', descripcion: 'Se paga por el personal asignado (tareo).' },
	{ value: 'mixto', label: 'Mixto', corto: 'Mixto', color: '#f59e0b', descripcion: 'Combina partidas y planilla.' }
];
export const ESTADOS_SUBCONTRATO: Record<EstadoSubcontrato | 'vencido', { texto: string; clase: string }> = {
	borrador: { texto: 'Borrador', clase: 'bg-violet-50 text-violet-700 border-violet-200' },
	activo: { texto: 'Activo', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
	vencido: { texto: 'Vencido', clase: 'bg-rose-50 text-rose-700 border-rose-200' },
	finalizado: { texto: 'Finalizado', clase: 'bg-slate-100 text-slate-600 border-slate-200' },
	resuelto: { texto: 'Resuelto', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
	baja: { texto: 'Dado de baja', clase: 'bg-slate-100 text-slate-500 border-slate-200' }
};
export const ESTADOS_VALORIZACION: Record<EstadoValorizacion, { texto: string; clase: string }> = {
	pendiente: { texto: 'Pendiente', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
	aprobada: { texto: 'Aprobada', clase: 'bg-blue-50 text-blue-700 border-blue-200' },
	pagada: { texto: 'Pagada', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
	observada: { texto: 'Observada', clase: 'bg-rose-50 text-rose-700 border-rose-200' }
};
export const TIPOS_INCIDENCIA: { value: TipoIncidencia; label: string }[] = [
	{ value: 'incidencia', label: 'Incidencia' },
	{ value: 'penalidad', label: 'Penalidad' },
	{ value: 'accidente', label: 'Accidente' },
	{ value: 'calidad', label: 'Observación de calidad' },
	{ value: 'retraso', label: 'Retraso' }
];
export const GRAVEDADES = [
	{ value: 'leve', label: 'Leve', clase: 'bg-slate-100 text-slate-600 border-slate-200' },
	{ value: 'moderada', label: 'Moderada', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
	{ value: 'grave', label: 'Grave', clase: 'bg-rose-50 text-rose-700 border-rose-200' }
] as const;
export const TIPOS_DOCUMENTO: { value: TipoDocumento; label: string }[] = [
	{ value: 'contrato', label: 'Contrato' },
	{ value: 'sctr', label: 'SCTR' },
	{ value: 'poliza', label: 'Póliza de seguro' },
	{ value: 'carta_fianza', label: 'Carta fianza' },
	{ value: 'ficha_ruc', label: 'Ficha RUC' },
	{ value: 'vigencia_poder', label: 'Vigencia de poder' },
	{ value: 'cronograma', label: 'Cronograma de trabajo' },
	{ value: 'presupuesto', label: 'Presupuesto / Oferta' },
	{ value: 'garantia', label: 'Garantía de fiel cumplimiento' },
	{ value: 'otro', label: 'Otro' }
];
/** Los 4 criterios de las evaluaciones anteriores a la migración 20261226110000 (solo para mostrarlas). */
export const CRITERIOS_EVALUACION: { key: 'calidad' | 'plazo' | 'seguridad' | 'orden'; label: string; descripcion: string }[] = [
	{ key: 'calidad', label: 'Calidad', descripcion: 'Acabado y cumplimiento de especificaciones.' },
	{ key: 'plazo', label: 'Cumplimiento de plazos', descripcion: 'Avance según cronograma.' },
	{ key: 'seguridad', label: 'Seguridad (SSOMA)', descripcion: 'Uso de EPP, charlas y cero incidentes.' },
	{ key: 'orden', label: 'Orden y limpieza', descripcion: 'Frente de trabajo ordenado y limpio.' }
];

/** Tarjetas de evaluación por ámbito del servicio (pedido 26/12/2026, con imágenes). Los pesos de cada una suman 100. */
export interface CriterioAmbito {
	clave: string;
	nombre: string;
	descripcion: string;
	peso: number;
	icono: string;
}
export const AMBITOS_EVAL: { value: AmbitoEval; label: string; icono: string; area: AreaSub; aviso: string | null; criterios: CriterioAmbito[] }[] = [
	{
		value: 'obra', label: 'Obra', icono: 'fa-helmet-safety', area: 'Obra', aviso: null,
		criterios: [
			{ clave: 'calidad', nombre: 'Calidad de ejecución / del servicio', descripcion: 'Cumplimiento de planos, especificaciones, entregables y calidad.', peso: 25, icono: 'fa-award' },
			{ clave: 'plazo', nombre: 'Cumplimiento de plazos', descripcion: 'Avance según cronograma e hitos establecidos.', peso: 15, icono: 'fa-calendar-check' },
			{ clave: 'seguridad', nombre: 'Seguridad y SSOMA', descripcion: 'Uso de EPP, cumplimiento de procedimientos y cero incidentes.', peso: 15, icono: 'fa-helmet-safety' },
			{ clave: 'orden', nombre: 'Orden y limpieza', descripcion: 'Frente de trabajo ordenado y manejo de residuos.', peso: 5, icono: 'fa-broom' },
			{ clave: 'personal', nombre: 'Manejo de personal y liderazgo', descripcion: 'Organización del equipo, disciplina y cumplimiento de funciones.', peso: 10, icono: 'fa-people-group' },
			{ clave: 'coordinacion', nombre: 'Participación en coordinación y planificación', descripcion: 'Asistencia y aporte en charlas, coordinaciones y reuniones de obra.', peso: 10, icono: 'fa-handshake' },
			{ clave: 'asistencia', nombre: 'Asistencia y disponibilidad de personal', descripcion: 'Puntualidad, permanencia y reemplazo oportuno.', peso: 5, icono: 'fa-user-clock' },
			{ clave: 'equipos', nombre: 'Disponibilidad y estado de herramientas y equipos', descripcion: 'Operatividad, mantenimiento y seguridad.', peso: 5, icono: 'fa-screwdriver-wrench' },
			{ clave: 'observaciones', nombre: 'Comunicación y atención de observaciones', descripcion: 'Respuesta oportuna y levantamiento de observaciones.', peso: 5, icono: 'fa-comments' },
			{ clave: 'contractual', nombre: 'Cumplimiento contractual', descripcion: 'Alcances, metrado, recursos y condiciones del subcontrato.', peso: 5, icono: 'fa-file-signature' }
		]
	},
	{
		value: 'consultoria', label: 'Consultoría', icono: 'fa-laptop', area: 'Consultoría',
		aviso: 'Servicio de consultoría: Diseño de planos, expedientes, estudios, levantamiento topográfico, EMS, entre otros.',
		criterios: [
			{ clave: 'calidad', nombre: 'Calidad técnica del servicio', descripcion: 'Cumplimiento normativo, precisión y coherencia del entregable.', peso: 30, icono: 'fa-chart-line' },
			{ clave: 'plazo', nombre: 'Cumplimiento de plazos', descripcion: 'Entrega según cronograma y hitos establecidos.', peso: 20, icono: 'fa-calendar-check' },
			{ clave: 'alcance', nombre: 'Cumplimiento del alcance', descripcion: 'Desarrollo completo de los productos y requerimientos acordados.', peso: 15, icono: 'fa-list-check' },
			{ clave: 'coordinacion', nombre: 'Coordinación y comunicación', descripcion: 'Respuesta oportuna, coordinación con el equipo y cliente.', peso: 10, icono: 'fa-people-arrows' },
			{ clave: 'observaciones', nombre: 'Atención de observaciones', descripcion: 'Levantamiento oportuno y calidad en las correcciones.', peso: 10, icono: 'fa-rotate' },
			{ clave: 'recursos', nombre: 'Gestión de recursos y equipamiento', descripcion: 'Uso adecuado de software, equipos e información de campo (ej. topografía).', peso: 5, icono: 'fa-laptop' },
			{ clave: 'entrega', nombre: 'Presentación y entrega', descripcion: 'Formato, orden, sustento técnico y trazabilidad de la información.', peso: 5, icono: 'fa-chart-column' },
			{ clave: 'contractual', nombre: 'Cumplimiento contractual', descripcion: 'Alcances, informes, reuniones y condiciones del contrato.', peso: 5, icono: 'fa-file-signature' }
		]
	},
	{
		value: 'corporativo', label: 'Corporativo', icono: 'fa-building-columns', area: 'Corporativo',
		aviso: 'Servicio corporativo: Contabilidad, legal, sistemas, recursos humanos, limpieza, vigilancia, entre otros.',
		criterios: [
			{ clave: 'calidad', nombre: 'Calidad del servicio', descripcion: 'Cumplimiento de lo acordado, precisión y confiabilidad del servicio.', peso: 25, icono: 'fa-award' },
			{ clave: 'plazo', nombre: 'Cumplimiento de plazos', descripcion: 'Entregas y atenciones en las fechas acordadas.', peso: 20, icono: 'fa-calendar-check' },
			{ clave: 'soporte', nombre: 'Atención y soporte', descripcion: 'Disponibilidad, rapidez de respuesta y solución de requerimientos.', peso: 15, icono: 'fa-headset' },
			{ clave: 'coordinacion', nombre: 'Coordinación y comunicación', descripcion: 'Comunicación clara y oportuna con las áreas de la empresa.', peso: 10, icono: 'fa-people-arrows' },
			{ clave: 'documental', nombre: 'Gestión documental e información', descripcion: 'Orden, reportes, sustento y confidencialidad de la información.', peso: 10, icono: 'fa-folder-open' },
			{ clave: 'mejora', nombre: 'Proactividad y mejora continua', descripcion: 'Propone mejoras y se anticipa a los problemas.', peso: 10, icono: 'fa-lightbulb' },
			{ clave: 'contractual', nombre: 'Cumplimiento contractual', descripcion: 'Alcances, informes, reuniones y condiciones del contrato.', peso: 5, icono: 'fa-file-signature' },
			{ clave: 'costos', nombre: 'Control de costos y uso de recursos', descripcion: 'Uso eficiente de recursos y respeto del presupuesto acordado.', peso: 5, icono: 'fa-coins' }
		]
	}
];
export const ambitoEval = (a: AmbitoEval) => AMBITOS_EVAL.find((x) => x.value === a) ?? AMBITOS_EVAL[0];
/** Ámbito sugerido por el área del contrato (sin contrato, Obra). */
export const ambitoDeArea = (a: AreaSub | null): AmbitoEval => (a === 'Consultoría' ? 'consultoria' : a === 'Corporativo' ? 'corporativo' : 'obra');
/** Criterios del ámbito con la calificación inicial (o la guardada, si el criterio coincide). */
export const criteriosIniciales = (a: AmbitoEval, previos: CriterioEvaluado[] = [], inicial = 80): CriterioEvaluado[] =>
	ambitoEval(a).criterios.map((c) => ({ clave: c.clave, nombre: c.nombre, peso: c.peso, puntaje: previos.find((p) => p.clave === c.clave)?.puntaje ?? inicial }));
/** Nota final: promedio ponderado (0–100, un decimal), igual que la base. */
export const notaPonderada = (criterios: Pick<CriterioEvaluado, 'peso' | 'puntaje'>[]) => {
	const total = criterios.reduce((t, c) => t + c.peso, 0);
	return total ? Math.round((criterios.reduce((t, c) => t + c.peso * Number(c.puntaje), 0) / total) * 10) / 10 : 0;
};
/** Desempeño según la nota (mismos cortes que los colores de la lista). */
export const desempenoDe = (n: number): { texto: string; clase: string } =>
	n >= 90 ? { texto: 'Excelente', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
	: n >= 75 ? { texto: 'Bueno', clase: 'bg-green-50 text-green-700 border-green-200' }
	: n >= 60 ? { texto: 'Regular', clase: 'bg-amber-50 text-amber-700 border-amber-200' }
	: { texto: 'Deficiente', clase: 'bg-rose-50 text-rose-700 border-rose-200' };
export const etiquetaDe = <T extends string>(lista: readonly { value: T; label: string }[], v: T | string | null | undefined) =>
	lista.find((x) => x.value === v)?.label ?? (v || '—');

// ─────────────────────────── Cálculos (puros) ───────────────────────────

export const DIAS_POR_VENCER = 30;
const r2 = (n: number) => Math.round(n * 100) / 100;
export const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

/** Estado a mostrar: un contrato activo cuya fecha de fin ya pasó está "vencido". */
export const estadoVisible = (c: Pick<Subcontrato, 'estado' | 'fecha_fin'>, hoy: string): EstadoSubcontrato | 'vencido' =>
	c.estado === 'activo' && c.fecha_fin < hoy ? 'vencido' : c.estado;
export const contratoVigente = (c: Pick<Subcontrato, 'estado' | 'fecha_fin'>, hoy: string) => c.estado === 'activo' && c.fecha_fin >= hoy;
export const contratoPorVencer = (c: Pick<Subcontrato, 'estado' | 'fecha_fin'>, hoy: string, dias = DIAS_POR_VENCER) =>
	contratoVigente(c, hoy) && diasEntre(hoy, c.fecha_fin) <= dias;

/** Montos de una valorización a partir del bruto y las condiciones del contrato (la penalidad se ingresa aparte). */
export function calcularValorizacion(bruto: number, contrato: Pick<Subcontrato, 'adelanto_pct' | 'retencion_pct'> & { amortizar_adelanto?: boolean }, penalidad = 0) {
	const b = Math.max(0, Number(bruto) || 0);
	// Sin "Amortizar el adelanto en cada valorización" el adelanto no se descuenta aquí.
	const amortizacion = contrato.amortizar_adelanto === false ? 0 : r2((b * (Number(contrato.adelanto_pct) || 0)) / 100);
	const retencion = r2((b * (Number(contrato.retencion_pct) || 0)) / 100);
	const pen = Math.max(0, Number(penalidad) || 0);
	return { amortizacion, retencion, penalidad: r2(pen), neto: r2(Math.max(0, b - amortizacion - retencion - pen)) };
}

export const CLASES_CONTRATO: { value: ClaseContrato; label: string; descripcion: string }[] = [
	{ value: 'ejecucion', label: 'Subcontrato de Ejecución', descripcion: 'El subcontratista ejecuta actividades específicas de la obra.' },
	{ value: 'servicios', label: 'Subcontrato de Servicios', descripcion: 'El subcontratista brinda servicios especializados.' },
	{ value: 'suministro_instalacion', label: 'Suministro con Instalación', descripcion: 'Incluye suministro de materiales y su instalación.' }
];
export const UNIDADES_PLAZO: { value: UnidadPlazo; label: string }[] = [
	{ value: 'dias_calendario', label: 'Días calendario' },
	{ value: 'dias_habiles', label: 'Días hábiles' },
	{ value: 'meses', label: 'Meses' }
];
export const JORNADAS: { value: Jornada; label: string }[] = [
	{ value: 'diurno', label: 'Diurno' },
	{ value: 'nocturno', label: 'Nocturno' },
	{ value: 'mixta', label: 'Mixta' }
];
export const PERIODICIDADES_PAGO = ['Según valorizaciones', 'Semanal', 'Quincenal', 'Mensual', 'Por hitos / entregables', 'Al término del trabajo'].map((v) => ({ value: v, label: v }));
export const UNIDADES_PENALIDAD = [
	{ value: 'pct_diario', label: '% diario' },
	{ value: 'monto_diario', label: 'Monto por día' }
];
export function textoPlazo(n: number | null | undefined, u: UnidadPlazo): string {
	if (!n) return '—';
	const uno = n === 1;
	return `${n} ${u === 'meses' ? (uno ? 'mes' : 'meses') : `${uno ? 'día' : 'días'} ${u === 'dias_habiles' ? (uno ? 'hábil' : 'hábiles') : 'calendario'}`}`;
}

/**
 * Fecha de fin a partir del inicio y el plazo (el día de inicio cuenta como el primero).
 * Días hábiles: de lunes a sábado (jornada de construcción civil); los domingos no cuentan.
 */
export function calcularFechaFin(inicio: string, plazo: number, unidad: UnidadPlazo): string | null {
	if (!inicio || !(plazo > 0) || !Number.isInteger(plazo)) return null;
	const f = new Date(`${inicio}T00:00:00Z`);
	if (Number.isNaN(f.getTime())) return null;
	if (unidad === 'meses') {
		const dia = f.getUTCDate();
		f.setUTCDate(1);
		f.setUTCMonth(f.getUTCMonth() + plazo);
		const ultimo = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)).getUTCDate();
		f.setUTCDate(Math.min(dia, ultimo));
		f.setUTCDate(f.getUTCDate() - 1);
	} else if (unidad === 'dias_habiles') {
		let quedan = plazo;
		while (f.getUTCDay() === 0) f.setUTCDate(f.getUTCDate() + 1);
		quedan--;
		while (quedan > 0) {
			f.setUTCDate(f.getUTCDate() + 1);
			if (f.getUTCDay() !== 0) quedan--;
		}
	} else f.setUTCDate(f.getUTCDate() + plazo - 1);
	return f.toISOString().slice(0, 10);
}

export const RESPONSABILIDADES_BASE = [
	'Cumplir con el alcance y especificaciones técnicas del contrato.',
	'Contar con su propio personal, herramientas, equipos y EPP.',
	'Cumplir con las normas de seguridad, salud y medio ambiente del proyecto.',
	'Presentar valorizaciones e informes según lo establecido.',
	'Responder por la calidad de los trabajos ejecutados.'
];
export const NORMAS_BASE = [
	'Reglamento Nacional de Edificaciones (RNE)',
	'Normas Técnicas Peruanas (NTP)',
	'Norma G.050 Seguridad durante la Construcción',
	'Ley de Seguridad y Salud en el Trabajo (Ley 29783)',
	'Estándares de Calidad de la Empresa',
	'Otras normas indicadas por la supervisión'
];
export const actividadVacia = (): ActividadSub => ({ descripcion: '', partida: '', unidad: '', cantidad: 0, observacion: '' });
export const ESQUEMAS_PAGO: { value: EsquemaPago; label: string; descripcion: string; icono: string }[] = [
	{ value: 'valorizaciones', label: 'Por valorizaciones', descripcion: 'Pagos periódicos según avance de obra.', icono: 'fa-file-invoice-dollar' },
	{ value: 'hitos', label: 'Por hitos', descripcion: 'Pagos contra cumplimiento de hitos específicos.', icono: 'fa-flag' },
	{ value: 'horas', label: 'Por horas', descripcion: 'Pago por horas ejecutadas (según corresponda al servicio).', icono: 'fa-clock' }
];
export const TRATAMIENTOS_TRIBUTARIOS: { value: TratamientoTributario; label: string }[] = [
	{ value: 'por_definir', label: 'Definir en contrato' },
	{ value: 'detraccion', label: 'Sujeto a detracción (SPOT)' },
	{ value: 'retencion_igv', label: 'Sujeto a retención del IGV' },
	{ value: 'renta_4ta', label: 'Renta de 4ta categoría (recibo por honorarios)' },
	{ value: 'no_afecto', label: 'No afecto / exonerado' }
];
export const COMPROBANTES_PAGO: { value: ComprobantePago; label: string }[] = [
	{ value: 'factura', label: 'Factura' },
	{ value: 'recibo_honorarios', label: 'Recibo por honorarios' },
	{ value: 'boleta', label: 'Boleta de venta' },
	{ value: 'otro', label: 'Otro' }
];
export const TOPE_CONDICIONES_PAGO = 1000;
export const suministroVacio = (): SuministroSub => ({ descripcion: '', unidad: '', cantidad: 0, observacion: '' });
export const entregableVacio = (): EntregableSub => ({ nombre: '', descripcion: '', fecha: '' });
export const TOPE_TEXTO_ALCANCE = 2000;

export const FORMAS_PAGO = ['Valorizaciones mensuales', 'Valorizaciones quincenales', 'Valorizaciones semanales', 'Pago semanal (planilla)', 'Por hitos / entregables', 'Contra entrega'].map((v) => ({ value: v, label: v }));
export const CATEGORIAS_PLANILLA = ['Capataz', 'Operario', 'Oficial', 'Peón', 'Técnico', 'Profesional'].map((v) => ({ value: v, label: v }));
export const partidaVacia = (): PartidaSub => ({ codigo: '', descripcion: '', unidad: '', metrado: 0, precio_unitario: 0 });
export const planillaVacia = (): PlanillaSub => ({ cargo: '', periodicidad: 'mensual', sueldo: 0, beneficios: 0 });
export const equipoVacio = (): EquipoSub => ({ nombre: '', unidad: 'dia', tarifa: 0 });

export const parcialPartida = (p: PartidaSub) => r2((Number(p.metrado) || 0) * (Number(p.precio_unitario) || 0));
/** Costo unitario de un cargo por su periodicidad: sueldo + beneficios. */
export const costoUnitarioFila = (f: PlanillaSub) => r2((Number(f.sueldo) || 0) + (Number(f.beneficios) || 0));

/**
 * Totales del contrato. El valor referencial (sin IGV) sale de las partidas; sin partidas (o "por planilla") se usa
 * el que se ingresó a mano. Los costos de personal y equipos son tarifas referenciales: el costo real depende del
 * personal y los alquileres usados en la ejecución (ticket #180), así que no suman aquí. Valor total = referencial + IGV.
 */
export function totalesSubcontrato(c: Pick<Subcontrato, 'modalidad_pago' | 'partidas' | 'igv_pct' | 'adelanto_pct' | 'retencion_pct' | 'garantia_pct' | 'valor_referencial'>) {
	const usaPartidas = c.modalidad_pago !== 'planilla';
	const subtotalPartidas = usaPartidas ? r2(c.partidas.reduce((t, p) => t + parcialPartida(p), 0)) : 0;
	const conDetalle = usaPartidas && c.partidas.length > 0;
	const referencial = conDetalle ? subtotalPartidas : r2(Number(c.valor_referencial) || 0);
	const igv = r2((referencial * (Number(c.igv_pct) || 0)) / 100);
	const total = r2(referencial + igv);
	const pct = (x: number) => r2((total * (Number(x) || 0)) / 100);
	return {
		subtotalPartidas,
		igvPartidas: r2((subtotalPartidas * (Number(c.igv_pct) || 0)) / 100),
		totalPartidas: r2(subtotalPartidas * (1 + (Number(c.igv_pct) || 0) / 100)),
		conDetalle,
		referencial,
		igv,
		total,
		adelanto: pct(c.adelanto_pct),
		retencion: pct(c.retencion_pct),
		garantia: pct(c.garantia_pct)
	};
}

/** Nota de la evaluación en obra: promedio simple de los 4 criterios (0–100, un decimal). */
export const puntajeEvaluacion = (e: { calidad: number | null; plazo: number | null; seguridad: number | null; orden: number | null }) =>
	Math.round(((Number(e.calidad) + Number(e.plazo) + Number(e.seguridad) + Number(e.orden)) / 4) * 10) / 10;

// ── Montos por moneda: soles y dólares nunca se suman entre sí ──
export type Moneda = 'PEN' | 'USD';
export type MontosMoneda = Record<Moneda, number>;
export const simboloMoneda = (m: Moneda) => (m === 'USD' ? 'US$' : 'S/');
export const fmtMonto = (n: number, m: Moneda = 'PEN') => `${simboloMoneda(m)} ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Suma `monto` de cada elemento separando soles y dólares. */
export function sumarPorMoneda<T>(lista: T[], moneda: (x: T) => Moneda, monto: (x: T) => number): MontosMoneda {
	const s: MontosMoneda = { PEN: 0, USD: 0 };
	for (const x of lista) s[moneda(x)] += Number(monto(x)) || 0;
	return { PEN: r2(s.PEN), USD: r2(s.USD) };
}
/** "S/ 1,000.00", "US$ 50.00" o "S/ 1,000.00 + US$ 50.00" (solo las monedas con monto; sin montos, S/ 0.00). */
export const textoMontos = (s: MontosMoneda) =>
	(['PEN', 'USD'] as const)
		.filter((m) => s[m] !== 0)
		.map((m) => fmtMonto(s[m], m))
		.join(' + ') || fmtMonto(0);

/** Siguiente número de valorización del contrato. */
export const siguienteNumeroValorizacion = (vals: Pick<Valorizacion, 'id_subcontrato' | 'numero'>[], idSubcontrato: number) =>
	vals.filter((v) => v.id_subcontrato === idSubcontrato).reduce((m, v) => Math.max(m, v.numero), 0) + 1;

/** Pagos por mes (últimos `n` meses hasta el de `hoy`), con las valorizaciones pagadas. */
export function pagosPorMes(vals: Pick<Valorizacion, 'estado' | 'fecha_pago' | 'monto_neto'>[], hoy: string, n = 6): { mes: string; monto: number }[] {
	const [a, m] = hoy.split('-').map(Number);
	const meses = Array.from({ length: n }, (_, i) => {
		const d = new Date(Date.UTC(a, m - 1 - (n - 1 - i), 1));
		return d.toISOString().slice(0, 7);
	});
	return meses.map((mes) => ({
		mes,
		monto: r2(vals.filter((v) => v.estado === 'pagada' && v.fecha_pago?.startsWith(mes)).reduce((t, v) => t + Number(v.monto_neto), 0))
	}));
}

export const nombreSub = (s: Pick<Subcontratista, 'proveedor'> | null | undefined) => s?.proveedor?.razon_social?.trim() || 'Sin nombre';
export const nombreCentroSub = (c: CentroSub | null | undefined) => (c ? c.nombre : 'Sin obra');

// ─────────────────────────── Lectura ───────────────────────────

/** Indica si la base aún no tiene la migración (tabla inexistente). */
export const faltaMigracion = (e: unknown) => {
	const c = (e as { code?: string })?.code;
	return c === '42P01' || c === 'PGRST205';
};

const SELECT_SUB = '*, proveedor:id_proveedor(id_proveedor, razon_social, ruc, contacto, telefono, email, banco, cci, cuenta_banco, logo_url, vendedor)';
const SELECT_CONTRATO = '*, centro:id_centro_costo(id_centro_costo, codigo, nombre, tipo, proyecto(nombre_proyecto, tipo_venta))';

async function todas<T>(consulta: (desde: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[]> {
	const lista: T[] = [];
	for (let desde = 0; ; desde += 1000) {
		const { data, error } = await consulta(desde);
		if (error) throw error;
		lista.push(...((data ?? []) as T[]));
		if ((data ?? []).length < 1000) break;
	}
	return lista;
}

const aCentro = (c: any): CentroSub | null => {
	if (!c) return null;
	const pr = Array.isArray(c.proyecto) ? c.proyecto[0] : c.proyecto;
	const area: AreaSub =
		c.tipo === 'obra' || (c.tipo === 'proyecto' && pr?.tipo_venta !== 'consultoria') ? 'Obra' : c.tipo === 'consultoria' || c.tipo === 'proyecto' ? 'Consultoría' : 'Corporativo';
	return { id_centro_costo: c.id_centro_costo, codigo: c.codigo ?? '', nombre: pr?.nombre_proyecto?.trim() || c.nombre, area };
};

export interface DatosSubcontratistas {
	subcontratistas: Subcontratista[];
	contratos: Subcontrato[];
	valorizaciones: Valorizacion[];
	evaluaciones: EvaluacionSub[];
	incidencias: Incidencia[];
	documentos: DocumentoSub[];
}

/** Todo el módulo de una vez (incluidos los dados de baja: la página los separa para la vista "Ver eliminados"). */
export async function getDatosSubcontratistas(client: SupabaseClient): Promise<DatosSubcontratistas> {
	const [subcontratistas, contratos, valorizaciones, evaluaciones, incidencias, documentos] = await Promise.all([
		todas<Subcontratista>((d) => client.from('rrhh_subcontratista').select(SELECT_SUB).order('id_subcontratista').range(d, d + 999)),
		todas<any>((d) => client.from('rrhh_subcontrato').select(SELECT_CONTRATO).order('fecha_inicio', { ascending: false }).range(d, d + 999)),
		todas<Valorizacion>((d) => client.from('rrhh_valorizacion').select('*').order('fecha', { ascending: false }).range(d, d + 999)),
		todas<EvaluacionSub>((d) => client.from('rrhh_subcontratista_evaluacion').select('*').order('fecha', { ascending: false }).range(d, d + 999)),
		todas<Incidencia>((d) => client.from('rrhh_subcontrato_incidencia').select('*').order('fecha', { ascending: false }).range(d, d + 999)),
		todas<DocumentoSub>((d) => client.from('rrhh_subcontratista_documento').select('*').order('created_at', { ascending: false }).range(d, d + 999))
	]);
	const num = (x: unknown) => Number(x ?? 0);
	return {
		subcontratistas,
		contratos: contratos.map((c) => ({
			...c,
			monto: num(c.monto),
			adelanto_pct: num(c.adelanto_pct),
			retencion_pct: num(c.retencion_pct),
			penalidad_diaria: num(c.penalidad_diaria),
			igv_pct: c.igv_pct == null ? 18 : num(c.igv_pct),
			garantia_pct: num(c.garantia_pct),
			valor_referencial: num(c.valor_referencial),
			duracion_meses: c.duracion_meses == null ? null : num(c.duracion_meses),
			partidas: Array.isArray(c.partidas) ? c.partidas : [],
			planilla: Array.isArray(c.planilla) ? c.planilla : [],
			equipos: Array.isArray(c.equipos) ? c.equipos : [],
			fecha_contrato: c.fecha_contrato ?? null,
			forma_pago: c.forma_pago ?? null,
			centro: aCentro(c.centro)
		})),
		valorizaciones: valorizaciones.map((v) => ({
			...v,
			monto_bruto: num(v.monto_bruto),
			amortizacion: num(v.amortizacion),
			retencion: num(v.retencion),
			penalidad: num(v.penalidad),
			monto_neto: num(v.monto_neto),
			avance_pct: v.avance_pct == null ? null : num(v.avance_pct)
		})),
		evaluaciones: evaluaciones.map((e) => ({ ...e, ambito: e.ambito ?? 'obra', criterios: e.criterios ?? [], puntaje: num(e.puntaje) })),
		incidencias: incidencias.map((i) => ({ ...i, monto_penalidad: num(i.monto_penalidad) })),
		documentos
	};
}

/** Proveedores para elegir al registrar un subcontratista (activos). */
export async function getProveedoresParaSub(client: SupabaseClient): Promise<ProveedorBase[]> {
	const { data, error } = await client
		.from('proveedor')
		.select('id_proveedor, razon_social, ruc, contacto, telefono, email, banco, cci, cuenta_banco, vendedor')
		.neq('estado', 'baja')
		.order('razon_social');
	if (error) throw error;
	return (data ?? []) as ProveedorBase[];
}

/** Obras y proyectos (centros de costo activos de proyecto / obra / consultoría). */
export async function getObrasSub(client: SupabaseClient): Promise<CentroSub[]> {
	const { data, error } = await client
		.from('centro_costo')
		.select('id_centro_costo, codigo, nombre, tipo, proyecto(nombre_proyecto, tipo_venta)')
		.in('tipo', ['proyecto', 'obra', 'consultoria'])
		.eq('estado', 'activo')
		.order('codigo');
	if (error) throw error;
	return (data ?? []).map(aCentro).filter((c): c is CentroSub => !!c);
}

/** Ticket #194: egresos de Transacciones hechos a los subcontratistas (cualquier obra). Vacío si falta la migración. */
export async function getPagosTransaccionesSub(client: SupabaseClient): Promise<PagoTransaccionSub[]> {
	const { data, error } = await client.rpc('fn_rrhh_subcontratista_pagos');
	if (error) {
		if (faltaMigracion(error)) return [];
		throw error;
	}
	return ((data ?? []) as any[]).map((r) => ({
		id_transaccion: Number(r.id_transaccion),
		fecha: r.fecha,
		id_proveedor: Number(r.id_proveedor),
		id_centro_costo_origen: r.id_centro_costo_origen == null ? null : Number(r.id_centro_costo_origen),
		categoria: r.categoria ?? null,
		descripcion: r.descripcion ?? null,
		tipo_moneda: r.tipo_moneda ?? 'soles',
		monto_total: Number(r.monto_total ?? 0),
		monto_soles: Number(r.monto_soles ?? 0),
		id_valorizacion: r.id_valorizacion == null ? null : Number(r.id_valorizacion)
	}));
}

/** Ticket #190: tareo enviado del personal de cada subcontratista (Personal con su RUC como empleador). */
export async function getTareoSub(client: SupabaseClient): Promise<TareoSub[]> {
	const { data, error } = await client.rpc('fn_rrhh_subcontratista_tareo');
	if (error) {
		if (faltaMigracion(error)) return [];
		throw error;
	}
	return ((data ?? []) as any[]).map((r) => ({
		id_subcontratista: Number(r.id_subcontratista),
		id_centro_costo: Number(r.id_centro_costo),
		inicio: r.inicio,
		fin: r.fin,
		trabajadores: Number(r.trabajadores ?? 0),
		enviado: Number(r.enviado ?? 0),
		pagado: Number(r.pagado ?? 0)
	}));
}

/** Pagado (soles) por valorización, según las transacciones vinculadas a su cuenta por pagar. */
export function pagadoPorValorizacion(pagos: Pick<PagoTransaccionSub, 'id_valorizacion' | 'monto_soles'>[]): Map<number, number> {
	const m = new Map<number, number>();
	for (const p of pagos) if (p.id_valorizacion != null) m.set(p.id_valorizacion, Math.round(((m.get(p.id_valorizacion) ?? 0) + p.monto_soles) * 100) / 100);
	return m;
}

/** Trabajadores activos de Personal por RUC del empleador (vínculo subcontratista). */
export async function getTrabajadoresPorRuc(client: SupabaseClient, hoy: string): Promise<Map<string, number>> {
	const { data, error } = await client.from('personal').select('empleador_ruc, fecha_cese, vinculo').neq('estado', 'baja').not('empleador_ruc', 'is', null);
	if (error) return new Map();
	const m = new Map<string, number>();
	for (const p of data ?? []) {
		const ruc = (p.empleador_ruc ?? '').trim();
		if (!ruc || (p.fecha_cese && p.fecha_cese < hoy)) continue;
		m.set(ruc, (m.get(ruc) ?? 0) + 1);
	}
	return m;
}

// ─────────────────────────── Escritura ───────────────────────────

const RUC_VALIDO = /^\d{11}$/;

export interface DatosProveedorNuevo {
	razon_social: string;
	ruc: string;
	contacto: string;
	telefono: string;
	email: string;
	banco: string;
	cci: string;
	cuenta_banco: string;
	/** Ticket #197: imagen del subcontratista (logo del proveedor). undefined = no se toca. */
	logo_url?: string | null;
}
export interface DatosFichaSub {
	especialidad: string;
	representante: string;
	representante_dni: string;
	direccion: string;
	observacion: string;
}

const vacioANull = (s: string | null | undefined) => (s ?? '').trim() || null;

/**
 * Crea o actualiza un subcontratista. Con `idProveedor` usa un proveedor existente (y actualiza sus datos de
 * contacto); sin él crea el proveedor. El RUC no se puede repetir entre proveedores.
 * Igual que al guardar desde Proveedores, queda con su centro de costo y clasificado como subcontratista
 * ("Producto y Servicio" = VENDEDOR_SUBCONTRATISTA), para poder elegirlo en Finanzas. Si el proveedor ya tenía otro
 * "Producto y Servicio" se respeta, salvo que `clasificar` lo pida.
 */
export async function guardarSubcontratista(
	client: SupabaseClient,
	args: { id?: number; idProveedor?: number | null; proveedor: DatosProveedorNuevo; ficha: DatosFichaSub; clasificar?: boolean; usuario: string | null }
): Promise<number> {
	const p = args.proveedor;
	const ruc = p.ruc.trim();
	if (!p.razon_social.trim()) throw new Error('Ingresa la razón social.');
	if (ruc && !RUC_VALIDO.test(ruc)) throw new Error('El RUC debe tener 11 dígitos.');
	if (!args.ficha.especialidad.trim()) throw new Error('Elige la especialidad.');
	if (ruc) {
		let q = client.from('proveedor').select('id_proveedor, razon_social').eq('ruc', ruc).neq('estado', 'baja');
		if (args.idProveedor) q = q.neq('id_proveedor', args.idProveedor);
		const { data: otro } = await q.limit(1);
		if (otro?.length) throw new Error(`El RUC ${ruc} ya es del proveedor "${otro[0].razon_social}". Elígelo de la lista en vez de crearlo.`);
	}
	const datosProveedor = {
		razon_social: p.razon_social.trim(),
		ruc: vacioANull(ruc),
		contacto: vacioANull(p.contacto),
		telefono: vacioANull(p.telefono),
		email: vacioANull(p.email),
		banco: vacioANull(p.banco),
		cci: vacioANull(p.cci),
		cuenta_banco: vacioANull(p.cuenta_banco),
		...(p.logo_url !== undefined ? { logo_url: p.logo_url } : {})
	};
	let idProveedor = args.idProveedor ?? null;
	let vendedor: string = VENDEDOR_SUBCONTRATISTA;
	if (idProveedor) {
		const { data: actual, error: errActual } = await client.from('proveedor').select('vendedor').eq('id_proveedor', idProveedor).single();
		if (errActual) throw errActual;
		if (!args.clasificar && actual.vendedor?.trim()) vendedor = actual.vendedor;
		const { error } = await client.from('proveedor').update({ ...datosProveedor, vendedor, updated_at: new Date().toISOString() }).eq('id_proveedor', idProveedor);
		if (error) throw error;
	} else {
		const { data, error } = await client.from('proveedor').insert({ ...datosProveedor, vendedor, usuario_registro: args.usuario }).select('id_proveedor').single();
		if (error) throw error;
		idProveedor = data.id_proveedor as number;
	}
	// Secundario al guardado (como en ProveedorModal): si falla, se crea al registrar su primer movimiento.
	const idCentro = await getOrCrearCentroCostoParaEntidad(client, 'proveedor', idProveedor, datosProveedor.razon_social);
	if (idCentro) await sincronizarTipoCentroCostoProveedor(client, idProveedor, vendedor);
	const ficha = {
		id_proveedor: idProveedor,
		especialidad: args.ficha.especialidad.trim(),
		representante: vacioANull(args.ficha.representante),
		representante_dni: vacioANull(args.ficha.representante_dni),
		direccion: vacioANull(args.ficha.direccion),
		observacion: vacioANull(args.ficha.observacion)
	};
	if (args.id) {
		const { error } = await client.from('rrhh_subcontratista').update(ficha).eq('id_subcontratista', args.id);
		if (error) throw error;
		return args.id;
	}
	const { data, error } = await client.from('rrhh_subcontratista').insert({ ...ficha, usuario: args.usuario }).select('id_subcontratista').single();
	if (error) {
		if (error.code !== '23505') throw error;
		// Ticket #178: el proveedor ya tiene ficha. Si estaba dada de baja (no sale en la lista), se restaura con estos datos.
		const { data: previa, error: errPrevia } = await client.from('rrhh_subcontratista').select('id_subcontratista, estado').eq('id_proveedor', idProveedor).maybeSingle();
		if (errPrevia) throw errPrevia;
		if (previa?.estado !== 'baja') throw new Error('Ese proveedor ya está registrado como subcontratista: búscalo en la lista.');
		const { error: errRestaurar } = await client.from('rrhh_subcontratista').update({ ...ficha, estado: 'activo', updated_at: new Date().toISOString() }).eq('id_subcontratista', previa.id_subcontratista);
		if (errRestaurar) throw errRestaurar;
		return previa.id_subcontratista as number;
	}
	return data.id_subcontratista as number;
}

export async function cambiarEstadoSubcontratista(client: SupabaseClient, id: number, estado: 'activo' | 'baja'): Promise<void> {
	const { error } = await client.from('rrhh_subcontratista').update({ estado }).eq('id_subcontratista', id);
	if (error) throw error;
}
/** Borrado real de la ficha RR. HH. (y en cascada sus contratos, valorizaciones, etc.). El proveedor se conserva. */
export async function eliminarSubcontratistaPermanente(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('rrhh_subcontratista').delete().eq('id_subcontratista', id).select('id_subcontratista');
	if (error) throw error;
	if (!data?.length) throw new Error('No se eliminó: solo un administrador puede borrar permanentemente.');
}

export type DatosContrato = Omit<Subcontrato, 'id_subcontrato' | 'created_at' | 'centro' | 'estado'> & { estado?: EstadoSubcontrato };

export function validarContrato(c: DatosContrato): string | null {
	if (!c.id_subcontratista) return 'Elige el subcontratista.';
	if (!c.fecha_inicio || !c.fecha_fin) return 'Ingresa las fechas de inicio y fin.';
	if (c.fecha_fin < c.fecha_inicio) return 'La fecha de fin no puede ser anterior a la de inicio.';
	if (!(Number(c.monto) >= 0)) return 'El monto no es válido.';
	if (c.duracion_meses != null && !(Number(c.duracion_meses) > 0)) return 'La duración en meses debe ser mayor que 0.';
	if (c.plazo_ejecucion != null && !(Number.isInteger(Number(c.plazo_ejecucion)) && Number(c.plazo_ejecucion) > 0)) return 'El plazo de ejecución debe ser un número entero mayor que 0.';
	for (const [v, n] of [[c.objetivo, 'objetivo'], [c.observacion_alcance, 'las observaciones del alcance']] as const)
		if ((v ?? '').length > TOPE_TEXTO_ALCANCE) return `El texto de ${n} supera los ${TOPE_TEXTO_ALCANCE} caracteres.`;
	if ((c.condiciones_pago ?? '').length > TOPE_CONDICIONES_PAGO) return `Las condiciones especiales de pago superan los ${TOPE_CONDICIONES_PAGO} caracteres.`;
	if ((c.suministros ?? []).some((x) => !(Number(x.cantidad) >= 0))) return 'La cantidad de un suministro no es válida.';
	if (!(Number(c.penalidad_diaria) >= 0) || (c.penalidad_unidad === 'pct_diario' && Number(c.penalidad_diaria) > 100)) return 'La penalidad no es válida.';
	for (const [v, n] of [[c.adelanto_pct, 'adelanto'], [c.retencion_pct, 'retención']] as const)
		if (!(Number(v) >= 0 && Number(v) <= 100)) return `El % de ${n} debe estar entre 0 y 100.`;
	return null;
}

export async function guardarContrato(client: SupabaseClient, datos: DatosContrato, id: number | null, usuario: string | null): Promise<number> {
	const error0 = validarContrato(datos);
	if (error0) throw new Error(error0);
	const fila = {
		...datos,
		numero: vacioANull(datos.numero),
		supervisor: vacioANull(datos.supervisor),
		id_supervisor: datos.id_supervisor ?? null,
		alcance: vacioANull(datos.alcance),
		observacion: vacioANull(datos.observacion),
		lugar_ejecucion: vacioANull(datos.lugar_ejecucion),
		periodicidad_pago: vacioANull(datos.periodicidad_pago),
		otras_penalidades: vacioANull(datos.otras_penalidades),
		clausulas_especiales: vacioANull(datos.clausulas_especiales),
		objetivo: vacioANull(datos.objetivo),
		observacion_alcance: vacioANull(datos.observacion_alcance),
		condiciones_pago: vacioANull(datos.condiciones_pago),
		horario_inicio: datos.horario_inicio || null,
		horario_fin: datos.horario_fin || null
	};
	const { data, error } = id
		? await client.from('rrhh_subcontrato').update(fila).eq('id_subcontrato', id).select('id_subcontrato').single()
		: await client.from('rrhh_subcontrato').insert({ ...fila, usuario }).select('id_subcontrato').single();
	if (error) {
		if (error.code === '23505') throw new Error(`Ya existe un contrato con el número "${datos.numero}".`);
		throw error;
	}
	return data.id_subcontrato as number;
}
export async function cambiarEstadoContrato(client: SupabaseClient, id: number, estado: EstadoSubcontrato): Promise<void> {
	const { error } = await client.from('rrhh_subcontrato').update({ estado }).eq('id_subcontrato', id);
	if (error) throw error;
}
/**
 * Estado al restaurar un contrato dado de baja: el que tenía antes. Si se dio de baja antes de que la base lo guardara,
 * vuelve como activo solo si está completo; si no, como borrador.
 */
export const estadoAlRestaurar = (c: DatosContrato & Pick<Subcontrato, 'estado_previo'>): EstadoSubcontrato =>
	c.estado_previo && c.estado_previo !== 'baja' ? c.estado_previo : faltantesContrato(c, Number(c.monto)).length ? 'borrador' : 'activo';
export async function eliminarContratoPermanente(client: SupabaseClient, id: number): Promise<void> {
	const { data, error } = await client.from('rrhh_subcontrato').delete().eq('id_subcontrato', id).select('id_subcontrato');
	if (error) throw error;
	if (!data?.length) throw new Error('No se eliminó: solo un administrador puede borrar permanentemente.');
}

/** Lo que llena quien registra la valorización. El estado, la revisión y el pago se cambian con sus propias acciones. */
export type DatosValorizacion = Omit<
	Valorizacion,
	'id_valorizacion' | 'created_at' | 'estado' | 'fecha_pago' | 'referencia_pago' | 'revisado_por' | 'fecha_revision' | 'comentario_revision' | 'pagado_por'
>;
export const valorizacionEditable = (v: Pick<Valorizacion, 'estado'>) => v.estado === 'pendiente' || v.estado === 'observada';

/** Cambia una valorización solo si sigue en uno de los estados esperados (evita pisar lo que hizo otra persona). */
async function actualizarValorizacion(client: SupabaseClient, id: number, desde: EstadoValorizacion[], cambios: Record<string, unknown>): Promise<void> {
	const { data, error } = await client.from('rrhh_valorizacion').update(cambios).eq('id_valorizacion', id).in('estado', desde).select('id_valorizacion');
	if (error) {
		if (error.code === '42501') throw new Error('No tienes permiso para aprobar ni pagar valorizaciones.');
		throw error;
	}
	if (!data?.length) throw new Error('No se pudo actualizar: la valorización ya cambió de estado o no tienes permiso. Actualiza la página.');
}

/** Registra una valorización (pendiente) o corrige una pendiente / observada, que vuelve a quedar pendiente. */
export async function guardarValorizacion(client: SupabaseClient, datos: DatosValorizacion, id: number | null, usuario: string | null): Promise<void> {
	if (!datos.id_subcontrato) throw new Error('Elige el contrato.');
	if (!(datos.monto_bruto > 0)) throw new Error('Ingresa el monto valorizado.');
	if (datos.periodo_inicio && datos.periodo_fin && datos.periodo_fin < datos.periodo_inicio) throw new Error('El periodo termina antes de empezar.');
	if (datos.avance_pct != null && !(datos.avance_pct >= 0 && datos.avance_pct <= 100)) throw new Error('El avance va de 0 a 100 %.');
	const fila = {
		id_subcontrato: datos.id_subcontrato,
		numero: datos.numero,
		fecha: datos.fecha,
		periodo_inicio: datos.periodo_inicio,
		periodo_fin: datos.periodo_fin,
		avance_pct: datos.avance_pct,
		monto_bruto: datos.monto_bruto,
		amortizacion: datos.amortizacion,
		retencion: datos.retencion,
		penalidad: datos.penalidad,
		monto_neto: datos.monto_neto,
		observacion: vacioANull(datos.observacion),
		archivo_url: datos.archivo_url,
		estado: 'pendiente' as const
	};
	try {
		if (id) await actualizarValorizacion(client, id, ['pendiente', 'observada'], fila);
		else {
			const { error } = await client.from('rrhh_valorizacion').insert({ ...fila, usuario });
			if (error) throw error;
		}
	} catch (err) {
		if ((err as { code?: string }).code === '23505') throw new Error(`El contrato ya tiene la valorización N° ${datos.numero}.`);
		throw err;
	}
}
export const aprobarValorizacion = (client: SupabaseClient, id: number) => actualizarValorizacion(client, id, ['pendiente'], { estado: 'aprobada' });
/** Devuelve la valorización a quien la registró, con el motivo, para que la corrija. */
export async function observarValorizacion(client: SupabaseClient, id: number, motivo: string): Promise<void> {
	if (!motivo.trim()) throw new Error('Indica el motivo de la observación.');
	await actualizarValorizacion(client, id, ['pendiente', 'aprobada'], { estado: 'observada', comentario_revision: motivo.trim() });
}
export async function registrarPago(client: SupabaseClient, id: number, fecha: string, referencia: string): Promise<void> {
	if (!fecha) throw new Error('Ingresa la fecha de pago.');
	await actualizarValorizacion(client, id, ['aprobada'], { estado: 'pagada', fecha_pago: fecha, referencia_pago: vacioANull(referencia) });
}
/** Deshace un pago registrado por error: vuelve a "aprobada" y se borran la fecha y la referencia. */
export const anularPago = (client: SupabaseClient, id: number) => actualizarValorizacion(client, id, ['pagada'], { estado: 'aprobada' });

export type DatosEvaluacionSub = Omit<EvaluacionSub, 'id_evaluacion' | 'created_at' | 'puntaje'>;
export async function guardarEvaluacionSub(client: SupabaseClient, datos: DatosEvaluacionSub, id: number | null): Promise<void> {
	if (!datos.id_subcontratista) throw new Error('Elige el subcontratista.');
	if (!datos.fecha) throw new Error('Ingresa el periodo de evaluación.');
	const criterios = datos.criterios.map((c) => ({ ...c, puntaje: Number(c.puntaje) }));
	for (const c of criterios) if (!(c.puntaje >= 0 && c.puntaje <= 100) || !Number.isFinite(c.puntaje)) throw new Error(`«${c.nombre}»: la calificación va de 0 a 100.`);
	if (criterios.reduce((t, c) => t + c.peso, 0) !== 100) throw new Error('Las ponderaciones deben sumar 100.');
	// Los 4 de siempre se llenan si el ámbito tiene ese criterio (reportes antiguos); la nota la calcula la base.
	const de = (k: string) => criterios.find((c) => c.clave === k)?.puntaje ?? null;
	const fila = { ...datos, criterios, calidad: de('calidad'), plazo: de('plazo'), seguridad: de('seguridad'), orden: de('orden'), comentario: vacioANull(datos.comentario), puntaje: notaPonderada(criterios) };
	const { error } = id ? await client.from('rrhh_subcontratista_evaluacion').update(fila).eq('id_evaluacion', id) : await client.from('rrhh_subcontratista_evaluacion').insert(fila);
	if (error?.code === 'PGRST204' || error?.code === '42703') throw new Error('Falta actualizar la base de datos de Subcontratistas (migración «Evaluación por ámbito»). Pide al administrador del sistema que la aplique.');
	if (error?.code === 'P0001') throw new Error(error.message);
	if (error) throw error;
}

export type DatosIncidencia = Omit<Incidencia, 'id_incidencia' | 'created_at'>;
export async function guardarIncidencia(client: SupabaseClient, datos: DatosIncidencia, id: number | null, usuario: string | null): Promise<void> {
	if (!datos.id_subcontrato) throw new Error('Elige el contrato.');
	if (!datos.descripcion.trim()) throw new Error('Describe la incidencia.');
	const fila = { ...datos, accion: vacioANull(datos.accion), fecha_cierre: datos.estado === 'cerrada' ? datos.fecha_cierre : null };
	const { error } = id ? await client.from('rrhh_subcontrato_incidencia').update(fila).eq('id_incidencia', id) : await client.from('rrhh_subcontrato_incidencia').insert({ ...fila, usuario });
	if (error) throw error;
}

export type DatosDocumento = Omit<DocumentoSub, 'id_documento' | 'created_at'>;
export async function guardarDocumento(client: SupabaseClient, datos: DatosDocumento, id: number | null, usuario: string | null): Promise<void> {
	if (!datos.id_subcontratista) throw new Error('Elige el subcontratista.');
	if (!datos.nombre.trim()) throw new Error('Ingresa el nombre del documento.');
	const { error } = id ? await client.from('rrhh_subcontratista_documento').update(datos).eq('id_documento', id) : await client.from('rrhh_subcontratista_documento').insert({ ...datos, usuario });
	if (error) throw error;
}

/** Borra una fila de las tablas de detalle (valorización, evaluación, incidencia, documento). */
export async function eliminarDetalle(
	client: SupabaseClient,
	tabla: 'rrhh_valorizacion' | 'rrhh_subcontratista_evaluacion' | 'rrhh_subcontrato_incidencia' | 'rrhh_subcontratista_documento',
	id: number
): Promise<void> {
	const pk = { rrhh_valorizacion: 'id_valorizacion', rrhh_subcontratista_evaluacion: 'id_evaluacion', rrhh_subcontrato_incidencia: 'id_incidencia', rrhh_subcontratista_documento: 'id_documento' }[tabla];
	const { data, error } = await client.from(tabla).delete().eq(pk, id).select(pk);
	if (error) throw error;
	if (!data?.length) throw new Error('No se eliminó: el registro ya no existe o no tienes permiso.');
}

// ─────────────────────────── Formulario "Nuevo Subcontrato" ───────────────────────────

export const usaPartidas = (c: Pick<DatosContrato, 'modalidad_pago'>) => c.modalidad_pago !== 'planilla';
export const usaPlanilla = (c: Pick<DatosContrato, 'modalidad_pago'>) => c.modalidad_pago !== 'partidas';

/**
 * Validación completa para registrar el contrato (no aplica a un borrador). Devuelve la lista de faltantes. Solo revisa
 * el detalle que usa la modalidad elegida: al cambiar de modalidad, las filas de la otra quedan guardadas pero ocultas.
 */
export function faltantesContrato(c: DatosContrato, totalContrato: number): string[] {
	const f: string[] = [];
	if (!c.id_subcontratista) f.push('Subcontratista');
	if (!c.id_centro_costo) f.push('Obra / Proyecto');
	if (!c.fecha_inicio || !c.fecha_fin) f.push('Fechas de inicio y fin');
	if (!(totalContrato > 0)) f.push('Valor del contrato (partidas o valor referencial)');
	if (usaPartidas(c) && c.partidas.some((p) => !p.descripcion.trim())) f.push('Descripción de todas las partidas');
	if (usaPlanilla(c) && c.planilla.some((p) => !p.cargo.trim())) f.push('Cargo de todo el personal');
	if (usaPlanilla(c) && (c.equipos ?? []).some((e) => !e.nombre.trim())) f.push('Nombre de todos los equipos y herramientas');
	if ((c.actividades ?? []).some((a) => !a.descripcion.trim())) f.push('Descripción de todas las actividades');
	if ((c.entregables ?? []).some((e) => !e.nombre.trim())) f.push('Nombre de todos los entregables');
	if ((c.exclusiones ?? []).some((e) => !e.descripcion.trim())) f.push('Descripción de todas las exclusiones');
	if ((c.suministros ?? []).some((x) => !x.descripcion.trim())) f.push('Descripción de todos los suministros de CONSTRUNI');
	return f;
}

export async function getContrato(client: SupabaseClient, id: number): Promise<Subcontrato> {
	const { data, error } = await client.from('rrhh_subcontrato').select(SELECT_CONTRATO).eq('id_subcontrato', id).single();
	if (error) throw error;
	const c: any = data;
	const num = (x: unknown) => Number(x ?? 0);
	return {
		...c,
		monto: num(c.monto),
		adelanto_pct: num(c.adelanto_pct),
		retencion_pct: num(c.retencion_pct),
		penalidad_diaria: num(c.penalidad_diaria),
		igv_pct: c.igv_pct == null ? 18 : num(c.igv_pct),
		garantia_pct: num(c.garantia_pct),
		valor_referencial: num(c.valor_referencial),
		duracion_meses: c.duracion_meses == null ? null : num(c.duracion_meses),
		partidas: Array.isArray(c.partidas) ? c.partidas : [],
		planilla: Array.isArray(c.planilla) ? c.planilla : [],
		equipos: Array.isArray(c.equipos) ? c.equipos : [],
		plazo_ejecucion: c.plazo_ejecucion == null ? null : num(c.plazo_ejecucion),
		actividades: Array.isArray(c.actividades) ? c.actividades : [],
		entregables: Array.isArray(c.entregables) ? c.entregables : [],
		exclusiones: Array.isArray(c.exclusiones) ? c.exclusiones : [],
		responsabilidades: Array.isArray(c.responsabilidades) ? c.responsabilidades : [],
		normas: Array.isArray(c.normas) ? c.normas : [],
		suministros: Array.isArray(c.suministros) ? c.suministros : [],
		horario_inicio: c.horario_inicio ? String(c.horario_inicio).slice(0, 5) : null,
		horario_fin: c.horario_fin ? String(c.horario_fin).slice(0, 5) : null,
		centro: aCentro(c.centro)
	};
}

/** Personal activo (por id), para elegir el supervisor responsable (por parte de la empresa). */
export async function getSupervisoresSub(client: SupabaseClient): Promise<{ value: string; label: string; detalle?: string }[]> {
	const { data, error } = await client.from('personal').select('id_personal, nombre, cargo').neq('estado', 'baja').order('nombre');
	if (error) throw error;
	return (data ?? []).filter((p) => p.nombre?.trim()).map((p) => ({ value: String(p.id_personal), label: p.nombre.trim(), detalle: p.cargo ?? undefined }));
}

export async function getSubcontratistasActivos(client: SupabaseClient): Promise<Subcontratista[]> {
	const { data, error } = await client.from('rrhh_subcontratista').select(SELECT_SUB).neq('estado', 'baja').order('id_subcontratista');
	if (error) throw error;
	return (data ?? []) as Subcontratista[];
}

export async function getDocumentosContrato(client: SupabaseClient, idContrato: number): Promise<DocumentoSub[]> {
	const { data, error } = await client.from('rrhh_subcontratista_documento').select('*').eq('id_subcontrato', idContrato);
	if (error) throw error;
	return (data ?? []) as DocumentoSub[];
}

/** Partidas del catálogo (Proyectos → Catálogo) para agregarlas a la estructura del contrato. */
export async function getPartidasCatalogo(client: SupabaseClient): Promise<{ codigo: string; nombre: string; unidad: string; precio_referencia: number }[]> {
	const { data, error } = await client.from('partida_catalogo').select('codigo, nombre, unidad, precio_referencia').eq('activo', true).order('codigo');
	if (error) return [];
	return (data ?? []).map((p: any) => ({ codigo: p.codigo ?? '', nombre: p.nombre ?? '', unidad: p.unidad ?? '', precio_referencia: Number(p.precio_referencia ?? 0) }));
}

/** Guarda la experiencia en obras similares (y, si se indica, la especialidad) en la ficha del subcontratista. */
export async function guardarExperiencia(client: SupabaseClient, idSubcontratista: number, experiencia: string, especialidad?: string): Promise<void> {
	const cambios: Record<string, string | null> = { experiencia: vacioANull(experiencia) };
	if (especialidad?.trim()) cambios.especialidad = especialidad.trim();
	const { error } = await client.from('rrhh_subcontratista').update(cambios).eq('id_subcontratista', idSubcontratista);
	if (error) throw error;
}

/** Documentos del formulario: uno por tipo (la clave es el tipo de documento). */
export const DOCUMENTOS_CONTRATO: { tipo: TipoDocumento; titulo: string; icono: string }[] = [
	{ tipo: 'contrato', titulo: 'Contrato Firmado', icono: 'fa-file-signature' },
	{ tipo: 'ficha_ruc', titulo: 'RUC / Ficha RUC', icono: 'fa-id-card' },
	{ tipo: 'cronograma', titulo: 'Cronograma de Trabajo', icono: 'fa-calendar-days' },
	{ tipo: 'presupuesto', titulo: 'Presupuesto / Oferta', icono: 'fa-file-invoice-dollar' },
	{ tipo: 'garantia', titulo: 'Garantía de Fiel Cumplimiento', icono: 'fa-shield-halved' },
	{ tipo: 'otro', titulo: 'Otros Documentos', icono: 'fa-folder-open' }
];

/**
 * Deja los documentos del contrato como en el formulario: crea los nuevos, actualiza el enlace de los cambiados y
 * borra los que se quitaron (solo los de los tipos del formulario y de ESTE contrato).
 */
export async function sincronizarDocumentosContrato(
	client: SupabaseClient,
	idSubcontratista: number,
	idContrato: number,
	urls: Partial<Record<TipoDocumento, string | null>>,
	usuario: string | null
): Promise<void> {
	const actuales = await getDocumentosContrato(client, idContrato);
	for (const d of DOCUMENTOS_CONTRATO) {
		const url = urls[d.tipo] ?? null;
		const existente = actuales.find((x) => x.tipo === d.tipo);
		if (existente && !url) {
			const { error } = await client.from('rrhh_subcontratista_documento').delete().eq('id_documento', existente.id_documento);
			if (error) throw error;
		} else if (existente && url && existente.archivo_url !== url) {
			const { error } = await client.from('rrhh_subcontratista_documento').update({ archivo_url: url, id_subcontratista: idSubcontratista }).eq('id_documento', existente.id_documento);
			if (error) throw error;
		} else if (!existente && url) {
			const { error } = await client
				.from('rrhh_subcontratista_documento')
				.insert({ id_subcontratista: idSubcontratista, id_subcontrato: idContrato, tipo: d.tipo, nombre: d.titulo, archivo_url: url, usuario });
			if (error) throw error;
		}
	}
}
