<script lang="ts">
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { onMount, onDestroy } from 'svelte';
	import { setMobileFab } from '$lib/stores/mobileFab.svelte';
	import { supabase } from '$lib/supabaseClient';
	import { createUser, updateUser, darDeBajaEmpleado, restaurarEmpleado, deleteUser, resetPassword, confirmActivation } from '$lib/edgeFunctionClient';
	import { isAdmin, puedeVerEliminados } from '$lib/stores/permisos.svelte';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { verifyAdminCredentials } from '$lib/shared/adminAuth';
	import ResponsiveDataView from '$lib/shared/components/ResponsiveDataView.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import AdminConfirmModal from '$lib/shared/components/AdminConfirmModal.svelte';

	type Rol = { id: number; nombre: string; descripcion: string };
	type Area = { id: number; nombre: string };
	type Empleado = {
		id: number;
		nombre: string;
		telefono: string;
		correo?: string;
		rol_id: number;
		area_id?: number | null;
		/** Ver empleados_dni_migration.sql — usado para autocompletar "Datos de quien recibe" en el
		 * RECIBO DE PAGO (ver ReciboPagoModal.svelte). */
		dni?: string;
		auth_user_id: string;
		/** true = ya completó el flujo de "Configura tu acceso" (código OTP + su propia contraseña),
		 * distinto de solo tener auth_user_id — ver nota junto al badge de Estado Cuenta más abajo. */
		passwordConfigurado: boolean;
		fecha_ingreso?: string;
		salario?: number;
		horas?: number;
		periodo?: string;
		nivel?: string;
		/** 'activo' | 'baja' — a pedido del usuario, un empleado dado de baja deja de listarse por
		 * defecto (ver verEliminados/fetchEmpleados más abajo). */
		estado?: string;
		roles?: { nombre: string }
	};

	let empleados = $state<Empleado[]>([]);
	let roles = $state<Rol[]>([]);
	let areas = $state<Area[]>([]);
	// Área / Departamento: solo Obra, Consultoría y Corporativo (migración 20261211100000). Un empleado que ya tenga
	// un área antigua (Gerencia, Operaciones…) la sigue viendo, marcada «(anterior)», hasta que se la cambien.
	const AREAS_VALIDAS = ['Obra', 'Consultoría', 'Corporativo'];
	const normalizarArea = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
	const opcionesArea = $derived.by(() => {
		const validas = AREAS_VALIDAS.map((n) => areas.find((a) => normalizarArea(a.nombre) === normalizarArea(n))).filter((a): a is Area => !!a);
		const actual = nuevoAreaId != null && !validas.some((a) => a.id === nuevoAreaId) ? areas.find((a) => a.id === nuevoAreaId) : undefined;
		return [
			{ value: '', label: 'Sin Área Asignada' },
			...validas.map((a) => ({ value: String(a.id), label: a.nombre })),
			...(actual ? [{ value: String(actual.id), label: `${actual.nombre} (anterior)` }] : [])
		];
	});
	let isLoading = $state(true);
	let statusMessage = $state({ type: '', text: '' });

	// A pedido del usuario: los empleados dados de baja dejan de aparecer en el listado normal —
	// solo un admin puede activar "Ver eliminados" (mismo patrón que el resto de los módulos, ver
	// skill dar-de-baja-pattern).
	let verEliminados = $state(false);

	// Form states
	let isModalOpen = $state(false);
	let isSaving = $state(false);
	let modalError = $state('');
	let editingEmpleadoId = $state<number | null>(null);
	
	// Pedido de la clienta (26/11/2026): Nombres y Apellidos por separado (pasan así a la ficha de Personal, para el
	// tareo). empleados.nombre sigue guardando el nombre completo que usa el resto del ERP.
	let nuevosNombres = $state('');
	let nuevosApellidos = $state('');
	const nuevoNombre = $derived(`${nuevosNombres.trim()} ${nuevosApellidos.trim()}`.trim());

	/** Crea la ficha de Personal del empleado o enlaza la que ya existe (por usuario o por DNI); nunca duplica.
	 * Sin la migración 20261126120000 no hace nada. Devuelve un texto para el aviso, o null. */
	async function enlazarFichaPersonal(idEmpleado: number): Promise<string | null> {
		try {
			const { data, error } = await supabase.rpc('fn_empleado_enlazar_personal', {
				p_id_empleado: idEmpleado,
				p_nombres: nuevosNombres.trim(),
				p_apellidos: nuevosApellidos.trim(),
				p_dni: nuevoDni.trim() || null,
				p_telefono: nuevoTelefono.trim() || null,
				p_fecha_ingreso: nuevaFechaIngreso || null
			});
			if (error) {
				if (error.code !== 'PGRST202') toast.error(`El empleado se guardó, pero no se pudo enlazar su ficha de Personal. ${describeError(error)}`);
				return null;
			}
			return (data as any)?.accion === 'creada' ? 'Se creó su ficha en Personal: complétala ahí para el tareo.' : 'Su ficha de Personal quedó enlazada.';
		} catch {
			return null;
		}
	}
	let nuevoCorreo = $state('');
	let nuevoTelefono = $state('');
	let nuevoRolId = $state<number | null>(null);
	let nuevoAreaId = $state<number | null>(null);
	let nuevaFechaIngreso = $state(new Date().toISOString().split('T')[0]);
	let nuevoSalario = $state(0);
	let nuevasHoras = $state(0);
	let nuevoPeriodo = $state('Mensual');
	let nuevoNivel = $state('');
	let nuevoDni = $state('');

	function onInputChange() {
		if (modalError) {
			console.log("[IAM UI] Limpiando modalError por nueva accion de modificacion del formulario.");
			modalError = '';
		}
	}

	function formatEmpleado(emp: any): Empleado {
		const rolesObj = Array.isArray(emp.roles) ? emp.roles[0] : emp.roles;
		const roleFromList = rolesObj || roles.find((r: any) => r.id === Number(emp.rol_id));
		return {
			id: emp.id,
			nombre: emp.nombre,
			telefono: emp.telefono || '',
			correo: emp.correo,
			rol_id: emp.rol_id,
			area_id: emp.area_id || null,
			dni: emp.dni || '',
			auth_user_id: emp.auth_user_id,
			passwordConfigurado: Boolean(emp.password_configurado),
			fecha_ingreso: emp.fecha_ingreso,
			salario: emp.salario ? Number(emp.salario) : 0,
			horas: emp.horas ? Number(emp.horas) : 0,
			periodo: emp.periodo || 'Mensual',
			nivel: emp.nivel || '',
			estado: emp.estado || 'activo',
			roles: roleFromList ? { nombre: String(roleFromList.nombre) } : undefined
		};
	}

	function formatEmpleados(data: any[]): Empleado[] {
		return data.map(formatEmpleado);
	}

	/** Extraído del onMount original para poder re-consultar al togglear "Ver eliminados" (ver
	 * toggleVerEliminados) sin recargar roles/áreas de nuevo. `estado` se agregó al select para poder
	 * filtrar por dado-de-baja.
	 *
	 * OJO: `dni` NO va en este select — mismo motivo que loadPermisos() en permisos.svelte.ts: si la
	 * columna todavía no existe en un entorno donde no se corrió empleados_dni_migration.sql, el error
	 * tira todo el query abajo y la lista completa de empleados deja de cargar ("Error al cargar
	 * usuarios"), aunque el resto de columnas sí exista. Se carga aparte, en una consulta best-effort
	 * separada que no puede romper esto (ver más abajo). */
	async function fetchEmpleados() {
		console.log("[IAM UI] Solicitando lista de empleados con roles a Supabase...");
		let query = supabase
			.from('empleados')
			.select(`
				id, nombre, telefono, correo, rol_id, auth_user_id, password_configurado,
				fecha_ingreso, salario, horas, periodo, nivel, area_id, estado,
				roles ( nombre )
			`)
			.order('id');
		query = verEliminados ? query.eq('estado', 'baja') : query.neq('estado', 'baja');

		const { data: empData, error: empError } = await query;
		if (empError) {
			console.error("[IAM UI Error] Error al obtener empleados de Supabase:", empError);
			throw empError;
		}
		empleados = formatEmpleados(empData || []);
		console.log("[IAM UI] Empleados cargados exitosamente:", empleados);

		// Best-effort, aparte de todo lo de arriba: si la columna dni no existe todavía (o cualquier otro
		// fallo), esto NUNCA debe degradar la lista de empleados — solo el campo dni se queda vacío.
		(async () => {
			try {
				const ids = empleados.map((e) => e.id);
				if (ids.length === 0) return;
				const { data, error } = await supabase.from('empleados').select('id, dni').in('id', ids);
				if (error || !data) return;
				const dniPorId = new Map(data.map((row: any) => [row.id, row.dni ?? '']));
				empleados = empleados.map((e) => ({ ...e, dni: dniPorId.get(e.id) ?? e.dni }));
			} catch {
				// Best-effort — ver comentario arriba.
			}
		})();
	}

	function toggleVerEliminados() {
		verEliminados = !verEliminados;
		fetchEmpleados();
	}

	// Botón flotante de "+" en móvil (ver mobileFabState/MobileFab.svelte en el layout raíz) — mismo
	// handler que el botón "Nuevo Empleado" del header (isModalOpen=true, sin resetear el formulario:
	// mismo comportamiento que ya tenía ese botón, se apoya en que resetForm() ya lo dejó limpio al
	// cerrar la última vez).
	onDestroy(setMobileFab(() => { isModalOpen = true; }, 'Nuevo Empleado'));

	onMount(async () => {
		console.log("[IAM UI] Iniciando carga de datos iniciales en onMount...");
		try {
			// Cargar roles
			console.log("[IAM UI] 1. Solicitando roles a Supabase...");
			const { data: rolesData, error: rolesError } = await supabase.from('roles').select('*').order('id');
			if (rolesError) {
				console.error("[IAM UI Error] Error al obtener roles de Supabase:", rolesError);
				throw rolesError;
			}
			roles = rolesData || [];
			console.log("[IAM UI] Roles cargados exitosamente:", roles);

			// Cargar áreas
			const { data: areasData } = await supabase.from('area').select('*').order('nombre');
			if (areasData) areas = areasData;

			await fetchEmpleados();
			console.log("[IAM UI] Carga de datos iniciales completada con éxito.");

		} catch (error: any) {
			console.error("[IAM UI Error] Excepcion capturada durante la carga inicial de datos (onMount):", error);
			showStatus('error', 'Error al cargar usuarios. Asegúrate de tener permisos.');
		} finally {
			isLoading = false;
		}
	});

	function showStatus(type: 'success' | 'error', text: string) {
		console.log(`[IAM UI Status] Mostrando mensaje de estado (${type}): ${text}`);
		statusMessage = { type, text };
		setTimeout(() => {
			statusMessage = { type: '', text: '' };
		}, 3000);
	}

	async function agregarEmpleado() {
		console.log("[IAM UI] Iniciando proceso de agregar nuevo empleado...");
		modalError = ''; // Limpiamos cualquier error previo
		
		// Validaciones de frontend
		if (!nuevosNombres.trim() || !nuevosApellidos.trim()) {
			console.warn("[IAM UI Validation] Fallo validacion: nombres o apellidos vacíos");
			modalError = 'Los nombres y los apellidos son obligatorios';
			return;
		}
		if (!nuevoCorreo.trim()) {
			console.warn("[IAM UI Validation] Fallo validacion: El correo está vacío");
			modalError = 'El correo electronico es obligatorio';
			return;
		}
		const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
		if (!emailRegex.test(nuevoCorreo.trim())) {
			console.warn(`[IAM UI Validation] Fallo validacion: Formato de correo inválido (${nuevoCorreo})`);
			modalError = 'Ingresa un correo electronico válido';
			return;
		}
		if (!nuevaFechaIngreso) {
			console.warn("[IAM UI Validation] Fallo validacion: Fecha de ingreso no seleccionada");
			modalError = 'La fecha de ingreso es obligatoria';
			return;
		}

		const payload = {
			nombre: nuevoNombre.trim(),
			correo: nuevoCorreo.trim(),
			telefono: nuevoTelefono.trim() || null,
			rol_id: nuevoRolId || null,
			area_id: nuevoAreaId || null,
			fecha_ingreso: nuevaFechaIngreso,
			salario: nuevoSalario,
			horas: nuevasHoras,
			periodo: nuevoPeriodo,
			nivel: nuevoNivel.trim() || null,
			dni: nuevoDni.trim() || null
		};

		console.log("[IAM UI] Validaciones de formulario superadas. Payload a enviar:", payload);
		isSaving = true;

		try {
			console.log("[IAM UI] Creando empleado mediante Supabase Edge Function...");
			const result = await createUser({
				email: payload.correo,
				nombre: payload.nombre,
				telefono: payload.telefono,
				rol_id: payload.rol_id,
				area_id: payload.area_id,
				fecha_ingreso: payload.fecha_ingreso,
				salario: payload.salario,
				horas: payload.horas,
				periodo: payload.periodo,
				nivel: payload.nivel,
				dni: payload.dni
			});

			if (!result.success) {
				console.error("[IAM UI Error] Error en Supabase Edge Function createUser:", result);
				throw new Error(result?.error || 'Error desconocido al crear el empleado');
			}

			console.log("[IAM UI] Respuesta de Edge Function:", result);

			if (result.empleado) {
				const formatted = formatEmpleado(result.empleado);
				console.log("[IAM UI] Empleado creado recibido con éxito. Añadiendo a lista local formateada:", formatted);
				empleados = [...empleados, formatted];
			} else {
				// Recargar lista por si acaso
				console.warn("[IAM UI] El empleado no fue devuelto en la respuesta. Iniciando recarga de seguridad de la lista completa desde Supabase...");
				// dni NO va en este select — mismo motivo que fetchEmpleados() más arriba.
				const { data: reloadData, error: reloadError } = await supabase
					.from('empleados')
					.select(`
						id, nombre, telefono, correo, rol_id, auth_user_id, password_configurado,
						fecha_ingreso, salario, horas, periodo, nivel, area_id,
						roles ( nombre )
					`)
					.order('id');
				if (reloadError) {
					console.error("[IAM UI Error] Error al recargar la lista de empleados tras el registro:", reloadError);
					throw reloadError;
				}
				empleados = formatEmpleados(reloadData || []);
				console.log("[IAM UI] Lista de empleados recargada exitosamente. Total local:", empleados.length);
			}

			// Su ficha de Personal (para el tareo): se crea o se enlaza la que ya existe con su DNI.
			let idNuevo: number | null = result.empleado?.id ?? null;
			if (!idNuevo) {
				const { data: e } = await supabase.from('empleados').select('id').eq('correo', payload.correo).maybeSingle();
				idNuevo = (e as any)?.id ?? null;
			}
			const avisoFicha = idNuevo ? await enlazarFichaPersonal(idNuevo) : null;
			showStatus('success', `Empleado registrado y usuario de acceso creado con el correo ${nuevoCorreo.trim()}`);
			if (avisoFicha) toast.info(avisoFicha);
			isModalOpen = false;
			resetForm();
		} catch (error: any) {
			console.error("[IAM UI Error] Excepcion capturada en agregarEmpleado():", error);
			modalError = error.message; // El error se muestra dentro del popup
		} finally {
			isSaving = false;
			console.log("[IAM UI] Finalizo ejecucion de agregarEmpleado()");
		}
	}

	async function prepararEdicion(emp: Empleado) {
		console.log(`[IAM UI] Preparando edicion de empleado ID: ${emp.id} ("${emp.nombre}")...`);
		editingEmpleadoId = emp.id;
		// Nombres/apellidos: los del empleado; si aún no los tiene, los de su ficha de Personal; si no, todo en Nombres.
		nuevosNombres = emp.nombre;
		nuevosApellidos = '';
		void (async () => {
			const { data: e } = await supabase.from('empleados').select('nombres, apellidos').eq('id', emp.id).maybeSingle();
			let n = (e as any)?.nombres as string | null | undefined;
			let a = (e as any)?.apellidos as string | null | undefined;
			if (!n && !a) {
				const { data: per } = await supabase.from('personal').select('nombres, apellidos').eq('id_empleado', emp.id).neq('estado', 'baja').limit(1).maybeSingle();
				n = (per as any)?.nombres;
				a = (per as any)?.apellidos;
			}
			if (editingEmpleadoId === emp.id && (n || a)) {
				nuevosNombres = n ?? '';
				nuevosApellidos = a ?? '';
			}
		})();
		nuevoCorreo = emp.correo || '';
		nuevoTelefono = emp.telefono || '';
		nuevoRolId = emp.rol_id || null;
		nuevoAreaId = emp.area_id || null;
		nuevaFechaIngreso = emp.fecha_ingreso || new Date().toISOString().split('T')[0];
		nuevoSalario = emp.salario || 0;
		nuevasHoras = emp.horas || 0;
		nuevoPeriodo = emp.periodo || 'Mensual';
		nuevoNivel = emp.nivel || '';
		nuevoDni = emp.dni || '';
		modalError = '';
		isModalOpen = true;
	}

	async function actualizarEmpleado() {
		if (!editingEmpleadoId) return;
		console.log(`[IAM UI] Iniciando actualizacion de empleado ID: ${editingEmpleadoId}...`);
		modalError = '';
		
		// Validaciones de frontend
		if (!nuevosNombres.trim() || !nuevosApellidos.trim()) {
			modalError = 'Los nombres y los apellidos son obligatorios';
			return;
		}
		if (!nuevoCorreo.trim()) {
			modalError = 'El correo electronico es obligatorio';
			return;
		}
		const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
		if (!emailRegex.test(nuevoCorreo.trim())) {
			modalError = 'Ingresa un correo electronico válido';
			return;
		}
		if (!nuevaFechaIngreso) {
			modalError = 'La fecha de ingreso es obligatoria';
			return;
		}

		isSaving = true;

		try {
			const currentEmp = empleados.find(emp => emp.id === editingEmpleadoId);
			const payload = {
				nombre: nuevoNombre.trim(),
				correo: nuevoCorreo.trim(),
				telefono: nuevoTelefono.trim() || null,
				rol_id: nuevoRolId || null,
				area_id: nuevoAreaId || null,
				fecha_ingreso: nuevaFechaIngreso,
				salario: nuevoSalario,
				horas: nuevasHoras,
				periodo: nuevoPeriodo,
				nivel: nuevoNivel.trim() || null,
				dni: nuevoDni.trim() || null
			};

			console.log("[IAM UI] Actualizando empleado mediante Supabase Edge Function para ID:", editingEmpleadoId);
			const result = await updateUser({
				auth_user_id: currentEmp?.auth_user_id || '',
				email: payload.correo,
				nombre: payload.nombre,
				telefono: payload.telefono,
				rol_id: payload.rol_id,
				area_id: payload.area_id,
				fecha_ingreso: payload.fecha_ingreso,
				salario: payload.salario,
				horas: payload.horas,
				periodo: payload.periodo,
				nivel: payload.nivel,
				dni: payload.dni
			});

			if (!result.success) {
				console.error("[IAM UI Error] Error en Supabase Edge Function updateUser:", result);
				throw new Error(result?.error || 'Error al actualizar el empleado');
			}

			console.log("[IAM UI] Respuesta de Edge Function:", result);

			if (result.empleado) {
				const formatted = formatEmpleado(result.empleado);
				empleados = empleados.map(emp => emp.id === editingEmpleadoId ? formatted : emp);
			} else {
				// Recargar lista por si acaso — dni NO va en este select, mismo motivo que fetchEmpleados().
				const { data: reloadData, error: reloadError } = await supabase
					.from('empleados')
					.select(`
						id, nombre, telefono, correo, rol_id, auth_user_id, password_configurado,
						fecha_ingreso, salario, horas, periodo, nivel, area_id,
						roles ( nombre )
					`)
					.order('id');
				if (reloadError) throw reloadError;
				empleados = formatEmpleados(reloadData || []);
			}

			// Nombres/apellidos y su ficha de Personal (completa solo lo vacío; enlaza si aún no la tenía).
			const avisoFicha = await enlazarFichaPersonal(editingEmpleadoId);
			showStatus('success', `Empleado '${payload.nombre}' actualizado correctamente.`);
			if (avisoFicha && avisoFicha.startsWith('Se creó')) toast.info(avisoFicha);
			isModalOpen = false;
			resetForm();
		} catch (error: any) {
			console.error("[IAM UI Error] Excepcion en actualizarEmpleado():", error);
			modalError = error.message;
		} finally {
			isSaving = false;
		}
	}

	// A pedido del usuario: "Eliminar" (que hoy llamaba a un `deleteUser` sin importar — ReferenceError
	// en tiempo real) se reemplaza por "Dar de baja", reversible y sin contraseña — mismo patrón que
	// el resto de los módulos (ver skill dar-de-baja-pattern). El borrado PERMANENTE de verdad
	// (deleteUser, que sí borra la cuenta de Auth y el registro) se mueve a la sección "Eliminados"
	// (solo-admin), siempre con contraseña.
	let confirmDarDeBajaOpen = $state(false);
	let empleadoParaDarDeBaja = $state<{ id: number; nombre: string; authUserId: string } | null>(null);

	function handleDarDeBaja(id: number, nombre: string) {
		const emp = empleados.find((e) => e.id === id);
		if (!emp?.auth_user_id) {
			toast.error('No se encontró auth_user_id para este empleado.');
			return;
		}
		empleadoParaDarDeBaja = { id, nombre, authUserId: emp.auth_user_id };
		confirmDarDeBajaOpen = true;
	}
	function closeConfirmDarDeBaja() {
		confirmDarDeBajaOpen = false;
		empleadoParaDarDeBaja = null;
	}
	async function confirmarDarDeBaja() {
		if (!empleadoParaDarDeBaja) return;
		try {
			const data = await darDeBajaEmpleado(empleadoParaDarDeBaja.authUserId);
			if (!data?.success) throw new Error(data?.error || 'No se pudo dar de baja al empleado.');
			toast.success(`Empleado "${empleadoParaDarDeBaja.nombre}" dado de baja correctamente.`);
			await fetchEmpleados();
		} catch (err: any) {
			toast.error(`No se pudo dar de baja al empleado. ${describeError(err)}`);
		} finally {
			closeConfirmDarDeBaja();
		}
	}

	// ── Sección "Eliminados" (solo-admin): restaurar (sin contraseña) y borrado permanente (SIEMPRE
	// con contraseña de admin, sin excepción). ──

	let confirmRestaurarOpen = $state(false);
	let empleadoParaRestaurar = $state<{ id: number; nombre: string; authUserId: string } | null>(null);

	function handleRestaurar(id: number, nombre: string) {
		const emp = empleados.find((e) => e.id === id);
		if (!emp?.auth_user_id) {
			toast.error('No se encontró auth_user_id para este empleado.');
			return;
		}
		empleadoParaRestaurar = { id, nombre, authUserId: emp.auth_user_id };
		confirmRestaurarOpen = true;
	}
	function closeConfirmRestaurar() {
		confirmRestaurarOpen = false;
		empleadoParaRestaurar = null;
	}
	async function confirmarRestaurar() {
		if (!empleadoParaRestaurar) return;
		try {
			const data = await restaurarEmpleado(empleadoParaRestaurar.authUserId);
			if (!data?.success) throw new Error(data?.error || 'No se pudo restaurar al empleado.');
			toast.success(`Empleado "${empleadoParaRestaurar.nombre}" restaurado correctamente.`);
			await fetchEmpleados();
		} catch (err: any) {
			toast.error(`No se pudo restaurar al empleado. ${describeError(err)}`);
		} finally {
			closeConfirmRestaurar();
		}
	}

	let confirmEliminarPermanenteOpen = $state(false);
	let empleadoParaEliminarPermanente = $state<{ id: number; nombre: string; authUserId: string } | null>(null);
	let eliminandoPermanente = $state(false);

	function handleEliminarPermanente(id: number, nombre: string) {
		const emp = empleados.find((e) => e.id === id);
		if (!emp?.auth_user_id) {
			toast.error('No se encontró auth_user_id para este empleado.');
			return;
		}
		empleadoParaEliminarPermanente = { id, nombre, authUserId: emp.auth_user_id };
		confirmEliminarPermanenteOpen = true;
	}
	function closeConfirmEliminarPermanente() {
		if (eliminandoPermanente) return;
		confirmEliminarPermanenteOpen = false;
		empleadoParaEliminarPermanente = null;
	}

	/** Igual patrón que el borrado masivo de Transacciones: verifyAdminCredentials re-autentica de
	 * verdad contra Supabase Auth antes de ejecutar deleteUser (borra la cuenta de Auth Y el registro
	 * de `empleados`, vía la Edge Function). */
	async function confirmarEliminarPermanente(email: string, password: string) {
		if (!empleadoParaEliminarPermanente) return;
		const verificacion = await verifyAdminCredentials(email, password);
		if (!verificacion.success) throw new Error(verificacion.message);

		eliminandoPermanente = true;
		try {
			const data = await deleteUser(empleadoParaEliminarPermanente.authUserId);
			if (!data?.success) throw new Error(data?.error || 'No se pudo eliminar el empleado.');
			toast.success(`Empleado "${empleadoParaEliminarPermanente.nombre}" eliminado permanentemente.`);
			confirmEliminarPermanenteOpen = false;
			empleadoParaEliminarPermanente = null;
			await fetchEmpleados();
		} finally {
			eliminandoPermanente = false;
		}
	}

	// ── "Asignar contraseña" (solo admin, a pedido del usuario 10/12/2026) ──
	// Para cuando el trabajador no recibe el correo con el código de "Crea tu contraseña" (límites del
	// servicio de correo de Supabase). Paso 1: el admin escribe la contraseña nueva; paso 2: confirma con
	// SU correo y contraseña (AdminConfirmModal + verifyAdminCredentials). Todo por la Edge Function
	// user-admin (fetch estándar): igual en navegador, Tauri Windows y Tauri Android.
	let asignarPassOpen = $state(false);
	let asignarPassConfirmOpen = $state(false);
	let empleadoParaPass = $state<{ id: number; nombre: string; authUserId: string } | null>(null);
	let passNueva = $state('');
	let passConfirmar = $state('');
	let passVisible = $state(false);
	let passError = $state('');

	function handleAsignarPassword(emp: Empleado) {
		if (!emp.auth_user_id) {
			toast.error('Este empleado todavía no tiene cuenta de acceso (Sin vincular).');
			return;
		}
		empleadoParaPass = { id: emp.id, nombre: emp.nombre, authUserId: emp.auth_user_id };
		passNueva = '';
		passConfirmar = '';
		passVisible = false;
		passError = '';
		asignarPassOpen = true;
	}
	function cerrarAsignarPassword() {
		asignarPassOpen = false;
		asignarPassConfirmOpen = false;
		empleadoParaPass = null;
		passNueva = '';
		passConfirmar = '';
	}
	function continuarAsignarPassword(e: Event) {
		e.preventDefault();
		passError = '';
		if (passNueva.length < 6) {
			passError = 'La contraseña debe tener al menos 6 caracteres.';
			return;
		}
		if (passNueva !== passConfirmar) {
			passError = 'Las contraseñas no coinciden.';
			return;
		}
		asignarPassOpen = false;
		asignarPassConfirmOpen = true;
	}
	async function confirmarAsignarPassword(email: string, password: string) {
		if (!empleadoParaPass) return;
		const verificacion = await verifyAdminCredentials(email, password);
		if (!verificacion.success) throw new Error(verificacion.message);
		const data = await resetPassword(empleadoParaPass.authUserId, passNueva);
		if (!data?.success) throw new Error(data?.error || 'No se pudo asignar la contraseña.');
		// Ya puede entrar con esa contraseña: la cuenta deja de estar "Pendiente de activación".
		try {
			await confirmActivation(empleadoParaPass.authUserId);
		} catch (err) {
			console.warn('[IAM] Contraseña asignada, pero no se pudo marcar la cuenta como activada:', err);
		}
		toast.success(`Contraseña asignada a "${empleadoParaPass.nombre}". Ya puede iniciar sesión con su correo y esa contraseña.`);
		cerrarAsignarPassword();
		await fetchEmpleados();
	}

	function resetForm() {
		nuevosNombres = '';
		nuevosApellidos = '';
		nuevoCorreo = '';
		nuevoTelefono = '';
		nuevoRolId = null;
		nuevoAreaId = null;
		nuevaFechaIngreso = new Date().toISOString().split('T')[0];
		nuevoSalario = 0;
		nuevasHoras = 0;
		nuevoPeriodo = 'Mensual';
		nuevoNivel = '';
		nuevoDni = '';
		modalError = '';
		editingEmpleadoId = null;
	}
