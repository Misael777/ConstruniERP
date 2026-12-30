<script lang="ts">
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { confirmar } from '$lib/stores/confirmDialog.svelte';
	import { describeError } from '$lib/shared/describeError';

	type Rol = { id: number; nombre: string; descripcion: string };
	type Permiso = { id: number; nombre: string; descripcion: string };

	let roles = $state<Rol[]>([]);
	let permisos = $state<Permiso[]>([]);
	let rolesPermisos = $state<{ rol_id: number; permiso_id: number }[]>([]);
	let isLoading = $state(true);

	// Configuración de la matriz agrupada
	const modulesConfig = [
		{
			id: 'dashboard', name: 'Dashboard', icon: 'fas fa-home', colorClass: 'text-purple-600 bg-purple-50 border-purple-100',
			submodules: [{ key: 'ver_dashboard', label: 'Landing / Anuncios Corporativos' }]
		},
		{
			id: 'comercial', name: 'Comercial', icon: 'fas fa-shopping-cart', colorClass: 'text-emerald-600 bg-emerald-50 border-emerald-100',
			submodules: [
				{ key: 'ver_comercial', label: 'General Comercial' },
				{ key: 'ver_comercial_preventa', label: 'Pre-Venta' },
				{ key: 'ver_comercial_ventas', label: 'Ventas' },
				{ key: 'ver_comercial_clientes', label: 'Clientes' }
			]
		},
		{
			id: 'proyectos', name: 'Proyectos', icon: 'fas fa-hard-hat', colorClass: 'text-orange-600 bg-orange-50 border-orange-100',
			submodules: [
				{ key: 'ver_proyectos', label: 'General Proyectos' },
				{ key: 'ver_proyectos_dashboard', label: 'Dashboard Proyectos' },
				{ key: 'ver_proyectos_gestion', label: 'Gestión de Proyectos' },
				{ key: 'ver_proyectos_partidas', label: 'Partidas y Plantillas' },
				{ key: 'ver_proyectos_consultoria', label: 'Consultoría' },
				{ key: 'ver_proyectos_obra', label: 'Obra' },
				{ key: 'ver_proyectos_catalogo', label: 'Catálogo' },
				{ key: 'ver_proyectos_reuniones', label: 'Reuniones, acuerdos y mejoras' }
			]
		},
		{
			id: 'finanzas', name: 'Finanzas', icon: 'fas fa-dollar-sign', colorClass: 'text-blue-600 bg-blue-50 border-blue-100',
			submodules: [
				{ key: 'ver_finanzas', label: 'General Finanzas' },
				{ key: 'ver_finanzas_dashboard', label: 'Control Financiero' },
				// 31/12/2026: migración 20261231100000_fin_planificacion_base.sql.
				{ key: 'ver_finanzas_planificacion', label: 'Planificación Financiera (ver deudas, gastos, inversiones, liquidez, metas y proyecciones)' },
				{ key: 'editar_finanzas_planificacion', label: 'Planificación Financiera: registrar, editar, generar cuotas y dar de baja' },
				{ key: 'ver_finanzas_centros_costos', label: 'Centros de Costos' },
				{ key: 'ver_finanzas_cuentas_pendientes', label: 'Cuentas Pendientes' },
				{ key: 'ver_finanzas_facturacion', label: 'Facturación' },
				{ key: 'ver_finanzas_transacciones', label: 'Transacciones' },
				{ key: 'ver_finanzas_cuentas_bancarias', label: 'Cuentas Bancarias' },
				{ key: 'ver_comercial_proveedores', label: 'Proveedores' }
			]
		},
		{
			id: 'recursos_humanos', name: 'Recursos Humanos', icon: 'fas fa-users', colorClass: 'text-pink-600 bg-pink-50 border-pink-100',
			submodules: [
				{ key: 'ver_empleados', label: 'Empleados' },
				// Ticket #143: los permisos de Personal y Asistencia existían pero no estaban en la matriz.
				{ key: 'ver_rrhh', label: 'General Recursos Humanos' },
				{ key: 'ver_rrhh_dashboard', label: 'Dashboard (en construcción)' },
				{ key: 'ver_rrhh_personal', label: 'Personal (fichas de trabajadores)' },
				{ key: 'ver_rrhh_asistencia', label: 'Asistencia (entrar al módulo)' },
				{ key: 'ver_rrhh_huelleros', label: 'Huelleros' },
				{ key: 'ver_rrhh_horarios', label: 'Horarios' },
				// 17/12/2026: submódulos nuevos de Recursos Humanos (migración 20261217100000_permisos_recursos_humanos.sql).
				{ key: 'ver_rrhh_subcontratistas', label: 'Subcontratistas (ver y registrar fichas, contratos, valorizaciones e incidencias)' },
				{ key: 'aprobar_subcontratistas', label: 'Subcontratistas: aprobar u observar valorizaciones, registrar o anular pagos y eliminarlas' },
				{ key: 'ver_rrhh_contratos', label: 'Contratos de empleados (ver, registrar, firmar y renovar)' },
				{ key: 'ver_rrhh_evaluaciones', label: 'Evaluaciones (ver y registrar evaluaciones)' },
				{ key: 'aprobar_evaluaciones', label: 'Evaluaciones y Desempeño: revisar y aprobar (RR. HH.), evaluar a cualquiera y editar competencias, KPIs y pesos' },
				{ key: 'ver_rrhh_bonos', label: 'Bonos e Incentivos (ver y solicitar bonos)' },
				{ key: 'aprobar_bonos', label: 'Bonos e Incentivos: aprobar o rechazar, registrar pagos y administrar programas' },
				{ key: 'ver_rrhh_formacion', label: 'Formación (cursos, rutas de capacitación, asignaciones y avance)' },
				{ key: 'ver_rrhh_desempeno', label: 'Desempeño (ver las notas del personal y evaluar a quienes tiene a cargo)' }
			]
		},
		{
			// Pedido de la clienta (12/12/2026): el tareo separado en Ver y Editar por tipo. Solo Ver = lo ve sin cambiar
			// nada; Ver + Editar = edita. Marcar Editar marca Ver solo, y quitar Ver quita Editar (ver togglePermiso).
			id: 'tareo', name: 'Tareo', icon: 'fas fa-calendar-check', colorClass: 'text-orange-600 bg-orange-50 border-orange-100',
			submodules: [
				{ key: 'ver_tareo_obra', label: 'Obra: ver' },
				{ key: 'editar_tareo_obra', label: 'Obra: editar' },
				{ key: 'ver_tareo_consultoria', label: 'Consultoría: ver' },
				{ key: 'editar_tareo_consultoria', label: 'Consultoría: editar' },
				{ key: 'ver_tareo_corporativo', label: 'Corporativo: ver' },
				{ key: 'editar_tareo_corporativo', label: 'Corporativo: editar' },
				{ key: 'aprobar_tareo', label: 'Enviar a Cuentas por Pagar' }
			]
		},
		{
			// Ticket #143 (26/11/2026): quién recibe las Alertas de tareas (ícono ⚠) de cada área. Las que están a cargo de
			// cada persona ("Mis tareas") le llegan siempre.
			id: 'alertas', name: 'Alertas de tareas', icon: 'fas fa-triangle-exclamation', colorClass: 'text-rose-600 bg-rose-50 border-rose-100',
			submodules: [
				{ key: 'ver_alertas_rrhh', label: 'Alertas de Recursos Humanos' },
				{ key: 'ver_alertas_proyectos', label: 'Alertas de Proyectos' },
				{ key: 'ver_alertas_finanzas', label: 'Alertas de Finanzas' }
			]
		},
		{
			id: 'configuracion', name: 'Configuración', icon: 'fas fa-cog', colorClass: 'text-slate-600 bg-slate-50 border-slate-200',
			submodules: [
				{ key: 'ver_iam', label: 'Control de Accesos' },
				{ key: 'ver_roles_permisos', label: 'Roles y Permisos' },
				// Ticket #97: faltaba en la matriz, así que no había cómo otorgarlo a otro rol que no fuera administrador.
				{ key: 'ver_iam_auditoria', label: 'Auditoría (sesiones, acciones y errores)' },
				// Ticket #98: ver y restaurar registros dados de baja (eliminar permanente sigue pidiendo contraseña de admin).
				{ key: 'ver_eliminados', label: 'Ver eliminados (registros dados de baja)' }
			]
		},
		{
			// Ticket #131: quién aprueba las solicitudes de la campana, por categoría (el administrador aprueba todas).
			id: 'aprobaciones', name: 'Aprobaciones', icon: 'fas fa-check-double', colorClass: 'text-amber-600 bg-amber-50 border-amber-100',
			submodules: [
				{ key: 'aprobar_solicitudes_finanzas', label: 'Aprobar solicitudes de Finanzas' },
				{ key: 'aprobar_solicitudes_ventas', label: 'Aprobar solicitudes de Ventas' },
				{ key: 'aprobar_solicitudes_proyectos', label: 'Aprobar solicitudes de Proyectos' },
				{ key: 'aprobar_solicitudes_comercial', label: 'Aprobar solicitudes de Comercial' }
			]
		},
		{
			id: 'soporte', name: 'Soporte', icon: 'fas fa-life-ring', colorClass: 'text-cyan-600 bg-cyan-50 border-cyan-100',
			submodules: [
				{ key: 'ver_soporte', label: 'General Soporte' },
				{ key: 'ver_soporte_tickets', label: 'Mis Tickets (reportar reclamos/incidencias)' },
				{ key: 'ver_soporte_developer', label: 'Panel Developer (bandeja completa, aprobar/rechazar)' }
			]
		}
	];

	let structuredModules = $derived(
		modulesConfig.map(mod => {
			return {
				...mod,
				submodules: mod.submodules.map(sub => {
					const dbPermiso = permisos.find(p => p.nombre === sub.key);
					return {
						...sub,
						dbId: dbPermiso ? dbPermiso.id : null,
						descripcion: dbPermiso ? dbPermiso.descripcion : ''
					};
				}).filter(sub => sub.dbId !== null)
			};
		}).filter(mod => mod.submodules.length > 0)
	);

	// Estado para modal de Roles
	let isRoleModalOpen = $state(false);
	let isSavingRole = $state(false);
	let editingRoleId = $state<number | null>(null);
	let nuevoRolNombre = $state('');
	let nuevoRolDescripcion = $state('');
	let modalError = $state('');

	// Vista maestro-detalle, solo para móvil (ver bloque `md:hidden` del template): la matriz
	// roles×permisos completa no cabe en una pantalla angosta, así que ahí se elige un rol primero
	// y se muestra un checklist vertical de sus permisos — reutiliza structuredModules/hasPermiso/
	// togglePermiso tal cual, sin lógica duplicada. El desktop (matriz completa) no cambia.
	let selectedRoleId = $state<number | null>(null);
	let selectedRole = $derived(roles.find((r) => r.id === selectedRoleId) ?? null);

	onMount(async () => {
		try {
			const { data: rData } = await supabase.from('roles').select('*').order('id');
			if (rData) roles = rData;

			const { data: pData } = await supabase.from('permisos').select('*').order('id');
			if (pData) permisos = pData;

			const { data: rpData } = await supabase.from('roles_permisos').select('*');
			if (rpData) rolesPermisos = rpData;
		} catch (error) {
			console.error("Error al cargar roles y permisos:", error);
		} finally {
			isLoading = false;
		}
	});

	// ==========================================
	// CRUD DE ROLES
	// ==========================================
	function abrirModalNuevoRol() {
		editingRoleId = null;
		nuevoRolNombre = '';
		nuevoRolDescripcion = '';
		modalError = '';
		isRoleModalOpen = true;
	}

	function abrirModalEditarRol(rol: Rol) {
		editingRoleId = rol.id;
		nuevoRolNombre = rol.nombre;
		nuevoRolDescripcion = rol.descripcion || '';
		modalError = '';
		isRoleModalOpen = true;
	}

	async function guardarRol() {
		if (!nuevoRolNombre.trim()) {
			modalError = "El nombre del rol es obligatorio.";
			return;
		}

		isSavingRole = true;
		modalError = '';

		try {
			const payload = {
				nombre: nuevoRolNombre.trim().toLowerCase(),
				descripcion: nuevoRolDescripcion.trim()
			};

			if (editingRoleId) {
				// Actualizar
				const { data, error } = await supabase
					.from('roles')
					.update(payload)
					.eq('id', editingRoleId)
					.select()
					.single();

				if (error) throw error;
				roles = roles.map(r => r.id === editingRoleId ? data : r);
			} else {
				// Crear
				const { data, error } = await supabase
					.from('roles')
					.insert([payload])
					.select()
					.single();

				if (error) throw error;
				roles = [...roles, data];
			}
			isRoleModalOpen = false;
		} catch (error: any) {
			console.error("Error al guardar rol:", error);
			modalError = error.message || "Error al guardar el rol. Revisa que el nombre no esté duplicado.";
		} finally {
			isSavingRole = false;
		}
	}

	async function eliminarRol(id: number, nombre: string) {
		const ok = await confirmar({ title: 'Eliminar rol', message: `¿Estás seguro de eliminar el rol "${nombre}"? Esta acción afectará a todos los empleados con este rol asignado.`, confirmLabel: 'Eliminar' });
		if (!ok) return;

		try {
			const { error } = await supabase.from('roles').delete().eq('id', id);
			if (error) throw error;
			
			// Actualizar UI localmente
			roles = roles.filter(r => r.id !== id);
			rolesPermisos = rolesPermisos.filter(rp => rp.rol_id !== id);
		} catch (error: any) {
			console.error("Error al eliminar rol:", error);
			toast.error("Error al eliminar el rol: " + describeError(error));
		}
	}

	// ==========================================
	// GESTIÓN DE MATRIZ DE PERMISOS
	// ==========================================
	function hasPermiso(rolId: number, permisoId: number) {
		return rolesPermisos.some(rp => rp.rol_id === rolId && rp.permiso_id === permisoId);
	}

	// Tareo: Editar necesita Ver. Marcar "X: editar" marca también "X: ver"; quitar "X: ver" quita también "X: editar".
	async function togglePermiso(rolId: number, permisoId: number, currentStatus: boolean) {
		await togglePermisoSolo(rolId, permisoId, currentStatus);
		const nombre = permisos.find((p) => p.id === permisoId)?.nombre ?? '';
		const m = /^(ver|editar)_tareo_(obra|consultoria|corporativo)$/.exec(nombre);
		if (!m) return;
		const pareja = permisos.find((p) => p.nombre === `${m[1] === 'ver' ? 'editar' : 'ver'}_tareo_${m[2]}`);
		if (!pareja) return;
		const tienePareja = hasPermiso(rolId, pareja.id);
		const agregando = !currentStatus;
		if (m[1] === 'editar' && agregando && !tienePareja) await togglePermisoSolo(rolId, pareja.id, false);
		if (m[1] === 'ver' && !agregando && tienePareja) await togglePermisoSolo(rolId, pareja.id, true);
	}

	async function togglePermisoSolo(rolId: number, permisoId: number, currentStatus: boolean) {
		const isAdding = !currentStatus;
		try {
			if (isAdding) {
				const { error } = await supabase.from('roles_permisos').insert({ rol_id: rolId, permiso_id: permisoId });
				if (error) throw error;
				rolesPermisos = [...rolesPermisos, { rol_id: rolId, permiso_id: permisoId }];
			} else {
				const { error } = await supabase.from('roles_permisos').delete().match({ rol_id: rolId, permiso_id: permisoId });
				if (error) throw error;
				rolesPermisos = rolesPermisos.filter(rp => !(rp.rol_id === rolId && rp.permiso_id === permisoId));
			}
		} catch (error) {
			console.error("Error al cambiar permiso:", error);
			toast.error(`Error al guardar el permiso. Verifica que seas administrador. ${describeError(error)}`);
		}
	}
