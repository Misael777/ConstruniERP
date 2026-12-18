<script lang="ts">
	/**
	 * Recursos Humanos → Contratos → Nuevo contrato (diseño de la clienta): Empleado, Tipo y vigencia, Puesto y jornada,
	 * Remuneración y beneficios, Documento y firma. "Guardar borrador" solo pide el empleado; "Generar contrato" exige lo
	 * necesario, crea el PDF y deja el contrato "Por firmar".
	 * ?id=<id_contrato> continúa un borrador o edita un contrato; ?renovar=<id_contrato> parte de uno anterior.
	 * Los datos de la ficha de Personal se proponen, pero aquí no se modifica la ficha.
	 */
	import { onMount } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, permisosState } from '$lib/stores/permisos.svelte';
	import { interceptarEnlaceExterno } from '$lib/shared/enlaceExterno';
	import { EMPRESA_DIRECCION_LINEAS } from '$lib/shared/empresaConstantes';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import PersonalModal from '$lib/modules/personal/components/PersonalModal.svelte';
	import { OPCIONES_CARGO, SISTEMAS_PENSION, TIPOS_DOCUMENTO, etiqueta, getPersonal, getUsuariosErp, hoyLima, vinculoDe, type Personal } from '$lib/modules/personal/services/personal.service';
	import { subirArchivoPersonal } from '$lib/modules/personal/services/personalDocumentos.service';
	import { getJefes } from '$lib/modules/asistencia/services/responsables.service';
	import { getHuellerosElegibles, getObrasParaHuellero, type HuelleroElegible } from '$lib/modules/asistencia/services/huelleros.service';
	import { areaDeCentro, cargoDe, getCentrosInfo } from '$lib/modules/rrhh/services/resumenPersonal.service';
	import { TIPOS_CONTRATO, armarFilas, datosRenovacion, getContratos, nombreEmpleado, siguienteNumero, validarContrato, type Contrato, type DatosContrato, type TipoContrato } from '$lib/modules/rrhh/services/contratos.service';
	import {
		AREAS,
		FIRMAS,
		JORNADAS,
		MODALIDADES,
		MODALIDADES_PRACTICAS,
		PERIODOS_PRUEBA,
		PLANTILLAS,
		alCambiarTipo,
		detalleVacio,
		duracionTexto,
		getDetalleContrato,
		guardarContratoCompleto,
		guardarDocumentoContrato,
		validarGeneracion,
		type DetalleContratoDatos
	} from '$lib/modules/rrhh/services/contratoNuevo.service';
	import { generarContratoPdf } from '$lib/modules/rrhh/services/contratoPdf';

	const hoy = hoyLima();
	const puedeRegistrarPersonal = hasPermiso('ver_rrhh_personal');
	const SEDE = `Oficina principal - ${EMPRESA_DIRECCION_LINEAS.join(', ')}`;
	const MAX_ADJUNTOS = 10;
	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm font-normal text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';
	const FIJO = 'h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-normal text-slate-700 flex items-center min-w-0';

	let cargando = $state(true);
	let fallo = $state('');
	let guardando = $state<'borrador' | 'generar' | null>(null);
	let subiendo = $state(false);
	let contratos = $state.raw<Contrato[]>([]);
	let personal = $state.raw<Personal[]>([]);
	let obras = $state.raw<{ value: string; label: string; grupo: string }[]>([]);
	let usuarios = $state.raw<{ value: string; label: string }[]>([]);

	let id = $state<number | null>(null);
	let original = $state.raw<Contrato | null>(null);
	let aviso = $state('');
	let d = $state<DatosContrato>({ id_personal: null, numero: '', tipo: 'plazo_fijo', fecha_inicio: hoy, fecha_fin: null, firmado: false, fecha_firma: null, archivo_url: null, observacion: '', id_contrato_origen: null });
	let det = $state<DetalleContratoDatos>(detalleVacio());
	let inicial = '';
	const foto = () => JSON.stringify([d, det]);

	const esBorrador = $derived(!original || original.estado === 'borrador');
	const persona = $derived(personal.find((p) => p.id_personal === d.id_personal) ?? null);
	const practicas = $derived(d.tipo === 'practicante');
	const duracion = $derived(duracionTexto(d.fecha_inicio, d.fecha_fin));

	onMount(async () => {
		try {
			const lista = async () => {
				const [c, p] = await Promise.all([getContratos(supabase), getPersonal(supabase)]);
				contratos = c;
				personal = p;
			};
			await Promise.all([
				lista(),
				getObrasParaHuellero(supabase).then((o) => (obras = o)),
				getUsuariosErp(supabase).then((u) => (usuarios = u.map((x) => ({ value: x.value, label: x.label.split(' · ')[0] }))))
			]);
			const params = page.url.searchParams;
			const idEditar = Number(params.get('id'));
			const idRenovar = Number(params.get('renovar'));
			if (idEditar) await abrir(idEditar);
			else if (idRenovar) await renovar(idRenovar);
			else d.numero = siguienteNumero(contratos, hoy.slice(0, 4));
			inicial = foto();
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	});

	async function abrir(n: number) {
		const c = contratos.find((x) => x.id_contrato === n);
		if (!c || c.estado === 'baja') throw new Error('Ese contrato no existe o fue dado de baja.');
		const p = personal.find((x) => x.id_personal === c.id_personal);
		if (!p) throw new Error('La ficha de ese empleado fue dada de baja.');
		const tipo = c.tipo ?? (p.regimen?.startsWith('practicas_') ? 'practicante' : c.fecha_fin ? 'plazo_fijo' : 'indefinido');
		id = n;
		original = c;
		d = { id_personal: c.id_personal, numero: c.numero ?? '', tipo, fecha_inicio: c.fecha_inicio ?? '', fecha_fin: c.fecha_fin, firmado: c.firmado, fecha_firma: c.fecha_firma, archivo_url: c.archivo_url, observacion: c.observacion ?? '', id_contrato_origen: c.id_contrato_origen };
		const guardado = await getDetalleContrato(supabase, n);
		if (guardado) det = guardado;
		else {
			det = { ...detalleVacio(), ...alCambiarTipo(tipo, detalleVacio()) };
			await proponerDatos(p);
			aviso = 'Este contrato se registró desde la ficha de Personal. El puesto y la remuneración son los de la ficha: revísalos antes de guardar.';
		}
	}
	async function renovar(n: number) {
		const f = armarFilas(contratos, personal, new Map(), hoy).find((x) => x.c.id_contrato === n && x.c.estado === 'activo');
		if (!f) throw new Error('Ese contrato no existe o fue dado de baja.');
		if (f.renovacionPendiente) throw new Error('Ese contrato ya tiene una renovación por firmar.');
		d = datosRenovacion(f, contratos, hoy);
		const anterior = await getDetalleContrato(supabase, n);
		// El periodo de prueba no se repite al renovar, y los adjuntos quedan en el contrato anterior.
		if (anterior) det = { ...anterior, periodo_prueba: 0, adjuntos: [] };
		else {
			det = { ...detalleVacio(), ...alCambiarTipo(d.tipo, detalleVacio()), periodo_prueba: 0 };
			await proponerDatos(f.p);
		}
		aviso = `Renueva el contrato ${f.c.numero ?? ''} de ${nombreEmpleado(f.p)}. El anterior se conserva en el historial.`;
	}

	// ── 1. Empleado ──
	const opcionesPersonal = $derived(
		personal
			.filter((p) => p.id_personal === d.id_personal || (vinculoDe(p) === 'planilla_propia' && !(p.fecha_cese && p.fecha_cese < hoy)))
			.map((p) => ({ value: String(p.id_personal), label: nombreEmpleado(p), detalle: [p.numero_documento, cargoDe(p)].filter(Boolean).join(' · ') }))
			.sort((a, b) => a.label.localeCompare(b.label, 'es'))
	);
	/** Propone puesto y remuneración con lo que ya tiene la ficha. */
	async function proponerDatos(p: Personal) {
		det.cargo = cargoDe(p);
		det.sueldo = p.periodicidad_pago === 'mensual' ? p.monto_pago : null;
		det.sistema_pension = p.sistema_pension;
		det.cuenta_abono = [p.banco, p.numero_cuenta].filter(Boolean).join(' ');
		const obra = obras.find((o) => o.value === String(p.id_centro_costo));
		det.id_centro_costo = obra ? p.id_centro_costo : null;
		det.lugar = obra?.label ?? '';
		det.id_jefe = null;
		det.jefe = '';
		try {
			const [jefes, centros] = await Promise.all([getJefes(supabase, p), p.id_centro_costo ? getCentrosInfo(supabase, [p.id_centro_costo]) : null]);
			if (d.id_personal !== p.id_personal) return; // se eligió a otra persona mientras cargaba
			det.area = centros ? areaDeCentro(centros.get(p.id_centro_costo!)) : null;
			const jefe = usuarios.find((u) => u.value === String(jefes[0]));
			if (jefe) elegirJefe(jefe.value);
		} catch (err) {
			toast.error(`No se pudieron traer el área y el jefe de la ficha. ${describeError(err)}`);
		}
	}
	function elegirPersona(v: string) {
		const p = personal.find((x) => String(x.id_personal) === v);
		if (!p) return;
		d.id_personal = p.id_personal;
		if (p.regimen?.startsWith('practicas_')) {
			cambiarTipo('practicante');
			det.modalidad = p.regimen === 'practicas_profesionales' ? 'profesional' : 'preprofesional';
		} else if (d.tipo === 'practicante') cambiarTipo('plazo_fijo');
		void proponerDatos(p);
	}

	let ficha = $state(false);
	let huelleros = $state.raw<HuelleroElegible[]>([]);
	async function registrarEmpleado() {
		try {
			huelleros = await getHuellerosElegibles(supabase);
			ficha = true;
		} catch (err) {
			toast.error(`No se pudo abrir la ficha. ${describeError(err)}`);
		}
	}
	async function empleadoRegistrado() {
		try {
			const antes = new Set(personal.map((p) => p.id_personal));
			personal = await getPersonal(supabase);
			const nuevo = personal.find((p) => !antes.has(p.id_personal));
			if (nuevo) elegirPersona(String(nuevo.id_personal));
		} catch (err) {
			toast.error(`La ficha se guardó, pero no se pudo actualizar la lista. ${describeError(err)}`);
		}
	}

	// ── 2. Tipo y vigencia ──
	function cambiarTipo(v: string) {
		d.tipo = v as TipoContrato;
		if (v === 'indefinido') d.fecha_fin = null;
		Object.assign(det, alCambiarTipo(d.tipo, det));
	}

	// ── 3. Puesto y jornada ──
	const opcionesCargo = $derived.by(() => {
		const base = OPCIONES_CARGO.map((o) => ({ value: o.value, label: o.value, grupo: o.grupo }));
		return det.cargo && !base.some((o) => o.value === det.cargo) ? [{ value: det.cargo, label: det.cargo, grupo: 'De su ficha' }, ...base] : base;
	});
	const opcionesJefe = $derived([{ value: '', label: 'Sin jefe inmediato' }, ...(det.jefe && !det.id_jefe ? [{ value: 'texto', label: det.jefe }] : []), ...usuarios]);
	function elegirJefe(v: string) {
		if (v === 'texto') return;
		det.id_jefe = v ? Number(v) : null;
		det.jefe = usuarios.find((u) => u.value === v)?.label ?? '';
	}
	const opcionesLugar = $derived([{ value: 'sede', label: 'Oficina principal', grupo: 'Empresa' }, ...(det.lugar && !det.id_centro_costo && det.lugar !== SEDE ? [{ value: 'texto', label: det.lugar, grupo: 'Empresa' }] : []), ...obras]);
	const valorLugar = $derived(det.id_centro_costo ? String(det.id_centro_costo) : det.lugar === SEDE ? 'sede' : det.lugar ? 'texto' : '');
	function elegirLugar(v: string) {
		if (v === 'texto') return;
		det.id_centro_costo = v === 'sede' ? null : Number(v);
		det.lugar = v === 'sede' ? SEDE : (obras.find((o) => o.value === v)?.label ?? '');
	}

	// ── 5. Documentos ──
	async function adjuntar(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const archivos = [...(input.files ?? [])];
		input.value = '';
		if (!archivos.length) return;
		if (det.adjuntos.length + archivos.length > MAX_ADJUNTOS) return void toast.error(`Puedes adjuntar hasta ${MAX_ADJUNTOS} documentos.`);
		subiendo = true;
		for (const a of archivos) {
			if (a.size > 15 * 1024 * 1024) {
				toast.error(`${a.name} supera los 15 MB.`);
				continue;
			}
			try {
				const url = await subirArchivoPersonal(a, persona?.numero_documento ?? '', 'contrato');
				det.adjuntos.push({ nombre: a.name.slice(0, 120), url });
			} catch (err) {
				toast.error(`No se pudo subir ${a.name}. ${describeError(err)}`);
			}
		}
		subiendo = false;
	}

	// ── Guardar ──
	let salir = false;
	async function terminar(mensaje: string) {
		salir = true;
		toast.success(mensaje);
		await goto('/rrhh/contratos');
	}
	const copia = () => [$state.snapshot(d) as DatosContrato, $state.snapshot(det) as DetalleContratoDatos] as const;
	const usuario = () => permisosState.userName || null;

	/** Borrador, o cambios en un contrato que ya no es borrador. */
	async function guardar() {
		if (guardando) return;
		if (subiendo) return toast.error('Espera a que terminen de subir los archivos.');
		if (!d.id_personal) return toast.error('Elige al empleado.');
		const e = esBorrador ? null : validarContrato(d, contratos, id);
		if (e) return toast.error(e);
		guardando = 'borrador';
		try {
			id = await guardarContratoCompleto(supabase, ...copia(), id, esBorrador ? 'borrador' : 'activo', usuario());
			await terminar(esBorrador ? 'Borrador guardado.' : !d.firmado && d.archivo_url ? 'Cambios guardados. Si cambiaste datos del contrato, vuelve a generar su documento.' : 'Cambios guardados.');
		} catch (err) {
			toast.error(`No se pudo guardar. ${describeError(err)}`);
		} finally {
			guardando = null;
		}
	}

	async function generar() {
		if (guardando || !persona) return void (persona || toast.error('Elige al empleado.'));
		if (subiendo) return toast.error('Espera a que terminen de subir los archivos.');
		const e = validarGeneracion(d, det, contratos, id);
		if (e) return toast.error(e);
		guardando = 'generar';
		try {
			const [datos, detalle] = copia();
			const pdf = await generarContratoPdf(
				datos,
				detalle,
				{ nombre: nombreEmpleado(persona), tipoDocumento: persona.tipo_documento === 'PAS' ? 'Pasaporte' : persona.tipo_documento, numeroDocumento: persona.numero_documento ?? '', direccion: persona.direccion ?? '' },
				hoy
			);
			id = await guardarContratoCompleto(supabase, datos, detalle, id, 'activo', usuario());
			const nombre = `Contrato_${datos.numero.trim().replace(/[^\w-]+/g, '_')}.pdf`;
			// El contrato ya quedó registrado: si falla Drive o la descarga, se avisa sin perderlo.
			try {
				const url = await subirArchivoPersonal(new File([pdf], nombre, { type: 'application/pdf' }), persona.numero_documento ?? '', 'contrato');
				await guardarDocumentoContrato(supabase, id, url);
			} catch (err) {
				toast.error(`El contrato se registró, pero su PDF no se pudo guardar en Drive. ${describeError(err)}`);
			}
			try {
				const [{ guardarArchivoBinario }, { arrayBufferToBase64 }] = await Promise.all([import('$lib/shared/saveFile'), import('$lib/shared/base64')]);
				await guardarArchivoBinario(arrayBufferToBase64(pdf), nombre, 'application/pdf');
			} catch (err) {
				toast.error(`El contrato se registró, pero no se pudo descargar el PDF. ${describeError(err)}`);
			}
			await terminar('Contrato generado: queda por firmar.');
		} catch (err) {
			toast.error(`No se pudo generar el contrato. ${describeError(err)}`);
		} finally {
			guardando = null;
		}
	}

	let destino = $state<string | null>(null);
	beforeNavigate((nav) => {
		if (salir || cargando || fallo || !inicial || foto() === inicial || nav.willUnload || !nav.to) return;
		nav.cancel();
		destino = nav.to.url.pathname + nav.to.url.search;
	});
	async function descartar() {
		salir = true;
		const a = destino ?? '/rrhh/contratos';
		destino = null;
		await goto(a);
	}
	const titulo = $derived(!id ? (d.id_contrato_origen ? 'Renovar contrato' : 'Nuevo contrato') : esBorrador ? 'Continuar borrador' : 'Editar contrato');
</script>

<svelte:head>
	<title>{titulo} | Recursos Humanos - Construni ERP</title>
</svelte:head>

{#snippet seccion(n: number, texto: string)}
	<h2 class="flex items-center gap-2.5 text-base font-bold text-slate-800"><span class="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0">{n}</span>{texto}</h2>
{/snippet}

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<div class="px-4 sm:px-6 py-4 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-3">
		<div class="min-w-0">
			<a href="/rrhh/contratos" class="text-sm text-slate-500 hover:text-blue-600 inline-flex items-center gap-1.5"><i class="fas fa-arrow-left text-xs"></i> Contratos</a>
			<h1 class="font-bold text-slate-800 text-2xl leading-tight">{titulo}</h1>
		</div>
		{#if !cargando && !fallo}
			<div class="flex flex-wrap items-center gap-2">
				<button type="button" onclick={guardar} disabled={!!guardando} class="h-10 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 flex items-center gap-2">
					{#if guardando === 'borrador'}<i class="fas fa-spinner fa-spin"></i>{/if}{esBorrador ? 'Guardar borrador' : 'Guardar cambios'}
				</button>
				{#if !d.firmado}
					<button type="button" onclick={generar} disabled={!!guardando} class="h-10 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 shadow-sm disabled:opacity-60 flex items-center gap-2">
						{#if guardando === 'generar'}<i class="fas fa-spinner fa-spin"></i>{/if}{esBorrador ? 'Generar contrato' : 'Volver a generar'}
					</button>
				{/if}
			</div>
		{/if}
	</div>

	{#if cargando}
		<div class="flex-1 flex items-center justify-center py-24 text-slate-400 gap-3"><i class="fas fa-spinner fa-spin text-xl text-blue-500"></i><span class="text-sm">Cargando…</span></div>
	{:else if fallo}
		<div class="py-16 px-4 text-center text-sm text-slate-500">{fallo} <a href="/rrhh/contratos" class="font-semibold text-blue-600 hover:underline">Volver a Contratos</a></div>
	{:else}
		<div class="p-4 sm:p-6 flex flex-col gap-4 w-full max-w-6xl mx-auto [&>section]:bg-white [&>section]:border [&>section]:border-slate-100 [&>section]:rounded-2xl [&>section]:shadow-sm [&>section]:p-4 sm:[&>section]:p-5 [&>section]:flex [&>section]:flex-col [&>section]:gap-4">
			{#if aviso}<p class="text-sm text-blue-800 bg-blue-50 border border-blue-100 rounded-xl px-4 py-3">{aviso}</p>{/if}

			<section>
				{@render seccion(1, 'Empleado')}
				<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
					<div class={LB}>
						<span>Buscar empleado existente *</span>
						<SelectConSaldo options={opcionesPersonal} value={d.id_personal ? String(d.id_personal) : ''} onchange={elegirPersona} disabled={(!!id && !esBorrador) || !!d.id_contrato_origen} placeholder="DNI o nombre" encabezadoNombre="Empleado" />
					</div>
					<div class={LB}><span>Tipo de documento</span><div class={FIJO}>{persona ? etiqueta(TIPOS_DOCUMENTO, persona.tipo_documento) : '—'}</div></div>
					<div class={LB}><span>Número</span><div class={FIJO}>{persona ? persona.numero_documento || 'Sin documento en la ficha' : '—'}</div></div>
					<!-- Ficha creada desde el huellero: solo tiene el nombre completo, que va en Nombres. -->
					<div class={LB}><span>Nombres</span><div class={FIJO}><span class="truncate">{persona ? persona.nombres || (persona.apellidos ? '' : persona.nombre) || 'Sin nombres en la ficha' : '—'}</span></div></div>
					<div class={LB}><span>Apellidos</span><div class={FIJO}><span class="truncate">{persona ? persona.apellidos || 'Sin apellidos en la ficha' : '—'}</span></div></div>
				</div>
				{#if puedeRegistrarPersonal && !id && !d.id_contrato_origen}
					<button type="button" onclick={registrarEmpleado} class="self-start text-sm font-semibold text-blue-600 hover:underline"><i class="fas fa-plus text-xs mr-1"></i> Registrar empleado nuevo</button>
				{/if}
			</section>

			<section>
				{@render seccion(2, 'Tipo y vigencia')}
				<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
					<div class={LB}><span>Tipo de contrato *</span><SelectConSaldo options={TIPOS_CONTRATO} value={d.tipo} onchange={cambiarTipo} /></div>
					{#if d.tipo !== 'indefinido'}
						<div class={LB}><span>{practicas ? 'Modalidad *' : 'Modalidad (plazo fijo) *'}</span><SelectConSaldo options={practicas ? MODALIDADES_PRACTICAS : MODALIDADES} value={det.modalidad ?? ''} onchange={(v) => (det.modalidad = v)} /></div>
					{/if}
					<label class={LB}>Fecha de inicio *<input class={IN} type="date" bind:value={d.fecha_inicio} /></label>
					{#if d.tipo !== 'indefinido'}
						<label class={LB}>Fecha de fin *<input class={IN} type="date" min={d.fecha_inicio || undefined} value={d.fecha_fin ?? ''} oninput={(e) => (d.fecha_fin = e.currentTarget.value || null)} /></label>
					{/if}
					{#if !practicas}
						<div class={LB}><span>Periodo de prueba</span><SelectConSaldo options={PERIODOS_PRUEBA} value={String(det.periodo_prueba)} onchange={(v) => (det.periodo_prueba = Number(v))} /></div>
					{/if}
					<label class={LB}>N.º de contrato *<input class={IN} bind:value={d.numero} maxlength="60" placeholder="Ej. 015-2026" /></label>
				</div>
				{#if d.tipo === 'indefinido'}
					<p class="text-xs text-slate-500"><i class="far fa-clock mr-1"></i> Sin fecha de fin</p>
				{:else if duracion}
					<p class="text-xs text-slate-500"><i class="far fa-clock mr-1"></i> Duración calculada: {duracion}</p>
				{:else if d.fecha_inicio && d.fecha_fin}
					<p class="text-xs text-rose-600">La fecha de fin es anterior al inicio.</p>
				{/if}
				{#if d.tipo === 'plazo_fijo'}
					<label class={LB}>Causa objetiva * (por qué el contrato es temporal; sale en el documento)
						<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-200" rows="2" maxlength="1000" bind:value={det.causa_objetiva} placeholder="Ej. Inicio de la obra Residencial Los Álamos, que requiere personal adicional hasta su entrega."></textarea>
					</label>
				{/if}
			</section>

			<section>
				{@render seccion(3, 'Puesto y jornada')}
				<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
					<div class={LB}><span>Cargo *</span><SelectConSaldo options={opcionesCargo} value={det.cargo} onchange={(v) => (det.cargo = v)} placeholder="Elige el cargo" encabezadoNombre="Cargo" /></div>
					<div class={LB}><span>Área *</span><SelectConSaldo options={AREAS} value={det.area ?? ''} onchange={(v) => (det.area = v)} placeholder="Elige el área" /></div>
					<div class={LB}><span>Jefe inmediato</span><SelectConSaldo options={opcionesJefe} value={det.id_jefe ? String(det.id_jefe) : det.jefe ? 'texto' : ''} onchange={elegirJefe} /></div>
					<div class={LB}><span>Jornada *</span><SelectConSaldo options={JORNADAS} value={det.jornada} onchange={(v) => (det.jornada = v)} /></div>
					<div class={LB}><span>Lugar de trabajo *</span><SelectConSaldo options={opcionesLugar} value={valorLugar} onchange={elegirLugar} placeholder="Elige la sede u obra" encabezadoNombre="Lugar" /></div>
				</div>
			</section>

			<section>
				{@render seccion(4, practicas ? 'Subvención' : 'Remuneración y beneficios')}
				<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
					<label class={LB}>{practicas ? 'Subvención mensual (S/) *' : 'Sueldo bruto mensual (S/) *'}<input class={IN} type="number" min="0" step="0.01" inputmode="decimal" bind:value={det.sueldo} placeholder="0.00" /></label>
					{#if !practicas}
						<div class={LB}><span>Sistema de pensiones *</span><SelectConSaldo options={SISTEMAS_PENSION} value={det.sistema_pension ?? ''} onchange={(v) => (det.sistema_pension = v)} placeholder="ONP o AFP" /></div>
						<div class={LB}><span>Asignación familiar</span><SelectConSaldo options={[{ value: 'no', label: 'No' }, { value: 'si', label: 'Sí' }]} value={det.asignacion_familiar ? 'si' : 'no'} onchange={(v) => (det.asignacion_familiar = v === 'si')} /></div>
					{/if}
					<label class={LB}>Cuenta de abono<input class={IN} bind:value={det.cuenta_abono} maxlength="120" placeholder="Banco y número" /></label>
				</div>
				{#if persona?.periodicidad_pago && persona.periodicidad_pago !== 'mensual' && !det.sueldo}
					<p class="text-xs text-slate-500">Su ficha no tiene un pago mensual; ingresa el monto mensual del contrato.</p>
				{/if}
			</section>

			<section>
				{@render seccion(5, 'Documento y firma')}
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
					<div class={LB}><span>Plantilla</span><SelectConSaldo options={PLANTILLAS.filter((p) => p.value === d.tipo)} value={det.plantilla} onchange={(v) => (det.plantilla = v as TipoContrato)} /></div>
					<div class={LB}><span>Firma</span><SelectConSaldo options={FIRMAS} value={det.firma} onchange={(v) => (det.firma = v as DetalleContratoDatos['firma'])} /></div>
				</div>
				{#if det.adjuntos.length}
					<ul class="flex flex-col gap-2">
						{#each det.adjuntos as a, i (a.url)}
							<li class="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-sm min-w-0">
								<i class="fas fa-paperclip text-blue-600"></i>
								<a href={a.url} target="_blank" rel="noopener noreferrer" onclick={(e) => interceptarEnlaceExterno(e, a.url)} class="flex-1 truncate text-slate-700 hover:text-blue-600 hover:underline">{a.nombre}</a>
								<button type="button" onclick={() => (det.adjuntos = det.adjuntos.filter((_, j) => j !== i))} class="w-8 h-8 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 shrink-0" title="Quitar" aria-label={`Quitar ${a.nombre}`}><i class="fas fa-xmark"></i></button>
							</li>
						{/each}
					</ul>
				{/if}
				<label class={`rounded-xl border border-dashed border-slate-300 px-4 py-5 text-sm text-slate-500 flex items-center justify-center gap-2 text-center cursor-pointer hover:bg-slate-50 focus-within:ring-2 focus-within:ring-blue-200 ${subiendo ? 'opacity-60 pointer-events-none' : ''}`}>
					<i class={`fas ${subiendo ? 'fa-spinner fa-spin' : 'fa-arrow-up-from-bracket'} text-blue-600`}></i>{subiendo ? 'Subiendo…' : 'Adjuntar documentos (DNI, CV, certificados)'}
					<input type="file" multiple accept=".pdf,.doc,.docx,image/*" class="sr-only" onchange={adjuntar} disabled={subiendo} />
				</label>
			</section>
		</div>
	{/if}
</div>

{#if puedeRegistrarPersonal}
	<PersonalModal open={ficha} personal={null} {obras} {huelleros} onClose={() => (ficha = false)} onSaved={empleadoRegistrado} />
{/if}
<ConfirmModal open={!!destino} title="Salir sin guardar" message="Los cambios de este contrato se perderán." confirmLabel="Salir sin guardar" cancelLabel="Seguir editando" onConfirm={descartar} onClose={() => (destino = null)} />