</script>

<svelte:head>
	<title>Control de Accesos (IAM) | Construni ERP</title>
</svelte:head>

<div class="mb-6">
	<div class="text-xs text-slate-500 mb-2">Configuracion &nbsp;>&nbsp; Control de Accesos (IAM)</div>
	<div class="flex justify-between items-center">
		<div>
			<h2 class="text-2xl font-semibold text-brand-marine">{verEliminados ? 'Empleados eliminados' : 'Gestion de Personal y Roles'}</h2>
			<p class="text-sm text-slate-500 mt-1">
				{verEliminados
					? 'Empleados dados de baja — restauralos o elimínalos de la base de datos permanentemente.'
					: 'Administra los accesos, roles y números de contacto del equipo de trabajo.'}
			</p>
		</div>
		<div class="flex items-center gap-3">
			{#if puedeVerEliminados()}
				<button
					onclick={toggleVerEliminados}
					class={`px-4 py-2 rounded-xl font-medium text-sm transition-colors shadow-sm flex items-center gap-2 ${verEliminados ? 'bg-slate-800 text-white hover:bg-slate-900' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}
				>
					<i class={`fas ${verEliminados ? 'fa-arrow-left' : 'fa-trash-can'}`}></i>
					{verEliminados ? 'Volver' : 'Ver eliminados'}
				</button>
			{/if}
			{#if !verEliminados}
				<button
					onclick={() => isModalOpen = true}
					class="hidden md:flex px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-medium shadow-md shadow-blue-600/10 active:scale-[0.98] transition-all items-center gap-2"
				>
					<i class="fas fa-user-plus"></i> Nuevo Empleado
				</button>
			{/if}
		</div>
	</div>
</div>

{#if statusMessage.text}
	<div class="p-3 mb-6 rounded-lg text-sm font-medium flex items-center gap-2 {statusMessage.type === 'success' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'} transition-all">
		<i class="fas {statusMessage.type === 'success' ? 'fa-check-circle' : 'fa-exclamation-triangle'}"></i>
		{statusMessage.text}
	</div>
{/if}

<div class="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
	{#if isLoading}
		<div class="p-8 flex justify-center text-blue-600 text-2xl">
			<i class="fas fa-spinner fa-spin"></i>
		</div>
	{:else}
		<div class="overflow-x-auto">
			<ResponsiveDataView items={empleados} keyField="id" emptyMessage="No hay empleados registrados o no tienes permiso para verlos." columns={[
				{ label: 'Personal' },
				{ label: 'Contacto' },
				{ label: 'Estado Cuenta' },
				{ label: 'Rol Asignado' },
				{ label: 'Acciones', align: 'center' }
			]}>
				{#snippet row(emp)}
					<td class="p-4">
						<div class="flex items-center gap-3">
							<div class="w-10 h-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold">
								{emp.nombre.charAt(0).toUpperCase()}
							</div>
							<div>
								<div class="font-bold text-slate-800">{emp.nombre}</div>
								<div class="text-[10px] text-slate-400 capitalize">
									<!-- @ts-ignore -->
									{emp.roles?.nombre || 'Sin Rol'}
								</div>
							</div>
						</div>
					</td>
					<td class="p-4">
						<div class="flex flex-col gap-1">
							{#if emp.telefono}
								<div class="flex items-center gap-2 text-slate-600 text-sm">
									<i class="fas fa-phone-alt text-slate-400 text-xs w-3"></i>
									{emp.telefono}
								</div>
							{/if}
							{#if emp.correo}
								<div class="flex items-center gap-2 text-slate-500 text-xs">
									<i class="fas fa-envelope text-slate-400 text-xs w-3"></i>
									{emp.correo}
								</div>
							{/if}
							{#if !emp.telefono && !emp.correo}
								<span class="text-slate-400 italic text-xs">No registrado</span>
							{/if}
						</div>
					</td>
					<td class="p-4">
						{#if emp.auth_user_id && emp.passwordConfigurado}
							<span class="px-2 py-1 bg-green-100 text-green-700 rounded text-xs font-semibold"><i class="fas fa-link"></i> Vinculada</span>
						{:else if emp.auth_user_id}
							<span class="px-2 py-1 bg-amber-100 text-amber-700 rounded text-xs font-semibold" title="Ya se creó su acceso pero todavía no completó 'Configura tu acceso' (código OTP + su contraseña)"><i class="fas fa-clock"></i> Pendiente de activación</span>
						{:else}
							<span class="px-2 py-1 bg-orange-100 text-orange-700 rounded text-xs font-semibold"><i class="fas fa-unlink"></i> Sin vincular</span>
						{/if}
					</td>
					<td class="p-4 capitalize font-medium text-slate-700">
						{#if emp.roles?.nombre}
							<span class="px-2.5 py-1 bg-blue-50 text-blue-700 rounded-lg text-xs font-semibold border border-blue-100">
								{emp.roles.nombre}
							</span>
						{:else}
							<span class="px-2.5 py-1 bg-slate-50 text-slate-400 rounded-lg text-xs font-medium border border-slate-100 italic">
								Sin Rol
							</span>
						{/if}
					</td>
					<td class="p-4 text-center whitespace-nowrap">
						<div class="flex items-center justify-center gap-2">
							{#if verEliminados}
								<button
									onclick={() => handleRestaurar(emp.id, emp.nombre)}
									class="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-semibold shadow-xs active:scale-[0.97] transition-all flex items-center gap-1.5 cursor-pointer"
									title="Restaurar empleado"
								>
									<i class="fas fa-rotate-left text-[10px]"></i>
									<span>Restaurar</span>
								</button>
								<button
									onclick={() => handleEliminarPermanente(emp.id, emp.nombre)}
									class="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-semibold shadow-xs active:scale-[0.97] transition-all flex items-center gap-1.5 cursor-pointer"
									title="Eliminar permanentemente"
								>
									<i class="fas fa-trash-alt text-[10px]"></i>
									<span>Eliminar</span>
								</button>
							{:else}
								<button
									onclick={() => prepararEdicion(emp)}
									class="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 hover:text-blue-800 border border-blue-200 rounded-xl text-xs font-semibold shadow-xs active:scale-[0.97] transition-all flex items-center gap-1.5 cursor-pointer"
									title="Editar empleado"
								>
									<i class="fas fa-edit text-[10px]"></i>
									<span>Editar</span>
								</button>
								{#if isAdmin() && emp.auth_user_id}
									<button
										onclick={() => handleAsignarPassword(emp)}
										class="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-xl text-xs font-semibold shadow-xs active:scale-[0.97] transition-all flex items-center gap-1.5 cursor-pointer"
										title="Asignar contraseña (si no le llega el correo con el código)"
									>
										<i class="fas fa-key text-[10px]"></i>
										<span>Asignar contraseña</span>
									</button>
								{/if}
								<button
									onclick={() => handleDarDeBaja(emp.id, emp.nombre)}
									class="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 hover:bg-rose-800 border border-rose-200 rounded-xl text-xs font-semibold shadow-xs active:scale-[0.97] transition-all flex items-center gap-1.5 cursor-pointer"
									title="Dar de baja"
								>
									<i class="fas fa-trash-alt text-[10px]"></i>
									<span>Dar de baja</span>
								</button>
							{/if}
						</div>
					</td>
				{/snippet}
				{#snippet card(emp)}
					<div class="flex items-start justify-between gap-3 mb-3">
						<div class="flex items-center gap-3 min-w-0">
							<div class="w-10 h-10 shrink-0 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold">
								{emp.nombre.charAt(0).toUpperCase()}
							</div>
							<div class="min-w-0">
								<div class="font-bold text-slate-800 truncate">{emp.nombre}</div>
								{#if emp.roles?.nombre}
									<span class="inline-block mt-1 px-2 py-0.5 bg-blue-50 text-blue-700 rounded text-[10px] font-semibold border border-blue-100 capitalize">{emp.roles.nombre}</span>
								{:else}
									<span class="inline-block mt-1 px-2 py-0.5 bg-slate-50 text-slate-400 rounded text-[10px] font-medium border border-slate-100 italic">Sin Rol</span>
								{/if}
							</div>
						</div>
						{#if emp.auth_user_id && emp.passwordConfigurado}
							<span class="shrink-0 px-2 py-1 bg-green-100 text-green-700 rounded text-[10px] font-semibold"><i class="fas fa-link"></i> Vinculada</span>
						{:else if emp.auth_user_id}
							<span class="shrink-0 px-2 py-1 bg-amber-100 text-amber-700 rounded text-[10px] font-semibold" title="Ya se creó su acceso pero todavía no completó 'Configura tu acceso'"><i class="fas fa-clock"></i> Pendiente</span>
						{:else}
							<span class="shrink-0 px-2 py-1 bg-orange-100 text-orange-700 rounded text-[10px] font-semibold"><i class="fas fa-unlink"></i> Sin vincular</span>
						{/if}
					</div>
					<div class="flex flex-col gap-1 mb-3">
						{#if emp.telefono}
							<div class="flex items-center gap-2 text-slate-600 text-sm">
								<i class="fas fa-phone-alt text-slate-400 text-xs w-3"></i>
								{emp.telefono}
							</div>
						{/if}
						{#if emp.correo}
							<div class="flex items-center gap-2 text-slate-500 text-xs">
								<i class="fas fa-envelope text-slate-400 text-xs w-3"></i>
								{emp.correo}
							</div>
						{/if}
						{#if !emp.telefono && !emp.correo}
							<span class="text-slate-400 italic text-xs">No registrado</span>
						{/if}
					</div>
					<div class="flex items-center gap-2 pt-2 border-t border-slate-100">
						{#if verEliminados}
							<button
								onclick={() => handleRestaurar(emp.id, emp.nombre)}
								class="flex-1 h-10 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center gap-2 text-xs font-semibold active:bg-emerald-100"
							>
								<i class="fas fa-rotate-left text-[10px]"></i> Restaurar
							</button>
							<button
								onclick={() => handleEliminarPermanente(emp.id, emp.nombre)}
								class="flex-1 h-10 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center gap-2 text-xs font-semibold active:bg-rose-100"
							>
								<i class="fas fa-trash-alt text-[10px]"></i> Eliminar
							</button>
						{:else}
							<button
								onclick={() => prepararEdicion(emp)}
								class="flex-1 h-10 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center gap-2 text-xs font-semibold active:bg-blue-100"
							>
								<i class="fas fa-edit text-[10px]"></i> Editar
							</button>
							{#if isAdmin() && emp.auth_user_id}
								<button
									onclick={() => handleAsignarPassword(emp)}
									class="flex-1 h-10 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center gap-2 text-xs font-semibold active:bg-amber-100"
								>
									<i class="fas fa-key text-[10px]"></i> Contraseña
								</button>
							{/if}
							<button
								onclick={() => handleDarDeBaja(emp.id, emp.nombre)}
								class="flex-1 h-10 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center gap-2 text-xs font-semibold active:bg-rose-100"
							>
								<i class="fas fa-trash-alt text-[10px]"></i> Dar de baja
							</button>
						{/if}
					</div>
				{/snippet}
			</ResponsiveDataView>
		</div>
	{/if}
</div>

{#if isModalOpen}
	<div class="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 transition-all duration-300">
		<div class="bg-white rounded-3xl shadow-2xl border border-slate-100 max-w-2xl w-full overflow-hidden flex flex-col max-h-[90vh] scale-100 transition-transform duration-300">
			<!-- Header -->
			<div class="bg-slate-50 border-b border-slate-100 px-6 py-4 flex items-center justify-between">
				<div class="flex items-center gap-2">
					<div class="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center">
						<i class="fas {editingEmpleadoId ? 'fa-user-edit' : 'fa-user-plus'} text-sm"></i>
					</div>
					<h3 class="font-bold text-slate-800 text-base">{editingEmpleadoId ? 'Editar Empleado' : 'Registrar Nuevo Empleado'}</h3>
				</div>
				<button onclick={() => { isModalOpen = false; resetForm(); }} class="text-slate-400 hover:text-slate-600 text-lg p-1">
					<i class="fas fa-times"></i>
				</button>
			</div>
			
			<!-- Content -->
			<form onsubmit={(e) => { e.preventDefault(); if (editingEmpleadoId) { actualizarEmpleado(); } else { agregarEmpleado(); } }} class="flex-1 overflow-y-auto p-6 space-y-6">
				{#if modalError}
					<div class="p-4 rounded-2xl bg-rose-50 border border-rose-100 text-sm text-rose-800 flex items-start gap-3 transition-all duration-300">
						<i class="fas fa-exclamation-circle mt-0.5 text-rose-500 text-base flex-shrink-0"></i>
						<div class="flex-1">
							<div class="font-semibold text-rose-900">No se pudo guardar el empleado</div>
							<div class="text-xs text-rose-700 mt-1">{modalError}</div>
						</div>
						<button type="button" onclick={() => { modalError = ''; }} class="text-rose-400 hover:text-rose-600 transition-colors p-1" title="Cerrar advertencia">
							<i class="fas fa-times"></i>
						</button>
					</div>
				{/if}

				<!-- Section 1: Personal Info -->
				<div>
					<h4 class="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Informacion Personal</h4>
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
						<div>
							<label class="block text-xs font-semibold text-[#0f3b5e] mb-1">Nombres *</label>
							<input type="text" bind:value={nuevosNombres} oninput={onInputChange} placeholder="Ej. Romina Fiorella" required class="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:bg-white outline-none transition-all text-sm" />
						</div>
						<div>
							<label class="block text-xs font-semibold text-[#0f3b5e] mb-1">Apellidos *</label>
							<input type="text" bind:value={nuevosApellidos} oninput={onInputChange} placeholder="Ej. Casallo Echegaray" required class="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:bg-white outline-none transition-all text-sm" />
						</div>
						<div>
							<label class="block text-xs font-semibold text-[#0f3b5e] mb-1">Teléfono</label>
							<input type="text" bind:value={nuevoTelefono} oninput={onInputChange} placeholder="987654321" class="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:bg-white outline-none transition-all text-sm" />
						</div>
						<div>
							<label for="emp-dni" class="block text-xs font-semibold text-[#0f3b5e] mb-1">
								DNI
								<span class="font-normal text-slate-400">(para el Recibo de Pago en efectivo)</span>
							</label>
							<input id="emp-dni" type="text" bind:value={nuevoDni} oninput={onInputChange} placeholder="12345678" class="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:bg-white outline-none transition-all text-sm" />
						</div>
					</div>
					<div class="mt-4">
						<label class="block text-xs font-semibold text-[#0f3b5e] mb-1">
							Correo Electronico * 
							{#if editingEmpleadoId}
								<span class="font-normal text-slate-400">(se actualizará el acceso del empleado)</span>
							{:else}
								<span class="font-normal text-slate-400">(se usará para el acceso al sistema)</span>
							{/if}
						</label>
						<div class="relative">
							<i class="fas fa-envelope absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
							<input type="email" bind:value={nuevoCorreo} oninput={onInputChange} placeholder="empleado@empresa.com" required class="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:bg-white outline-none transition-all text-sm disabled:opacity-60 disabled:cursor-not-allowed" />
						</div>
					</div>
				</div>
				
				<!-- Section 2: Roles -->
				<div>
					<h4 class="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Asignacion de Roles</h4>
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
						<div>
							<label class="block text-xs font-semibold text-[#0f3b5e] mb-1">Rol de Acceso</label>
							<SelectConSaldo
								value={nuevoRolId === null ? '' : String(nuevoRolId)}
								options={[{ value: '', label: 'Sin Rol / Acceso Restringido' }, ...roles.map((rol) => ({ value: String(rol.id), label: rol.nombre }))]}
								placeholder="Sin Rol / Acceso Restringido"
								onchange={(v) => { nuevoRolId = v === '' ? null : Number(v); onInputChange(); }}
							/>
						</div>
						<div>
							<label class="block text-xs font-semibold text-[#0f3b5e] mb-1">Área / Departamento</label>
							<SelectConSaldo
								value={nuevoAreaId === null ? '' : String(nuevoAreaId)}
								options={opcionesArea}
								placeholder="Sin Área Asignada"
								onchange={(v) => { nuevoAreaId = v === '' ? null : Number(v); onInputChange(); }}
							/>
						</div>
					</div>
				</div>

				<!-- Section 3: Labor Details -->
				<div>
					<h4 class="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Detalles Laborales</h4>
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
						<div>
							<label class="block text-xs font-semibold text-[#0f3b5e] mb-1">Fecha de Ingreso *</label>
							<input type="date" bind:value={nuevaFechaIngreso} onchange={onInputChange} required class="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:bg-white outline-none transition-all text-sm" />
						</div>
						<div>
							<label class="block text-xs font-semibold text-[#0f3b5e] mb-1">Nivel Laboral</label>
							<input type="text" bind:value={nuevoNivel} oninput={onInputChange} placeholder="Junior, Senior, Practicante..." class="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:bg-white outline-none transition-all text-sm" />
						</div>
					</div>
				</div>

				<!-- Section 4: Auto Auth Info -->
				{#if !editingEmpleadoId}
					<div class="bg-blue-50 border border-blue-100 rounded-2xl p-4">
						<div class="flex items-start gap-3">
							<div class="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center flex-shrink-0 mt-0.5">
								<i class="fas fa-magic text-sm"></i>
							</div>
							<div>
								<p class="text-sm font-semibold text-blue-800">Cuenta de acceso automática</p>
								<p class="text-xs text-blue-600 mt-1">Al guardar, se creará automáticamente un usuario en Supabase Auth con el correo ingresado. El empleado podrá iniciar sesion con ese correo y establecer su contraseña.</p>
							</div>
						</div>
					</div>
				{/if}
				
				<!-- Footer / Buttons -->
				<div class="pt-4 border-t border-slate-100 flex justify-end gap-3">
					<button type="button" onclick={() => { isModalOpen = false; resetForm(); }} class="px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl hover:bg-slate-200 text-sm font-medium transition-colors">
						Cancelar
					</button>
					<button type="submit" disabled={isSaving} class="px-5 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 text-sm font-medium shadow-md shadow-blue-600/10 disabled:opacity-70 flex items-center gap-2 transition-colors">
						{#if isSaving}
							<i class="fas fa-spinner fa-spin"></i> Guardando...
						{:else}
							<i class="fas fa-save"></i> {editingEmpleadoId ? 'Actualizar Empleado' : 'Guardar Empleado'}
						{/if}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}

<ConfirmModal
	open={confirmDarDeBajaOpen}
	title="Dar de baja al empleado"
	message={empleadoParaDarDeBaja ? `¿Dar de baja al empleado "${empleadoParaDarDeBaja.nombre}"? Se bloqueará su acceso al ERP y quedará marcado como inactivo.` : ''}
	confirmLabel="Dar de baja"
	onConfirm={confirmarDarDeBaja}
	onClose={closeConfirmDarDeBaja}
/>

<ConfirmModal
	open={confirmRestaurarOpen}
	title="Restaurar empleado"
	danger={false}
	message={empleadoParaRestaurar ? `¿Restaurar al empleado "${empleadoParaRestaurar.nombre}"? Recuperará su acceso al ERP.` : ''}
	confirmLabel="Restaurar"
	onConfirm={confirmarRestaurar}
	onClose={closeConfirmRestaurar}
/>

{#if asignarPassOpen && empleadoParaPass}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-label="Asignar contraseña">
		<form onsubmit={continuarAsignarPassword} class="w-full max-w-md rounded-2xl bg-white shadow-2xl">
			<div class="flex items-center justify-between px-5 py-4 border-b border-slate-100">
				<h2 class="text-lg font-bold text-[#0f3b5e]"><i class="fas fa-key mr-2 text-amber-600"></i>Asignar contraseña</h2>
				<button type="button" onclick={cerrarAsignarPassword} class="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Cerrar"><i class="fas fa-times"></i></button>
			</div>
			<div class="px-5 py-4 space-y-3">
				<p class="text-sm text-slate-600">Nueva contraseña para <b class="text-slate-800">{empleadoParaPass.nombre}</b>. Entrará con su correo y esta contraseña; después puede cambiarla con «¿Olvidaste tu contraseña?».</p>
				<div>
					<label for="asignar-pass" class="block text-sm font-semibold text-[#0f3b5e] mb-1">Nueva contraseña</label>
					<div class="relative">
						<input id="asignar-pass" type={passVisible ? 'text' : 'password'} bind:value={passNueva} autocomplete="new-password" minlength="6" required class="w-full h-10 pl-3 pr-10 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
						<button type="button" onclick={() => (passVisible = !passVisible)} class="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400" aria-label={passVisible ? 'Ocultar contraseña' : 'Mostrar contraseña'}><i class={`fas ${passVisible ? 'fa-eye-slash' : 'fa-eye'}`}></i></button>
					</div>
					<p class="mt-1 text-xs text-slate-400">Mínimo 6 caracteres.</p>
				</div>
				<div>
					<label for="asignar-pass2" class="block text-sm font-semibold text-[#0f3b5e] mb-1">Confirmar contraseña</label>
					<input id="asignar-pass2" type={passVisible ? 'text' : 'password'} bind:value={passConfirmar} autocomplete="new-password" required class="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-200" />
				</div>
				{#if passError}<p class="p-2 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-700">{passError}</p>{/if}
			</div>
			<div class="flex justify-end gap-2 px-5 py-3 border-t border-slate-100">
				<button type="button" onclick={cerrarAsignarPassword} class="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
				<button type="submit" class="px-4 py-2 rounded-lg bg-[#0f3b5e] text-sm font-semibold text-white hover:bg-[#0c304d]">Continuar</button>
			</div>
		</form>
	</div>
{/if}

<AdminConfirmModal
	open={asignarPassConfirmOpen}
	title="Confirmar nueva contraseña"
	message={empleadoParaPass ? `Vas a cambiar la contraseña de acceso de "${empleadoParaPass.nombre}". Ingresa el correo y la contraseña de un administrador para continuar.` : ''}
	confirmLabel="Asignar contraseña"
	onConfirm={confirmarAsignarPassword}
	onClose={cerrarAsignarPassword}
/>

<AdminConfirmModal
	open={confirmEliminarPermanenteOpen}
	title="Eliminar empleado permanentemente"
	message={empleadoParaEliminarPermanente ? `Vas a eliminar PERMANENTEMENTE al empleado "${empleadoParaEliminarPermanente.nombre}" — se borra su registro Y su cuenta de acceso (Supabase Auth). Esta acción no se puede deshacer. Ingresa el correo y la contraseña de un administrador para continuar.` : ''}
	confirmLabel="Eliminar permanentemente"
	onConfirm={confirmarEliminarPermanente}
	onClose={closeConfirmEliminarPermanente}
/>
