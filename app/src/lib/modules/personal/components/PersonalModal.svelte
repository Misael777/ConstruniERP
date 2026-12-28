<script lang="ts">
	/**
	 * Ficha del trabajador (crear / editar). Obligatorios: documento, nombres, apellidos, régimen y código de
	 * huellero; el resto se completa cuando se tenga. El código de huellero se llena con el DNI mientras el
	 * usuario no lo cambie. Desplegables con SelectConSaldo (formato estándar del ERP, con buscador).
	 * "Huelleros donde marca" no depende de la obra: al elegir obra o área se marcan solos sus huelleros (y se
	 * desmarcan los de la anterior), pero se puede elegir cualquiera, p. ej. el de oficina.
	 */
	import { untrack } from 'svelte';
	import { fade, scale } from 'svelte/transition';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import HistorialAsignaciones from './HistorialAsignaciones.svelte';
	import AptitudesInput from '$lib/modules/asistencia/components/AptitudesInput.svelte';
	import InputConLista from '$lib/shared/components/InputConLista.svelte';
	import CargoModal from './CargoModal.svelte';
	import RemuneracionModal from './RemuneracionModal.svelte';
	import { catalogoAptitudes } from '$lib/modules/asistencia/services/tareo.service';
	import {
		TIPOS_DOCUMENTO,
		SEXOS,
		REGIMENES,
		REGIMENES_ANTERIORES,
		CARGOS_SUGERIDOS,
		CARGOS_POR_AREA,
		CARGOS_REFERENTE,
		VINCULOS,
		TAMANOS_EMPRESA,
		vinculoDe,
		usaCategoria,
		etiquetaCategoria,
		SISTEMAS_PENSION,
		PERIODICIDADES_PAGO,
		etiquetaMonto,
		etiqueta,
		guardarPersonal,
		obrasDe,
		getCargosHistorial,
		guardarCargosHistorial,
		cargoActual,
		cargoAbierto,
		aptitudesDeCargos,
		getRemuneraciones,
		guardarRemuneraciones,
		remuneracionVigente,
		periodicidadConDias,
		NIVELES_APTITUD,
		type RemuneracionHistorial,
		type CargoHistorial,
		type Personal,
		type DatosPersonal
	} from '$lib/modules/personal/services/personal.service';
	import type { HuelleroElegible } from '$lib/modules/asistencia/services/huelleros.service';
	import { reducirFoto, subirFotoPersonal, FOTO_MAX_BYTES } from '$lib/modules/personal/services/personalFoto';
	import { diag } from '$lib/shared/diagnostico.svelte';
	import { reportarDiagnostico } from '$lib/shared/auditoria';
	import { cargarFotoUsuario } from '$lib/stores/permisos.svelte';
	import { borrarArchivosDriveHuerfanos } from '$lib/shared/borrarArchivosDrive';
	import { uploadProjectDocument } from '$lib/shared/uploadProjectDocument';
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import { esTelefono } from '$lib/shared/accesoRapido';
	import { EMPRESA_NOMBRE } from '$lib/shared/empresaConstantes';
	import { permisosState, hasPermiso, isAdmin } from '$lib/stores/permisos.svelte';
	import { getJefes, guardarJefes } from '$lib/modules/asistencia/services/responsables.service';
	import EvaluarCargoModal from './EvaluarCargoModal.svelte';
	import { PERIODICIDADES, type Periodicidad } from '$lib/modules/evaluaciones/services/evaluacionPeriodica.service';
	import PlanMejora from '$lib/modules/rrhh/components/planMejora/PlanMejora.svelte';
	import ConfirmModalPlan from '$lib/shared/components/ConfirmModal.svelte';
	import {
		getDocumentosPersonal,
		guardarDocumentosPersonal,
		subirArchivoPersonal,
		TIPOS_SEGURO,
		BANCOS,
		ASEGURADORAS,
		DIAS_AVISO_SEGURO,
		DIAS_AVISO_CONTRATO,
		type ContratoPersonal,
		type CuentaBancariaPersonal,
		type SeguroPersonal
	} from '$lib/modules/personal/services/personalDocumentos.service';

	let {
		open,
		personal = null,
		obras,
		huelleros,
		onClose,
		onSaved,
		seccionInicial = null,
		periodoPlan = null,
		evaluarAlAbrir = false
	}: {
		open: boolean;
		/** null = nuevo trabajador. */
		personal?: Personal | null;
		/** Sección con la que se abre (p. ej. 'plan' desde Evaluaciones → Planes de mejora). */
		seccionInicial?: string | null;
		/** Mes del plan de mejora a mostrar (AAAA-MM). */
		periodoPlan?: string | null;
		/** Tickets #203/#204: desde Evaluaciones se abre la ficha en «Cargo y remuneración» con la evaluación del cargo vigente. */
		evaluarAlAbrir?: boolean;
		obras: { value: string; label: string; grupo?: string }[];
		/** Para proponer, en un alta, los huelleros de la obra o área elegida. */
		huelleros: HuelleroElegible[];
		onClose: () => void;
		onSaved: () => void;
	} = $props();

	const VACIO: DatosPersonal = {
		pin: '',
		tipo_documento: 'DNI',
		numero_documento: '',
		nombres: '',
		apellidos: '',
		fecha_nacimiento: null,
		sexo: null,
		telefono: '',
		direccion: '',
		contacto_emergencia_nombre: '',
		contacto_emergencia_telefono: '',
		regimen: null,
		categoria: null,
		cargo: '',
		periodicidad_pago: null,
		monto_pago: null,
		id_centro_costo: null,
		id_horario: null,
		fecha_ingreso: null,
		fecha_cese: null,
		motivo_cese: '',
		sistema_pension: null,
		cuspp: '',
		banco: '',
		numero_cuenta: '',
		cci: '',
		sctr_poliza: '',
		sctr_vencimiento: null,
		examen_medico_vencimiento: null,
		responsable_vencimientos: null,
		consentimiento_biometrico: false,
		consentimiento_fecha: null,
		id_empleado: null,
		foto_url: null,
		dni_url: null,
		certiadulto_url: null,
		referente_nombre: '',
		referente_cargo: null,
		id_jefe_inmediato: null,
		modalidad: null,
		vinculo: null,
		empleador_nombre: '',
		empleador_ruc: '',
		empleador_tamano: null,
		monto_pago_desde: null
	};

	let form = $state<DatosPersonal>({ ...VACIO });

	let errores = $state<Record<string, string>>({});
	let guardando = $state(false);
	let huellerosElegidos = $state<number[]>([]);

	$effect(() => {
		if (!open) return;
		const p = personal;
		// Ticket #121 (la foto "no aparece"): este efecto solo debe correr al abrir la ficha o cambiar de trabajador.
		// quitarFotoNueva() lee fotoNuevaUrl, y sin untrack el efecto quedaba suscrito a ella: al elegir una foto se
		// volvía a ejecutar, borraba la foto recién elegida y reiniciaba el formulario (sin ningún error visible).
		untrack(() => iniciarFicha(p));
	});

	// Ticket #118 (26/11/2026): aptitudes del trabajador (lo que sabe en campo); el tareo de Obra las compara con las que
	// piden los requerimientos de personal. Ticket #144: las de cada cargo (con su nivel) se registran en el cargo; aquí
	// quedan las "otras". personal.aptitudes = las de los cargos vigentes + las otras. Sin la migración 20261127120000
	// no se guardan.
	let aptitudes = $state<string[]>([]);
	let aptitudesSugeridas = $state<string[]>([]);

	// Ticket #204: ¿tiene evaluación periódica? y cada cuánto (migración 20261228100000; sin ella no se muestra).
	const conEvaluacionPeriodica = $derived(!personal || 'evaluacion_periodica' in personal);
	let evPeriodica = $state(false);
	let evPeriodicidad = $state<Periodicidad | ''>('');
	let evFechaLimite = $state('');

	function iniciarFicha(personal: Personal | null) {
		const ev = (personal ?? {}) as { evaluacion_periodica?: boolean; evaluacion_periodicidad?: Periodicidad | null; evaluacion_fecha_limite?: string | null };
		evPeriodica = !!ev.evaluacion_periodica;
		evPeriodicidad = ev.evaluacion_periodicidad ?? '';
		evFechaLimite = ev.evaluacion_fecha_limite ?? '';
		aptitudes = [...(personal?.aptitudes ?? [])];
		void catalogoAptitudes(supabase).then((a) => (aptitudesSugeridas = a)).catch(() => {});
		const base: DatosPersonal = { ...VACIO };
		if (personal) for (const k of Object.keys(VACIO) as (keyof DatosPersonal)[]) (base as any)[k] = personal[k] ?? VACIO[k];
		// Llegó desde el huellero (solo trae su nombre en un texto): se propone primera palabra = nombres, resto =
		// apellidos, para no volver a escribirlo. Se revisa y corrige antes de guardar.
		if (personal?.nombre && !personal.nombres && !personal.apellidos) {
			const [primero, ...resto] = personal.nombre.trim().split(/\s+/);
			base.nombres = primero ?? '';
			base.apellidos = resto.join(' ');
		}
		form = base;
		errores = {};
		dniNuevo = null;
		certNuevo = null;
		huellerosElegidos = (personal?.personal_huellero ?? []).map((v) => v.id_dispositivo);
		quitarFotoNueva();
		obrasElegidas = personal ? obrasDe(personal) : [];
		cargarCargos(personal?.id_personal ?? null);
		cargarDocumentos(personal);
		jefesSel = personal?.id_jefe_inmediato ? [personal.id_jefe_inmediato] : [];
		if (personal) {
			const id = personal.id_personal;
			void getJefes(supabase, personal)
				.then((ids) => {
					if (personal?.id_personal === id) jefesSel = ids;
				})
				.catch(() => {});
		}
	}

	// ── Ticket #110: contratos, cuentas bancarias y seguros (historiales; se guardan con la ficha) ──
	let contratos = $state<ContratoPersonal[]>([]);
	/** Los que había al abrir: solo esos se pueden dar de baja al quitarlos de la lista. */
	let contratosCargados: number[] = [];
	let cuentas = $state<CuentaBancariaPersonal[]>([]);
	let seguros = $state<SeguroPersonal[]>([]);
	let docsDisponible = $state(true);
	let subiendo = $state<string | null>(null);

	async function cargarDocumentos(p: Personal | null) {
		contratos = [];
		contratosCargados = [];
		seguros = [];
		// Ficha con banco de la versión anterior (un solo campo): se propone como su cuenta principal.
		const legado = (x: Personal | null): CuentaBancariaPersonal[] =>
			x?.banco || x?.numero_cuenta || x?.cci ? [{ banco: x.banco ?? '', moneda: 'PEN', numero_cuenta: x.numero_cuenta ?? '', cci: x.cci ?? '', principal: true }] : [];
		cuentas = legado(p);
		if (!p) return;
		try {
			const d = await getDocumentosPersonal(supabase, p.id_personal);
			if (personal?.id_personal !== p.id_personal) return;
			docsDisponible = d.disponible;
			contratos = d.contratos;
			contratosCargados = d.contratos.map((c) => c.id_contrato!);
			seguros = d.seguros;
			cuentas = d.cuentas.length ? d.cuentas : legado(p);
		} catch {
			docsDisponible = false;
		}
	}

	async function subirArchivo(e: Event, tipo: 'contrato' | 'seguro', fila: { archivo_url: string | null }, clave: string) {
		const input = e.currentTarget as HTMLInputElement;
		const archivo = input.files?.[0];
		input.value = '';
		if (!archivo) return;
		if (archivo.size > 20 * 1024 * 1024) return void toast.error('El archivo pesa más de 20 MB.');
		subiendo = clave;
		try {
			fila.archivo_url = await subirArchivoPersonal(archivo, form.numero_documento ?? '', tipo);
			toast.success('Archivo subido. Se guarda al pulsar «Guardar cambios».');
		} catch (err) {
			reportarDiagnostico(`Personal: no se pudo subir el ${tipo}`, describeError(err));
			toast.error(`No se pudo subir el archivo. ${describeError(err)}`);
		} finally {
			subiendo = null;
		}
	}
	const elegirPrincipal = (i: number) => (cuentas = cuentas.map((c, j) => ({ ...c, principal: i === j })));
	const opcionesRegimen = $derived(
		form.regimen && REGIMENES_ANTERIORES.some((r) => r.value === form.regimen) ? [...REGIMENES, ...REGIMENES_ANTERIORES.filter((r) => r.value === form.regimen)] : REGIMENES
	);

	// Historial de cargos (personal_cargo_historial): varios por trabajador, cada uno con sus fechas. El tramo sin
	// fecha "hasta" es el cargo actual y se copia a personal.cargo al guardar.
	let cargos = $state<CargoHistorial[]>([]);
	let cargandoCargos = $state(false);
	let erroresCargos = $state<Record<number, string>>({});
	const hoyIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });

	// Ticket #144: historial de remuneraciones. null = la base aún no tiene la tabla (migración 20261127140000): entonces
	// se usan los campos de "Condiciones actuales" como antes, y los cargos no tienen clasificación ni aptitudes.
	let remuneraciones = $state<RemuneracionHistorial[] | null>(null);
	const conHistorialNuevo = $derived(remuneraciones !== null);
	const diaAntes = (f: string) => new Date(Date.parse(`${f}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);

	async function cargarCargos(id: number | null) {
		cargos = [];
		erroresCargos = {};
		remuneraciones = null;
		cargandoCargos = true;
		try {
			const [lista, remus] = await Promise.all([id ? getCargosHistorial(supabase, id) : Promise.resolve([]), getRemuneraciones(supabase, id ?? 0).catch(() => null)]);
			if ((personal?.id_personal ?? null) !== id) return;
			cargos = lista;
			remuneraciones = remus;
			if (untrack(() => evaluarAlAbrir) && !evaluarHecho) {
				evaluarHecho = true;
				evaluarTramo = tramoParaEvaluar(lista);
				if (!evaluarTramo) toast.info('Registra y guarda su cargo actual para poder evaluarlo.');
			}
			// Las aptitudes de los cargos se muestran con su cargo; aquí quedan solo las "otras".
			const delCargo = new Set(aptitudesDeCargos(lista).map((a) => a.toLowerCase()));
			aptitudes = (personal?.aptitudes ?? []).filter((a) => !delCargo.has(a.toLowerCase()));
		} catch (err) {
			toast.error(`No se pudo leer el historial de cargos. ${describeError(err)}`);
		} finally {
			cargandoCargos = false;
		}
	}

	// ── Registrar / editar / ver un cargo (modal con sus aptitudes técnicas) ──
	let cargoModal = $state<{ c: CargoHistorial; indice: number | null; soloLectura: boolean } | null>(null);
	// Ticket #152: "Evaluar cargo" (solo cargos ya guardados: la evaluación queda ligada al tramo).
	let evaluarTramo = $state<CargoHistorial | null>(null);
	let evaluarHecho = false;
	$effect(() => {
		if (!open) evaluarHecho = false;
	});
	/** El cargo principal vigente ya guardado (o el más reciente), para «Evaluar». */
	function tramoParaEvaluar(lista: CargoHistorial[]): CargoHistorial | null {
		const guardados = lista.filter((c) => c.id_cargo_historial);
		const vigentes = guardados.filter((c) => cargoAbierto(c, hoyIso()));
		return vigentes.find((c) => (c.clasificacion ?? 'principal') === 'principal') ?? vigentes[0] ?? [...guardados].sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio))[0] ?? null;
	}
	function agregarCargo() {
		const hayPrincipal = cargos.some((c) => cargoAbierto(c, hoyIso()) && (c.clasificacion ?? 'principal') === 'principal');
		cargoModal = {
			c: { cargo: '', fecha_inicio: hoyIso(), fecha_fin: null, observacion: null, clasificacion: conHistorialNuevo && hayPrincipal ? 'secundario' : 'principal', aptitudes: [] },
			indice: null,
			soloLectura: false
		};
	}
	function guardarCargoModal(c: CargoHistorial) {
		if (!cargoModal) return;
		if (cargoModal.indice != null) {
			const i = cargoModal.indice;
			cargos = cargos.map((x, j) => (j === i ? c : x));
		} else {
			// Un nuevo cargo PRINCIPAL cierra el principal vigente el día anterior (los secundarios siguen). Sin la migración,
			// como antes: cierra el cargo vigente.
			const esPrincipal = (c.clasificacion ?? 'principal') === 'principal';
			const ayer = diaAntes(c.fecha_inicio);
			cargos = [
				c,
				...cargos.map((x) =>
					esPrincipal && !x.fecha_fin && (!conHistorialNuevo || (x.clasificacion ?? 'principal') === 'principal') && x.fecha_inicio <= ayer ? { ...x, fecha_fin: ayer } : x
				)
			];
		}
		erroresCargos = {};
		cargoModal = null;
	}
	/** Dar de baja un cargo vigente: queda cerrado hoy (se guarda con la ficha). */
	function darDeBajaCargo(i: number) {
		const hoy = hoyIso();
		cargos = cargos.map((c, j) => (j === i ? { ...c, fecha_fin: c.fecha_inicio > hoy ? c.fecha_inicio : hoy } : c));
	}
	function quitarCargo(i: number) {
		cargos = cargos.filter((_, j) => j !== i);
		erroresCargos = {};
	}

	// ── Historial de remuneraciones ──
	let remuModal = $state<{ r: RemuneracionHistorial; indice: number | null; soloLectura: boolean } | null>(null);
	const remuVigente = $derived(remuneraciones ? remuneracionVigente(remuneraciones, hoyIso()) : null);
	function nuevaRemuneracion() {
		const v = remuVigente;
		remuModal = { r: { fecha_inicio: hoyIso(), fecha_fin: null, periodicidad: v?.periodicidad ?? (form.periodicidad_pago as RemuneracionHistorial['periodicidad']) ?? 'semanal', monto: 0, observacion: null }, indice: null, soloLectura: false };
	}
	function guardarRemuModal(r: RemuneracionHistorial) {
		if (!remuModal || !remuneraciones) return;
		if (remuModal.indice != null) {
			const i = remuModal.indice;
			remuneraciones = remuneraciones.map((x, j) => (j === i ? r : x));
		} else {
			const ayer = diaAntes(r.fecha_inicio);
			remuneraciones = [r, ...remuneraciones.map((x) => (!x.fecha_fin && x.fecha_inicio <= ayer ? { ...x, fecha_fin: ayer } : x))].sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio));
		}
		remuModal = null;
		// La vigente se refleja en las condiciones de la ficha (periodicidad, monto y desde), que usan el tareo y la planilla.
		const v = remuneracionVigente(remuneraciones, hoyIso());
		if (v) {
			form.periodicidad_pago = v.periodicidad as DatosPersonal['periodicidad_pago'];
			if (v.dias_laborables !== undefined) form.dias_laborables = v.dias_laborables;
			form.monto_pago = v.monto;
			form.monto_pago_desde = v.fecha_inicio;
		}
	}
	function estadoTramo(desde: string, hasta: string | null): { texto: string; clase: string } {
		const hoy = hoyIso();
		if (desde > hoy) return { texto: 'Programado', clase: 'bg-orange-50 text-orange-700 border-orange-200' };
		if (!hasta || hasta >= hoy) return { texto: 'Vigente', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
		return { texto: 'Finalizado', clase: 'bg-slate-100 text-slate-600 border-slate-200' };
	}

	function duracionCargo(c: CargoHistorial): string {
		if (!c.fecha_inicio) return '';
		const fin = c.fecha_fin || hoyIso();
		const dias = Math.round((Date.parse(fin) - Date.parse(c.fecha_inicio)) / 86400000) + 1;
		if (dias < 1) return '';
		const meses = Math.floor(dias / 30.44);
		if (meses >= 12) return `${Math.floor(meses / 12)} a ${meses % 12 ? `${meses % 12} m` : ''}`.trim();
		return meses ? `${meses} ${meses === 1 ? 'mes' : 'meses'}` : `${dias} ${dias === 1 ? 'día' : 'días'}`;
	}

	// Foto: se reduce al elegirla (vista previa inmediata) y se sube recién al guardar, así cancelar no deja
	// archivos sueltos en Drive. accept="image/*" en Android ofrece cámara o galería; en PC, el explorador.
	let fotoNueva = $state<Blob | null>(null);
	let fotoNuevaUrl = $state<string | null>(null);
	let procesandoFoto = $state(false);
	// En PC el botón «Cámara» solo volvía a abrir el explorador de archivos (y el aviso de girar la cámara no aplica):
	// se muestra solo en el teléfono.
	// Ticket #125: usuarios del ERP (por nombre) para "Responsable de los vencimientos".
	let responsablesErp = $state<{ value: string; label: string }[]>([]);
	void supabase
		.from('empleados')
		.select('nombre')
		.eq('estado', 'activo')
		.order('nombre')
		.then(({ data }) => (responsablesErp = (data ?? []).filter((e) => e.nombre).map((e) => ({ value: e.nombre as string, label: e.nombre as string }))));
	// Ticket #170: jefes inmediatos (varios). Editan la ficha del trabajador (desde el Tareo); ya no aprueban el tareo.
	// Los asigna quien tiene el módulo Personal o el administrador (un jefe que edita la ficha no cambia sus jefes).
	let jefesSel = $state<number[]>([]);
	const puedeCambiarJefes = isAdmin() || hasPermiso('ver_rrhh_personal');
	let jefesErp = $state<{ value: string; label: string }[]>([]);
	void supabase
		.from('empleados')
		.select('id, nombre')
		.eq('estado', 'activo')
		.order('nombre')
		.then(({ data }) => (jefesErp = (data ?? []).filter((e) => e.nombre).map((e) => ({ value: String(e.id), label: e.nombre as string }))));
	const MODALIDADES = [
		{ value: 'presencial', label: 'Presencial' },
		{ value: 'remoto', label: 'Remoto' },
		{ value: 'hibrido', label: 'Híbrido' }
	];
	let telefono = $state(false);
	void esTelefono().then((v) => (telefono = v)).catch(() => {});
	const fotoVista = $derived(fotoNuevaUrl ?? (form.foto_url ? toDriveThumbnailUrl(form.foto_url, 300) : null));

	function quitarFotoNueva() {
		if (fotoNuevaUrl) URL.revokeObjectURL(fotoNuevaUrl);
		fotoNueva = null;
		fotoNuevaUrl = null;
	}

	async function elegirFoto(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = ''; // permite volver a elegir el mismo archivo
		diag('Foto del trabajador: archivo elegido', { hay: !!file, tipo: file?.type, bytes: file?.size, nombre: file?.name });
		if (!file) return;
		// La galería de Android a veces entrega la foto SIN tipo: solo se rechaza si trae un tipo que no es imagen.
		if (file.type && !file.type.startsWith('image/')) return void toast.error('Elige una imagen (JPG o PNG).');
		if (file.size === 0)
			return void toast.error('El teléfono no entregó la foto (puede estar solo en la nube de Google Fotos). Descárgala al teléfono o tómala con la cámara.');
		if (file.size > FOTO_MAX_BYTES) return void toast.error('La imagen pesa más de 20 MB.');
		procesandoFoto = true;
		try {
			const reducida = await reducirFoto(file);
			quitarFotoNueva();
			fotoNueva = reducida;
			fotoNuevaUrl = URL.createObjectURL(reducida);
		} catch (err) {
			diag('Foto del trabajador: no se pudo leer', { error: String((err as any)?.message ?? err) });
			reportarDiagnostico('Foto del trabajador: no se pudo leer', `${file.type || 'sin tipo'} · ${file.size} bytes · ${String((err as any)?.message ?? err)}`);
			toast.error(err instanceof Error ? err.message : 'No se pudo leer la imagen.');
		} finally {
			procesandoFoto = false;
		}
	}

	function quitarFoto() {
		quitarFotoNueva();
		form.foto_url = null;
	}

	// Ticket #158: DNI (PDF o imagen) y Certiadulto / Certijoven (PDF) adjuntos. Se suben a Drive al pulsar Guardar.
	let dniNuevo = $state<File | null>(null);
	let certNuevo = $state<File | null>(null);
	/** Certijoven si tiene menos de 28 años, Certiadulto si no (es el mismo certificado). */
	const nombreCert = $derived.by(() => {
		if (!form.fecha_nacimiento) return 'Certiadulto / Certijoven';
		const n = new Date(`${form.fecha_nacimiento}T12:00:00`);
		const h = new Date();
		const edad = h.getFullYear() - n.getFullYear() - (h.getMonth() < n.getMonth() || (h.getMonth() === n.getMonth() && h.getDate() < n.getDate()) ? 1 : 0);
		return edad < 28 ? 'Certijoven' : 'Certiadulto';
	});
	function elegirDocumento(e: Event, cual: 'dni' | 'cert') {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		const esPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
		const esImagen = file.type.startsWith('image/') || /\.(jpe?g|png)$/i.test(file.name);
		if (cual === 'cert' && !esPdf) return void toast.error(`El ${nombreCert} va en PDF.`);
		if (cual === 'dni' && !esPdf && !esImagen) return void toast.error('El DNI va en PDF o en imagen (JPG o PNG).');
		if (file.size > 15 * 1024 * 1024) return void toast.error('El archivo pesa más de 15 MB.');
		if (cual === 'dni') dniNuevo = file;
		else certNuevo = file;
	}
	async function subirDocumentoPersonal(file: File, tipo: string): Promise<string> {
		const { url } = await uploadProjectDocument(file, { type: 'documento', documentType: tipo, documentName: (form.numero_documento ?? '').trim() || 'sin-doc', projectName: 'Personal' });
		return url;
	}

	// Obras o áreas (varias, a pedido del usuario 16/11/2026; personal_obra). La principal es form.id_centro_costo:
	// a ella se carga su costo en la planilla y por ella se agrupa la lista. Al agregar una obra se suman sus
	// huelleros; al quitarla, se quitan los de esa obra.
	let obrasElegidas = $state<number[]>([]);
	const nombreObra = (id: number) => obras.find((o) => o.value === String(id))?.label ?? `Centro de costo ${id}`;
	const opcionesObraNueva = $derived(obras.filter((o) => !obrasElegidas.includes(Number(o.value))));
	const huellerosDeObra = (id: number) => huelleros.filter((h) => h.id_centro_costo === id).map((h) => h.id_dispositivo);

	function agregarObra(valor: string) {
		const id = Number(valor);
		if (!id || obrasElegidas.includes(id)) return;
		obrasElegidas = [...obrasElegidas, id];
		if (!form.id_centro_costo) form.id_centro_costo = id;
		huellerosElegidos = [...new Set([...huellerosElegidos, ...huellerosDeObra(id)])];
	}

	function quitarObra(id: number) {
		obrasElegidas = obrasElegidas.filter((o) => o !== id);
		if (form.id_centro_costo === id) form.id_centro_costo = obrasElegidas[0] ?? null;
		const deEsa = huellerosDeObra(id);
		huellerosElegidos = huellerosElegidos.filter((d) => !deEsa.includes(d));
	}

	/** Al elegir el régimen se propone su periodicidad usual (civil: semanal; general: mensual) si aún no tiene. */
	function elegirRegimen(v: string) {
		form.regimen = (v || null) as DatosPersonal['regimen'];
		if (!form.periodicidad_pago) form.periodicidad_pago = usaCategoria(form.regimen) ? 'semanal' : form.regimen === 'general' ? 'mensual' : null;
	}

	const texto = (v: string | null | undefined) => (v ?? '').trim() || null;

	function validar(): boolean {
		const e: Record<string, string> = {};
		const doc = (form.numero_documento ?? '').trim();
		if (!doc) e.numero_documento = 'Ingresa el número de documento.';
		else if (form.tipo_documento === 'DNI' && !/^\d{8}$/.test(doc)) e.numero_documento = 'El DNI tiene 8 dígitos.';
		else if (form.tipo_documento !== 'DNI' && !/^[A-Za-z0-9]{6,12}$/.test(doc)) e.numero_documento = 'Entre 6 y 12 letras o números.';
		if (!texto(form.nombres)) e.nombres = 'Ingresa los nombres.';
		if (!texto(form.apellidos)) e.apellidos = 'Ingresa los apellidos.';
		if (!form.regimen) e.regimen = 'Elige el régimen.';
		if (form.monto_pago && !form.periodicidad_pago) e.periodicidad_pago = 'Elige cada cuánto se le paga ese monto.';
		if (evPeriodica && !evPeriodicidad) e.evaluacion_periodicidad = 'Elige cada cuánto se le evalúa.';
		else if (evPeriodica && evPeriodicidad === 'unica' && !evFechaLimite) e.evaluacion_periodicidad = 'Indica la fecha límite de la evaluación única.';
		// Ticket #110: el CCI se valida en cada cuenta bancaria de la lista.
		const cciMal = cuentas.find((c) => c.cci.trim() && !/^\d{20}$/.test(c.cci.trim()));
		if (cciMal) e.cci = `El CCI de la cuenta ${cciMal.banco || 'sin banco'} tiene que tener 20 dígitos.`;
		if (form.empleador_ruc && !/^\d{11}$/.test(form.empleador_ruc.trim())) e.empleador_ruc = 'El RUC tiene 11 dígitos.';
		if (form.fecha_cese && form.fecha_ingreso && form.fecha_cese < form.fecha_ingreso) e.fecha_cese = 'No puede ser anterior al ingreso.';
		const ec: Record<number, string> = {};
		cargos.forEach((c, i) => {
			if (!c.cargo.trim()) ec[i] = 'Escribe el cargo.';
			else if (!c.fecha_inicio) ec[i] = 'Indica desde cuándo.';
			else if (c.fecha_fin && c.fecha_fin < c.fecha_inicio) ec[i] = '"Hasta" no puede ser anterior a "Desde".';
		});
		if (conHistorialNuevo) {
			if (cargos.filter((c) => !c.fecha_fin && (c.clasificacion ?? 'principal') === 'principal').length > 1)
				e.cargos = 'Solo un cargo PRINCIPAL puede quedar vigente (sin fecha "Hasta"); los demás deben ser secundarios o cerrarse.';
		} else if (cargos.filter((c) => !c.fecha_fin).length > 1) e.cargos = 'Solo un cargo puede quedar sin fecha "Hasta" (el actual).';
		erroresCargos = ec;
		errores = e;
		return Object.keys(e).length === 0 && Object.keys(ec).length === 0;
	}

	async function guardar() {
		if (!validar()) {
			toast.error('Revisa los campos marcados en rojo.');
			irAPrimerError();
			return;
		}
		// Ticket #144: la remuneración vigente del historial es la que rige en la ficha (tareo y planilla).
		if (remuneraciones && remuVigente) {
			form.periodicidad_pago = remuVigente.periodicidad as DatosPersonal['periodicidad_pago'];
			if (remuVigente.dias_laborables !== undefined) form.dias_laborables = remuVigente.dias_laborables;
			form.monto_pago = remuVigente.monto;
			form.monto_pago_desde = remuVigente.fecha_inicio;
		}
		const esCivil = usaCategoria(form.regimen);
		const datos: DatosPersonal = {
			...form,
			pin: form.pin.trim(),
			numero_documento: (form.numero_documento ?? '').trim().toUpperCase(),
			nombres: texto(form.nombres),
			apellidos: texto(form.apellidos),
			telefono: texto(form.telefono),
			direccion: texto(form.direccion),
			contacto_emergencia_nombre: texto(form.contacto_emergencia_nombre),
			contacto_emergencia_telefono: texto(form.contacto_emergencia_telefono),
			referente_nombre: texto(form.referente_nombre),
			referente_cargo: form.referente_cargo || null,
			id_jefe_inmediato: form.id_jefe_inmediato ? Number(form.id_jefe_inmediato) : null,
			modalidad: form.modalidad || null,
			vinculo: form.vinculo || null,
			empleador_nombre: texto(form.empleador_nombre),
			empleador_ruc: texto(form.empleador_ruc),
			empleador_tamano: form.empleador_tamano || null,
			monto_pago_desde: form.periodicidad_pago ? form.monto_pago_desde || null : null,
			// Solo se guardan los datos del régimen elegido.
			categoria: esCivil ? form.categoria : null,
			// El cargo actual sale del historial (el tramo sin fecha "Hasta").
			cargo: cargoActual(cargos),
			monto_pago: form.periodicidad_pago ? form.monto_pago || null : null,
			motivo_cese: form.fecha_cese ? texto(form.motivo_cese) : null,
			cuspp: form.sistema_pension && form.sistema_pension !== 'ONP' ? texto(form.cuspp) : null,
			banco: texto(form.banco),
			numero_cuenta: texto(form.numero_cuenta),
			cci: texto(form.cci),
			sctr_poliza: texto(form.sctr_poliza),
			fecha_nacimiento: form.fecha_nacimiento || null,
			fecha_ingreso: form.fecha_ingreso || null,
			fecha_cese: form.fecha_cese || null,
			sctr_vencimiento: form.sctr_vencimiento || null,
			examen_medico_vencimiento: form.examen_medico_vencimiento || null,
			responsable_vencimientos: form.responsable_vencimientos || null,
			consentimiento_fecha: form.consentimiento_biometrico ? form.consentimiento_fecha || null : null
		};
		guardando = true;
		try {
			if (fotoNueva) {
				try {
					datos.foto_url = await subirFotoPersonal(fotoNueva, datos.numero_documento ?? '');
				} catch (err) {
					// Ticket #121: queda registrado en Prod (auditoria_error) para poder ver por qué no subió.
					reportarDiagnostico('Foto del trabajador: no se pudo subir', describeError(err));
					toast.error(`No se pudo subir la foto. ${describeError(err)}`);
					return;
				}
			}
			// Ticket #158: DNI y Certiadulto / Certijoven adjuntos.
			for (const [nuevo, campo, tipo] of [[dniNuevo, 'dni_url', 'DNI'], [certNuevo, 'certiadulto_url', 'Certiadulto']] as const) {
				if (!nuevo) continue;
				try {
					datos[campo] = await subirDocumentoPersonal(nuevo, tipo);
				} catch (err) {
					toast.error(`No se pudo subir el ${tipo === 'DNI' ? 'DNI' : nombreCert}. ${describeError(err)}`);
					return;
				}
			}
			// Base sin la migración 20261207110000: si la ficha nunca tuvo esos adjuntos, no se envían los campos.
			for (const campo of ['dni_url', 'certiadulto_url'] as const) if (!datos[campo] && !personal?.[campo]) delete (datos as Partial<DatosPersonal>)[campo];
			// Al editar, horario, usuario del ERP, consentimiento y huelleros se configuran en Asistencia → Configuración:
			// no se envían para no pisar lo que se cambió ahí. En un alta van los huelleros de su obra o área.
			if (personal) for (const k of ['id_horario', 'id_empleado', 'consentimiento_biometrico', 'consentimiento_fecha'] as const) delete (datos as Partial<DatosPersonal>)[k];
			// Base sin la migración 20261121130000 (columna nueva): si no se eligió responsable, no se envía el campo.
			if (!datos.responsable_vencimientos) delete (datos as Partial<DatosPersonal>).responsable_vencimientos;
			// Igual con jefe inmediato y modalidad (migración 20261124120000), si la ficha nunca los tuvo.
			if (!datos.id_jefe_inmediato && !personal?.id_jefe_inmediato) delete (datos as Partial<DatosPersonal>).id_jefe_inmediato;
			if (!datos.modalidad && !personal?.modalidad) delete (datos as Partial<DatosPersonal>).modalidad;
			// Huelleros: en un alta, los de su obra o área; al editar solo si cambió de obra (se cambian los de la anterior
			// por los de la nueva, igual que «Mover»); si no, se dejan como estén en Asistencia → Configuración.
			// Ticket #110: la cuenta principal también queda en los campos de siempre (banco, cuenta, CCI).
			const principal = cuentas.find((c) => c.principal && c.banco.trim()) ?? cuentas.find((c) => c.banco.trim());
			if (principal) {
				datos.banco = principal.banco.trim() || null;
				datos.numero_cuenta = principal.numero_cuenta.trim() || null;
				datos.cci = principal.cci.trim() || null;
			}
			const obrasFinal = datos.id_centro_costo && !obrasElegidas.includes(datos.id_centro_costo) ? [datos.id_centro_costo, ...obrasElegidas] : obrasElegidas;
			const cambioDeObra = !!personal && [...obrasDe(personal)].sort().join(',') !== [...obrasFinal].sort().join(',');
			const fotoAnterior = personal?.foto_url ?? null;
			if (puedeCambiarJefes) datos.id_jefe_inmediato = jefesSel[0] ?? null;
			else delete (datos as Partial<DatosPersonal>).id_jefe_inmediato;
			const idGuardado = await guardarPersonal(supabase, personal?.id_personal ?? null, datos, !personal || cambioDeObra ? huellerosElegidos : null, obrasFinal);
			if (puedeCambiarJefes) {
				try {
					await guardarJefes(supabase, idGuardado, jefesSel);
				} catch (err) {
					toast.error(`La ficha se guardó, pero no se pudieron guardar los jefes inmediatos. ${describeError(err)}`);
				}
			}
			// Ticket #123: la foto reemplazada o quitada se borra también de Drive.
			if (fotoAnterior && datos.foto_url !== fotoAnterior) void borrarArchivosDriveHuerfanos(supabase, [fotoAnterior]);
			for (const campo of ['dni_url', 'certiadulto_url'] as const) {
				const antes = personal?.[campo] ?? null;
				if (antes && datos[campo] !== antes) void borrarArchivosDriveHuerfanos(supabase, [antes]);
			}
			const todasAptitudes = [...new Map([...aptitudesDeCargos(cargos, hoyIso()), ...aptitudes].map((a) => [a.trim().toLowerCase(), a.trim()])).values()].filter(Boolean);
			if (todasAptitudes.join('|') !== (personal?.aptitudes ?? []).join('|')) {
				const { error: eApt } = await supabase.from('personal').update({ aptitudes: todasAptitudes }).eq('id_personal', idGuardado);
				if (eApt && eApt.code !== '42703' && eApt.code !== 'PGRST204') toast.error(`La ficha se guardó, pero no sus aptitudes. ${describeError(eApt)}`);
			}
			const evAntes = (personal ?? {}) as { evaluacion_periodica?: boolean; evaluacion_periodicidad?: string | null; evaluacion_fecha_limite?: string | null };
			const evDatos = {
				evaluacion_periodica: evPeriodica,
				evaluacion_periodicidad: evPeriodica ? evPeriodicidad || null : null,
				evaluacion_fecha_limite: evPeriodica && evPeriodicidad === 'unica' ? evFechaLimite || null : null
			};
			if (
				evDatos.evaluacion_periodica !== !!evAntes.evaluacion_periodica ||
				evDatos.evaluacion_periodicidad !== (evAntes.evaluacion_periodicidad ?? null) ||
				evDatos.evaluacion_fecha_limite !== (evAntes.evaluacion_fecha_limite ?? null)
			) {
				const { error: eEv } = await supabase.from('personal').update(evDatos).eq('id_personal', idGuardado);
				if (eEv) toast.error(eEv.code === '42703' || eEv.code === 'PGRST204' ? 'La ficha se guardó, pero falta actualizar la base para la evaluación periódica (migración 20261228100000).' : `La ficha se guardó, pero no su evaluación periódica. ${describeError(eEv)}`);
			}
			try {
				await guardarCargosHistorial(supabase, idGuardado, cargos);
				if (remuneraciones) await guardarRemuneraciones(supabase, idGuardado, remuneraciones, permisosState.userName || null);
			} catch (err) {
				toast.error(`La ficha se guardó, pero no el historial de cargos o remuneraciones. ${describeError(err)}`);
				onSaved();
				onClose();
				return;
			}
			if (docsDisponible && (contratos.length || cuentas.length || seguros.length || personal)) {
				try {
					await guardarDocumentosPersonal(supabase, idGuardado, { contratos, cuentas, seguros }, permisosState.userName || null, contratosCargados);
				} catch (err) {
					toast.error(`La ficha se guardó, pero no los contratos, cuentas o seguros. ${describeError(err)}`);
					onSaved();
					onClose();
					return;
				}
			}
			toast.success(personal ? 'Ficha actualizada.' : 'Trabajador registrado.');
			// Ticket #121: si es la ficha del propio usuario, su foto se ve al instante en la cabecera y el menú.
			void cargarFotoUsuario();
			quitarFotoNueva();
			onSaved();
			onClose();
		} catch (err) {
			toast.error(`No se pudo guardar la ficha. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}

	function cerrar() {
		if (guardando) return;
		if (planSucio) confirmarCerrarPlan = true;
		else onClose();
	}
	// Plan de mejora: se monta al visitarlo y se mantiene (oculto) al cambiar de sección, para no perder cambios.
	let planVisitado = $state(false);
	let planSucio = $state(false);
	let confirmarCerrarPlan = $state(false);

	const inputClase = (campo: string) =>
		`w-full px-3 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 ${errores[campo] ? 'border-rose-400' : 'border-slate-200'}`;

	// ── Submenú de la ficha (a pedido del usuario, 11/11/2026): una sección a la vez, como en el diseño de referencia.
	type Seccion = 'personales' | 'vinculo' | 'cargo' | 'aptitudes' | 'plan' | 'beneficios' | 'pagos';
	const SECCIONES: { id: Seccion; titulo: string; subtitulo: string; icono: string }[] = [
		{ id: 'personales', titulo: 'Datos personales', subtitulo: 'Identificación y contacto del trabajador.', icono: 'fa-user' },
		{ id: 'vinculo', titulo: 'Vínculo laboral', subtitulo: 'Define la relación laboral y su vigencia.', icono: 'fa-briefcase' },
		{ id: 'cargo', titulo: 'Cargo y remuneración', subtitulo: 'Condiciones vigentes e historial de cargos y remuneraciones.', icono: 'fa-coins' },
		{ id: 'aptitudes', titulo: 'Aptitudes y actitudes', subtitulo: 'Lo que sabe hacer en campo, por cargo y con su nivel.', icono: 'fa-chart-simple' },
		{ id: 'plan', titulo: 'Plan de mejora', subtitulo: 'Objetivos de desarrollo, seguimiento y avance.', icono: 'fa-bullseye' },
		{ id: 'beneficios', titulo: 'Beneficios y proyección', subtitulo: 'Beneficios y anticipo de los próximos pagos.', icono: 'fa-gift' },
		{ id: 'pagos', titulo: 'Pagos y seguros', subtitulo: 'Abono de remuneraciones y coberturas.', icono: 'fa-shield-halved' }
	];
	/** En qué sección está cada campo validado (para saltar a ella y marcarla si tiene errores). */
	const SECCION_DE: Record<string, Seccion> = {
		tipo_documento: 'personales',
		numero_documento: 'personales',
		nombres: 'personales',
		apellidos: 'personales',
		regimen: 'vinculo',
		empleador_ruc: 'vinculo',
		fecha_cese: 'vinculo',
		periodicidad_pago: 'cargo',
		monto_pago: 'cargo',
		cargos: 'cargo',
		evaluacion_periodicidad: 'cargo',
		cci: 'pagos'
	};
	let seccion = $state<Seccion>('personales');
	$effect(() => {
		if (open) {
			// Solo depende de `open`: si leyera `seccion`, cada clic en el submenú volvería a la sección inicial.
			const ini = untrack(() => seccionInicial);
			const inicial: Seccion = SECCIONES.some((s) => s.id === ini) ? (ini as Seccion) : 'personales';
			seccion = inicial;
			planVisitado = inicial === 'plan';
			planSucio = false;
		}
	});
	$effect(() => {
		if (seccion === 'plan') planVisitado = true;
	});
	const seccionesConError = $derived(
		new Set<Seccion>([...Object.keys(errores).map((k) => SECCION_DE[k] ?? 'personales'), ...(Object.keys(erroresCargos).length ? ['cargo' as Seccion] : [])])
	);
	const seccionInfo = $derived(SECCIONES.find((s) => s.id === seccion) ?? SECCIONES[0]);

	/** Si la validación falla, se abre la primera sección con errores. */
	function irAPrimerError() {
		const primera = SECCIONES.find((s) => seccionesConError.has(s.id));
		if (primera) seccion = primera.id;
	}

	// Cabecera: nombre · obra o área · régimen de la empresa.
	const nombreFicha = $derived([form.nombres, form.apellidos].map((v) => (v ?? '').trim()).filter(Boolean).join(' '));
	const lugarFicha = $derived(obras.find((o) => o.value === String(form.id_centro_costo ?? ''))?.label ?? null);
	const tamanoFicha = $derived(form.empleador_tamano ? etiqueta(TAMANOS_EMPRESA, form.empleador_tamano) : null);

	// Cargo y remuneración: tarjetas de resumen y estado de cada tramo.
	const cargoVigente = $derived(cargoActual(cargos));
	function estadoCargo(c: CargoHistorial): { texto: string; clase: string } {
		const hoy = hoyIso();
		if (c.fecha_inicio && c.fecha_inicio > hoy) return { texto: 'Programado', clase: 'bg-orange-50 text-orange-700 border-orange-200' };
		if (!c.fecha_fin || c.fecha_fin >= hoy) return { texto: 'Vigente', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
		return { texto: 'Cerrado', clase: 'bg-slate-100 text-slate-600 border-slate-200' };
	}
	const soles = (n: number | null) => (n == null ? null : `S/ ${Number(n).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
	const fechaCorta = (f: string | null) => (f ? new Date(`${f}T00:00:00`).toLocaleDateString('es-PE') : null);

	/** Estado de una cobertura según su vencimiento (aviso 7 días antes para el SCTR y 30 para el examen médico, como en la lista). */
	function estadoVence(f: string | null, diasAviso = 30): { texto: string; clase: string } {
		if (!f) return { texto: 'Sin registrar', clase: 'bg-slate-100 text-slate-500 border-slate-200' };
		const dias = Math.round((Date.parse(f) - Date.parse(hoyIso())) / 86400000);
		if (dias < 0) return { texto: 'Vencido', clase: 'bg-rose-50 text-rose-700 border-rose-200' };
		if (dias <= diasAviso) return { texto: 'Por vencer', clase: 'bg-amber-50 text-amber-700 border-amber-200' };
		return { texto: 'Vigente', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
	}
</script>

{#snippet campo(id: string, etiqueta: string, obligatorio: boolean, control: import('svelte').Snippet, ayuda?: string)}
	<div class="flex flex-col gap-1">
		<label for={id} class="text-xs font-semibold text-slate-700">{etiqueta}{#if obligatorio}<span class="text-orange-600"> *</span>{/if}</label>
		{@render control()}
		{#if errores[id]}
			<span class="text-xs text-rose-600">{errores[id]}</span>
		{:else if ayuda}
			<span class="text-xs text-slate-400">{ayuda}</span>
		{/if}
	</div>
{/snippet}

{#snippet subtitulo(titulo: string, accion?: import('svelte').Snippet)}
	<div class="sm:col-span-2 flex items-center justify-between gap-3 pt-4 mt-1 border-t border-slate-100 first:border-0 first:pt-0 first:mt-0">
		<h4 class="text-base font-bold text-slate-800">{titulo}</h4>
		{#if accion}{@render accion()}{/if}
	</div>
{/snippet}

{#snippet archivo(fila: { archivo_url: string | null }, tipo: 'contrato' | 'seguro', clave: string)}
	<span class="flex items-center gap-1.5 min-w-0">
		{#if fila.archivo_url}
			<a href={fila.archivo_url} target="_blank" rel="noopener noreferrer" class="text-xs text-blue-600 hover:underline truncate"><i class="fas fa-paperclip"></i> Ver</a>
			<button type="button" onclick={() => (fila.archivo_url = null)} class="text-[11px] text-slate-400 hover:text-rose-600" title="Quitar archivo" aria-label="Quitar archivo"><i class="fas fa-xmark"></i></button>
		{:else}
			<label class={`text-xs font-semibold cursor-pointer ${subiendo === clave ? 'text-slate-400' : 'text-orange-600 hover:underline'}`}>
				{#if subiendo === clave}<i class="fas fa-spinner fa-spin"></i> Subiendo…{:else}<i class="fas fa-upload"></i> Adjuntar{/if}
				<input type="file" accept=".pdf,image/*,.doc,.docx" class="hidden" disabled={!!subiendo} onchange={(e) => subirArchivo(e, tipo, fila, clave)} />
			</label>
		{/if}
	</span>
{/snippet}

{#snippet nota(texto: string)}
	<p class="sm:col-span-2 flex items-start gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
		<i class="fas fa-circle-info text-blue-500 mt-0.5"></i> <span>{texto}</span>
	</p>
{/snippet}

{#snippet insignia(e: { texto: string; clase: string })}
	<span class={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${e.clase}`}>
		<span class="w-1.5 h-1.5 rounded-full bg-current opacity-70"></span>{e.texto}
	</span>
{/snippet}

{#snippet botonNaranja(texto: string, onclick: () => void)}
	<button type="button" {onclick} class="shrink-0 px-3 py-1.5 rounded-lg border border-orange-300 bg-white text-orange-600 text-xs font-semibold hover:bg-orange-50 flex items-center gap-1.5">
		<i class="fas fa-plus"></i> {texto}
	</button>
{/snippet}

{#if open}
	<div class="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[100] flex items-center justify-center p-2 sm:p-4" transition:fade={{ duration: 200 }}>
		<div class="bg-white rounded-2xl shadow-2xl w-full max-w-5xl h-[94vh] sm:h-[90vh] flex flex-col overflow-hidden" transition:scale={{ duration: 250, start: 0.95 }}>
			<!-- Cabecera -->
			<div class="px-4 sm:px-6 py-3 border-b border-slate-100 shrink-0">
				<div class="flex items-center justify-between gap-3">
					<h2 class="text-lg sm:text-xl font-bold text-slate-800">{personal ? 'Ficha del trabajador' : 'Nuevo trabajador'}</h2>
					<button onclick={cerrar} disabled={guardando} aria-label="Cerrar" class="text-slate-400 hover:text-slate-600 p-2 rounded-full hover:bg-slate-100 disabled:opacity-50">
						<i class="fas fa-times"></i>
					</button>
				</div>
				<div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm min-w-0">
					<i class="fas fa-user text-blue-500"></i>
					<span class="font-bold text-slate-800">{nombreFicha || 'Sin nombre'}</span>
					{#if lugarFicha}<span class="text-slate-300">•</span><span class="text-slate-600 truncate max-w-[18rem]">{lugarFicha}</span>{/if}
					{#if tamanoFicha}<span class="text-slate-300">•</span><span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">{tamanoFicha}</span>{/if}
				</div>
			</div>

			<div class="flex-1 min-h-0 flex flex-col md:flex-row">
				<!-- Submenú: columna en PC, tira desplazable en celular -->
				<nav class="shrink-0 md:w-60 md:border-r border-b md:border-b-0 border-slate-100 bg-white md:p-3 overflow-x-auto md:overflow-y-auto" aria-label="Secciones de la ficha">
					<ul class="flex md:flex-col gap-1 p-2 md:p-0 min-w-max md:min-w-0">
						{#each SECCIONES as s (s.id)}
							{@const activa = seccion === s.id}
							<li>
								<button
									type="button"
									onclick={() => (seccion = s.id)}
									aria-current={activa ? 'page' : undefined}
									class={`w-full flex items-center gap-2.5 px-3 py-2 md:py-2.5 rounded-lg border text-sm font-medium text-left whitespace-nowrap transition-colors ${activa ? 'bg-orange-50 border-orange-200 text-slate-800 md:border-l-4 md:border-l-orange-500' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
								>
									<i class={`fas ${s.icono} w-4 text-center ${activa ? 'text-orange-500' : 'text-blue-500'}`}></i>
									<span class="flex-1">{s.titulo}</span>
									{#if seccionesConError.has(s.id)}<span class="w-2 h-2 rounded-full bg-rose-500" title="Tiene campos por corregir"></span>{/if}
									<i class={`fas ${activa ? 'fa-chevron-up' : 'fa-chevron-down'} text-[10px] text-slate-400 hidden md:inline`}></i>
								</button>
							</li>
						{/each}
						<li>
							{#if personal}
								<a
									href={`/rrhh/asistencia?tab=config&p=${personal.id_personal}`}
									title="Horario, métodos de registro, huelleros y consentimiento biométrico"
									class="w-full flex items-center gap-2.5 px-3 py-2 md:py-2.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
								>
									<i class="fas fa-calendar-days w-4 text-center text-blue-500"></i>
									<span class="flex-1">Asistencia</span>
									<i class="fas fa-arrow-up-right-from-square text-[10px] text-slate-400"></i>
								</a>
							{:else}
								<span class="w-full flex items-center gap-2.5 px-3 py-2 md:py-2.5 rounded-lg border border-dashed border-slate-200 text-xs text-slate-400 md:whitespace-normal whitespace-nowrap" title="Se configura en Asistencia → Configuración">
									<i class="fas fa-calendar-days w-4 text-center"></i>
									<span class="flex-1">Asistencia: se configura después de guardar</span>
								</span>
							{/if}
						</li>
					</ul>
				</nav>

				<!-- Contenido de la sección -->
				<div class="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6">
					<div class="mb-4" class:hidden={seccion === 'plan'}>
						<h3 class="text-xl font-bold text-slate-800">{seccionInfo.titulo}</h3>
						<p class="text-xs text-slate-500">{seccionInfo.subtitulo}</p>
					</div>

					<div class="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
						{#if seccion === 'personales'}
							{@render subtitulo('Identificación')}
							<div class="sm:col-span-2 flex items-center gap-4">
								<div class="w-20 h-20 rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
									{#if procesandoFoto}
										<i class="fas fa-spinner fa-spin text-slate-400 text-xl"></i>
									{:else if fotoVista}
										<img src={fotoVista} alt="Foto del trabajador" class="w-full h-full object-cover" referrerpolicy="no-referrer" />
									{:else}
										<i class="fas fa-user text-slate-300 text-3xl"></i>
									{/if}
								</div>
								<div class="flex flex-col gap-2 min-w-0">
									<span class="text-xs font-semibold text-slate-700">Foto del trabajador</span>
									<div class="flex flex-wrap gap-2">
										<!-- Pedido de la clienta (16/11/2026): en la app de Android un solo botón abría solo la galería.
										     Ahora son dos: Galería (selector de fotos) y Cámara (capture → abre la cámara; ahí se cambia
										     a la frontal o la trasera con el botón de girar de la propia cámara). -->
										<label class="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-sm font-semibold hover:bg-blue-100 {procesandoFoto || guardando ? 'opacity-50 pointer-events-none' : ''}">
											<input type="file" accept="image/*" class="hidden" onchange={elegirFoto} disabled={procesandoFoto || guardando} />
											<i class="fas fa-image"></i> {telefono ? (fotoVista ? 'Cambiar (galería)' : 'Galería') : fotoVista ? 'Cambiar foto' : 'Subir foto'}
										</label>
										{#if telefono}
										<label class="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-sm font-semibold hover:bg-blue-100 {procesandoFoto || guardando ? 'opacity-50 pointer-events-none' : ''}">
											<input type="file" accept="image/*" capture="environment" class="hidden" onchange={elegirFoto} disabled={procesandoFoto || guardando} />
											<i class="fas fa-camera"></i> Cámara
										</label>
										{/if}
										{#if fotoVista}
											<button type="button" onclick={quitarFoto} disabled={procesandoFoto || guardando} class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-sm hover:bg-slate-50 disabled:opacity-50">
												<i class="fas fa-trash-alt text-rose-500"></i> Quitar
											</button>
										{/if}
									</div>
									<span class="text-xs text-slate-400">{fotoNueva ? 'Se guardará al pulsar Guardar cambios.' : telefono ? 'En la cámara puedes girar a la frontal o la trasera.' : 'JPG o PNG. Se guarda al pulsar Guardar cambios.'}</span>
								</div>
							</div>
							{#snippet ctlTipoDoc()}
								<SelectConSaldo id="tipo_documento" value={form.tipo_documento} options={TIPOS_DOCUMENTO} encabezadoNombre="Documento" onchange={(v) => (form.tipo_documento = v as DatosPersonal['tipo_documento'])} />
							{/snippet}
							{@render campo('tipo_documento', 'Tipo de documento', true, ctlTipoDoc)}
							{#snippet ctlDoc()}
								<input id="numero_documento" bind:value={form.numero_documento} maxlength="12" inputmode={form.tipo_documento === 'DNI' ? 'numeric' : 'text'} class={inputClase('numero_documento')} />
							{/snippet}
							{@render campo('numero_documento', 'Número de documento', true, ctlDoc)}
							<!-- Ticket #158: documentos adjuntos del trabajador. -->
							<div class="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
								{#each [{ cual: 'dni' as const, titulo: 'DNI', ayuda: 'PDF o imagen (JPG o PNG)', accept: 'application/pdf,image/*', nuevo: dniNuevo, url: form.dni_url, campo: 'dni_url' as const }, { cual: 'cert' as const, titulo: nombreCert, ayuda: 'PDF', accept: 'application/pdf', nuevo: certNuevo, url: form.certiadulto_url, campo: 'certiadulto_url' as const }] as d (d.cual)}
									<div class="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 min-w-0">
										<i class={`fas ${d.cual === 'dni' ? 'fa-id-card' : 'fa-file-shield'} text-lg ${d.nuevo || d.url ? 'text-emerald-600' : 'text-slate-300'}`}></i>
										<div class="flex-1 min-w-0">
											<p class="text-xs font-semibold text-slate-700">{d.titulo}</p>
											{#if d.nuevo}
												<p class="text-[11px] text-emerald-700 truncate" title={d.nuevo.name}>✓ {d.nuevo.name} · se guarda al pulsar Guardar cambios</p>
											{:else if d.url}
												<a href={d.url} target="_blank" rel="noopener noreferrer" class="text-[11px] font-semibold text-blue-600 hover:underline">Ver adjunto</a>
											{:else}
												<p class="text-[11px] text-slate-400">Sin adjuntar · {d.ayuda}</p>
											{/if}
										</div>
										<label class={`cursor-pointer shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100 ${guardando ? 'opacity-50 pointer-events-none' : ''}`}>
											<input type="file" accept={d.accept} class="hidden" onchange={(e) => elegirDocumento(e, d.cual)} disabled={guardando} />
											<i class="fas fa-paperclip"></i> {d.nuevo || d.url ? 'Cambiar' : 'Adjuntar'}
										</label>
										{#if d.nuevo || d.url}
											<button type="button" onclick={() => (d.cual === 'dni' ? (dniNuevo = null) : (certNuevo = null), (form[d.campo] = d.nuevo ? form[d.campo] : null))} disabled={guardando} title="Quitar" aria-label={`Quitar ${d.titulo}`} class="shrink-0 w-7 h-7 rounded-full text-rose-500 hover:bg-rose-50 disabled:opacity-50"><i class="fas fa-trash-alt text-xs"></i></button>
										{/if}
									</div>
								{/each}
							</div>
							{#snippet ctlNombres()}<input id="nombres" bind:value={form.nombres} maxlength="100" class={inputClase('nombres')} />{/snippet}
							{@render campo('nombres', 'Nombres', true, ctlNombres)}
							{#snippet ctlApellidos()}<input id="apellidos" bind:value={form.apellidos} maxlength="100" class={inputClase('apellidos')} />{/snippet}
							{@render campo('apellidos', 'Apellidos', true, ctlApellidos)}
							{#snippet ctlNac()}<input id="fecha_nacimiento" type="date" bind:value={form.fecha_nacimiento} class={inputClase('fecha_nacimiento')} />{/snippet}
							{@render campo('fecha_nacimiento', 'Fecha de nacimiento', false, ctlNac)}
							{#snippet ctlSexo()}
								<SelectConSaldo id="sexo" value={form.sexo ?? ''} options={SEXOS} placeholder="Sin especificar" encabezadoNombre="Sexo" onchange={(v) => (form.sexo = (v || null) as DatosPersonal['sexo'])} />
							{/snippet}
							{@render campo('sexo', 'Sexo', false, ctlSexo)}

							{@render subtitulo('Contacto y domicilio')}
							{#snippet ctlTel()}<input id="telefono" type="tel" bind:value={form.telefono} maxlength="20" class={inputClase('telefono')} />{/snippet}
							{@render campo('telefono', 'Teléfono', false, ctlTel)}
							{#snippet ctlDir()}<input id="direccion" bind:value={form.direccion} maxlength="200" class={inputClase('direccion')} />{/snippet}
							{@render campo('direccion', 'Dirección', false, ctlDir)}

							{@render subtitulo('Contacto de emergencia')}
							{#snippet ctlEmNom()}<input id="contacto_emergencia_nombre" bind:value={form.contacto_emergencia_nombre} maxlength="100" class={inputClase('contacto_emergencia_nombre')} />{/snippet}
							{@render campo('contacto_emergencia_nombre', 'Nombre completo', false, ctlEmNom)}
							{#snippet ctlEmTel()}<input id="contacto_emergencia_telefono" type="tel" bind:value={form.contacto_emergencia_telefono} maxlength="20" class={inputClase('contacto_emergencia_telefono')} />{/snippet}
							{@render campo('contacto_emergencia_telefono', 'Teléfono', false, ctlEmTel)}
						{:else if seccion === 'vinculo'}
							{@render subtitulo('Asignación y empleador')}
							{#snippet ctlVinculo()}
								<SelectConSaldo id="vinculo" value={form.vinculo ?? vinculoDe(form)} options={VINCULOS} placeholder="Selecciona el vínculo" encabezadoNombre="Vínculo" onchange={(v) => (form.vinculo = (v || null) as DatosPersonal['vinculo'])} />
							{/snippet}
							{@render campo('vinculo', 'Tipo de vínculo', false, ctlVinculo, 'Planilla propia o personal de un subcontratista.')}
							<div class="sm:col-span-2 flex flex-col gap-1.5">
								<label for="id_centro_costo" class="text-xs font-semibold text-slate-700">Obras o áreas asignadas</label>
								{#if obrasElegidas.length}
									<div class="border border-slate-200 rounded-xl divide-y divide-slate-100">
										{#each obrasElegidas as o (o)}
											<div class="flex items-center gap-2 px-3 py-2 text-sm">
												<i class="fas fa-helmet-safety text-slate-400 shrink-0"></i>
												<span class="flex-1 min-w-0 text-slate-800 [overflow-wrap:anywhere]">{nombreObra(o)}</span>
												{#if form.id_centro_costo === o}
													<span class="shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200" title="Su costo se carga a esta obra en la planilla">Principal</span>
												{:else}
													<button type="button" onclick={() => (form.id_centro_costo = o)} class="shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full border border-slate-200 text-slate-500 hover:bg-slate-50">Hacer principal</button>
												{/if}
												<button type="button" onclick={() => quitarObra(o)} title="Quitar esta obra o área" aria-label={`Quitar ${nombreObra(o)}`} class="shrink-0 w-8 h-8 rounded-full text-rose-500 hover:bg-rose-50"><i class="fas fa-trash-can text-xs"></i></button>
											</div>
										{/each}
									</div>
								{/if}
								{#if opcionesObraNueva.length}
									<SelectConSaldo id="id_centro_costo" value="" options={opcionesObraNueva} placeholder={obrasElegidas.length ? '+ Agregar otra obra o área' : 'Elige la obra o área'} encabezadoNombre="Obra o área" onchange={agregarObra} />
								{/if}
								<span class="text-xs text-slate-400">Puede estar en varias a la vez (Obra, Consultoría o Corporativo). La <b>principal</b> es a la que se carga su costo en la planilla. Al agregar o quitar una obra se agregan o quitan sus huelleros.</span>
							</div>
							{#snippet ctlEmpleador()}<input id="empleador_nombre" bind:value={form.empleador_nombre} maxlength="150" placeholder={vinculoDe(form) === 'planilla_propia' ? EMPRESA_NOMBRE : 'Ej. Servicios Marín S.A.C.'} class={inputClase('empleador_nombre')} />{/snippet}
							{@render campo('empleador_nombre', 'Empleador', false, ctlEmpleador, vinculoDe(form) === 'planilla_propia' ? 'Vacío = la propia empresa.' : 'Empresa del subcontratista que lo emplea.')}
							{#snippet ctlEmpRuc()}<input id="empleador_ruc" bind:value={form.empleador_ruc} maxlength="11" inputmode="numeric" placeholder="11 dígitos" class={inputClase('empleador_ruc')} />{/snippet}
							{@render campo('empleador_ruc', 'RUC del empleador', false, ctlEmpRuc)}
							{#snippet ctlRefNombre()}<input id="referente_nombre" bind:value={form.referente_nombre} maxlength="150" placeholder="Ej. Juan Pérez" class={inputClase('referente_nombre')} />{/snippet}
							{@render campo('referente_nombre', 'Superior o referente', false, ctlRefNombre, 'Quién lo trajo o responde por él en obra.')}
							{#snippet ctlRefCargo()}
								<SelectConSaldo id="referente_cargo" value={form.referente_cargo ?? ''} options={[{ value: '', label: 'Sin cargo' }, ...CARGOS_REFERENTE]} placeholder="Selecciona el cargo" encabezadoNombre="Cargo del referente" onchange={(v) => (form.referente_cargo = v || null)} />
							{/snippet}
							{@render campo('referente_cargo', 'Cargo del referente', false, ctlRefCargo)}
							{#snippet ctlJefe()}
								<div class="flex flex-col gap-1.5">
									{#if jefesSel.length}
										<div class="flex flex-wrap gap-1.5">
											{#each jefesSel as idJefe (idJefe)}
												<span class="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">
													{jefesErp.find((j) => j.value === String(idJefe))?.label ?? `Usuario ${idJefe}`}
													{#if puedeCambiarJefes}<button type="button" onclick={() => (jefesSel = jefesSel.filter((x) => x !== idJefe))} class="text-blue-500 hover:text-rose-600" aria-label="Quitar jefe"><i class="fas fa-times text-[10px]"></i></button>{/if}
												</span>
											{/each}
										</div>
									{/if}
									{#if puedeCambiarJefes}
										<SelectConSaldo id="id_jefe_inmediato" value="" options={jefesErp.filter((j) => !jefesSel.includes(Number(j.value)))} placeholder={jefesSel.length ? 'Agregar otro jefe…' : 'Sin jefe inmediato'} encabezadoNombre="Usuario" onchange={(v) => { if (v) jefesSel = [...jefesSel, Number(v)]; }} />
									{:else if !jefesSel.length}
										<span class="text-sm text-slate-400">Sin jefe inmediato</span>
									{/if}
								</div>
							{/snippet}
							{@render campo('id_jefe_inmediato', 'Jefes inmediatos', false, ctlJefe, 'Usuarios del ERP que pueden editar esta ficha (desde el Tareo). Pueden ser varios.')}
							{#snippet ctlModalidad()}
								<SelectConSaldo id="modalidad" value={form.modalidad ?? ''} options={[{ value: '', label: 'Sin indicar' }, ...MODALIDADES]} placeholder="Sin indicar" encabezadoNombre="Modalidad" onchange={(v) => (form.modalidad = (v || null) as DatosPersonal['modalidad'])} />
							{/snippet}
							{@render campo('modalidad', 'Modalidad', false, ctlModalidad, 'Presencial, remoto o híbrido.')}

							{@render subtitulo('Régimen')}
							{#snippet ctlRegimen()}
								<SelectConSaldo id="regimen" value={form.regimen ?? ''} options={opcionesRegimen} placeholder="Selecciona el régimen" hasError={!!errores.regimen} encabezadoNombre="Régimen" onchange={elegirRegimen} />
							{/snippet}
							{@render campo('regimen', 'Régimen laboral', true, ctlRegimen)}
							{#snippet ctlTamano()}
								<SelectConSaldo id="empleador_tamano" value={form.empleador_tamano ?? ''} options={[{ value: '', label: 'Sin indicar' }, ...TAMANOS_EMPRESA]} placeholder="Sin indicar" encabezadoNombre="Régimen de la empresa" onchange={(v) => (form.empleador_tamano = (v || null) as DatosPersonal['empleador_tamano'])} />
							{/snippet}
							{@render campo('empleador_tamano', 'Régimen de la empresa', false, ctlTamano, 'MYPE (micro o pequeña empresa) o régimen general.')}
							<!-- Ticket #157: ya no se pide "Categoría (construcción civil)" — el cargo y su remuneración se manejan en
							     "Cargo y remuneración". El valor que ya tuviera guardado se conserva (respaldo de "Cargo vigente"). -->

							{@render subtitulo('Fechas y estado')}
							{#snippet ctlIngreso()}<input id="fecha_ingreso" type="date" bind:value={form.fecha_ingreso} class={inputClase('fecha_ingreso')} />{/snippet}
							{@render campo('fecha_ingreso', 'Fecha de ingreso', false, ctlIngreso)}
							{#snippet ctlCese()}<input id="fecha_cese" type="date" bind:value={form.fecha_cese} class={inputClase('fecha_cese')} />{/snippet}
							{@render campo('fecha_cese', 'Fecha de cese', false, ctlCese)}
							{#if form.fecha_cese}
								{#snippet ctlMotivo()}<input id="motivo_cese" bind:value={form.motivo_cese} maxlength="200" class={inputClase('motivo_cese')} />{/snippet}
								{@render campo('motivo_cese', 'Motivo del cese', false, ctlMotivo)}
							{/if}
							<div class="flex flex-col gap-1">
								<span class="text-xs font-semibold text-slate-700">Estado</span>
								<div class="py-2">
									{@render insignia(form.fecha_cese && form.fecha_cese <= hoyIso()
										? { texto: 'Cesado', clase: 'bg-slate-100 text-slate-600 border-slate-200' }
										: form.fecha_cese
											? { texto: `Activo · cesa el ${fechaCorta(form.fecha_cese)}`, clase: 'bg-amber-50 text-amber-700 border-amber-200' }
											: { texto: 'Activo', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' })}
								</div>
								<span class="text-xs text-slate-400">Se calcula con la fecha de cese.</span>
							</div>

							{#snippet accionContrato()}{@render botonNaranja('Agregar contrato', () => (contratos = [{ numero: '', fecha_inicio: hoyIso(), fecha_fin: null, archivo_url: null, observacion: '' }, ...contratos]))}{/snippet}
							{@render subtitulo('Contratos', docsDisponible ? accionContrato : undefined)}
							<div class="sm:col-span-2 flex flex-col gap-2">
								{#if !docsDisponible}
									<span class="text-xs text-amber-700">Falta actualizar la base de datos para registrar contratos.</span>
								{:else if !contratos.length}
									<span class="text-xs text-slate-400 italic">Sin contratos. Pulsa «Agregar contrato»: guarda su número, vigencia y el archivo; el ERP avisa 1 mes antes de que venza.</span>
								{:else}
									<div class="border border-slate-200 rounded-xl overflow-hidden">
										<div class="hidden sm:grid grid-cols-[minmax(0,1fr)_9rem_9rem_8rem_6.5rem_2.5rem] gap-2 px-3 py-2 bg-slate-100 text-xs font-semibold text-slate-600">
											<span>N.º de contrato</span><span>Desde</span><span>Vence</span><span>Archivo</span><span>Estado</span><span class="sr-only">Quitar</span>
										</div>
										{#each contratos as c, i (c.id_contrato ?? `n${i}`)}
											<div class="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_9rem_9rem_8rem_6.5rem_2.5rem] items-center gap-2 px-3 py-2 border-t border-slate-100 first:border-t-0 text-sm">
												<input bind:value={c.numero} maxlength="60" placeholder="Ej. 015-2026" aria-label="Número de contrato" class="col-span-2 sm:col-span-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm" />
												<input type="date" bind:value={c.fecha_inicio} aria-label="Desde" class="px-2 py-1.5 border border-slate-200 rounded-lg text-sm" />
												<input type="date" value={c.fecha_fin ?? ''} oninput={(e) => (c.fecha_fin = e.currentTarget.value || null)} aria-label="Vencimiento" class="px-2 py-1.5 border border-slate-200 rounded-lg text-sm" />
												{@render archivo(c, 'contrato', `c${i}`)}
												<span>{#if c.firmado === false}<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap bg-blue-50 text-blue-700 border-blue-200">Por firmar</span>{:else}{@render insignia(estadoVence(c.fecha_fin, DIAS_AVISO_CONTRATO))}{/if}</span>
												<button type="button" onclick={() => (contratos = contratos.filter((_, j) => j !== i))} title="Quitar contrato" aria-label="Quitar contrato" class="justify-self-end w-8 h-8 rounded-full text-rose-500 hover:bg-rose-50"><i class="fas fa-trash-can text-xs"></i></button>
											</div>
										{/each}
									</div>
								{/if}
							</div>

							{@render subtitulo('Historial de obras, huelleros y referentes')}
							<div class="sm:col-span-2">
								{#if personal}
									<HistorialAsignaciones idPersonal={personal.id_personal} />
								{:else}
									<span class="text-xs text-slate-400">Se empieza a registrar al guardar el trabajador.</span>
								{/if}
							</div>
						{:else if seccion === 'cargo'}
							{@const secundarios = cargos.filter((c) => cargoAbierto(c, hoyIso()) && c.clasificacion === 'secundario').length}
							<div class="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
								{#each [
									{ icono: 'fa-briefcase', titulo: conHistorialNuevo ? 'Cargo principal vigente' : 'Cargo vigente', valor: cargoVigente || (usaCategoria(form.regimen) && form.categoria ? etiquetaCategoria(form.categoria) : null), extra: secundarios ? `+ ${secundarios} cargo${secundarios === 1 ? '' : 's'} secundario${secundarios === 1 ? '' : 's'}` : null },
									{ icono: 'fa-coins', titulo: 'Remuneración vigente', valor: form.periodicidad_pago ? soles(form.monto_pago) : null, extra: form.periodicidad_pago ? periodicidadConDias(form.periodicidad_pago, form.dias_laborables) : null },
									{ icono: 'fa-calendar', titulo: 'Vigente desde', valor: form.monto_pago_desde ? fechaCorta(form.monto_pago_desde) : null, extra: null }
								] as t}
									<div class="flex items-center gap-3 rounded-xl border border-slate-200 p-3 min-w-0">
										<span class="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><i class={`fas ${t.icono}`}></i></span>
										<span class="min-w-0">
											<span class="block text-xs text-slate-500">{t.titulo}</span>
											<span class={`block font-bold truncate ${t.valor ? 'text-slate-800' : 'text-slate-300'}`}>{t.valor || '—'}</span>
											{#if t.extra}<span class="block text-xs text-slate-500">{t.extra}</span>{/if}
										</span>
									</div>
								{/each}
							</div>

							{#if !conHistorialNuevo}
								{@render subtitulo('Condiciones actuales')}
								{#snippet ctlPeriodicidad()}
									<SelectConSaldo id="periodicidad_pago" value={form.periodicidad_pago ?? ''} options={PERIODICIDADES_PAGO} placeholder="Selecciona la periodicidad" hasError={!!errores.periodicidad_pago} encabezadoNombre="Periodicidad" onchange={(v) => (form.periodicidad_pago = (v || null) as DatosPersonal['periodicidad_pago'])} />
								{/snippet}
								{@render campo('periodicidad_pago', 'Periodicidad', false, ctlPeriodicidad)}
								{#snippet ctlMonto()}<input id="monto_pago" type="number" min="0" step="0.01" bind:value={form.monto_pago} disabled={!form.periodicidad_pago} placeholder={form.periodicidad_pago ? '0.00' : 'Elige primero la periodicidad'} class={`${inputClase('monto_pago')} disabled:bg-slate-50`} />{/snippet}
								{@render campo('monto_pago', `${etiquetaMonto(form.periodicidad_pago)} (S/)`, false, ctlMonto, form.periodicidad_pago ? 'Monto bruto que recibe en cada periodo de pago.' : undefined)}
								{#snippet ctlMontoDesde()}<input id="monto_pago_desde" type="date" bind:value={form.monto_pago_desde} disabled={!form.periodicidad_pago} class={`${inputClase('monto_pago_desde')} disabled:bg-slate-50`} />{/snippet}
								{@render campo('monto_pago_desde', 'Vigente desde', false, ctlMontoDesde, 'Desde cuándo rige este monto.')}
							{/if}

							{#snippet accionCargo()}{@render botonNaranja('Registrar cargo', agregarCargo)}{/snippet}
							{@render subtitulo('Historial de cargos', accionCargo)}
							<div class="sm:col-span-2 flex flex-col gap-2">
								{#if cargandoCargos}
									<span class="text-xs text-slate-400"><i class="fas fa-spinner fa-spin"></i> Cargando historial…</span>
								{:else if !cargos.length}
									<span class="text-xs text-slate-400 italic">Sin cargos registrados. Pulsa «Registrar cargo».</span>
								{:else}
									<div class="border border-slate-200 rounded-xl overflow-x-auto">
										<table class="w-full text-sm">
											<thead class="bg-slate-100 text-xs text-slate-600">
												<tr>
													<th class="px-3 py-2 text-left font-semibold">Desde</th>
													<th class="px-3 py-2 text-left font-semibold">Hasta</th>
													<th class="px-3 py-2 text-left font-semibold">Cargo</th>
													{#if conHistorialNuevo}<th class="px-3 py-2 text-left font-semibold">Clasificación</th>{/if}
													<th class="px-3 py-2 text-left font-semibold">Estado</th>
													<th class="px-3 py-2 text-center font-semibold">Acción</th>
												</tr>
											</thead>
											<tbody>
												{#each cargos as c, i (c.id_cargo_historial ?? `n${i}`)}
													{@const est = estadoTramo(c.fecha_inicio, c.fecha_fin)}
													<tr class={`border-t border-slate-100 ${erroresCargos[i] ? 'bg-rose-50/50' : est.texto === 'Vigente' ? 'bg-emerald-50/40' : ''}`}>
														<td class="px-3 py-2 tabular-nums">{fechaCorta(c.fecha_inicio) ?? '—'}</td>
														<td class="px-3 py-2 tabular-nums">{c.fecha_fin ? fechaCorta(c.fecha_fin) : '—'}</td>
														<td class="px-3 py-2">
															<span class="font-medium text-slate-800">{c.cargo || '—'}</span>
															{#if c.aptitudes?.length}<span class="block text-[11px] text-slate-400">{c.aptitudes.length} aptitud{c.aptitudes.length === 1 ? '' : 'es'} · {duracionCargo(c)}</span>{:else}<span class="block text-[11px] text-slate-400">{duracionCargo(c)}</span>{/if}
														</td>
														{#if conHistorialNuevo}<td class="px-3 py-2 text-slate-600">{c.clasificacion === 'secundario' ? 'Secundario' : 'Principal'}</td>{/if}
														<td class="px-3 py-2">{@render insignia(est)}</td>
														<td class="px-3 py-2">
															<div class="flex items-center justify-center gap-1">
																<button type="button" onclick={() => (cargoModal = { c: { ...c, aptitudes: [...(c.aptitudes ?? [])] }, indice: i, soloLectura: true })} title="Ver" aria-label="Ver cargo" class="w-8 h-8 rounded-full text-blue-600 hover:bg-blue-50"><i class="fas fa-eye text-xs"></i></button>
																{#if c.id_cargo_historial && personal?.id_personal}
																	<button type="button" onclick={() => (evaluarTramo = c)} title="Evaluar cargo" aria-label="Evaluar cargo" class="w-8 h-8 rounded-full text-blue-600 hover:bg-blue-50"><i class="fas fa-clipboard-check text-xs"></i></button>
																{/if}
																<button type="button" onclick={() => (cargoModal = { c: { ...c, aptitudes: [...(c.aptitudes ?? [])] }, indice: i, soloLectura: false })} title="Editar" aria-label="Editar cargo" class="w-8 h-8 rounded-full text-blue-600 hover:bg-blue-50"><i class="fas fa-pen text-xs"></i></button>
																{#if !c.id_cargo_historial}
																	<button type="button" onclick={() => quitarCargo(i)} title="Quitar (aún no se guardó)" aria-label="Quitar cargo" class="w-8 h-8 rounded-full text-rose-500 hover:bg-rose-50"><i class="fas fa-trash-can text-xs"></i></button>
																{:else if est.texto !== 'Finalizado'}
																	<button type="button" onclick={() => darDeBajaCargo(i)} title="Cierra el cargo con la fecha de hoy" class="px-2 py-0.5 rounded-md border border-rose-300 text-rose-600 text-xs font-semibold hover:bg-rose-50">Dar de baja</button>
																{/if}
															</div>
														</td>
													</tr>
													{#if erroresCargos[i]}<tr><td colspan="6" class="px-3 pb-2 text-xs text-rose-600">{erroresCargos[i]}</td></tr>{/if}
												{/each}
											</tbody>
										</table>
									</div>
								{/if}
								{#if errores.cargos}<span class="text-xs text-rose-600">{errores.cargos}</span>{/if}
							</div>
							{@render nota(conHistorialNuevo ? 'Un cargo principal vigente y los secundarios que haga a la vez. Al registrar un nuevo cargo principal, el anterior se cierra el día antes. Los cambios se guardan con «Guardar».' : 'Cada tramo conserva su cargo, sin fechas superpuestas. El que no tiene fecha «Hasta» es el cargo vigente.')}

							{#if conEvaluacionPeriodica}
								{#snippet accionEvaluar()}
									{#if personal?.id_personal}
										<button type="button" onclick={() => { evaluarTramo = tramoParaEvaluar(cargos); if (!evaluarTramo) toast.info('Registra y guarda su cargo actual para poder evaluarlo.'); }} class="h-9 px-3 rounded-xl border border-blue-200 text-blue-700 text-xs font-semibold hover:bg-blue-50 flex items-center gap-1.5"><i class="fas fa-clipboard-check"></i> Evaluar cargo actual</button>
									{/if}
								{/snippet}
								{@render subtitulo('Evaluación periódica', accionEvaluar)}
								<div class="sm:col-span-2 grid sm:grid-cols-3 gap-3 items-start">
									<div class="flex flex-col gap-1">
										<span class="text-xs font-semibold text-slate-700">¿Tendrá evaluación periódica?<span class="text-orange-600"> *</span></span>
										<div class="flex rounded-xl border border-slate-200 p-0.5 text-sm w-fit" role="radiogroup" aria-label="¿Tendrá evaluación periódica?">
											<button type="button" role="radio" aria-checked={evPeriodica} onclick={() => (evPeriodica = true)} class={`px-4 py-1.5 rounded-lg font-semibold ${evPeriodica ? 'bg-blue-600 text-white' : 'text-slate-600'}`}>Sí</button>
											<button type="button" role="radio" aria-checked={!evPeriodica} onclick={() => (evPeriodica = false)} class={`px-4 py-1.5 rounded-lg font-semibold ${!evPeriodica ? 'bg-slate-700 text-white' : 'text-slate-600'}`}>No</button>
										</div>
									</div>
									{#if evPeriodica}
										{#snippet ctlEvPer()}
											<SelectConSaldo id="evaluacion_periodicidad" value={evPeriodicidad} options={PERIODICIDADES.map((x) => ({ value: x.value, label: x.value === 'unica' ? 'Una única vez (con fecha límite)' : x.label }))} placeholder="Selecciona la periodicidad" hasError={!!errores.evaluacion_periodicidad} encabezadoNombre="Periodicidad de evaluación" onchange={(v) => (evPeriodicidad = (v || '') as Periodicidad | '')} />
										{/snippet}
										{@render campo('evaluacion_periodicidad', 'Periodicidad', true, ctlEvPer)}
										{#if evPeriodicidad === 'unica'}
											{#snippet ctlEvFecha()}<input id="evaluacion_fecha_limite" type="date" bind:value={evFechaLimite} class={inputClase('evaluacion_periodicidad')} />{/snippet}
											{@render campo('evaluacion_fecha_limite', 'Fecha límite', true, ctlEvFecha)}
										{/if}
									{/if}
								</div>
								{@render nota(evPeriodica ? 'Aparecerá en Evaluaciones → Pendientes con la fecha en que vence y su alerta.' : 'No aparecerá en Evaluaciones → Pendientes.')}
							{/if}

							{#if conHistorialNuevo}
								{#snippet accionRemu()}{@render botonNaranja('Registrar cambio de remuneración', nuevaRemuneracion)}{/snippet}
								{@render subtitulo('Historial de remuneraciones', accionRemu)}
								<div class="sm:col-span-2 flex flex-col gap-2">
									{#if !remuneraciones?.length}
										<span class="text-xs text-slate-400 italic">Sin remuneraciones registradas. Pulsa «Registrar cambio de remuneración».</span>
									{:else}
										<div class="border border-slate-200 rounded-xl overflow-x-auto">
											<table class="w-full text-sm">
												<thead class="bg-slate-100 text-xs text-slate-600">
													<tr>
														<th class="px-3 py-2 text-left font-semibold">Desde</th>
														<th class="px-3 py-2 text-left font-semibold">Hasta</th>
														<th class="px-3 py-2 text-left font-semibold">Periodicidad</th>
														<th class="px-3 py-2 text-right font-semibold">Monto base (S/)</th>
														<th class="px-3 py-2 text-left font-semibold">Estado</th>
														<th class="px-3 py-2 text-center font-semibold">Acción</th>
													</tr>
												</thead>
												<tbody>
													{#each remuneraciones as r, i (r.id_remuneracion ?? `r${i}`)}
														{@const est = estadoTramo(r.fecha_inicio, r.fecha_fin)}
														<tr class={`border-t border-slate-100 ${est.texto === 'Vigente' ? 'bg-emerald-50/40' : ''}`}>
															<td class="px-3 py-2 tabular-nums">{fechaCorta(r.fecha_inicio)}</td>
															<td class="px-3 py-2 tabular-nums">{r.fecha_fin ? fechaCorta(r.fecha_fin) : '—'}</td>
															<td class="px-3 py-2">{periodicidadConDias(r.periodicidad, r.dias_laborables)}</td>
															<td class="px-3 py-2 text-right tabular-nums">{Number(r.monto).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
															<td class="px-3 py-2">{@render insignia(est)}</td>
															<td class="px-3 py-2">
																<div class="flex items-center justify-center gap-1">
																	<button type="button" onclick={() => (remuModal = { r: { ...r }, indice: i, soloLectura: true })} title="Ver" aria-label="Ver remuneración" class="w-8 h-8 rounded-full text-blue-600 hover:bg-blue-50"><i class="fas fa-eye text-xs"></i></button>
																	<button type="button" onclick={() => (remuModal = { r: { ...r }, indice: i, soloLectura: false })} title="Editar" aria-label="Editar remuneración" class="w-8 h-8 rounded-full text-blue-600 hover:bg-blue-50"><i class="fas fa-pen text-xs"></i></button>
																	{#if !r.id_remuneracion}<button type="button" onclick={() => (remuneraciones = remuneraciones!.filter((_, j) => j !== i))} title="Quitar (aún no se guardó)" aria-label="Quitar remuneración" class="w-8 h-8 rounded-full text-rose-500 hover:bg-rose-50"><i class="fas fa-trash-can text-xs"></i></button>{/if}
																</div>
															</td>
														</tr>
													{/each}
												</tbody>
											</table>
										</div>
									{/if}
								</div>
								{@render nota('La remuneración vigente es la que usan el tareo y la planilla. Al registrar un cambio, la anterior se cierra el día antes.')}
							{/if}
						{:else if seccion === 'aptitudes'}
							{@render subtitulo('Aptitudes por cargo')}
							<div class="sm:col-span-2 flex flex-col gap-2">
								{#each cargos.filter((c) => cargoAbierto(c, hoyIso())) as c, k (c.id_cargo_historial ?? `a${k}`)}
									<div class="rounded-xl border border-slate-200 p-3">
										<div class="flex items-center gap-2 mb-2">
											<span class="font-semibold text-slate-800">{c.cargo}</span>
											{#if conHistorialNuevo}<span class="text-xs text-slate-500">· {c.clasificacion === 'secundario' ? 'Secundario' : 'Principal'}</span>{/if}
											<button type="button" onclick={() => { const i = cargos.indexOf(c); cargoModal = { c: { ...c, aptitudes: [...(c.aptitudes ?? [])] }, indice: i, soloLectura: false }; }} class="ml-auto text-xs text-blue-600 hover:underline">Editar aptitudes</button>
										</div>
										<div class="flex flex-wrap gap-1.5">
											{#each c.aptitudes ?? [] as a (a.actividad)}
												<span class="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-xs text-blue-700">{a.actividad}{#if a.nivel}<b class="font-semibold">· {NIVELES_APTITUD.find((n) => n.value === a.nivel)?.label}</b>{/if}</span>
											{:else}
												<span class="text-xs text-slate-400 italic">Sin aptitudes registradas para este cargo.</span>
											{/each}
										</div>
									</div>
								{:else}
									<span class="text-xs text-slate-400 italic">Sin cargos vigentes. Registra su cargo en «Cargo y remuneración».</span>
								{/each}
							</div>
							{@render subtitulo('Otras aptitudes')}
							<div class="sm:col-span-2 flex flex-col gap-1">
								<AptitudesInput id="aptitudes_personal" bind:value={aptitudes} sugerencias={aptitudesSugeridas} placeholder="Ej. Lectura de planos… y pulsa Enter" />
								<span class="text-xs text-slate-400">Lo que sabe hacer en campo fuera de sus cargos. En el tareo (Proyección) todas sus aptitudes se comparan con las que pide cada requerimiento de personal.</span>
							</div>
						{:else if seccion === 'plan'}
							{#if !personal}
								<div class="sm:col-span-2 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center text-sm text-slate-500">El plan de mejora se prepara después de guardar al trabajador.</div>
							{/if}
						{:else if seccion === 'beneficios'}
							<div class="sm:col-span-2 flex flex-col items-center text-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10">
								<span class="w-12 h-12 rounded-2xl bg-orange-50 text-orange-500 flex items-center justify-center text-xl"><i class="fas fa-gift"></i></span>
								<h4 class="font-bold text-slate-800">Aún no hay beneficios configurados</h4>
								<p class="text-sm text-slate-500 max-w-md">Esta sección queda reservada para gratificaciones, bonos y su proyección en cuentas por pagar. Todavía no se guardan en el ERP.</p>
							</div>
						{:else if seccion === 'pagos'}
							{#snippet accionCuenta()}{@render botonNaranja('Agregar cuenta', () => (cuentas = [...cuentas, { banco: '', moneda: 'PEN', numero_cuenta: '', cci: '', principal: !cuentas.length }]))}{/snippet}
							{@render subtitulo('Cuentas bancarias', docsDisponible ? accionCuenta : undefined)}
							<div class="sm:col-span-2 flex flex-col gap-2">
								{#if !docsDisponible}
									<span class="text-xs text-amber-700">Falta actualizar la base de datos para registrar varias cuentas.</span>
								{:else if !cuentas.length}
									<span class="text-xs text-slate-400 italic">Sin cuentas. Puede tener varias (BCP, BBVA, Interbank…); la principal es la que se usa para pagarle.</span>
								{:else}
									<div class="border border-slate-200 rounded-xl overflow-hidden">
										<div class="hidden sm:grid grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)_minmax(0,1fr)_6rem_2.5rem] gap-2 px-3 py-2 bg-slate-100 text-xs font-semibold text-slate-600">
											<span>Banco</span><span>Moneda</span><span>N.º de cuenta</span><span>CCI</span><span>Principal</span><span class="sr-only">Quitar</span>
										</div>
										{#each cuentas as c, i (c.id_cuenta ?? `n${i}`)}
											<div class="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)_minmax(0,1fr)_6rem_2.5rem] items-center gap-2 px-3 py-2 border-t border-slate-100 first:border-t-0 text-sm">
												<InputConLista bind:value={c.banco} opciones={BANCOS} maxlength={60} placeholder="Banco" ariaLabel="Banco" class="w-full min-w-0 px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm" />
												<select bind:value={c.moneda} aria-label="Moneda" class="px-2 py-1.5 border border-slate-200 rounded-lg text-sm"><option value="PEN">S/</option><option value="USD">US$</option></select>
												<input bind:value={c.numero_cuenta} maxlength="30" placeholder="N.º de cuenta" aria-label="Número de cuenta" class="px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm" />
												<input bind:value={c.cci} maxlength="20" inputmode="numeric" placeholder="CCI (20 dígitos)" aria-label="CCI" class="px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm" />
												<label class="flex items-center gap-1.5 text-xs text-slate-600"><input type="radio" name="cuenta-principal" checked={c.principal} onchange={() => elegirPrincipal(i)} /> Principal</label>
												<button type="button" onclick={() => (cuentas = cuentas.filter((_, j) => j !== i))} title="Quitar cuenta" aria-label="Quitar cuenta" class="justify-self-end w-8 h-8 rounded-full text-rose-500 hover:bg-rose-50"><i class="fas fa-trash-can text-xs"></i></button>
											</div>
										{/each}
									</div>
								{/if}
								{#if errores.cci}<span class="text-xs text-rose-600">{errores.cci}</span>{/if}
							</div>

							{@render subtitulo('Afiliación previsional')}
							{#snippet ctlPension()}
								<SelectConSaldo id="sistema_pension" value={form.sistema_pension ?? ''} options={SISTEMAS_PENSION} placeholder="Sin especificar" encabezadoNombre="Sistema" onchange={(v) => (form.sistema_pension = v || null)} />
							{/snippet}
							{@render campo('sistema_pension', 'Sistema de pensión', false, ctlPension)}
							{#if form.sistema_pension && form.sistema_pension !== 'ONP'}
								{#snippet ctlCuspp()}<input id="cuspp" bind:value={form.cuspp} maxlength="15" class={inputClase('cuspp')} />{/snippet}
								{@render campo('cuspp', 'CUSPP', false, ctlCuspp)}
							{/if}

							<!-- Ticket #110 (26/11/2026, "que no esté todo amontonado"): un bloque por seguro, cada uno con su historial. -->
							{#each TIPOS_SEGURO as ts (ts.value)}
								{@const filasTipo = seguros.map((s, i) => ({ s, i })).filter((x) => x.s.tipo === ts.value)}
								{#snippet accionSeguro()}{@render botonNaranja(`Agregar ${ts.label}`, () => (seguros = [{ tipo: ts.value, aseguradora: '', poliza: '', fecha_inicio: hoyIso(), fecha_fin: null, archivo_url: null }, ...seguros]))}{/snippet}
								{@render subtitulo(ts.label, docsDisponible ? accionSeguro : undefined)}
								<div class="sm:col-span-2 flex flex-col gap-2">
									{#if !docsDisponible}
										<span class="text-xs text-amber-700">Falta actualizar la base de datos para registrar el historial de seguros.</span>
									{:else if !filasTipo.length}
										<span class="text-xs text-slate-400 italic">Sin registros de {ts.label}.{ts.value === 'vida_ley' ? '' : ' Se agrega cada renovación con su archivo; el historial queda completo.'}</span>
									{:else}
										<div class="border border-slate-200 rounded-xl overflow-hidden">
											<div class="hidden sm:grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8.5rem_8.5rem_7rem_6rem_2.5rem] gap-2 px-3 py-2 bg-slate-100 text-xs font-semibold text-slate-600">
												<span>Aseguradora</span><span>Póliza</span><span>Desde</span><span>Hasta</span><span>Archivo</span><span>Estado</span><span class="sr-only">Quitar</span>
											</div>
											{#each filasTipo as { s, i }, k (s.id_seguro ?? `n${i}`)}
												<div class="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8.5rem_8.5rem_7rem_6rem_2.5rem] items-center gap-2 px-3 py-2 border-t border-slate-100 first:border-t-0 text-sm">
													<InputConLista bind:value={s.aseguradora} opciones={ASEGURADORAS} maxlength={100} placeholder="Aseguradora" ariaLabel="Aseguradora" class="w-full min-w-0 px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm" />
													<input bind:value={s.poliza} maxlength="40" placeholder="N.º de póliza" aria-label="Póliza" class="px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm" />
													<input type="date" bind:value={s.fecha_inicio} aria-label="Desde" class="px-2 py-1.5 border border-slate-200 rounded-lg text-sm" />
													<input type="date" value={s.fecha_fin ?? ''} oninput={(e) => (s.fecha_fin = e.currentTarget.value || null)} aria-label="Hasta" class="px-2 py-1.5 border border-slate-200 rounded-lg text-sm" />
													{@render archivo(s, 'seguro', `s${i}`)}
													<span>{@render insignia(k === 0 ? estadoVence(s.fecha_fin, DIAS_AVISO_SEGURO[s.tipo]) : { texto: 'Anterior', clase: 'bg-slate-100 text-slate-500 border-slate-200' })}</span>
													<button type="button" onclick={() => (seguros = seguros.filter((_, j) => j !== i))} title="Quitar" aria-label="Quitar" class="justify-self-end w-8 h-8 rounded-full text-rose-500 hover:bg-rose-50"><i class="fas fa-trash-can text-xs"></i></button>
												</div>
											{/each}
										</div>
									{/if}
								</div>
							{/each}

							{@render subtitulo('Salud ocupacional')}
							<div class="sm:col-span-2 border border-slate-200 rounded-xl overflow-hidden">
								<div class="hidden sm:grid grid-cols-[10rem_minmax(0,1fr)_10rem_7rem] gap-2 px-3 py-2 bg-slate-100 text-xs font-semibold text-slate-600">
									<span>Examen</span><span>Documento</span><span>Vencimiento</span><span>Estado</span>
								</div>
								<!-- Ticket #110: en Salud ocupacional queda solo el examen médico; el SCTR va en Seguros. La fila antigua
								     solo aparece si la ficha tiene datos del registro anterior. -->
								{#if form.sctr_poliza || form.sctr_vencimiento}
								<div class="grid grid-cols-2 sm:grid-cols-[10rem_minmax(0,1fr)_10rem_7rem] items-center gap-2 px-3 py-2 border-b border-slate-100 text-sm">
									<span class="font-medium text-slate-800">SCTR <span class="block text-[11px] font-normal text-slate-400">registro anterior</span></span>
									<span class="justify-self-end sm:justify-self-auto sm:order-last">{@render insignia(estadoVence(form.sctr_vencimiento, 7))}</span>
									<input id="sctr_poliza" bind:value={form.sctr_poliza} maxlength="40" placeholder="N.º de póliza" aria-label="Póliza SCTR" class="col-span-2 sm:col-span-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-sm" />
									<input id="sctr_vencimiento" type="date" bind:value={form.sctr_vencimiento} aria-label="Vencimiento del SCTR" class="col-span-2 sm:col-span-1 px-2 py-1.5 border border-slate-200 rounded-lg text-sm text-slate-700" />
								</div>
								{/if}
								<div class="grid grid-cols-2 sm:grid-cols-[10rem_minmax(0,1fr)_10rem_7rem] items-center gap-2 px-3 py-2 text-sm">
									<span class="font-medium text-slate-800">Examen médico ocupacional</span>
									<span class="justify-self-end sm:justify-self-auto sm:order-last">{@render insignia(estadoVence(form.examen_medico_vencimiento))}</span>
									<span class="hidden sm:block text-slate-300">—</span>
									<input id="examen_medico_vencimiento" type="date" bind:value={form.examen_medico_vencimiento} aria-label="Vencimiento del examen médico" class="col-span-2 sm:col-span-1 px-2 py-1.5 border border-slate-200 rounded-lg text-sm text-slate-700" />
								</div>
							</div>
							<!-- Ticket #125: quién renueva el SCTR y el examen médico; sus alertas le llegan a "Mis tareas" (ícono ⚠). -->
							{#snippet ctlResponsableVence()}
								<SelectConSaldo id="responsable_vencimientos" value={form.responsable_vencimientos ?? ''} options={responsablesErp} placeholder="Sin responsable" encabezadoNombre="Usuario" onchange={(v) => (form.responsable_vencimientos = v || null)} />
							{/snippet}
							{@render campo('responsable_vencimientos', 'Responsable de los vencimientos', false, ctlResponsableVence)}
							{@render nota('El ERP avisa 1 semana antes del vencimiento del SCTR, 30 días antes de Vida Ley, del examen médico y de los contratos, en Alertas de tareas ("Mis tareas" del responsable de los vencimientos).')}
						{/if}
					</div>
					{#if personal && planVisitado}
						<div class:hidden={seccion !== 'plan'}>
							<PlanMejora idPersonal={personal.id_personal} nombre={nombreFicha} documento={personal.numero_documento ?? ''} periodoInicial={periodoPlan} bind:sucio={planSucio} />
						</div>
					{/if}
				</div>
			</div>

			<div class="px-4 sm:px-6 py-3 border-t border-slate-100 flex items-center justify-end gap-3 shrink-0" class:hidden={seccion === 'plan'}>
				<button onclick={cerrar} disabled={guardando} class="px-6 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-xl hover:bg-slate-50 font-semibold text-sm disabled:opacity-50">Cancelar</button>
				<button onclick={guardar} disabled={guardando} class="px-6 py-2.5 bg-orange-500 text-white rounded-xl hover:bg-orange-600 font-semibold text-sm shadow-md shadow-orange-500/20 disabled:opacity-50 flex items-center gap-2">
					{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if} Guardar cambios
				</button>
			</div>
		</div>
	</div>
{/if}

<CargoModal
	open={!!cargoModal}
	inicial={cargoModal?.c ?? null}
	idPersonal={personal?.id_personal ?? null}
	sugerencias={aptitudesSugeridas}
	soloLectura={cargoModal?.soloLectura ?? false}
	conClasificacion={conHistorialNuevo}
	onguardar={guardarCargoModal}
	oncerrar={() => (cargoModal = null)}
/>
<ConfirmModalPlan
	open={confirmarCerrarPlan}
	title="Cambios sin guardar"
	message="Hay cambios en el plan de mejora que no se guardaron. ¿Cerrar la ficha y descartarlos?"
	confirmLabel="Descartar y cerrar"
	danger
	onConfirm={() => { confirmarCerrarPlan = false; planSucio = false; onClose(); }}
	onClose={() => (confirmarCerrarPlan = false)}
/>
<RemuneracionModal open={!!remuModal} inicial={remuModal?.r ?? null} soloLectura={remuModal?.soloLectura ?? false} onguardar={guardarRemuModal} oncerrar={() => (remuModal = null)} />

{#if evaluarTramo && personal?.id_personal}
	<EvaluarCargoModal
		idPersonal={personal.id_personal}
		nombre={nombreFicha}
		tramo={evaluarTramo}
		esObra={personal.centro_costo?.tipo === 'proyecto'}
		onClose={() => (evaluarTramo = null)}
	/>
{/if}