</script>

<svelte:head>
	<title>Roles y Permisos | Construni ERP</title>
</svelte:head>

<div class="mb-6">
	<div class="text-xs text-slate-500 mb-2">IAM &nbsp;>&nbsp; Roles y Permisos</div>
	<div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
		<div>
			<h2 class="text-2xl font-semibold text-brand-marine">Matriz de Roles y Accesos</h2>
			<p class="text-sm text-slate-500 mt-1">Crea nuevos roles y administra la visibilidad de los módulos marcando o desmarcando los permisos.</p>
		</div>
		<button 
			onclick={abrirModalNuevoRol}
			class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-medium shadow-md shadow-blue-600/10 active:scale-[0.98] transition-all flex items-center gap-2"
		>
			<i class="fas fa-plus"></i> Crear Nuevo Rol
		</button>
	</div>
</div>

<div class="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden p-6">
	{#if isLoading}
		<div class="flex justify-center text-blue-600 text-2xl py-8">
			<i class="fas fa-spinner fa-spin"></i>
		</div>
	{:else}
		<div class="hidden md:block overflow-x-auto pb-4">
			<table class="w-full text-sm text-left border-collapse min-w-[600px]">
				<thead class="text-xs text-slate-500 bg-slate-50 font-medium uppercase border-b border-slate-200">
					<tr>
						<th class="p-4 border-r border-slate-100 bg-slate-100 sticky left-0 z-10 min-w-[140px]">Módulo</th>
						<th class="p-4 border-r border-slate-100 bg-slate-100 sticky left-[140px] z-10 min-w-[160px]">Submódulo</th>
						<th class="p-4 border-r border-slate-100 bg-slate-100 sticky left-[300px] z-10 min-w-[200px]">Descripción</th>
						{#each roles as rol}
							<th class="p-4 text-center border-r border-slate-100 min-w-[180px] group">
								<div class="font-bold text-slate-800 capitalize text-sm">{rol.nombre}</div>
								<div class="text-[10px] text-slate-400 font-normal truncate mt-0.5 max-w-[140px] mx-auto" title={rol.descripcion}>{rol.descripcion || 'Sin descripción'}</div>
								
								<!-- Botones CRUD explícitos (siempre visibles) -->
								<div class="flex justify-center gap-2 mt-3 opacity-100 transition-opacity">
									<button onclick={() => abrirModalEditarRol(rol)} class="px-2 py-1 text-[11px] rounded bg-slate-100 hover:bg-blue-100 text-slate-600 hover:text-blue-700 font-medium transition-colors border border-slate-200 hover:border-blue-200 flex items-center gap-1" title="Editar Rol">
										<i class="fas fa-edit"></i> Editar
									</button>
									{#if rol.nombre !== 'administrador'}
										<button onclick={() => eliminarRol(rol.id, rol.nombre)} class="px-2 py-1 text-[11px] rounded bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700 font-medium transition-colors border border-slate-200 hover:border-rose-200 flex items-center gap-1" title="Eliminar Rol">
											<i class="fas fa-trash-alt"></i> Borrar
										</button>
									{/if}
								</div>
							</th>
						{/each}
					</tr>
				</thead>
				<tbody class="divide-y divide-slate-100">
					{#each structuredModules as mod}
						{#each mod.submodules as sub, index}
							<tr class="hover:bg-slate-50 transition-colors">
								{#if index === 0}
									<td class="p-4 border-r border-slate-100 align-top sticky left-0 bg-white z-10" rowspan={mod.submodules.length}>
										<div class={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border ${mod.colorClass} font-semibold text-sm`}>
											<i class={mod.icon}></i> {mod.name}
										</div>
									</td>
								{/if}
								<td class="p-4 border-r border-slate-100 sticky left-[140px] bg-white z-10">
									<div class="font-bold text-slate-700">{sub.label}</div>
								</td>
								<td class="p-4 border-r border-slate-100 sticky left-[300px] bg-white z-10">
									<div class="text-xs text-slate-500">{sub.descripcion}</div>
								</td>
								{#each roles as rol}
									{@const isChecked = hasPermiso(rol.id, sub.dbId!)}
									{@const isLockedAdmin = rol.nombre === 'administrador' && isChecked}
									<td class="p-4 text-center border-r border-slate-100 align-middle">
										<label class="flex items-center justify-center cursor-pointer w-full h-full group/chk">
											<div class="relative flex items-center justify-center">
												<input
													type="checkbox"
													checked={isChecked}
													onchange={() => togglePermiso(rol.id, sub.dbId!, isChecked)}
													disabled={isLockedAdmin}
													title={rol.nombre === 'administrador' ? (isChecked ? 'Los administradores siempre tienen este permiso' : 'Falta este permiso para Administrador — actívalo') : ''}
													class={`w-5 h-5 rounded cursor-pointer appearance-none outline-none ring-offset-1 transition-all ${
														isChecked
															? 'bg-blue-600 ring-2 ring-blue-600 border-transparent'
															: 'bg-white border-2 border-slate-300 group-hover/chk:border-blue-400 group-hover/chk:bg-blue-50'
													} ${isLockedAdmin ? 'opacity-70 cursor-not-allowed' : ''}`}
												/>
												{#if isChecked}
													<i class="fas fa-check absolute text-white text-xs pointer-events-none"></i>
												{/if}
											</div>
										</label>
									</td>
								{/each}
							</tr>
						{/each}
					{/each}
				</tbody>
			</table>
		</div>

		<!-- Mobile: maestro-detalle (elegir un rol, luego checklist vertical de sus permisos) -->
		<div class="md:hidden">
			{#if !selectedRole}
				<div class="space-y-2">
					{#each roles as rol}
						<div class="flex items-center gap-2">
							<button
								type="button"
								onclick={() => (selectedRoleId = rol.id)}
								class="flex-1 flex items-center justify-between p-4 rounded-xl border border-slate-200 bg-white active:bg-slate-50 text-left"
							>
								<div class="min-w-0">
									<div class="font-bold text-slate-800 capitalize truncate">{rol.nombre}</div>
									<div class="text-xs text-slate-400 mt-0.5 truncate">{rol.descripcion || 'Sin descripción'}</div>
								</div>
								<div class="flex items-center gap-2 shrink-0 ml-3">
									<span class="text-xs text-slate-400">{rolesPermisos.filter((rp) => rp.rol_id === rol.id).length} permisos</span>
									<i class="fas fa-chevron-right text-slate-300"></i>
								</div>
							</button>
							<button
								type="button"
								onclick={() => abrirModalEditarRol(rol)}
								class="w-11 h-11 shrink-0 rounded-xl border border-slate-200 text-slate-500 flex items-center justify-center active:bg-slate-100"
								aria-label="Editar rol"
							>
								<i class="fas fa-edit"></i>
							</button>
							{#if rol.nombre !== 'administrador'}
								<button
									type="button"
									onclick={() => eliminarRol(rol.id, rol.nombre)}
									class="w-11 h-11 shrink-0 rounded-xl border border-slate-200 text-rose-500 flex items-center justify-center active:bg-rose-50"
									aria-label="Eliminar rol"
								>
									<i class="fas fa-trash-alt"></i>
								</button>
							{/if}
						</div>
					{/each}
				</div>
			{:else}
				<div class="mb-4 flex items-center gap-3">
					<button
						type="button"
						onclick={() => (selectedRoleId = null)}
						class="w-9 h-9 shrink-0 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 active:bg-slate-200"
						aria-label="Volver a la lista de roles"
					>
						<i class="fas fa-arrow-left"></i>
					</button>
					<div class="min-w-0">
						<div class="font-bold text-slate-800 capitalize truncate">{selectedRole.nombre}</div>
						<div class="text-xs text-slate-400 truncate">{selectedRole.descripcion || 'Sin descripción'}</div>
					</div>
				</div>

				{#each structuredModules as mod}
					<div class="mb-4">
						<div class={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border ${mod.colorClass} font-semibold text-sm mb-2`}>
							<i class={mod.icon}></i> {mod.name}
						</div>
						<div class="space-y-1">
							{#each mod.submodules as sub}
								{@const isChecked = hasPermiso(selectedRole.id, sub.dbId!)}
								{@const isLockedAdmin = selectedRole.nombre === 'administrador' && isChecked}
								<label class="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-100 active:bg-slate-50">
									<div class="min-w-0">
										<div class="text-sm font-medium text-slate-700">{sub.label}</div>
										{#if sub.descripcion}<div class="text-xs text-slate-400 truncate">{sub.descripcion}</div>{/if}
									</div>
									<input
										type="checkbox"
										checked={isChecked}
										onchange={() => togglePermiso(selectedRole.id, sub.dbId!, isChecked)}
										disabled={isLockedAdmin}
										title={selectedRole.nombre === 'administrador' ? (isChecked ? 'Los administradores siempre tienen este permiso' : 'Falta este permiso para Administrador — actívalo') : ''}
										class="w-6 h-6 shrink-0 rounded cursor-pointer accent-blue-600 disabled:opacity-70 disabled:cursor-not-allowed"
									/>
								</label>
							{/each}
						</div>
					</div>
				{/each}
			{/if}
		</div>

		<div class="hidden md:flex mt-4 p-4 bg-blue-50 border border-blue-100 rounded-xl items-start gap-3 text-sm text-blue-800">
			<i class="fas fa-info-circle mt-0.5"></i>
			<p>Pasa el ratón sobre el encabezado de un rol para ver las opciones de editar o eliminar. Al crear un nuevo rol, este aparecerá automáticamente tanto en esta matriz como en el selector de la pantalla de Empleados.</p>
		</div>
	{/if}
</div>

<!-- Modal CREAR / EDITAR ROL -->
{#if isRoleModalOpen}
	<div class="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 transition-all duration-300">
		<div class="bg-white rounded-3xl shadow-2xl border border-slate-100 max-w-md w-full overflow-hidden flex flex-col scale-100 transition-transform duration-300">
			<!-- Header -->
			<div class="bg-slate-50 border-b border-slate-100 px-6 py-4 flex items-center justify-between">
				<div class="flex items-center gap-2">
					<div class="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center">
						<i class="fas fa-shield-alt text-sm"></i>
					</div>
					<h3 class="font-bold text-slate-800 text-base">{editingRoleId ? 'Editar Rol' : 'Crear Nuevo Rol'}</h3>
				</div>
				<button onclick={() => isRoleModalOpen = false} class="text-slate-400 hover:text-slate-600 text-lg p-1">
					<i class="fas fa-times"></i>
				</button>
			</div>
			
			<!-- Content -->
			<form onsubmit={(e) => { e.preventDefault(); guardarRol(); }} class="p-6 space-y-4">
				{#if modalError}
					<div class="p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs text-rose-700 font-medium">
						<i class="fas fa-exclamation-triangle mr-1"></i> {modalError}
					</div>
				{/if}

				<div>
					<label class="block text-xs font-semibold text-[#0f3b5e] mb-1">Nombre del Rol *</label>
					<input type="text" bind:value={nuevoRolNombre} placeholder="ej. supervisor" disabled={Boolean(editingRoleId) && nuevoRolNombre === 'administrador'} required class="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:bg-white outline-none transition-all text-sm disabled:opacity-50" />
					<p class="text-[10px] text-slate-400 mt-1">Se guardará en minúsculas. Evita espacios.</p>
				</div>
				<div>
					<label class="block text-xs font-semibold text-[#0f3b5e] mb-1">Descripción</label>
					<textarea bind:value={nuevoRolDescripcion} placeholder="Breve descripción de las responsabilidades..." rows="3" class="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 focus:bg-white outline-none transition-all text-sm resize-none"></textarea>
				</div>
				
				<!-- Footer / Buttons -->
				<div class="pt-4 border-t border-slate-100 flex justify-end gap-3 mt-6">
					<button type="button" onclick={() => isRoleModalOpen = false} class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl hover:bg-slate-200 text-sm font-medium transition-colors">
						Cancelar
					</button>
					<button type="submit" disabled={isSavingRole} class="px-5 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 text-sm font-medium shadow-md shadow-blue-600/10 disabled:opacity-70 flex items-center gap-2 transition-colors">
						{#if isSavingRole}
							<i class="fas fa-spinner fa-spin"></i> Guardando...
						{:else}
							<i class="fas fa-save"></i> Guardar Rol
						{/if}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}
