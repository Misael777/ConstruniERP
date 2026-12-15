<script lang="ts">
	/**
	 * Tareo semanal por obra (RRHH → Asistencia → Tareo → Obra; pedido del cliente con imagen de referencia, 06/11/2026).
	 * El residente revisa los días de cada trabajador según el huellero, corrige días (Editar día), marca feriados, agrega
	 * bonos y elige la Fecha CxP. Cálculo y datos: tareo.service.ts.
	 *
	 * Tickets #118/#119 (24/11/2026):
	 * - Vista REAL: cada trabajador queda "Pendiente" hasta que su JEFE INMEDIATO (Personal) o un administrador lo aprueba.
	 *   Ya no hay botones de envío por fila: se seleccionan y se envían juntos, y solo lo aprobado va a Cuentas por Pagar
	 *   (quien tiene aprobar_tareo envía). Si el total cambia después de aprobar, vuelve a pedir aprobación.
	 *   El jefe sin permiso de envío ve solo a sus trabajadores, su asistencia, el monto y Aprobar; la Fecha CxP y lo
	 *   enviado quedan ocultos tras el ojo.
	 * - Vista PROYECCIÓN: días registrados hasta hoy + días previstos según el horario, total proyectado, fondo separado
	 *   y reserva de pago (cuota "Proyección de planilla" en CxP con la fecha elegida).
	 * - #118 rechazado (26/11/2026, maqueta de la clienta): la Proyección también proyecta al PERSONAL. Requerimientos de
	 *   personal por cargo (requeridos, asignados, faltantes, costo estimado y aptitudes requeridas), por obra o por semana
	 *   según elija cada obra; los trabajadores se agrupan por cargo y muestran si cumplen las aptitudes (ficha de
	 *   Personal). Presupuesto disponible escrito a mano, junto al saldo real de la obra, y Saldo disponible.
	 */
	import { pieTareo, alternarPieTareo, clasePieTareo } from '../pieTareo.svelte';
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { confirmar } from '$lib/stores/confirmDialog.svelte';
	import { hasPermiso, isAdmin, permisosState } from '$lib/stores/permisos.svelte';
	import { puedeEditarTareo, puedeVerTareo } from '$lib/modules/asistencia/permisosTareo';
	import { misObras, cargarMisObras, rolEnObra } from '$lib/modules/asistencia/misObras.svelte';
	import { getJefesTodos, esJefeDe as esJefeEnLista, esPersonalObrero } from '$lib/modules/asistencia/services/responsables.service';
	import FichaTrabajador from './FichaTrabajador.svelte';
	import ResponsablesObraModal from './ResponsablesObraModal.svelte';
	import { describeError } from '$lib/shared/describeError';
	import { formatCurrency } from '$lib/shared/fieldConfig';
	import { DIAS_SEMANA } from '$lib/modules/personal/services/horarios.service';
	import { nombreCompleto, hoyLima, etiquetaMonto } from '$lib/modules/personal/services/personal.service';
	import { reloj, sumarDias, duracion, diaSemana } from '../services/asistencia.service';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import EditarDiaTareo from './EditarDiaTareo.svelte';
	import BotonEvaluarCargo from '$lib/modules/personal/components/BotonEvaluarCargo.svelte';
	import SelectorColor from '$lib/shared/components/SelectorColor.svelte';
	import { getCargosAbiertosTodos, NIVELES_APTITUD, type CargoHistorial, type AptitudCargo } from '$lib/modules/personal/services/personal.service';
	import {
		abreviaturaCargo,
		claveCargo,
		claveCargoDia,
		colorDeCargo,
		COLOR_SIN_CARGO,
		getCargosDia,
		getColoresCargo,
		guardarCargoDia,
		guardarColorCargo,
		textoSobre
	} from '$lib/modules/personal/services/cargoColor';
	import RequerimientoModal from './RequerimientoModal.svelte';
	import { getSaldosVigentesCentroCosto } from '$lib/modules/centro-costos/services/centroCostos.service';
	import {
		ESTADOS_CELDA,
		ORIGENES,
		lunesDe,
		getObrasTareo,
		cargarTareo,
		agregarFeriado,
		quitarFeriado,
		guardarTrabajador,
		enviarTareo,
		aprobarTareo,
		guardarFondo,
		reservarTareo,
		aprobacionDe,
		estaAprobado,
		proyectarFila,
		pagoPlanificadoFila,
		guardarControlTareo,
		cuentasBancoTareo,
		liberarEnviosSinPago,
		proyectarPlanillas,
		exportarTareoXLSX,
		cargarPlanTareo,
		guardarModoRequerimiento,
		guardarRequerimiento,
		eliminarRequerimiento,
		copiarRequerimientosSemanaAnterior,
		guardarPresupuesto,
		catalogoAptitudes,
		cumpleAptitudes,
		mismoTexto,
		type PlanTareo,
		type RequerimientoTareo,
		type ModoRequerimiento,
		type ObraTareo,
		type FilaTareo,
		type DiaTareo,
		type FeriadoTareo,
		type DatosTareo,
		type EstadoAprobacion,
		textoDias,
		marcoAsistencia,
		cuentaEnElDia,
		ordenarPorAsistencia
	} from '../services/tareo.service';
	import BotonSoloAsistieron from './BotonSoloAsistieron.svelte';

	const hoy = hoyLima();
	const CLAVE_OBRA = 'construni_tareo_obra';
	/** Envía a CxP, Fecha CxP, presupuesto y fondo (permiso aprobar_tareo; el administrador también). */
	const puedeEnviar = hasPermiso('aprobar_tareo');
	/** Casillas del rol (Obra: ver / Obra: editar): dan acceso a TODAS las obras. */
	const rolVeTodas = puedeVerTareo('obra');
	const rolEditaTodas = puedeEditarTareo('obra');
	const esAdmin = isAdmin();
	const usuario = () => permisosState.userName || null;

	let obras = $state<ObraTareo[]>([]);
	let idObra = $state('');
	let lunes = $state(lunesDe(hoy));
	let datos = $state<DatosTareo | null>(null);
	let cargando = $state(false);
	let enviando = $state(false);
	let vista = $state<'real' | 'proyeccion'>('real');

	const obra = $derived(obras.find((o) => String(o.id_centro_costo) === idObra) ?? null);
	/** 12/12/2026: corregir días, feriados, horas extra, cargo del día, bonos y aprobar: casilla "Obra: editar" del rol,
	 * o (ticket #170) estar asignado como "Revisan y aprueban" en esta obra. */
	const puedeEditar = $derived(rolEditaTodas || rolEnObra(obra?.id_centro_costo) === 'aprobar');
	/** Ticket #170: quien solo está asignado a la obra (sin la casilla del rol) ve únicamente al personal obrero. */
	const soloObreros = $derived(!rolVeTodas && !rolEditaTodas);
	// Ticket #170: jefes inmediatos (varios por trabajador) y ficha del trabajador desde el tareo.
	let jefes = $state<Record<number, number[]>>({});
	let fichaId = $state<number | null>(null);
	let responsablesAbierto = $state(false);
	const puedeEditarFicha = (idPersonal: number) =>
		esAdmin || hasPermiso('ver_rrhh_personal') || (!!datos && datos.filas.some((f) => f.personal.id_personal === idPersonal && esJefeDe(f)));
	const fechas = $derived(Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)));

	// ── Jefe inmediato (#119) ──
	const esJefeDe = (f: FilaTareo) => esJefeEnLista(jefes, f.personal, permisosState.empleadoId);
	// 12/12/2026 (pedido de la clienta): aprobar y editar ya no depende de ser jefe inmediato, sino de la casilla
	// "Obra: editar" en Roles y Permisos. Quien solo tiene "Obra: ver" ve el tareo completo sin poder cambiarlo.
	const puedeAprobarFila = (_f: FilaTareo) => puedeEditar;
	const todasFilas = $derived((datos?.filas ?? []).filter((f) => !soloObreros || esPersonalObrero(f.personal, principalDe(f))));
	/** El jefe (sin permiso de envío) no ve Fecha CxP ni lo enviado, salvo que lo muestre con el ojo. */
	let verPago = $state(false);
	const mostrarPago = $derived(puedeEnviar || verPago);

	// Filtro por referente / subcontratista (a pedido del usuario): la tabla, los totales, la exportación y el envío se
	// limitan a los trabajadores de ese referente. '' = todos.
	const SIN_REFERENTE = '__sin__';
	let referente = $state('');
	const nombreRef = (f: FilaTareo) => (f.personal.referente_nombre ?? '').trim();
	const opcionesReferente = $derived.by(() => {
		const nombres = [...new Set(todasFilas.map(nombreRef).filter(Boolean))].sort((a, b) => a.localeCompare(b));
		const cargo = (n: string) => todasFilas.find((f) => nombreRef(f) === n)?.personal.referente_cargo;
		return [
			{ value: '', label: 'Todos los subcontratistas' },
			...nombres.map((n) => ({ value: n, label: cargo(n) ? `${n} · ${cargo(n)}` : n })),
			...(todasFilas.some((f) => !nombreRef(f)) ? [{ value: SIN_REFERENTE, label: 'Sin subcontratista / referente' }] : [])
		];
	});
	const filasReferente = $derived(
		!referente ? todasFilas : todasFilas.filter((f) => (referente === SIN_REFERENTE ? !nombreRef(f) : nombreRef(f) === referente))
	);
	// Ticket #159: arriba los que marcaron asistencia esa semana, al final los que no; o solo los que marcaron.
	let soloAsistieron = $state(false);
	const filas = $derived(ordenarPorAsistencia(filasReferente, (f) => f, soloAsistieron));
	const primeraSinMarca = $derived(filas.findIndex((f) => !marcoAsistencia(f)));
	const conMarca = $derived(filasReferente.filter(marcoAsistencia).length);
	/** Cajas de filtro con color propio (a pedido del usuario): Obra azul, Referente violeta, Semana verde. */
	const TONOS_CAJA = {
		blue: 'bg-blue-50 border-blue-200 text-blue-900 hover:border-blue-300 focus:ring-blue-200',
		violet: 'bg-violet-50 border-violet-200 text-violet-900 hover:border-violet-300 focus:ring-violet-200'
	};
	const cajaColor = (tono: keyof typeof TONOS_CAJA) => `h-10 rounded-xl border px-3 py-2 text-sm focus:ring-2 disabled:opacity-60 ${TONOS_CAJA[tono]}`;
	const opcionesObra = $derived(obras.map((o) => ({ value: String(o.id_centro_costo), label: `${o.codigo} · ${o.nombre}` })));

	// ── Lo que se escribe por fila (bonos, Fecha CxP, monto a enviar) ──
	let bonos = $state<Record<number, string>>({});
	let fechaCxp = $state<Record<number, string>>({});
	let monto = $state<Record<number, string>>({});
	let seleccion = $state<Record<number, boolean>>({});
	let fechaComun = $state('');

	const num = (v: string | undefined) => {
		const n = Number(String(v ?? '').replace(',', '.'));
		return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
	};
	const totalDe = (f: FilaTareo) => Math.round((f.subtotal + f.extrasMonto + num(bonos[f.personal.id_personal])) * 100) / 100;
	const pendienteDe = (f: FilaTareo) => Math.max(Math.round((totalDe(f) - f.enviado) * 100) / 100, 0);
	const montoDe = (f: FilaTareo) => num(monto[f.personal.id_personal]);
	const aprob = (f: FilaTareo): EstadoAprobacion => aprobacionDe(f, totalDe(f));
	const aprobada = (f: FilaTareo) => estaAprobado(aprob(f));
	/** Se puede marcar para aprobar (jefe/admin, sin aprobar) o para enviar (permiso de envío, aprobado con saldo). */
	const seleccionable = (f: FilaTareo) => (puedeAprobarFila(f) && !aprobada(f) && totalDe(f) > 0) || (puedeEnviar && aprobada(f) && pendienteDe(f) > 0);

	const totalSemana = $derived(filas.reduce((t, f) => t + totalDe(f), 0));
	const totalEnviado = $derived(filas.reduce((t, f) => t + f.enviado, 0));
	const saldoPendiente = $derived(filas.reduce((t, f) => t + pendienteDe(f), 0));
	const seleccionados = $derived(filas.filter((f) => seleccion[f.personal.id_personal]));
	const totalSeleccionado = $derived(seleccionados.reduce((t, f) => t + (aprobada(f) ? montoDe(f) : totalDe(f)), 0));
	const marcables = $derived(filas.filter(seleccionable));
	const todosMarcados = $derived(marcables.length > 0 && marcables.every((f) => seleccion[f.personal.id_personal]));
	const porRevisar = $derived(filas.reduce((t, f) => t + f.porRevisar, 0));
	const pendientesAprobacion = $derived(filas.filter((f) => !aprobada(f) && totalDe(f) > 0).length);
	const porAprobarSel = $derived(seleccionados.filter((f) => puedeAprobarFila(f) && !aprobada(f) && totalDe(f) > 0));
	const porEnviarSel = $derived(seleccionados.filter((f) => aprobada(f) && pendienteDe(f) > 0));
	const aprobadosConSaldo = $derived(filas.filter((f) => aprobada(f) && pendienteDe(f) > 0));
	const feriadoDe = (fecha: string) => datos?.feriados.find((x) => x.fecha === fecha) ?? null;

	function iniciarFormulario(lista: FilaTareo[]) {
		const b: Record<number, string> = {};
		const fc: Record<number, string> = {};
		const mo: Record<number, string> = {};
		for (const f of lista) {
			const id = f.personal.id_personal;
			b[id] = f.bonos ? String(f.bonos) : '';
			fc[id] = f.fechaCxp ?? '';
			mo[id] = f.pendiente ? f.pendiente.toFixed(2) : '';
		}
		bonos = b;
		fechaCxp = fc;
		monto = mo;
		seleccion = {};
		selProy = {};
	}

	async function cargar() {
		if (!obra) return;
		cargando = true;
		try {
			datos = await cargarTareo(supabase, obra.id_centro_costo, lunes, hoy);
			iniciarFormulario(datos.filas);
			fondoTexto = datos.semana?.fondo_separado != null ? datos.semana.fondo_separado.toFixed(2) : '';
			fechaReserva = sumarDias(lunes, 5);
			void cargarPlan();
			void cargarCargosDia();
		} catch (err) {
			toast.error(`No se pudo cargar el tareo. ${describeError(err)}`);
			datos = null;
		} finally {
			cargando = false;
		}
	}

	function elegirObra(v: string) {
		idObra = v;
		referente = '';
		try {
			localStorage.setItem(CLAVE_OBRA, v);
		} catch {
			/* sin almacenamiento local: no se recuerda la obra */
		}
		cargar();
	}

	function moverSemana(dias: number) {
		lunes = sumarDias(lunes, dias);
		cargar();
	}

	function elegirFechaSemana(v: string) {
		if (!v) return;
		lunes = lunesDe(v);
		cargar();
	}

	onMount(async () => {
		void cargarCargos();
		void getJefesTodos(supabase)
			.then((m) => (jefes = m))
			.catch(() => {});
		try {
			const [todas] = await Promise.all([getObrasTareo(supabase), cargarMisObras()]);
			// Ticket #170: sin la casilla del rol, solo las obras donde está asignado como responsable.
			obras = rolVeTodas || rolEditaTodas ? todas : todas.filter((o) => !!misObras.mapa[o.id_centro_costo]);
		} catch (err) {
			toast.error(`No se pudieron cargar las obras. ${describeError(err)}`);
			return;
		}
		let guardada = '';
		try {
			guardada = localStorage.getItem(CLAVE_OBRA) ?? '';
		} catch {
			/* sin almacenamiento local */
		}
		const inicial = obras.find((o) => String(o.id_centro_costo) === guardada) ?? (obras.length === 1 ? obras[0] : null);
		if (inicial) {
			idObra = String(inicial.id_centro_costo);
			await cargar();
		}
		// La CxP proyectada del periodo actual (no bloquea la vista).
		void proyectarPlanillas(supabase);
	});

	// ── Bonos y Fecha CxP: se guardan al salir del campo ──
	async function guardarFila(f: FilaTareo) {
		if (!(puedeEnviar || puedeEditar) || !obra) return;
		const id = f.personal.id_personal;
		if (num(bonos[id]) === f.bonos && (fechaCxp[id] || null) === f.fechaCxp) return;
		try {
			await guardarTrabajador(supabase, obra.id_centro_costo, lunes, id, num(bonos[id]), fechaCxp[id] || null);
			f.bonos = num(bonos[id]);
			f.fechaCxp = fechaCxp[id] || null;
			monto[id] = pendienteDe(f) ? pendienteDe(f).toFixed(2) : '';
		} catch (err) {
			toast.error(`No se pudo guardar. ${describeError(err)}`);
		}
	}

	async function aplicarFechaComun() {
		if (!fechaComun) {
			toast.error('Elige primero la fecha común de CxP.');
			return;
		}
		const lista = seleccionados.length ? seleccionados : filas;
		for (const f of lista) fechaCxp[f.personal.id_personal] = fechaComun;
		await Promise.all(lista.map((f) => guardarFila(f)));
		toast.success(`Fecha CxP aplicada a ${lista.length} trabajador${lista.length === 1 ? '' : 'es'}.`);
	}

	function marcarTodos(v: boolean) {
		const s: Record<number, boolean> = {};
		if (v) for (const f of marcables) s[f.personal.id_personal] = true;
		seleccion = s;
	}

	// ── Aprobación del jefe inmediato (#119) ──
	let aprobando = $state(false);
	async function aprobar(lista: FilaTareo[]) {
		if (!obra || aprobando) return;
		const items = lista.filter((f) => puedeAprobarFila(f) && !aprobada(f) && totalDe(f) > 0);
		if (!items.length) {
			toast.error('No hay trabajadores por aprobar en la selección.');
			return;
		}
		const sinRevisar = items.filter((f) => f.porRevisar || f.dias.some((d) => d.estado === 'en_jornada')).length;
		const suma = items.reduce((t, f) => t + totalDe(f), 0);
		const ok = await confirmar({
			title: 'Aprobar tareo',
			message: `Se aprobará el tareo de ${items.length} trabajador${items.length === 1 ? '' : 'es'} por ${formatCurrency(suma)} (semana ${tituloSemana}). Si después cambia la asistencia o los bonos, habrá que aprobarlo de nuevo.${sinRevisar ? ` Ojo: ${sinRevisar} tiene${sinRevisar === 1 ? '' : 'n'} días sin marca de salida sin revisar (no se pagan).` : ''}`,
			confirmLabel: 'Aprobar',
			danger: false
		});
		if (!ok) return;
		aprobando = true;
		try {
			const n = await aprobarTareo(supabase, obra.id_centro_costo, lunes, items.map((f) => ({ fila: f, total: totalDe(f) })));
			toast.success(`Tareo aprobado: ${n} trabajador${n === 1 ? '' : 'es'}.`);
			await cargar();
		} catch (err) {
			toast.error(`No se pudo aprobar. ${describeError(err)}`);
		} finally {
			aprobando = false;
		}
	}

	// ── Envío a Cuentas por Pagar: solo lo aprobado (#118) ──
	async function enviar(lista: FilaTareo[], completo = false) {
		if (!obra || enviando) return;
		const sinAprobar = lista.filter((f) => !aprobada(f) && pendienteDe(f) > 0);
		const envios = lista
			.filter(aprobada)
			.map((f) => {
				const id = f.personal.id_personal;
				return { fila: { ...f, bonos: num(bonos[id]), total: totalDe(f) }, monto: completo ? pendienteDe(f) : montoDe(f), fechaCxp: fechaCxp[id] || fechaComun || sumarDias(lunes, 6) };
			})
			.filter((e) => e.monto > 0);
		if (!envios.length) {
			toast.error(sinAprobar.length ? 'Lo seleccionado aún no tiene la aprobación del jefe inmediato.' : 'No hay montos por enviar.');
			return;
		}
		const excede = envios.find((e) => e.monto - pendienteDe(e.fila) > 0.005);
		if (excede) {
			toast.error(`${nombreCompleto(excede.fila.personal)}: el monto a enviar supera lo pendiente (${formatCurrency(pendienteDe(excede.fila))}).`);
			return;
		}
		const suma = envios.reduce((t, e) => t + e.monto, 0);
		// Ticket #133: cada trabajador va a la planilla de SU periodicidad (semanal / quincenal / mensual).
		const GRUPO: Record<string, string> = { quincenal: 'quincenal', mensual: 'mensual' };
		const porPlanilla = new Map<string, { n: number; monto: number }>();
		for (const e of envios) {
			const g = GRUPO[e.fila.personal.periodicidad_pago ?? ''] ?? 'semanal';
			const a = porPlanilla.get(g) ?? { n: 0, monto: 0 };
			porPlanilla.set(g, { n: a.n + 1, monto: a.monto + e.monto });
		}
		const detallePlanillas = [...porPlanilla.entries()]
			.map(([g, v]) => `Planilla ${g} ${obra!.codigo}: ${formatCurrency(v.monto)} (${v.n} trabajador${v.n === 1 ? '' : 'es'})`)
			.join(' · ');
		const ok = await confirmar({
			title: 'Enviar a Cuentas por Pagar',
			message: `Se enviarán ${formatCurrency(suma)} de ${envios.length} trabajador${envios.length === 1 ? '' : 'es'} aprobado${envios.length === 1 ? '' : 's'} a Cuentas por Pagar (proveedor "Planilla de personal"). ${porPlanilla.size > 1 ? `Van a ${porPlanilla.size} planillas distintas según cada cuánto cobra el trabajador: ` : ''}${detallePlanillas}.${sinAprobar.length ? ` ${sinAprobar.length} seleccionado${sinAprobar.length === 1 ? '' : 's'} sin aprobar no se envía${sinAprobar.length === 1 ? '' : 'n'}.` : ''}`,
			confirmLabel: 'Enviar',
			danger: false
		});
		if (!ok) return;
		enviando = true;
		try {
			const n = await enviarTareo(supabase, obra.id_centro_costo, lunes, envios, usuario());
			toast.success(`Enviado a Cuentas por Pagar: ${n} trabajador${n === 1 ? '' : 'es'}, ${formatCurrency(suma)}.`);
			await cargar();
		} catch (err) {
			toast.error(`No se pudo enviar. ${describeError(err)}`);
		} finally {
			enviando = false;
		}
	}

	// Ticket #133: lo enviado cuyo pago se eliminó de CxP se libera para volver a enviarlo.
	let liberando = $state(false);
	async function liberarSinPago() {
		if (!obra || !datos?.enviadoSinPago || liberando) return;
		const ok = await confirmar({
			title: 'Liberar envíos de pagos eliminados',
			message: `En esta semana hay ${formatCurrency(datos.enviadoSinPago)} marcados como enviados cuyos pagos ya se eliminaron de Cuentas por Pagar. Se quitarán de "Enviado" y volverán a quedar pendientes para enviarlos de nuevo. No se modifica ninguna CxP ni pago.`,
			confirmLabel: 'Liberar',
			danger: false
		});
		if (!ok) return;
		liberando = true;
		try {
			const m = await liberarEnviosSinPago(supabase, obra.id_centro_costo, lunes);
			toast.success(`Liberado ${formatCurrency(m)}: ya se puede volver a enviar.`);
			await cargar();
		} catch (err) {
			toast.error(`No se pudo liberar. ${describeError(err)}`);
		} finally {
			liberando = false;
		}
	}

	// ── Proyección (#118) ──
	let selProy = $state<Record<number, boolean>>({});
	let fondoTexto = $state('');
	let fechaReserva = $state('');
	let reservando = $state(false);
	let verReservas = $state(false);

	// ── Requerimientos de personal, aptitudes y presupuesto (#118, 26/11/2026) ──
	let plan = $state<PlanTareo | null>(null);
	let saldoObra = $state<number | null>(null);
	let presupuestoTexto = $state('');
	// Pie del tareo en grilla (pedido 27/11/2026, "encuadrarlo"): en pantalla grande cada franja es una fila de la misma
	// grilla (lg:contents) y cada dato una celda con separador, en columnas del mismo ancho (alineadas y sin desbordar; si
	// un texto no cabe, el monto baja bajo su etiqueta dentro de la misma casilla).
	const FILA = 'flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 lg:contents';
	const CELDA0 = 'flex items-center lg:pl-2 lg:pr-1';
	const CELDA = 'flex flex-wrap items-center gap-x-1.5 gap-y-0 leading-tight text-slate-600 [&>b]:whitespace-nowrap lg:h-full lg:px-2.5 lg:border-l lg:border-slate-200';
	// Ticket #118 (27/11/2026): Control presupuestal y Control financiero (fecha de asignación, fecha de reserva, cuenta).
	let presupuestoFecha = $state('');
	let fondoFecha = $state('');
	let idCuentaFondo = $state('');
	let cuentasFondo = $state<{ id: number; nombre: string; detalle: string }[]>([]);
	let aptitudesSugeridas = $state<string[]>([]);
	let reqEditando = $state<RequerimientoTareo | null>(null);
	let guardandoReq = $state(false);
	let gruposCerrados = $state<Record<string, boolean>>({});
	const r2 = (n: number) => Math.round(n * 100) / 100;

	async function cargarPlan() {
		if (!obra) return;
		const id = obra.id_centro_costo;
		const semana = lunes;
		const [p, saldos, apt] = await Promise.all([
			cargarPlanTareo(supabase, id, semana),
			getSaldosVigentesCentroCosto(supabase, [id]),
			catalogoAptitudes(supabase).catch(() => [] as string[])
		]);
		if (obra?.id_centro_costo !== id || lunes !== semana) return;
		plan = p;
		saldoObra = saldos[id]?.saldo ?? null;
		aptitudesSugeridas = apt;
		presupuestoTexto = p.presupuesto != null ? p.presupuesto.toFixed(2) : '';
		presupuestoFecha = p.presupuestoFecha ?? '';
		fondoFecha = p.fondoFecha ?? '';
		idCuentaFondo = p.idCuentaBanco != null ? String(p.idCuentaBanco) : '';
		if (!cuentasFondo.length) cuentasFondo = await cuentasBancoTareo(supabase).catch(() => []);
	}

	/** Guarda fecha de asignación, fecha de reserva y cuenta bancaria del fondo (las tres juntas). */
	async function guardarControl() {
		if (!obra || !puedeEnviar) return;
		try {
			await guardarControlTareo(supabase, obra.id_centro_costo, lunes, {
				presupuestoFecha: presupuestoFecha || null,
				fondoFecha: fondoFecha || null,
				idCuentaBanco: idCuentaFondo ? Number(idCuentaFondo) : null
			});
			toast.success('Guardado.');
		} catch (err) {
			toast.error(`No se pudo guardar. ${describeError(err)}`);
		}
	}

	const cargoDe = (f: FilaTareo) => (f.personal.cargo ?? f.personal.categoria ?? '').trim();
	type ItemProy = (typeof proy)[number];
	interface GrupoProy {
		clave: string;
		req: RequerimientoTareo | null;
		titulo: string;
		items: ItemProy[];
	}
	/** Trabajadores agrupados por requerimiento (mismo cargo); el resto va en "Otros cargos". */
	const grupos = $derived.by((): GrupoProy[] => {
		const reqs = plan?.requerimientos ?? [];
		const usados = new Set<number>();
		const res: GrupoProy[] = reqs.map((r, i) => {
			const items = proy.filter((x) => !usados.has(x.f.personal.id_personal) && mismoTexto(cargoDe(x.f), r.cargo));
			for (const x of items) usados.add(x.f.personal.id_personal);
			return { clave: `r${r.id_requerimiento ?? i}`, req: r, titulo: r.cargo, items };
		});
		const otros = proy.filter((x) => !usados.has(x.f.personal.id_personal));
		if (otros.length || !res.length) res.push({ clave: 'otros', req: null, titulo: reqs.length ? 'Otros cargos (sin requerimiento)' : 'Personal de la obra', items: otros });
		return res;
	});
	const totalGrupo = (g: GrupoProy) => r2(g.items.reduce((t, x) => t + totalProyectadoDe(x), 0));
	/** Lo proyectado de los asignados + las vacantes × tarifa (la de referencia o el promedio) × días previstos. */
	function costoEstimado(g: GrupoProy): number {
		const asignado = totalGrupo(g);
		if (!g.req) return asignado;
		const faltan = Math.max(g.req.cantidad - g.items.length, 0);
		if (!faltan) return asignado;
		const tarifa = g.req.tarifa_dia ?? (g.items.length ? g.items.reduce((t, x) => t + x.f.tarifaDia, 0) / g.items.length : 0);
		const dias = g.items.length ? g.items.reduce((t, x) => t + x.p.dias.reduce((s, d) => s + d.fraccion, 0), 0) / g.items.length : 6;
		return r2(asignado + faltan * tarifa * dias);
	}
	const costoRequerimientos = $derived(grupos.filter((g) => g.req).reduce((t, g) => t + costoEstimado(g), 0));
	const presupuesto = $derived(presupuestoTexto.trim() === '' ? null : num(presupuestoTexto));
	const saldoDisponible = $derived.by(() => (presupuesto == null ? null : r2(presupuesto - totProy.total)));
	// Vista Real: lo previsto según el horario (sin la asistencia) y el saldo del presupuesto con lo real al corte.
	const pagoOriginal = $derived(r2(filas.reduce((t, f) => t + pagoPlanificadoFila(f, num(bonos[f.personal.id_personal])), 0)));
	const saldoAlCorte = $derived(presupuesto == null ? null : r2(presupuesto - totalSemana));
	const cuentaFondo = $derived(cuentasFondo.find((c) => String(c.id) === idCuentaFondo) ?? null);

	async function guardarPresupuestoSemana() {
		if (!obra || !puedeEnviar || !plan?.disponible) return;
		const nuevo = presupuesto;
		if (nuevo === plan.presupuesto) return;
		try {
			await guardarPresupuesto(supabase, obra.id_centro_costo, lunes, nuevo);
			plan.presupuesto = nuevo;
			toast.success('Presupuesto guardado.');
		} catch (err) {
			toast.error(`No se pudo guardar el presupuesto. ${describeError(err)}`);
		}
	}
	function usarSaldoObra() {
		if (saldoObra == null) return;
		presupuestoTexto = Math.max(saldoObra, 0).toFixed(2);
		void guardarPresupuestoSemana();
	}

	function nuevoRequerimiento() {
		if (!obra || !plan) return;
		reqEditando = { id_centro_costo: obra.id_centro_costo, semana_inicio: plan.modo === 'semana' ? lunes : null, cargo: '', cantidad: 1, aptitudes: [], tarifa_dia: null };
	}
	async function guardarReq(r: RequerimientoTareo) {
		guardandoReq = true;
		try {
			await guardarRequerimiento(supabase, r, usuario());
			reqEditando = null;
			toast.success('Requerimiento guardado.');
			await cargarPlan();
		} catch (err) {
			toast.error(`No se pudo guardar el requerimiento. ${describeError(err)}`);
		} finally {
			guardandoReq = false;
		}
	}
	async function borrarReq(r: RequerimientoTareo) {
		if (!r.id_requerimiento) return;
		const ok = await confirmar({ title: 'Quitar requerimiento', message: `Se quitará el requerimiento de ${r.cantidad} × ${r.cargo}. Los trabajadores no cambian.`, confirmLabel: 'Quitar', danger: true });
		if (!ok) return;
		try {
			await eliminarRequerimiento(supabase, r.id_requerimiento);
			await cargarPlan();
		} catch (err) {
			toast.error(`No se pudo quitar. ${describeError(err)}`);
		}
	}
	async function cambiarModo(m: ModoRequerimiento) {
		if (!obra || !plan || plan.modo === m) return;
		try {
			await guardarModoRequerimiento(supabase, obra.id_centro_costo, m, usuario());
			toast.success(m === 'obra' ? 'Los requerimientos de esta obra valen para todas las semanas.' : 'Los requerimientos de esta obra se registran semana por semana.');
			await cargarPlan();
		} catch (err) {
			toast.error(`No se pudo cambiar. ${describeError(err)}`);
		}
	}
	async function copiarAnterior() {
		if (!obra) return;
		try {
			const n = await copiarRequerimientosSemanaAnterior(supabase, obra.id_centro_costo, lunes, usuario());
			if (n) toast.success(`Se copiaron ${n} requerimiento${n === 1 ? '' : 's'} de la semana anterior.`);
			else toast.info('La semana anterior no tiene requerimientos.');
			await cargarPlan();
		} catch (err) {
			toast.error(`No se pudo copiar. ${describeError(err)}`);
		}
	}
	function verPersonal(g: GrupoProy) {
		gruposCerrados[g.clave] = false;
		setTimeout(() => document.getElementById(`grupo-${g.clave}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
	}
	const proy = $derived(filas.map((f) => ({ f, p: proyectarFila(f, hoy) })));
	const totalProyectadoDe = (x: { f: FilaTareo; p: ReturnType<typeof proyectarFila> }) => Math.round((x.p.acumulado + x.p.porCompletar + x.f.extrasMonto + num(bonos[x.f.personal.id_personal])) * 100) / 100;
	const totProy = $derived({
		acumulado: proy.reduce((t, x) => t + x.p.acumulado, 0),
		porCompletar: proy.reduce((t, x) => t + x.p.porCompletar, 0),
		bonos: proy.reduce((t, x) => t + num(bonos[x.f.personal.id_personal]), 0),
		total: proy.reduce((t, x) => t + totalProyectadoDe(x), 0)
	});
	const fondo = $derived(num(fondoTexto));
	const faltaSeparar = $derived(Math.max(Math.round((totProy.total - fondo) * 100) / 100, 0));
	const proySel = $derived(proy.filter((x) => selProy[x.f.personal.id_personal]));
	const todosProy = $derived(proy.length > 0 && proy.every((x) => selProy[x.f.personal.id_personal]));
	const conReserva = $derived(filas.filter((f) => f.reservaMonto));
	const corte = $derived(hoy < fechas[0] ? null : hoy > fechas[6] ? fechas[6] : hoy);

	async function guardarFondoSemana() {
		if (!puedeEnviar || !obra) return;
		const actual = datos?.semana?.fondo_separado ?? null;
		const nuevo = fondoTexto.trim() === '' ? null : num(fondoTexto);
		if (nuevo === actual) return;
		try {
			await guardarFondo(supabase, obra.id_centro_costo, lunes, nuevo);
			if (datos) datos.semana = { ...(datos.semana ?? { estado: 'borrador', aprobado_por: null, aprobado_en: null, fondo_separado: null }), fondo_separado: nuevo };
			toast.success('Fondo separado guardado.');
		} catch (err) {
			toast.error(`No se pudo guardar el fondo. ${describeError(err)}`);
		}
	}

	async function programarReserva() {
		if (!obra || reservando) return;
		if (!fechaReserva) {
			toast.error('Elige la fecha de la reserva para pago.');
			return;
		}
		const items = proySel.map((x) => ({ idPersonal: x.f.personal.id_personal, monto: totalProyectadoDe(x) })).filter((i) => i.monto > 0);
		if (!items.length) {
			toast.error('Selecciona trabajadores con monto proyectado.');
			return;
		}
		const suma = items.reduce((t, i) => t + i.monto, 0);
		const ok = await confirmar({
			title: 'Programar reserva',
			message: `Se reservarán ${formatCurrency(suma)} de ${items.length} trabajador${items.length === 1 ? '' : 'es'} para el ${ddmm(fechaReserva)}/${fechaReserva.slice(0, 4)} en la CxP de la planilla (cuota "Proyección de planilla"). Al aprobar el tareo real se ajusta esta reserva sin duplicar el compromiso, y al enviarlo sale de la proyección.`,
			confirmLabel: 'Reservar',
			danger: false
		});
		if (!ok) return;
		reservando = true;
		try {
			await reservarTareo(supabase, obra.id_centro_costo, lunes, items, fechaReserva, usuario());
			toast.success(`Reserva programada: ${formatCurrency(suma)}.`);
			await cargar();
		} catch (err) {
			toast.error(`No se pudo programar la reserva. ${describeError(err)}`);
		} finally {
			reservando = false;
		}
	}

	async function quitarReserva(f: FilaTareo) {
		if (!obra) return;
		try {
			await reservarTareo(supabase, obra.id_centro_costo, lunes, [{ idPersonal: f.personal.id_personal, monto: 0 }], f.reservaFecha ?? sumarDias(lunes, 6), usuario());
			toast.success('Reserva quitada.');
			await cargar();
		} catch (err) {
			toast.error(`No se pudo quitar la reserva. ${describeError(err)}`);
		}
	}

	// ── Editar día / diagnóstico ──
	let edicion = $state<{ fila: FilaTareo; dia: DiaTareo } | null>(null);

	// ── Ticket #160: cargos con color, cargo del día (principal por defecto, secundario un día puntual) y cuántos
	// asistieron cada día con su distribución por cargo (solo los cargos que asistieron). ──
	let coloresCargo = $state(new Map<string, string>());
	let cargosAbiertos = $state(new Map<number, CargoHistorial[]>());
	let cargosDia = $state(new Map<string, string>());
	const principalDe = (f: FilaTareo): string | null =>
		cargosAbiertos.get(f.personal.id_personal)?.find((c) => c.clasificacion !== 'secundario')?.cargo ?? f.personal.cargo?.trim() ?? null;
	function opcionesCargoDe(f: FilaTareo): { cargo: string; principal: boolean }[] {
		const principal = principalDe(f);
		const lista = principal ? [{ cargo: principal, principal: true }] : [];
		for (const c of cargosAbiertos.get(f.personal.id_personal) ?? [])
			if (c.clasificacion === 'secundario' && !lista.some((x) => claveCargo(x.cargo) === claveCargo(c.cargo))) lista.push({ cargo: c.cargo, principal: false });
		return lista;
	}
	/** Ticket #160 (rechazo 14/12/2026): "encima de esos cargos, ver qué es lo que sabe hacer y qué nivel" — las aptitudes
	 * técnicas de ese cargo del trabajador (ficha → historial de cargos), con su nivel. */
	const aptitudesDeCargo = (f: FilaTareo, cargo: string): AptitudCargo[] =>
		(cargosAbiertos.get(f.personal.id_personal)?.find((c) => claveCargo(c.cargo) === claveCargo(cargo))?.aptitudes ?? []).filter((a) => a.actividad?.trim());
	const NIVEL_CLASE = { basico: 'bg-rose-50 text-rose-700', intermedio: 'bg-amber-50 text-amber-700', avanzado: 'bg-emerald-50 text-emerald-700' } as const;
	const nivelTexto = (n: AptitudCargo['nivel']) => NIVELES_APTITUD.find((x) => x.value === n)?.label ?? '';
	let aptitudesHover = $state<{ f: FilaTareo; cargo: string; principal: boolean; x: number; y: number } | null>(null);
	function mostrarAptitudes(e: MouseEvent | FocusEvent, f: FilaTareo, cargo: string, principal: boolean) {
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		aptitudesHover = { f, cargo, principal, x: Math.min(r.right + 8, window.innerWidth - 272), y: Math.max(8, Math.min(r.top, window.innerHeight - 220)) };
	}
	const cargoDelDia = (f: FilaTareo, fecha: string) => cargosDia.get(claveCargoDia(f.personal.id_personal, fecha)) ?? principalDe(f);
	const colorCargo = (c: string | null | undefined) => colorDeCargo(coloresCargo, c);
	const puedeCambiarCargo = (f: FilaTareo) => puedeEditar && opcionesCargoDe(f).length > 1;
	const puedeColorear = puedeEnviar || esAdmin;

	async function cargarCargos() {
		const [colores, abiertos] = await Promise.all([getColoresCargo(supabase), getCargosAbiertosTodos(supabase).catch(() => new Map<number, CargoHistorial[]>())]);
		coloresCargo = colores;
		cargosAbiertos = abiertos;
	}
	async function cargarCargosDia() {
		if (!obra) return;
		cargosDia = await getCargosDia(supabase, obra.id_centro_costo, fechas[0], fechas[6]);
	}
	async function cambiarColorCargo(cargo: string, color: string | null) {
		await guardarColorCargo(supabase, cargo, color);
		const m = new Map(coloresCargo);
		if (color) m.set(claveCargo(cargo), color);
		else m.delete(claveCargo(cargo));
		coloresCargo = m;
	}

	/** Cargos de los trabajadores visibles (principal y secundarios), para la leyenda de colores. */
	const cargosLeyenda = $derived.by(() => {
		const vistos = new Map<string, string>();
		for (const f of filas) for (const o of opcionesCargoDe(f)) if (!vistos.has(claveCargo(o.cargo))) vistos.set(claveCargo(o.cargo), o.cargo);
		return [...vistos.entries()].map(([clave, cargo]) => ({ clave, cargo })).sort((a, b) => a.cargo.localeCompare(b.cargo));
	});

	type GrupoCargo = { clave: string; cargo: string | null; color: string; items: FilaTareo[]; sinMarcas: boolean };
	/** Los que marcaron, agrupados por su cargo principal; al final, los que no marcaron esa semana (ticket #159). */
	const gruposCargo = $derived.by((): GrupoCargo[] => {
		const mapa = new Map<string, GrupoCargo>();
		const sin: GrupoCargo = { clave: '__sin_marcas__', cargo: null, color: COLOR_SIN_CARGO, items: [], sinMarcas: true };
		for (const f of filas) {
			if (!marcoAsistencia(f)) {
				sin.items.push(f);
				continue;
			}
			const cargo = principalDe(f);
			const k = cargo ? claveCargo(cargo) : '__sin_cargo__';
			if (!mapa.has(k)) mapa.set(k, { clave: k, cargo, color: colorCargo(cargo), items: [], sinMarcas: false });
			mapa.get(k)!.items.push(f);
		}
		const lista = [...mapa.values()].sort((a, b) => Number(a.cargo == null) - Number(b.cargo == null) || (a.cargo ?? '').localeCompare(b.cargo ?? ''));
		return sin.items.length ? [...lista, sin] : lista;
	});
	let cargosCerrados = $state<string[]>([]);
	const alternarCargo = (k: string) => (cargosCerrados = cargosCerrados.includes(k) ? cargosCerrados.filter((x) => x !== k) : [...cargosCerrados, k]);

	/** Por día: cuántos asistieron (1 o ½) y cuántos de cada cargo. Hoy cuentan desde que marcan su entrada (ticket #169). */
	const asistenciaDia = $derived(
		fechas.map((fecha) => {
			const porCargo = new Map<string, { cargo: string | null; n: number; color: string }>();
			let total = 0;
			for (const f of filas) {
				const d = f.dias.find((x) => x.fecha === fecha);
				if (!d || !cuentaEnElDia(d, hoy)) continue;
				total++;
				const c = cargoDelDia(f, fecha);
				const k = c ? claveCargo(c) : '';
				const e = porCargo.get(k) ?? { cargo: c, n: 0, color: colorCargo(c) };
				e.n++;
				porCargo.set(k, e);
			}
			return { total, cargos: [...porCargo.values()].sort((a, b) => b.n - a.n) };
		})
	);
	let distribucion = $state<{ i: number; x: number; y: number } | null>(null);
	function abrirDistribucion(e: MouseEvent, i: number) {
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		distribucion = distribucion?.i === i ? null : { i, x: Math.max(8, Math.min(r.left - 60, window.innerWidth - 248)), y: r.bottom + 6 };
	}

	let cargoDiaEdit = $state<{ f: FilaTareo; fecha: string; dia: number; x: number; y: number; elegido: string } | null>(null);
	let guardandoCargoDia = $state(false);
	function abrirCargoDia(e: MouseEvent, f: FilaTareo, fecha: string, dia: number) {
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		// Alto aproximado (cabecera + cada cargo con sus aptitudes, ticket #160) para que no se salga por abajo; máx. 70vh.
		const alto = Math.min(130 + opcionesCargoDe(f).reduce((t, o) => t + 30 + 20 * Math.max(1, aptitudesDeCargo(f, o.cargo).length), 0), window.innerHeight * 0.7);
		cargoDiaEdit = { f, fecha, dia, x: Math.max(8, Math.min(r.left - 130, window.innerWidth - 328)), y: Math.max(8, Math.min(r.bottom + 6, window.innerHeight - alto - 8)), elegido: cargoDelDia(f, fecha) ?? '' };
	}
	async function guardarCargoDiaSel() {
		if (!cargoDiaEdit || !obra) return;
		const { f, fecha, elegido } = cargoDiaEdit;
		const principal = principalDe(f);
		const valor = principal && claveCargo(elegido) === claveCargo(principal) ? null : elegido;
		guardandoCargoDia = true;
		try {
			await guardarCargoDia(supabase, f.personal.id_personal, obra.id_centro_costo, fecha, valor);
			const m = new Map(cargosDia);
			const k = claveCargoDia(f.personal.id_personal, fecha);
			if (valor) m.set(k, valor);
			else m.delete(k);
			cargosDia = m;
			cargoDiaEdit = null;
		} catch (err) {
			toast.error(`No se pudo guardar el cargo del día. ${describeError(err)}`);
		} finally {
			guardandoCargoDia = false;
		}
	}
	let diag = $state<FilaTareo | null>(null);
	const marcasDe = (f: FilaTareo) => datos?.diagnostico?.[f.personal.id_personal] ?? [];
	const noCuentan = (f: FilaTareo) => marcasDe(f).filter((m) => !m.cuenta).length;
	const MODOS: Record<number, string> = { 1: 'Huella', 15: 'Rostro', 0: 'Clave', 3: 'Clave', 4: 'Tarjeta' };

	// ── Feriados ──
	let feriadosAbierto = $state(false);
	let feFecha = $state('');
	let feDescripcion = $state('');
	let feTodas = $state(false);

	async function nuevoFeriado() {
		if (!feFecha || !obra) {
			toast.error('Elige la fecha del feriado.');
			return;
		}
		try {
			await agregarFeriado(supabase, feFecha, feTodas ? null : obra.id_centro_costo, feDescripcion, usuario());
			feFecha = '';
			feDescripcion = '';
			await cargar();
		} catch (err) {
			toast.error(`No se pudo guardar el feriado. ${describeError(err)}`);
		}
	}

	async function borrarFeriado(f: FeriadoTareo) {
		try {
			await quitarFeriado(supabase, f.id_feriado);
			await cargar();
		} catch (err) {
			toast.error(`No se pudo quitar el feriado. ${describeError(err)}`);
		}
	}

	async function exportar() {
		if (!obra || !datos) return;
		try {
			const lista = filas.map((f) => ({ ...f, bonos: num(bonos[f.personal.id_personal]), total: totalDe(f), pendiente: pendienteDe(f), fechaCxp: fechaCxp[f.personal.id_personal] || f.fechaCxp }));
			await exportarTareoXLSX(obra, lunes, lista);
		} catch (err) {
			toast.error(`No se pudo exportar. ${describeError(err)}`);
		}
	}

	const ddmm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
	const horas = (min: number) => (min ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` : '—');
	const tituloSemana = $derived(`${ddmm(fechas[0])} – ${ddmm(fechas[6])}/${fechas[6].slice(0, 4)}`);
	const fr = (x: number) => (x === 1 ? '1' : x === 0.5 ? '½' : x ? String(x) : '0');
</script>

{#snippet separadorSinMarca()}
	<p class="px-1 pt-1 text-xs font-semibold text-slate-500"><i class="fas fa-user-clock mr-1.5"></i>Sin marcas esta semana ({filas.length - primeraSinMarca})</p>
{/snippet}

{#snippet chipCargo(f: FilaTareo, fecha: string, dia: number)}
	{@const c = cargoDelDia(f, fecha)}
	{@const col = colorCargo(c)}
	{@const secundario = cargosDia.has(claveCargoDia(f.personal.id_personal, fecha))}
	{#if puedeCambiarCargo(f)}
		<button type="button" onclick={(e) => abrirCargoDia(e, f, fecha, dia)} title={`${c ?? 'Sin cargo'}${secundario ? ' (cargo secundario este día)' : ''} — clic para cambiar el cargo del día`} class="mx-auto mt-0.5 flex h-4 w-fit min-w-[26px] items-center justify-center rounded px-1 text-[9px] font-bold leading-none hover:ring-2 hover:ring-blue-300" style:background-color={col} style:color={textoSobre(col)}>{abreviaturaCargo(c)}</button>
	{:else}
		<span title={c ?? 'Sin cargo'} class="mx-auto mt-0.5 flex h-4 w-fit min-w-[26px] items-center justify-center rounded px-1 text-[9px] font-bold leading-none" style:background-color={col} style:color={textoSobre(col)}>{abreviaturaCargo(c)}</span>
	{/if}
{/snippet}

{#snippet listaAptitudes(lista: AptitudCargo[], clase: string)}
	<div class={`flex flex-col gap-0.5 ${clase}`}>
		{#each lista as a (a.actividad)}
			<div class="flex items-center gap-2 text-xs text-slate-700">
				<i class="fas fa-check text-emerald-500 text-[10px]"></i>
				<span class="flex-1 min-w-0 [overflow-wrap:anywhere]">{a.actividad}</span>
				{#if a.nivel}<span class={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${NIVEL_CLASE[a.nivel]}`}>{nivelTexto(a.nivel)}</span>{/if}
			</div>
		{:else}
			<p class="text-[11px] text-slate-400">Sin aptitudes registradas para este cargo.</p>
		{/each}
	</div>
{/snippet}

{#snippet cargosTrabajador(f: FilaTareo)}
	{#each opcionesCargoDe(f) as o (o.cargo)}
		<div
			class="text-[11px] leading-tight w-fit cursor-help rounded hover:bg-slate-100"
			role="note"
			onmouseenter={(e) => mostrarAptitudes(e, f, o.cargo, o.principal)}
			onmouseleave={() => (aptitudesHover = null)}
		>
			<span class={`font-semibold ${o.principal ? 'text-blue-700' : 'text-orange-600'}`}>{o.principal ? 'Principal:' : 'Secundario:'}</span>
			<span class="text-slate-600">{o.cargo}</span>
		</div>
	{:else}
		<div class="text-[11px] text-slate-400">{f.personal.categoria ?? 'Sin cargo designado'}</div>
	{/each}
{/snippet}

{#snippet leyendaCargos()}
	{#if cargosLeyenda.length}
		<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 px-1">
			<span class="font-semibold text-slate-500">Cargos:</span>
			{#each cargosLeyenda as c (c.clave)}
				<span class="flex items-center gap-1.5">
					{#if puedeColorear}
						<SelectorColor color={colorCargo(c.cargo)} titulo={`Color · ${c.cargo}`} etiqueta={`Color del cargo ${c.cargo}`} tamano="w-3.5 h-3.5" onguardar={(col) => cambiarColorCargo(c.cargo, col)} />
					{:else}
						<span class="w-3 h-3 rounded-full" style:background-color={colorCargo(c.cargo)}></span>
					{/if}
					{c.cargo}
				</span>
			{/each}
			<span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full" style:background-color={COLOR_SIN_CARGO}></span>Sin cargo designado</span>
		</div>
	{/if}
{/snippet}

{#snippet conteoDia(i: number, fecha: string)}
	{@const a = asistenciaDia[i]}
	{#if fecha <= hoy}
		{#if a?.total}
			<button type="button" onclick={(e) => abrirDistribucion(e, i)} title="Ver la distribución por cargo" class="mx-auto mt-1 flex flex-col items-center gap-0.5 rounded-lg border border-blue-100 bg-blue-50 px-1.5 py-0.5 hover:border-blue-300">
				<span class="flex items-center gap-1 text-sm font-extrabold text-blue-900"><i class="fas fa-users text-[10px] text-blue-600"></i>{a.total}</span>
				<span class="flex h-1 w-9 overflow-hidden rounded-full">
					{#each a.cargos as c (c.cargo ?? '')}<span style:background-color={c.color} style:width={`${(c.n / a.total) * 100}%`}></span>{/each}
				</span>
			</button>
		{:else}
			<div class="mt-1 text-slate-300">—</div>
		{/if}
	{/if}
{/snippet}

{#snippet celda(f: FilaTareo, d: DiaTareo)}
	{@const est = ESTADOS_CELDA[d.estado]}
	{@const editable = puedeEditar && d.estado !== 'por_venir' && d.estado !== 'fuera_contrato'}
	<button
		type="button"
		onclick={() => editable && (edicion = { fila: f, dia: d })}
		disabled={!editable}
		title={`${DIAS_SEMANA[d.dia - 1]} ${ddmm(d.fecha)} · ${est.texto || 'Por venir'}${d.origen ? ` · ${ORIGENES[d.origen].texto}` : ''}${d.ajuste?.observacion ? ` · ${d.ajuste.observacion}` : ''}${editable ? ' — clic para editar' : ''}`}
		class={`w-full min-w-[46px] h-12 rounded-lg border px-1 py-1 flex flex-col items-center justify-center gap-0.5 text-center transition-shadow ${est.clase} ${editable ? 'hover:shadow-md hover:ring-1 hover:ring-blue-300 cursor-pointer' : 'cursor-default'}`}
	>
		<!-- Ticket #132: se paga por día o medio día; lo grande es "1" o "½" y las horas van debajo, chicas. -->
		<span class={`${d.estado === 'en_jornada' ? 'text-xs' : 'text-base'} font-extrabold leading-none`}>{d.fraccion ? (d.fraccion === 1 ? '1' : '½') : d.estado === 'falta' ? 'F' : d.estado === 'por_venir' ? '' : d.estado === 'en_jornada' ? reloj(d.asistencia?.entrada ?? null) : '—'}</span>
		{#if d.minutos}<span class="text-[9px] leading-none text-slate-500 tabular-nums">{horas(d.minutos)}</span>{/if}
		<span class="flex items-center gap-1 text-[9px] leading-none">
			{#if d.origen}<i class={`fas ${ORIGENES[d.origen].icono} ${ORIGENES[d.origen].color}`}></i>{/if}
			{#if d.extra}<span class="font-bold text-violet-700" title="Horas extra registradas por el jefe">+{horas(d.extra.minutos)}</span>{:else if d.estado !== 'asistio' && d.estado !== 'por_venir'}<span class="truncate max-w-[52px]">{est.texto}</span>{/if}
		</span>
	</button>
{/snippet}

{#snippet chipAprobacion(f: FilaTareo)}
	{@const e = aprob(f)}
	<div class="flex flex-col items-center gap-1 min-w-[96px]">
		{#if e === 'aprobado' || e === 'previo'}
			<span class="inline-flex flex-col items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-emerald-700" title={f.aprobadoEn ? `Aprobado el ${new Date(f.aprobadoEn).toLocaleString('es-PE')}` : 'Enviado antes de que existiera la aprobación'}>
				<span class="text-xs font-bold"><i class="fas fa-circle-check"></i> Aprobado</span>
				<span class="text-[10px] text-emerald-700/80 truncate max-w-[120px]">{e === 'previo' ? 'enviado antes' : (f.aprobadoPor ?? 'Jefe inmediato')}</span>
			</span>
		{:else if totalDe(f) <= 0}
			<span class="text-[11px] text-slate-300">—</span>
		{:else}
			<span class={`text-xs font-semibold ${e === 'cambio' ? 'text-amber-700' : 'text-orange-600'}`} title={e === 'cambio' ? `Se aprobó ${formatCurrency(f.aprobadoMonto ?? 0)}; el total cambió` : 'Falta la aprobación del jefe inmediato'}>
				{e === 'cambio' ? 'Cambió: aprobar de nuevo' : 'Pendiente'}
			</span>
			{#if puedeAprobarFila(f)}
				<button type="button" onclick={() => aprobar([f])} disabled={aprobando} class="px-2.5 py-1 rounded-lg bg-orange-500 text-white text-[11px] font-semibold hover:bg-orange-600 disabled:opacity-40">Aprobar tareo</button>
			{/if}
		{/if}
	</div>
{/snippet}

<div class="flex flex-col gap-4">
	<!-- Filtros -->
	<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
		<div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
			<div class="grid grid-cols-1 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3 min-w-0 items-end">
				<div class="flex flex-col gap-1.5 min-w-0">
					<label for="tareo-obra" class="text-sm font-semibold text-blue-700 flex items-center gap-1.5 whitespace-nowrap"><i class="fas fa-helmet-safety text-blue-500 text-xs"></i> Obra</label>
					<SelectConSaldo id="tareo-obra" value={idObra} options={opcionesObra} placeholder="Elige la obra…" encabezadoNombre="Obra" claseBoton={cajaColor('blue')} onchange={elegirObra} />
				</div>
				<div class="flex flex-col gap-1.5 min-w-0">
					<label for="tareo-referente" class="text-sm font-semibold text-violet-700 flex items-center gap-1.5 whitespace-nowrap min-w-0"><i class="fas fa-user-tie text-violet-500 text-xs"></i> <span class="truncate">Subcontratista asociado</span></label>
					<SelectConSaldo id="tareo-referente" value={referente} options={opcionesReferente} placeholder="Todos los subcontratistas" encabezadoNombre="Subcontratista o referente" claseBoton={cajaColor('violet')} disabled={!obra || !todasFilas.length} onchange={(v) => (referente = v)} />
				</div>
			</div>
			<div class="flex flex-wrap items-end gap-2">
				<div class="flex flex-col gap-1.5">
					<span class="text-sm font-semibold text-emerald-700 flex items-center gap-1.5 whitespace-nowrap"><i class="fas fa-calendar-week text-emerald-500 text-xs"></i> Semana</span>
					<div class="flex items-center gap-1">
						<button type="button" onclick={() => moverSemana(-7)} disabled={!obra} class="h-10 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-40" aria-label="Semana anterior"><i class="fas fa-chevron-left"></i></button>
						<input type="date" value={lunes} onchange={(e) => elegirFechaSemana((e.currentTarget as HTMLInputElement).value)} disabled={!obra} class="h-10 px-3 border border-emerald-200 bg-emerald-50 text-emerald-900 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-200 disabled:opacity-60" aria-label="Cualquier día de la semana" />
						<button type="button" onclick={() => moverSemana(7)} disabled={!obra} class="h-10 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-40" aria-label="Semana siguiente"><i class="fas fa-chevron-right"></i></button>
					</div>
				</div>
				{#if esAdmin}
					<button type="button" onclick={() => (responsablesAbierto = true)} disabled={!obra} title="Quiénes solo ven y quiénes revisan y aprueban el tareo de esta obra" class="h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-2 whitespace-nowrap"><i class="fas fa-user-shield text-orange-500"></i> Responsables de la obra</button>
				{/if}
				{#if puedeEditar}
					<button type="button" onclick={() => { feFecha = ''; feDescripcion = ''; feTodas = false; feriadosAbierto = true; }} disabled={!obra} class="h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-2 whitespace-nowrap"><i class="fas fa-umbrella-beach text-sky-600"></i> Configurar feriado</button>
				{/if}
				<button type="button" onclick={exportar} disabled={!obra || !filas.length} class="h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-2 whitespace-nowrap"><i class="fas fa-file-excel text-emerald-600"></i> Exportar Excel</button>
			</div>
		</div>
		{#if obra}
			<div class="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
				<BotonSoloAsistieron bind:activo={soloAsistieron} {conMarca} total={filasReferente.length} />
				{#if puedeEnviar}
					<div class="flex rounded-xl border border-slate-200 bg-white p-0.5 text-sm" role="tablist" aria-label="Vista del tareo">
						<button type="button" role="tab" aria-selected={vista === 'real'} onclick={() => (vista = 'real')} class={`px-4 py-1.5 rounded-lg font-semibold ${vista === 'real' ? 'bg-orange-500 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>Real</button>
						<button type="button" role="tab" aria-selected={vista === 'proyeccion'} onclick={() => (vista = 'proyeccion')} class={`px-4 py-1.5 rounded-lg font-semibold ${vista === 'proyeccion' ? 'bg-orange-500 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>Proyección</button>
					</div>
				{/if}
				{#if vista === 'real' && puedeEnviar}
					<div class="flex flex-col gap-1.5">
						<label for="tareo-fecha-comun" class="text-xs font-medium text-slate-600">Fecha común CxP</label>
						<input id="tareo-fecha-comun" type="date" bind:value={fechaComun} class="px-3 py-1.5 border border-slate-200 rounded-lg text-sm" />
					</div>
					<button type="button" onclick={aplicarFechaComun} class="px-3 py-1.5 rounded-lg bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600">
						Aplicar a {seleccionados.length ? `seleccionados (${seleccionados.length})` : 'todos'}
					</button>
				{/if}
				{#if vista === 'real' && !puedeEnviar}
					<button type="button" onclick={() => (verPago = !verPago)} class="px-3 py-1.5 rounded-lg border border-slate-200 text-sm text-slate-600 hover:bg-slate-50 flex items-center gap-2" title="Fecha de CxP y lo enviado">
						<i class={`fas ${verPago ? 'fa-eye-slash' : 'fa-eye'}`}></i> {verPago ? 'Ocultar' : 'Ver'} datos de pago
					</button>
				{/if}
				{#if vista === 'proyeccion' && corte}
					<span class="text-sm text-slate-600 rounded-lg border border-slate-200 px-3 py-1.5"><i class="fas fa-calendar-day text-slate-400"></i> Corte de asistencia: <b>{DIAS_SEMANA[(new Date(corte + 'T12:00:00Z').getUTCDay() + 6) % 7].toLowerCase()} {ddmm(corte)}</b></span>
				{/if}
			</div>
		{/if}
	</div>

	{#if !obra}
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm py-16 flex flex-col items-center gap-2 text-slate-400">
			<i class="fas fa-helmet-safety text-3xl"></i>
			<span class="text-sm">{obras.length ? 'Elige una obra para ver su tareo de la semana.' : 'No hay obras con personal asignado ni huelleros instalados.'}</span>
		</div>
	{:else if cargando && !datos}
		<div class="flex items-center justify-center py-16 text-slate-400 gap-3">
			<i class="fas fa-spinner fa-spin text-xl text-blue-500"></i>
			<span class="text-sm font-medium">Cargando tareo...</span>
		</div>
	{:else if datos}
		<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600 px-1">
			<span class="font-semibold text-slate-800">{obra.codigo} · {obra.nombre}</span>
			<span>Semana {tituloSemana}</span>
			{#if vista === 'real' && pendientesAprobacion}
				<span class="rounded-lg bg-orange-50 border border-orange-200 px-2.5 py-0.5 font-semibold text-orange-700">Pendientes de aprobación: {pendientesAprobacion}</span>
			{/if}
			{#if vista === 'real'}<span class="text-xs text-blue-700"><i class="fas fa-circle-info"></i> Aprobación a cargo del jefe inmediato.</span>{/if}
			{#if porRevisar}<span class="text-orange-700"><i class="fas fa-triangle-exclamation"></i> {porRevisar} día{porRevisar === 1 ? '' : 's'} sin marca de salida por revisar</span>{/if}
			{#if cargando}<i class="fas fa-spinner fa-spin text-blue-500"></i>{/if}
		</div>

		{#if datos.enviadoSinPago > 0 && puedeEnviar}
			<div class="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
				<i class="fas fa-triangle-exclamation"></i>
				<span class="flex-1 min-w-[200px]"><b>{formatCurrency(datos.enviadoSinPago)}</b> figuran como enviados, pero sus pagos se eliminaron de Cuentas por Pagar.</span>
				<button type="button" onclick={liberarSinPago} disabled={liberando} class="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold disabled:opacity-50">{liberando ? 'Liberando…' : 'Liberar para reenviar'}</button>
			</div>
		{/if}

		{#if !filas.length}
			<div class="bg-white border border-slate-100 rounded-2xl shadow-sm py-12 text-center text-sm text-slate-400">{soloAsistieron && filasReferente.length ? 'Nadie marcó asistencia esta semana. Quita «Solo los que marcaron» para ver a todos.' : todasFilas.length ? 'Ningún trabajador de esta obra tiene ese subcontratista o referente.' : 'Esta obra no tiene trabajadores activos ni marcas en la semana.'}</div>
		{:else if vista === 'proyeccion'}
			{@render vistaProyeccion()}
		{:else}
			<div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 px-1">
				{#each Object.entries(ORIGENES) as [, o]}<span class="flex items-center gap-1.5"><i class={`fas ${o.icono} ${o.color}`}></i>{o.texto}</span>{/each}
				<span>· Se paga por día: 1 = día completo, ½ = medio día (las horas van debajo). {puedeEditar ? 'Toca un día para corregirlo.' : ''}</span>
			</div>
			{@render leyendaCargos()}

			<!-- Escritorio: tabla -->
			<div class="hidden md:block bg-white border border-slate-100 rounded-2xl shadow-sm overflow-x-auto">
				<table class="w-full text-sm">
					<thead class="bg-slate-50 text-slate-600 text-xs [&_th]:align-top [&_th]:whitespace-nowrap">
						<tr>
							<th class="px-2 py-2 w-8"><input type="checkbox" checked={todosMarcados} disabled={!marcables.length} onchange={(e) => marcarTodos((e.currentTarget as HTMLInputElement).checked)} aria-label="Seleccionar todos" /></th>
							<th class="px-2 py-2 text-left min-w-[150px]">Trabajador</th>
							<th class="px-2 py-2 text-left">Subcontratista</th>
							{#each fechas as f, i}
								{@const fer = feriadoDe(f)}
								<th class={`px-1 py-2 text-center ${f === hoy ? 'text-blue-700' : ''}`}>
									<div>{DIAS_SEMANA[i].slice(0, 3)}</div>
									<div class="font-normal text-[11px]">{ddmm(f)}</div>
									{#if fer}<div class="text-[10px] text-sky-600 font-semibold" title={fer.descripcion ?? 'Feriado'}>Feriado</div>{/if}
									{@render conteoDia(i, f)}
								</th>
							{/each}
							<th class="px-2 py-2 text-right">Días</th>
							<th class="px-2 py-2 text-right">S/ día</th>
							<th class="px-2 py-2 text-right" title="Horas extra registradas por el jefe inmediato (por hora)">Horas extra</th>
							<th class="px-2 py-2 text-right">Bonos</th>
							<th class="px-2 py-2 text-right">Total</th>
							<th class="px-2 py-2 text-center">Aprobación</th>
							{#if mostrarPago}
								<th class="px-2 py-2 text-left">Fecha CxP</th>
								<th class="px-2 py-2 text-right">Monto a enviar</th>
							{/if}
						</tr>
					</thead>
					<tbody class="divide-y divide-slate-100">
						{#each gruposCargo as g (g.clave)}
							<tr>
								<td colspan="99" class="p-0">
									<button type="button" onclick={() => alternarCargo(g.clave)} aria-expanded={!cargosCerrados.includes(g.clave)} class="w-full flex items-center gap-2 px-3 py-2 text-left text-sm font-bold uppercase tracking-wide" style:background-color={g.sinMarcas ? '#F1F5F9' : g.color} style:color={g.sinMarcas ? '#475569' : textoSobre(g.color)}>
										<i class={`fas fa-chevron-down text-xs transition-transform ${cargosCerrados.includes(g.clave) ? '-rotate-90' : ''}`}></i>
										{#if g.sinMarcas}<i class="fas fa-user-clock"></i> Sin marcas esta semana{:else}{g.cargo ?? 'Sin cargo designado'}{/if}
										<span class="font-normal normal-case opacity-90">· {g.items.length} {g.items.length === 1 ? 'trabajador' : 'trabajadores'}</span>
										<span class="ml-auto flex items-center gap-1.5"><i class="fas fa-users text-xs"></i>{g.items.length}</span>
									</button>
								</td>
							</tr>
							{#if !cargosCerrados.includes(g.clave)}
							{#each g.items as f (f.personal.id_personal)}
							{@const id = f.personal.id_personal}
							<tr class="align-middle">
								<td class="px-2 py-2 text-center"><input type="checkbox" bind:checked={seleccion[id]} disabled={!seleccionable(f)} aria-label={`Seleccionar ${nombreCompleto(f.personal)}`} /></td>
								<td class="px-2 py-2">
									<button type="button" onclick={() => (fichaId = f.personal.id_personal)} class="font-medium text-slate-800 hover:text-blue-700 hover:underline text-left" title="Ver ficha del trabajador">{nombreCompleto(f.personal)}</button>
									{@render botonMarcas(f)}
									<!-- Ticket #152: el jefe inmediato (o el administrador) evalúa el cargo del trabajador. -->
									{#if esAdmin || esJefeDe(f)}<div><BotonEvaluarCargo idPersonal={f.personal.id_personal} nombre={nombreCompleto(f.personal)} esObra /></div>{/if}
									{@render cargosTrabajador(f)}
									{#if f.personal.id_centro_costo !== obra.id_centro_costo}<div class="text-[11px] text-slate-400">De otra obra</div>{/if}
									{#if f.sinMonto}
										<div class="text-[11px] text-amber-700"><i class="fas fa-triangle-exclamation"></i> Sin monto de pago en Personal</div>
									{/if}
								</td>
								<td class="px-2 py-2 text-xs text-slate-600">{nombreRef(f) || '—'}</td>
								{#each f.dias as d (d.fecha)}<td class="px-0.5 py-2">{@render celda(f, d)}{#if d.fraccion > 0}{@render chipCargo(f, d.fecha, d.dia)}{/if}</td>{/each}
								<td class="px-2 py-2 text-right whitespace-nowrap"><div class="text-base font-bold text-slate-800">{textoDias(f.diasPagados)}</div><div class="text-[11px] text-slate-400 tabular-nums">{horas(f.minutos)} h</div></td>
								<td class="px-2 py-2 text-right text-xs text-slate-600 whitespace-nowrap" title={`${etiquetaMonto(f.personal.periodicidad_pago)} ${formatCurrency(Number(f.personal.monto_pago ?? 0))} · jornada ${duracion(f.jornadaMin)}`}>{f.sinMonto ? '—' : formatCurrency(f.tarifaDia)}</td>
								<td class="px-2 py-2 text-right whitespace-nowrap">{#if f.extrasMin}<div class="text-xs font-semibold text-violet-700">{formatCurrency(f.extrasMonto)}</div><div class="text-[11px] text-slate-400">{horas(f.extrasMin)} h</div>{:else}<span class="text-slate-300">—</span>{/if}</td>
								<td class="px-2 py-2 text-right">
									{#if puedeEnviar || puedeEditar}
										<input type="text" inputmode="decimal" bind:value={bonos[id]} onblur={() => guardarFila(f)} placeholder="0.00" class="w-16 px-1.5 py-1 border border-slate-200 rounded-lg text-right text-xs" aria-label="Bonos" />
									{:else}{formatCurrency(f.bonos)}{/if}
								</td>
								<td class="px-2 py-2 text-right whitespace-nowrap">
									<div class="font-semibold text-slate-800">{formatCurrency(totalDe(f))}</div>
									{#if mostrarPago && f.enviado}<div class="text-[11px] text-emerald-700">Enviado {formatCurrency(f.enviado)}</div>{/if}
								</td>
								<td class="px-2 py-2 text-center">{@render chipAprobacion(f)}</td>
								{#if mostrarPago}
									<td class="px-2 py-2">
										{#if puedeEnviar}
											<input type="date" bind:value={fechaCxp[id]} onchange={() => guardarFila(f)} class="w-[118px] px-1 py-1 border border-slate-200 rounded-lg text-xs" aria-label="Fecha CxP" />
										{:else}{f.fechaCxp ? ddmm(f.fechaCxp) : '—'}{/if}
									</td>
									<td class="px-2 py-2 text-right">
										{#if puedeEnviar && aprobada(f) && pendienteDe(f) > 0}
											<input type="text" inputmode="decimal" bind:value={monto[id]} class="w-20 px-1.5 py-1 border border-slate-200 rounded-lg text-right text-xs" aria-label="Monto a enviar" />
											{#if montoDe(f) && montoDe(f) < pendienteDe(f)}<div class="text-[11px] text-amber-700">Queda {formatCurrency(pendienteDe(f) - montoDe(f))}</div>{/if}
										{:else if pendienteDe(f) <= 0 && f.enviado}
											<span class="text-[11px] text-emerald-700 font-semibold"><i class="fas fa-check"></i> Enviado</span>
										{:else if pendienteDe(f) > 0}
											<span class="text-xs text-slate-500 tabular-nums">{formatCurrency(pendienteDe(f))}</span>
										{:else}<span class="text-slate-300">—</span>{/if}
									</td>
								{/if}
							</tr>
							{/each}
							{/if}
						{/each}
					</tbody>
				</table>
			</div>

			<!-- Celular: una tarjeta por trabajador -->
			<div class="md:hidden flex flex-col gap-3">
				{#each filas as f, i (f.personal.id_personal)}
					{@const id = f.personal.id_personal}
					{#if i === primeraSinMarca}{@render separadorSinMarca()}{/if}
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-3 flex flex-col gap-2">
						<div class="flex items-start gap-2">
							<input type="checkbox" class="mt-1" bind:checked={seleccion[id]} disabled={!seleccionable(f)} aria-label={`Seleccionar ${nombreCompleto(f.personal)}`} />
							<div class="min-w-0 flex-1">
								<button type="button" onclick={() => (fichaId = f.personal.id_personal)} class="font-semibold text-slate-800 hover:text-blue-700 hover:underline text-left" title="Ver ficha del trabajador">{nombreCompleto(f.personal)}</button>
								{@render botonMarcas(f)}
								{#if esAdmin || esJefeDe(f)}<div><BotonEvaluarCargo idPersonal={f.personal.id_personal} nombre={nombreCompleto(f.personal)} esObra /></div>{/if}
								<div class="text-[11px] text-slate-500">{f.sinMonto ? 'Sin monto de pago en Personal' : `${formatCurrency(f.tarifaDia)}/día`}{nombreRef(f) ? ` · ${nombreRef(f)}` : ''}</div>
							</div>
							<div class="text-right">
								<div class="font-bold text-slate-800">{formatCurrency(totalDe(f))}</div>
								<div class="text-[11px] text-slate-500">{textoDias(f.diasPagados)} · {horas(f.minutos)} h</div>
							</div>
						</div>
						<div class="grid grid-cols-7 gap-1">
							{#each f.dias as d (d.fecha)}
								<div class="flex flex-col items-center gap-0.5">
									<span class="text-[10px] text-slate-400">{DIAS_SEMANA[d.dia - 1].slice(0, 2)} {d.fecha.slice(8)}</span>
									{@render celda(f, d)}
								</div>
							{/each}
						</div>
						<div class="flex items-center justify-between gap-2">
							{@render chipAprobacion(f)}
							{#if mostrarPago}
								<span class="text-[11px] {f.enviado ? 'text-emerald-700' : 'text-slate-400'}">{f.enviado ? `Enviado ${formatCurrency(f.enviado)}${pendienteDe(f) ? ` · pendiente ${formatCurrency(pendienteDe(f))}` : ''}` : 'Sin enviar'}</span>
							{/if}
						</div>
						{#if puedeEnviar}
							<div class="grid grid-cols-3 gap-2 text-xs">
								<label class="flex flex-col gap-1 text-slate-500">Bonos<input type="text" inputmode="decimal" bind:value={bonos[id]} onblur={() => guardarFila(f)} placeholder="0.00" class="px-2 py-1.5 border border-slate-200 rounded-lg text-sm text-right" /></label>
								<label class="flex flex-col gap-1 text-slate-500">Fecha CxP<input type="date" bind:value={fechaCxp[id]} onchange={() => guardarFila(f)} class="px-1 py-1.5 border border-slate-200 rounded-lg text-sm" /></label>
								<label class="flex flex-col gap-1 text-slate-500">A enviar<input type="text" inputmode="decimal" bind:value={monto[id]} disabled={!aprobada(f) || pendienteDe(f) <= 0} class="px-2 py-1.5 border border-slate-200 rounded-lg text-sm text-right disabled:bg-slate-50" /></label>
							</div>
						{/if}
					</div>
				{/each}
			</div>

			<!-- Ticket #118 (maqueta 27/11/2026): Control presupuestal, Control financiero y Cuentas por pagar, encuadrado en columnas. -->
			<div class={`${clasePieTareo(pieTareo.flotante)} bg-white border border-slate-200 rounded-2xl shadow-lg text-xs`}>
				<button type="button" onclick={alternarPieTareo} title={pieTareo.flotante ? 'El pie acompaña al bajar. Clic para dejarlo fijo abajo' : 'El pie está fijo abajo. Clic para que acompañe al bajar'} aria-label={pieTareo.flotante ? 'Dejar el pie fijo abajo' : 'Hacer que el pie acompañe al bajar'} aria-pressed={!pieTareo.flotante} class="hidden lg:flex absolute -top-3 right-4 z-10 items-center gap-1 px-2 py-0.5 rounded-full border border-slate-200 bg-white text-[11px] font-semibold text-slate-600 shadow-sm hover:bg-slate-50"><i class={`fas ${pieTareo.flotante ? 'fa-lock-open text-orange-500' : 'fa-lock text-slate-500'}`}></i>{pieTareo.flotante ? 'Flotante' : 'Fijo abajo'}</button>
				<div class="flex flex-col divide-y divide-slate-100 lg:divide-y-0 lg:grid lg:grid-cols-[11rem_repeat(5,minmax(0,1fr))] lg:items-center lg:gap-y-1 lg:py-1">
					{#if puedeEnviar && plan?.disponible}
						<div class={FILA}>
							<div class={CELDA0}>{@render franjaTitulo('fa-file-invoice-dollar', 'Control presupuestal', 'bg-orange-50 text-orange-700')}</div>
							<div class={CELDA}>Presupuesto asignado previamente <b class="text-slate-900">{presupuesto == null ? '—' : formatCurrency(presupuesto)}</b></div>
							<div class={CELDA}><i class="far fa-calendar text-slate-400"></i> {presupuestoFecha ? `${ddmm(presupuestoFecha)}/${presupuestoFecha.slice(0, 4)}` : 'Sin fecha'}</div>
							<div class={CELDA}>Pago proyectado originalmente <b class="text-blue-700">{formatCurrency(pagoOriginal)}</b></div>
							<div class={CELDA}>Total real al corte <b class="text-orange-600">{formatCurrency(totalSemana)}</b></div>
							<div class={CELDA}>Saldo presupuestal al corte <b class={`text-sm ${saldoAlCorte != null && saldoAlCorte < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{saldoAlCorte == null ? '—' : formatCurrency(saldoAlCorte)}</b></div>
						</div>
					{/if}
					{#if puedeEnviar}
						<div class={FILA}>
							<div class={CELDA0}>{@render franjaTitulo('fa-building-columns', 'Control financiero', 'bg-blue-50 text-blue-700')}</div>
							{@render controlFondo()}
							<div class={CELDA}></div>
							<div class={CELDA}>
								<button type="button" onclick={() => (verReservas = true)} class="px-2.5 py-0.5 rounded-lg border-2 border-blue-500 text-blue-700 font-bold hover:bg-blue-50">
									<i class="fas fa-list"></i> Ver reservas{conReserva.length ? ` (${conReserva.length})` : ''}
								</button>
							</div>
						</div>
					{/if}
					<div class={FILA}>
						<div class={CELDA0}>{@render franjaTitulo('fa-file-invoice', 'Cuentas por pagar', 'bg-emerald-50 text-emerald-700')}</div>
						<div class={CELDA}>Total del período <b class="text-orange-600">{formatCurrency(totalSemana)}</b>{#if seleccionados.length}<span class="text-slate-500">· selec. ({seleccionados.length}) <b class="text-blue-700">{formatCurrency(totalSeleccionado)}</b></span>{/if}</div>
						<div class={CELDA}>{#if mostrarPago}Enviado a CxP <b class="text-emerald-700">{formatCurrency(totalEnviado)}</b>{/if}</div>
						<div class={CELDA}>{#if mostrarPago}Pendiente de enviar <b class={saldoPendiente ? 'text-rose-600' : 'text-slate-800'}>{formatCurrency(saldoPendiente)}</b>{/if}</div>
						<div class={`${CELDA} lg:col-span-2 flex-wrap`}>
							{#if puedeEditar}
								<button type="button" onclick={() => aprobar(seleccionados)} disabled={aprobando || !porAprobarSel.length} title="Quien tiene Obra: editar" class="px-2.5 py-0.5 rounded-lg border-2 border-orange-500 text-orange-600 font-bold hover:bg-orange-50 disabled:opacity-40">
									<i class="fas fa-check"></i> {aprobando ? 'Aprobando…' : `Aprobar seleccionados${porAprobarSel.length ? ` (${porAprobarSel.length})` : ''}`}
								</button>
							{/if}
							{#if puedeEnviar}
								<button type="button" onclick={() => enviar(seleccionados)} disabled={enviando || !porEnviarSel.length} title="Requiere que la fila esté aprobada" class="px-2.5 py-0.5 rounded-lg bg-blue-600 text-white font-semibold disabled:opacity-40">{enviando ? 'Enviando…' : `Enviar seleccionados a CxP${porEnviarSel.length ? ` (${porEnviarSel.length})` : ''}`}</button>
								<button type="button" onclick={() => enviar(aprobadosConSaldo, true)} disabled={enviando || !aprobadosConSaldo.length} title="Envía el saldo de todos los trabajadores ya aprobados" class="px-2.5 py-0.5 rounded-lg border border-blue-200 text-blue-700 font-semibold hover:bg-blue-50 disabled:opacity-40">
									Enviar todo lo aprobado{aprobadosConSaldo.length ? ` (${aprobadosConSaldo.length})` : ''}
								</button>
							{/if}
						</div>
					</div>
				</div>
			</div>
		{/if}
	{/if}
</div>

{#snippet vistaProyeccion()}
	<div class="flex flex-wrap items-center gap-x-4 gap-y-2 px-1">
		<span class="text-lg font-bold text-slate-800">Vista:</span>
		<span class="rounded-lg bg-orange-50 border border-orange-200 px-3 py-0.5 text-lg font-extrabold text-orange-600">PROYECCIÓN</span>
		{#if plan?.disponible}
			<span class="hidden sm:block h-6 w-px bg-slate-300"></span>
			<label class="flex items-center gap-2 text-sm text-slate-700">
				Presupuesto asignado previamente
				{@render montoLapiz(presupuestoTexto, (v) => (presupuestoTexto = v), guardarPresupuestoSemana, 'Presupuesto asignado previamente', 'w-36 text-base font-bold')}
			</label>
			<label class="flex items-center gap-2 text-sm text-slate-700">
				Fecha de asignación
				<input type="date" bind:value={presupuestoFecha} onchange={guardarControl} disabled={!puedeEnviar} class="px-2 py-1.5 border border-slate-200 rounded-lg text-sm" aria-label="Fecha de asignación" />
			</label>
			{#if saldoObra != null}
				<span class="text-xs text-slate-500">Disponible en la obra: <b class={saldoObra < 0 ? 'text-rose-600' : 'text-emerald-700'}>{formatCurrency(saldoObra)}</b>
					{#if puedeEnviar}<button type="button" onclick={usarSaldoObra} class="ml-1 text-blue-600 hover:underline">Usar este monto</button>{/if}
				</span>
			{/if}
		{:else}
			<span class="text-sm text-slate-500">Separar fondos antes del sábado.</span>
		{/if}
	</div>

	{#if plan?.disponible}
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 flex flex-col gap-3">
			<div class="flex flex-wrap items-center gap-3">
				<span class="text-lg font-bold text-slate-800">Requerimientos de personal</span>
				{#if puedeEnviar}
					<div class="flex rounded-lg border border-slate-200 p-0.5 text-xs" role="tablist" aria-label="Requerimientos por obra o por semana">
						<button type="button" role="tab" aria-selected={plan.modo === 'obra'} onclick={() => cambiarModo('obra')} title="Los mismos requerimientos para todas las semanas" class={`px-2.5 py-1 rounded-md font-semibold ${plan.modo === 'obra' ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>Por obra</button>
						<button type="button" role="tab" aria-selected={plan.modo === 'semana'} onclick={() => cambiarModo('semana')} title="Cada semana con sus propios requerimientos" class={`px-2.5 py-1 rounded-md font-semibold ${plan.modo === 'semana' ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>Por semana</button>
					</div>
					<span class="ml-auto flex flex-wrap gap-2">
						{#if plan.modo === 'semana'}<button type="button" onclick={copiarAnterior} class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm text-slate-700 hover:bg-slate-50"><i class="fas fa-copy"></i> Copiar de la semana anterior</button>{/if}
						<button type="button" onclick={nuevoRequerimiento} class="px-3 py-1.5 rounded-xl border-2 border-orange-500 text-orange-600 text-sm font-bold hover:bg-orange-50">+ Agregar requerimiento</button>
					</span>
				{/if}
			</div>
			{#if !plan.requerimientos.length}
				<p class="text-sm text-slate-400 italic">Sin requerimientos {plan.modo === 'semana' ? 'para esta semana' : 'para esta obra'}. Agrega el personal que se necesita (cargo, cuántos y qué aptitudes) para ver los faltantes y el costo estimado.</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full text-sm">
						<thead class="bg-slate-50 text-xs text-slate-600">
							<tr>
								<th class="px-2 py-2 text-left">Cargo requerido</th>
								<th class="px-2 py-2 text-left">Aptitudes requeridas</th>
								<th class="px-2 py-2 text-center">Requeridos</th>
								<th class="px-2 py-2 text-center">Asignados</th>
								<th class="px-2 py-2 text-center">Faltantes</th>
								<th class="px-2 py-2 text-right">Costo estimado</th>
								<th class="px-2 py-2 text-center">Acción</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-slate-100">
							{#each grupos.filter((g) => g.req) as g (g.clave)}
								{@const r = g.req!}
								{@const faltan = r.cantidad - g.items.length}
								<tr>
									<td class="px-2 py-2 font-semibold text-slate-800">{r.cargo}</td>
									<td class="px-2 py-2">
										<div class="flex flex-wrap gap-1">
											{#each r.aptitudes as a (a)}<span class="rounded-md bg-blue-50 border border-blue-100 px-1.5 py-0.5 text-xs text-blue-700">{a}</span>{:else}<span class="text-xs text-slate-400">—</span>{/each}
										</div>
									</td>
									<td class="px-2 py-2 text-center tabular-nums">{r.cantidad}</td>
									<td class="px-2 py-2 text-center tabular-nums">{g.items.length}</td>
									<td class={`px-2 py-2 text-center tabular-nums font-bold ${faltan > 0 ? 'text-rose-600' : faltan < 0 ? 'text-amber-600' : 'text-emerald-600'}`} title={faltan < 0 ? `${-faltan} más de lo requerido` : ''}>{faltan > 0 ? faltan : faltan < 0 ? `+${-faltan}` : 0}</td>
									<td class="px-2 py-2 text-right tabular-nums">{formatCurrency(costoEstimado(g))}</td>
									<td class="px-2 py-2">
										<div class="flex items-center justify-center gap-1">
											<button type="button" onclick={() => verPersonal(g)} disabled={!g.items.length} class="px-2.5 py-1 rounded-lg border border-orange-400 text-orange-600 text-xs font-bold hover:bg-orange-50 disabled:opacity-40">Ver personal</button>
											{#if puedeEnviar}
												<button type="button" onclick={() => (reqEditando = { ...r, aptitudes: [...r.aptitudes] })} class="w-7 h-7 rounded-full text-slate-500 hover:bg-slate-100" title="Editar" aria-label="Editar requerimiento"><i class="fas fa-pen text-xs"></i></button>
												<button type="button" onclick={() => borrarReq(r)} class="w-7 h-7 rounded-full text-rose-500 hover:bg-rose-50" title="Quitar" aria-label="Quitar requerimiento"><i class="fas fa-trash-can text-xs"></i></button>
											{/if}
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
						<tfoot>
							<tr class="border-t border-slate-200 text-sm">
								<td colspan="5" class="px-2 py-2 text-right font-semibold text-slate-600">Costo estimado de los requerimientos</td>
								<td class="px-2 py-2 text-right tabular-nums font-bold">{formatCurrency(costoRequerimientos)}</td>
								<td></td>
							</tr>
						</tfoot>
					</table>
				</div>
			{/if}
		</div>
	{/if}
	<div class="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-x-auto">
		<table class="w-full text-sm">
			<thead class="bg-slate-50 text-slate-600 text-xs">
				<tr>
					<th rowspan="2" class="px-2 py-2 w-8"><input type="checkbox" checked={todosProy} onchange={(e) => { const v = (e.currentTarget as HTMLInputElement).checked; const s: Record<number, boolean> = {}; if (v) for (const x of proy) s[x.f.personal.id_personal] = true; selProy = s; }} aria-label="Seleccionar todos" /></th>
					<th rowspan="2" class="px-2 py-2 text-left min-w-[150px]">Trabajador</th>
					<th rowspan="2" class="px-2 py-2 text-left">Cargo</th>
					{#if plan?.disponible}<th rowspan="2" class="px-2 py-2 text-left">Aptitudes (match)</th>{/if}
					<th rowspan="2" class="px-2 py-2 text-left">Subcontratista</th>
					{#if fechas.some((f) => f <= hoy)}<th colspan={fechas.filter((f) => f <= hoy).length} class="px-1 pt-2 text-center text-blue-700 bg-blue-50/60">Registrado</th>{/if}
					{#if fechas.some((f) => f > hoy)}<th colspan={fechas.filter((f) => f > hoy).length} class="px-1 pt-2 text-center text-slate-500 bg-slate-100/60">Previsto</th>{/if}
					<th rowspan="2" class="px-2 py-2 text-right">Tarifa diaria</th>
					<th rowspan="2" class="px-2 py-2 text-right">Acumulado real S/</th>
					<th rowspan="2" class="px-2 py-2 text-right">Por completar S/</th>
					<th rowspan="2" class="px-2 py-2 text-right">Bonos previstos S/</th>
					<th rowspan="2" class="px-2 py-2 text-right">Total proyectado S/</th>
				</tr>
				<tr>
					{#each fechas as f, i}<th class={`px-1 pb-2 text-center font-semibold ${f <= hoy ? 'bg-blue-50/60' : 'bg-slate-100/60'}`}>{DIAS_SEMANA[i].slice(0, 1)}</th>{/each}
				</tr>
			</thead>
			<tbody class="divide-y divide-slate-100">
				{#each grupos as g (g.clave)}
					{#if (plan?.requerimientos.length ?? 0) > 0}
						<tr id={`grupo-${g.clave}`} class="bg-blue-50/70">
							<td colspan={plan?.disponible ? 17 : 16} class="px-2 py-1.5">
								<button type="button" onclick={() => (gruposCerrados[g.clave] = !gruposCerrados[g.clave])} class="flex flex-wrap items-center gap-2 text-left w-full">
									<i class={`fas fa-chevron-${gruposCerrados[g.clave] ? 'right' : 'down'} text-xs text-slate-500`}></i>
									<span class="font-bold text-slate-800">{g.titulo}</span>
									<span class="text-slate-600">· {g.items.length} trabajador{g.items.length === 1 ? '' : 'es'}{g.req ? ` de ${g.req.cantidad}` : ''} · <b>{formatCurrency(totalGrupo(g))}</b></span>
									{#each g.req?.aptitudes ?? [] as a (a)}<span class="rounded-md bg-white border border-blue-100 px-1.5 py-0.5 text-xs text-blue-700">{a}</span>{/each}
								</button>
							</td>
						</tr>
					{/if}
					{#if !gruposCerrados[g.clave]}
					{#each g.items as x (x.f.personal.id_personal)}
					{@const id = x.f.personal.id_personal}
					{@const match = g.req && g.req.aptitudes.length ? cumpleAptitudes(x.f.personal.aptitudes, g.req.aptitudes) : null}
					<tr>
						<td class="px-2 py-2 text-center"><input type="checkbox" bind:checked={selProy[id]} aria-label={`Seleccionar ${nombreCompleto(x.f.personal)}`} /></td>
						<td class="px-2 py-2">
							<div class="font-semibold text-slate-800">{nombreCompleto(x.f.personal)}</div>
							<div class="text-[11px] text-blue-600">{x.f.personal.tipo_documento} {x.f.personal.numero_documento ?? ''}</div>
							{#if x.f.reservaMonto}<div class="text-[11px] text-violet-700"><i class="fas fa-calendar-check"></i> Reservado {formatCurrency(x.f.reservaMonto)}{x.f.reservaFecha ? ` · ${ddmm(x.f.reservaFecha)}` : ''}</div>{/if}
						</td>
						<!-- Ticket #160: principal y secundarios; al pasar el cursor por un cargo se ven sus aptitudes con el nivel. -->
						<td class="px-2 py-2 text-xs text-slate-600">{@render cargosTrabajador(x.f)}</td>
						{#if plan?.disponible}
							<td class="px-2 py-2 text-xs">
								{#if match}
									<span class={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-semibold ${match.tiene === match.total ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-amber-50 border-amber-200 text-amber-700'}`} title={match.faltan.length ? `Le falta: ${match.faltan.join(', ')}` : 'Tiene todas las aptitudes requeridas'}>
										<i class={`fas ${match.tiene === match.total ? 'fa-check' : 'fa-triangle-exclamation'}`}></i> Cumple {match.tiene}/{match.total}
									</span>
								{:else if x.f.personal.aptitudes?.length}
									<span class="text-slate-500" title={x.f.personal.aptitudes.join(', ')}>{x.f.personal.aptitudes.length} aptitud{x.f.personal.aptitudes.length === 1 ? '' : 'es'}</span>
								{:else}
									<span class="text-slate-300">—</span>
								{/if}
							</td>
						{/if}
						<td class="px-2 py-2 text-xs text-slate-600">{nombreRef(x.f) || '—'}</td>
						{#each x.p.dias as d (d.fecha)}
							<td class={`px-1 py-2 text-center tabular-nums ${d.registrado ? 'font-bold text-slate-800' : 'text-slate-400'}`}>
								{#if d.registrado}{x.f.dias.find((y) => y.fecha === d.fecha)?.estado === 'falta' ? 'F' : fr(d.fraccion)}{:else}{d.fraccion ? `${fr(d.fraccion)} P` : '—'}{/if}
								{#if d.fraccion > 0}{@render chipCargo(x.f, d.fecha, diaSemana(d.fecha))}{/if}
							</td>
						{/each}
						<td class="px-2 py-2 text-right tabular-nums">{x.f.sinMonto ? '—' : formatCurrency(x.f.tarifaDia)}</td>
						<td class="px-2 py-2 text-right tabular-nums font-bold">{formatCurrency(x.p.acumulado)}</td>
						<td class="px-2 py-2 text-right tabular-nums">{formatCurrency(x.p.porCompletar)}</td>
						<td class="px-2 py-2 text-right tabular-nums">{formatCurrency(num(bonos[id]))}</td>
						<td class="px-2 py-2 text-right tabular-nums font-extrabold text-slate-900">{formatCurrency(totalProyectadoDe(x))}</td>
					</tr>
					{/each}
					{/if}
				{/each}
			</tbody>
		</table>
	</div>
	<p class="px-1 text-xs italic text-slate-500">P = proyectado · Los días futuros no son asistencia registrada: se prevén según el horario de cada trabajador.</p>
	<!-- Ticket #118 (maqueta 27/11/2026): pie en franjas, encuadrado en columnas. Lo que tiene lápiz se escribe. -->
	<div class={`${clasePieTareo(pieTareo.flotante)} bg-white border border-slate-200 rounded-2xl shadow-lg text-xs`}>
				<button type="button" onclick={alternarPieTareo} title={pieTareo.flotante ? 'El pie acompaña al bajar. Clic para dejarlo fijo abajo' : 'El pie está fijo abajo. Clic para que acompañe al bajar'} aria-label={pieTareo.flotante ? 'Dejar el pie fijo abajo' : 'Hacer que el pie acompañe al bajar'} aria-pressed={!pieTareo.flotante} class="hidden lg:flex absolute -top-3 right-4 z-10 items-center gap-1 px-2 py-0.5 rounded-full border border-slate-200 bg-white text-[11px] font-semibold text-slate-600 shadow-sm hover:bg-slate-50"><i class={`fas ${pieTareo.flotante ? 'fa-lock-open text-orange-500' : 'fa-lock text-slate-500'}`}></i>{pieTareo.flotante ? 'Flotante' : 'Fijo abajo'}</button>
		<div class="flex flex-col divide-y divide-slate-100 lg:divide-y-0 lg:grid lg:grid-cols-[11rem_repeat(4,minmax(0,1fr))] lg:items-center lg:gap-y-1 lg:py-1">
			<div class={FILA}>
				<div class={CELDA0}>{@render franjaTitulo('fa-chart-column', 'Totales de la proyección', 'bg-orange-50 text-orange-700')}</div>
				<div class={CELDA}>Total acumulado <b class="text-blue-700">{formatCurrency(totProy.acumulado)}</b></div>
				<div class={CELDA}>Por completar <b class="text-blue-700">{formatCurrency(totProy.porCompletar)}</b></div>
				<div class={CELDA}>Bonos previstos <b class="text-blue-700">{formatCurrency(totProy.bonos)}</b></div>
				<div class={CELDA}>Total proyectado <b class="text-base text-orange-600">{formatCurrency(totProy.total)}</b></div>
			</div>
			{#if plan?.disponible}
				<div class={FILA}>
					<div class={CELDA0}>{@render franjaTitulo('fa-file-invoice-dollar', 'Control presupuestal', 'bg-orange-50 text-orange-700')}</div>
					<div class={CELDA}>Presupuesto asignado previamente {@render montoLapiz(presupuestoTexto, (v) => (presupuestoTexto = v), guardarPresupuestoSemana, 'Presupuesto asignado previamente', 'w-28 font-bold')}</div>
					<label class={CELDA}>Fecha de asignación <input type="date" bind:value={presupuestoFecha} onchange={guardarControl} disabled={!puedeEnviar} class="px-1.5 py-0 border border-slate-200 rounded-lg text-xs" /></label>
					<div class={CELDA}>Pago proyectado <b class="text-blue-700">{formatCurrency(totProy.total)}</b></div>
					<div class={CELDA}>Saldo presupuestal <b class={`text-base ${saldoDisponible != null && saldoDisponible < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{saldoDisponible == null ? '—' : formatCurrency(saldoDisponible)}</b></div>
				</div>
			{/if}
			<div class={FILA}>
				<div class={CELDA0}>{@render franjaTitulo('fa-building-columns', 'Control financiero', 'bg-blue-50 text-blue-700')}</div>
				{@render controlFondo()}
				<div class={CELDA}>Pendiente de reservar <b class="text-base text-rose-600">{formatCurrency(faltaSeparar)}</b></div>
			</div>
			<div class={FILA}>
				<div class={CELDA0}>{@render franjaTitulo('fa-calendar-check', 'Reserva para pago', 'bg-emerald-50 text-emerald-700')}</div>
				<div class={CELDA}><input type="date" bind:value={fechaReserva} class="px-2 py-0.5 border border-slate-200 rounded-lg text-[13px]" aria-label="Fecha de la reserva para pago" /></div>
				<div class={CELDA}>
					<button type="button" onclick={programarReserva} disabled={reservando || !proySel.length} title="Selecciona trabajadores en la tabla" class="px-3 py-1 rounded-xl bg-orange-500 text-white font-bold hover:bg-orange-600 disabled:opacity-40">
						<i class="fas fa-calendar-plus"></i> {reservando ? 'Programando…' : `Programar reserva de seleccionados${proySel.length ? ` (${proySel.length})` : ''}`}
					</button>
				</div>
				<div class={CELDA}>
					<button type="button" onclick={() => (verReservas = true)} class="px-2.5 py-0.5 rounded-lg border-2 border-blue-500 text-blue-700 font-bold hover:bg-blue-50">
						<i class="fas fa-list"></i> Ver reservas{conReserva.length ? ` (${conReserva.length})` : ''}
					</button>
				</div>
				<div class={`${CELDA} !whitespace-normal max-w-[16rem] text-[11px] italic text-slate-500 leading-tight`}>Al aprobar el tareo real, se ajusta esta reserva sin duplicar el compromiso.</div>
			</div>
		</div>
	</div>
{/snippet}

{#snippet franjaTitulo(icono: string, titulo: string, clase: string)}
	<span class={`inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-xs font-bold whitespace-nowrap ${clase}`}><i class={`fas ${icono}`}></i>{titulo}</span>
{/snippet}

{#snippet montoLapiz(valor: string, poner: (v: string) => void, guardar: () => void, etiqueta: string, clase: string)}
	<span class="relative inline-flex items-center">
		<span class="absolute left-2 text-xs font-bold text-slate-500">S/</span>
		<input type="text" inputmode="decimal" value={valor} oninput={(e) => poner((e.currentTarget as HTMLInputElement).value)} onblur={guardar} disabled={!puedeEnviar} placeholder="0.00" class={`pl-7 pr-7 py-0 border border-slate-200 rounded-lg text-right disabled:bg-slate-50 ${clase}`} aria-label={etiqueta} />
		{#if puedeEnviar}<i class="fas fa-pen absolute right-2 text-[11px] text-slate-400 pointer-events-none"></i>{/if}
	</span>
{/snippet}

<!-- Control financiero: igual en Real y Proyección. -->
{#snippet controlFondo()}
	<div class={CELDA}>Fondo reservado actualmente {@render montoLapiz(fondoTexto, (v) => (fondoTexto = v), guardarFondoSemana, 'Fondo reservado actualmente', 'w-28 font-bold')}</div>
	<label class={CELDA}>Fecha de reserva <input type="date" bind:value={fondoFecha} onchange={guardarControl} disabled={!puedeEnviar} class="px-1.5 py-0 border border-slate-200 rounded-lg text-xs" /></label>
	<label class={CELDA}>Cuenta
		<select bind:value={idCuentaFondo} onchange={guardarControl} disabled={!puedeEnviar} class="px-1.5 py-0 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 max-w-[11rem]" title={cuentaFondo?.detalle ?? ''}>
			<option value="">Elige la cuenta…</option>
			{#each cuentasFondo as c (c.id)}<option value={String(c.id)}>{c.nombre}</option>{/each}
		</select>
	</label>
{/snippet}

{#snippet botonMarcas(f: FilaTareo)}
	{@const n = marcasDe(f).length}
	{@const nc = noCuentan(f)}
	<button
		type="button"
		onclick={() => (diag = f)}
		class="text-[11px] font-semibold {nc ? 'text-amber-700 hover:text-amber-800' : 'text-slate-400 hover:text-blue-600'}"
		title="Ver todas las marcas de la semana y si cuentan en esta obra"
	>
		<i class="fas {nc ? 'fa-triangle-exclamation' : 'fa-magnifying-glass'}"></i>
		{n ? `${n} marca${n === 1 ? '' : 's'}` : 'Sin marcas'}{nc ? ` · ${nc} no cuenta${nc === 1 ? '' : 'n'}` : ''}
	</button>
{/snippet}

<!-- Reservas de la semana -->
{#if verReservas}
	<div class="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Reservas">
		<div class="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto">
			<div class="flex items-start justify-between gap-3">
				<div>
					<h2 class="text-lg font-bold text-slate-800">Reservas de la semana</h2>
					<p class="text-sm text-slate-500">{obra?.codigo} · {tituloSemana}</p>
				</div>
				<button type="button" onclick={() => (verReservas = false)} class="text-slate-400 hover:text-slate-600 p-1" aria-label="Cerrar"><i class="fas fa-times"></i></button>
			</div>
			<p class="text-xs text-slate-500">Cada reserva figura en Cuentas por Pagar como "Proyección de planilla" en su fecha. Si el tareo ya se aprobó, se usa el monto aprobado; al enviarlo, la reserva sale de la proyección.</p>
			{#if !conReserva.length}
				<p class="text-sm text-slate-400">No hay reservas programadas en esta semana.</p>
			{:else}
				<div class="flex flex-col divide-y divide-slate-100 rounded-xl border border-slate-100">
					{#each conReserva as f (f.personal.id_personal)}
						<div class="px-3 py-2 flex items-center gap-3 text-sm">
							<div class="flex-1 min-w-0">
								<div class="font-medium text-slate-800">{nombreCompleto(f.personal)}</div>
								<div class="text-xs text-slate-500">{f.reservaFecha ? `Para el ${ddmm(f.reservaFecha)}/${f.reservaFecha.slice(0, 4)}` : ''}{f.aprobadoMonto != null && !f.enviado ? ` · aprobado ${formatCurrency(f.aprobadoMonto)}` : ''}{f.enviado ? ' · ya enviado a CxP' : ''}</div>
							</div>
							<b class="tabular-nums">{formatCurrency(f.reservaMonto ?? 0)}</b>
							{#if puedeEnviar}<button type="button" onclick={() => quitarReserva(f)} class="text-rose-600 text-xs hover:underline">Quitar</button>{/if}
						</div>
					{/each}
				</div>
			{/if}
			<div class="flex justify-end">
				<button type="button" onclick={() => (verReservas = false)} class="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cerrar</button>
			</div>
		</div>
	</div>
{/if}

<!-- Diagnóstico de marcas -->
{#if diag}
	{@const lista = marcasDe(diag)}
	<div class="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Marcas de la semana">
		<div class="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto">
			<div class="flex items-start justify-between gap-3">
				<div>
					<h2 class="text-lg font-bold text-slate-800">Marcas de la semana</h2>
					<p class="text-sm text-slate-500">{nombreCompleto(diag.personal)} · PIN {diag.personal.pin} · {ddmm(lunes)} – {ddmm(sumarDias(lunes, 6))}</p>
				</div>
				<button type="button" onclick={() => (diag = null)} class="text-slate-400 hover:text-slate-600 p-1" aria-label="Cerrar"><i class="fas fa-times"></i></button>
			</div>
			<p class="text-xs text-slate-500">
				Todas las marcas que llegaron al ERP para este trabajador. Solo las marcadas <b class="text-emerald-700">Cuenta</b> se usan para las horas del tareo de esta obra; las demás dicen por qué no.
			</p>
			{#if !lista.length}
				<div class="rounded-xl border border-slate-100 bg-slate-50 p-4 text-sm text-slate-600">
					No llegó ninguna marca de este trabajador esta semana (PIN {diag.personal.pin}). Si sí marcó, revisa que el huellero esté conectado y que su PIN en el huellero sea el mismo que en Personal.
				</div>
			{:else}
				<div class="flex flex-col divide-y divide-slate-100 rounded-xl border border-slate-100">
					{#each lista as m, i (i)}
						<div class="px-3 py-2 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 text-sm">
							<div class="sm:w-36 shrink-0">
								<span class="font-semibold text-slate-800">{DIAS_SEMANA[(new Date(m.fecha + 'T12:00:00Z').getUTCDay() + 6) % 7].slice(0, 3)} {ddmm(m.fecha)}</span>
								<span class="text-slate-500">{m.hora.slice(0, 5)}</span>
							</div>
							<div class="flex-1 min-w-0 text-xs text-slate-500">
								<div>{m.huellero}{m.modo != null && MODOS[m.modo] ? ` · ${MODOS[m.modo]}` : ''} · <span class="text-slate-600">{m.obra}</span></div>
								<div class={m.cuenta ? 'text-slate-400' : 'text-amber-700'}>{m.motivo}</div>
							</div>
							<span class="shrink-0 self-start sm:self-center px-2 py-0.5 rounded-full text-[11px] font-semibold border {m.cuenta ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}">
								{m.cuenta ? 'Cuenta' : 'No cuenta'}
							</span>
						</div>
					{/each}
				</div>
			{/if}
			<div class="flex justify-end">
				<button type="button" onclick={() => (diag = null)} class="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cerrar</button>
			</div>
		</div>
	</div>
{/if}

<RequerimientoModal open={!!reqEditando} inicial={reqEditando} sugerencias={aptitudesSugeridas} guardando={guardandoReq} onguardar={guardarReq} oncerrar={() => (reqEditando = null)} />

<EditarDiaTareo
	{edicion}
	idCentroCosto={obra?.id_centro_costo ?? null}
	idsTodos={todasFilas.map((f) => f.personal.id_personal)}
	puedeEditarDia={puedeEditar}
	puedeExtra={!!edicion && puedeEditar}
	onClose={() => (edicion = null)}
	onSaved={async () => {
		edicion = null;
		await cargar();
	}}
/>

<!-- Feriados -->
{#if feriadosAbierto && obra}
	<div class="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Configurar feriado">
		<div class="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 flex flex-col gap-3">
			<h2 class="text-lg font-bold text-slate-800">Configurar feriado</h2>
			<p class="text-xs text-slate-500">Un feriado reconoce la jornada del día a cada trabajador que lo tenga en su horario (salvo que edites ese día).</p>
			{#if datos?.feriados.length}
				<ul class="flex flex-col gap-1">
					{#each datos.feriados as f (f.id_feriado)}
						<li class="flex items-center justify-between gap-2 text-sm rounded-lg bg-sky-50 border border-sky-100 px-3 py-1.5">
							<span>{ddmm(f.fecha)} · {f.descripcion ?? 'Feriado'} <span class="text-xs text-slate-500">({f.id_centro_costo ? 'esta obra' : 'todas las obras'})</span></span>
							<button type="button" onclick={() => borrarFeriado(f)} class="text-rose-600 text-xs hover:underline">Quitar</button>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-sm text-slate-400">No hay feriados en esta semana.</p>
			{/if}
			<div class="grid grid-cols-2 gap-2">
				<label class="flex flex-col gap-1 text-sm font-medium text-slate-700">Fecha
					<input type="date" bind:value={feFecha} min={fechas[0]} max={fechas[6]} class="px-3 py-2 border border-slate-200 rounded-xl text-sm font-normal" />
				</label>
				<label class="flex flex-col gap-1 text-sm font-medium text-slate-700">Descripción
					<input type="text" bind:value={feDescripcion} maxlength="100" placeholder="Ej.: Todos los Santos" class="px-3 py-2 border border-slate-200 rounded-xl text-sm font-normal" />
				</label>
			</div>
			<label class="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" bind:checked={feTodas} /> Para todas las obras (feriado nacional)</label>
			<div class="flex justify-end gap-2">
				<button type="button" onclick={() => (feriadosAbierto = false)} class="px-4 py-2 rounded-lg border border-slate-200 text-sm">Cerrar</button>
				<button type="button" onclick={nuevoFeriado} class="px-4 py-2 rounded-lg bg-sky-600 text-white text-sm font-semibold">Agregar feriado</button>
			</div>
		</div>
	</div>
{/if}

{#if distribucion}
	{@const a = asistenciaDia[distribucion.i]}
	{@const esHoy = fechas[distribucion.i] === hoy}
	<button type="button" class="fixed inset-0 z-40 cursor-default" aria-label="Cerrar" onclick={() => (distribucion = null)}></button>
	<div class="fixed z-50 w-60 rounded-xl border border-slate-200 bg-white p-3 shadow-xl" style:left={`${distribucion.x}px`} style:top={`${distribucion.y}px`}>
		<p class="mb-2 text-xs font-bold text-slate-700">{esHoy ? 'Inicio de jornada' : 'Asistieron'} · {DIAS_SEMANA[distribucion.i]} {ddmm(fechas[distribucion.i])}</p>
		{#if esHoy}<p class="mb-1 flex items-center gap-2 text-xs text-slate-500"><span class="h-3 w-3 shrink-0 rounded-full bg-emerald-400"></span>En curso</p>{/if}
		{#each a.cargos as c (c.cargo ?? '')}
			<div class="flex items-center gap-2 py-0.5 text-sm text-slate-700">
				<span class="h-3 w-3 shrink-0 rounded-full" style:background-color={c.color}></span>
				<span class="flex-1 min-w-0 [overflow-wrap:anywhere]">{c.cargo ?? 'Sin cargo designado'}</span>
				<b class="tabular-nums">{c.n}</b>
			</div>
		{/each}
		<div class="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-sm font-bold text-slate-800"><span>{esHoy ? 'Ingresaron hasta ahora' : 'Total'}</span><span class="tabular-nums">{a.total}</span></div>
	</div>
{/if}

{#if aptitudesHover}
	{@const ah = aptitudesHover}
	<div class="pointer-events-none fixed z-50 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-xl" style:left={`${ah.x}px`} style:top={`${ah.y}px`}>
		<p class="mb-1.5 text-xs font-bold text-slate-700">
			<span class="mr-1 inline-block h-2.5 w-2.5 rounded-full align-middle" style:background-color={colorCargo(ah.cargo)}></span>{ah.cargo}
			<span class="font-normal text-slate-400">({ah.principal ? 'principal' : 'secundario'})</span>
		</p>
		{@render listaAptitudes(aptitudesDeCargo(ah.f, ah.cargo), '')}
	</div>
{/if}

{#if cargoDiaEdit}
	{@const ed = cargoDiaEdit}
	<button type="button" class="fixed inset-0 z-40 cursor-default" aria-label="Cerrar" onclick={() => (cargoDiaEdit = null)}></button>
	<div class="fixed z-50 w-80 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl flex flex-col gap-2" style:left={`${ed.x}px`} style:top={`${ed.y}px`}>
		<p class="text-sm font-bold text-slate-800">{ed.fecha > hoy ? 'Cargo previsto' : 'Cargo del día'} · {DIAS_SEMANA[ed.dia - 1].slice(0, 3)} {ddmm(ed.fecha)}</p>
		{#each opcionesCargoDe(ed.f) as o (o.cargo)}
			<label class="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
				<input type="radio" name="cargo-dia" value={o.cargo} bind:group={ed.elegido} />
				<span class="h-3 w-3 shrink-0 rounded-full" style:background-color={colorCargo(o.cargo)}></span>
				<span>{o.cargo} <span class="text-slate-400">({o.principal ? 'principal' : 'secundario'})</span></span>
			</label>
			{@render listaAptitudes(aptitudesDeCargo(ed.f, o.cargo), 'ml-7 -mt-1 mb-1')}
		{/each}
		<p class="border-t border-slate-100 pt-2 text-xs text-slate-500"><i class="fas fa-circle-info"></i> Aplica únicamente a este día.</p>
		<button type="button" onclick={guardarCargoDiaSel} disabled={guardandoCargoDia} class="rounded-lg bg-blue-700 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{guardandoCargoDia ? 'Guardando…' : 'Guardar cambio'}</button>
	</div>
{/if}

<FichaTrabajador idPersonal={fichaId} puedeEditar={fichaId != null && puedeEditarFicha(fichaId)} onClose={() => (fichaId = null)} onSaved={cargar} />
<ResponsablesObraModal obra={responsablesAbierto ? obra : null} onClose={() => (responsablesAbierto = false)} />
