// =============================================
// Module Registry — Single Source of Truth
// ConstruniERP ABAC System
// =============================================

/** Submódulo del menú lateral. Con `children` es un grupo desplegable (3.er nivel, p. ej. Recursos Humanos →
 * Asistencia → Horarios): no es un enlace, y su `path` solo sirve de clave (cada hijo tiene su propia ruta). */
/** `pestanas` (tickets #207/#211/#213): el grupo sale en el menú como un solo enlace y sus hijos se muestran como
 * pestañas horizontales arriba de la página (ver PestanasModulo.svelte). Con 'propias' la página ya dibuja sus
 * pestañas (Formación y Desempeño usan Marco.svelte), así que solo se colapsa el menú. */
export type SubItem = { path: string; label: string; permiso?: string; icon?: string; children?: SubItem[]; pestanas?: boolean | 'propias' };

export type ModuleItem = {
  path: string;
  label: string;
  icon: string;
  permiso: string; // permission key like 'ver_iam'
  subItems?: SubItem[];
};

/** Submódulos con ruta propia (los grupos se reemplazan por sus hijos), en el orden del menú. */
export function subItemsPlanos(subItems: SubItem[] | undefined): SubItem[] {
  return (subItems ?? []).flatMap((s) => (s.children ? s.children : [s]));
}

/** Cuenta superusuario: la única que ve los módulos marcados con PERMISO_SOLO_SUPERUSUARIO (ni otros
 * administradores ni el developer). */
export const SUPERUSUARIO_EMAIL = 'construnisys@gmail.com';
/** Permiso especial: no se asigna en Roles y Permisos ni lo cubre el comodín '*' del administrador. */
export const PERMISO_SOLO_SUPERUSUARIO = 'solo_superusuario';

export const MODULE_REGISTRY: ModuleItem[] = [
  { path: '/dashboard', label: 'Dashboard', icon: 'fas fa-home', permiso: 'ver_dashboard' },
  { 
    path: '/iam', 
    label: 'Control Accesos (IAM)', 
    icon: 'fas fa-users-cog', 
    permiso: 'ver_iam',
    subItems: [
      { path: '/iam/empleados', label: 'Empleados', permiso: 'ver_empleados' },
      { path: '/iam/roles-permisos', label: 'Roles y Permisos', permiso: 'ver_roles_permisos' },
      { path: '/iam/auditoria', label: 'Auditoría', permiso: 'ver_iam_auditoria' }
    ]
  },
  { 
    path: '/comercial', 
    label: 'Comercial', 
    icon: 'fas fa-store', 
    permiso: 'ver_comercial',
    subItems: [
      { path: '/comercial/clientes', label: 'Clientes', permiso: 'ver_comercial_clientes' },
      { path: '/comercial/preventa', label: 'Pre-Venta', permiso: 'ver_comercial_preventa' },
      { path: '/comercial/ventas', label: 'Ventas', permiso: 'ver_comercial_ventas' }
    ]
  },
  { 
    path: '/proyectos', 
    label: 'Proyectos', 
    icon: 'fas fa-hard-hat', 
    permiso: 'ver_proyectos',
    subItems: [
      { path: '/proyectos/dashboard', label: 'Dashboard', permiso: 'ver_proyectos_dashboard' },
      // A pedido del usuario (con imagen): submódulos nuevos — se suman a Gestión y Partidas y Plantillas.
      { path: '/proyectos/consultoria', label: 'Consultoría', permiso: 'ver_proyectos_consultoria' },
      { path: '/proyectos/obra', label: 'Obra', permiso: 'ver_proyectos_obra' },
      { path: '/proyectos/catalogo', label: 'Catálogo', permiso: 'ver_proyectos_catalogo' },
      { path: '/proyectos/reuniones', label: 'Reuniones, acuerdos y mejoras', permiso: 'ver_proyectos_reuniones' },
      // "Presupuesto" ya no es un enlace propio del menú — a pedido explícito del usuario, ahora vive
      // como pestaña DENTRO de Gestión (ver proyectos/gestion/+page.svelte, PresupuestoModule.svelte).
      { path: '/proyectos/gestion', label: 'Gestión', permiso: 'ver_proyectos_gestion' },
      { path: '/proyectos/partidas', label: 'Partidas y Plantillas', permiso: 'ver_proyectos_partidas' }
    ]
  },
  { 
    path: '/finanzas', 
    label: 'Finanzas', 
    icon: 'fas fa-chart-line', 
    permiso: 'ver_finanzas',
    subItems: [
      // 17/11/2026: el usuario quitó la regla de "solo superusuario" — vuelve a asignarse por rol.
      { path: '/finanzas/control-financiero', label: 'Control Financiero', permiso: 'ver_finanzas_dashboard' },
      // 31/12/2026: Planificación Financiera (diseños de Miro): deudas, gastos, inversiones, liquidez, metas y proyecciones.
      // Cada pestaña se agrega en su fase; con una sola no se muestran pestañas arriba.
      {
        path: '/finanzas/grupo-planificacion',
        pestanas: true,
        label: 'Planificación Financiera',
        icon: 'fas fa-compass-drafting',
        children: [
          { path: '/finanzas/planificacion', label: 'Resumen', permiso: 'ver_finanzas_planificacion' },
          { path: '/finanzas/planificacion/deudas', label: 'Deudas', permiso: 'ver_finanzas_planificacion' },
          { path: '/finanzas/planificacion/gastos', label: 'Gastos', permiso: 'ver_finanzas_planificacion' },
          { path: '/finanzas/planificacion/inversiones', label: 'Inversiones', permiso: 'ver_finanzas_planificacion' },
          { path: '/finanzas/planificacion/metas', label: 'Metas', permiso: 'ver_finanzas_planificacion' },
          { path: '/finanzas/planificacion/proyecciones', label: 'Proyecciones', permiso: 'ver_finanzas_planificacion' }
        ]
      },
      { path: '/finanzas/centros-de-costos', label: 'Centro de Costos y Cuentas Internas', permiso: 'ver_finanzas_centros_costos' },
      { path: '/finanzas/cuentas-cobrar', label: 'Cuentas por Cobrar', permiso: 'ver_finanzas_cuentas_pendientes' },
      { path: '/finanzas/cuentas-pagar', label: 'Cuentas por Pagar', permiso: 'ver_finanzas_cuentas_pendientes' },
      { path: '/finanzas/facturacion', label: 'Emisión de Comprobante', permiso: 'ver_finanzas_facturacion' },
      { path: '/finanzas/tranzacciones', label: 'Transacciones', permiso: 'ver_finanzas_transacciones' },
      { path: '/finanzas/cuentas-bancarias', label: 'Cuentas Bancarias', permiso: 'ver_finanzas_cuentas_bancarias' },
      { path: '/finanzas/proveedores', label: 'Proveedores', permiso: 'ver_comercial_proveedores' }
    ]
  },
  {
    // Personal de obra, horarios y control de asistencia con huelleros ZKTeco (receptor ADMS en
    // servicios/huellero-adms). El control de asistencia (tareo) se suma aquí.
    // 17/11/2026 (pedido del usuario, con imagen): "Personal y Asistencia" pasa a llamarse "Recursos Humanos", con
    // los submódulos de la imagen. Asistencia es un grupo con Asistencia, Horarios y Huelleros (rutas y permisos de
    // siempre). Los submódulos nuevos (permisos de 20261217100000_permisos_recursos_humanos.sql) están en construcción.
    path: '/rrhh',
    label: 'Recursos Humanos',
    icon: 'fas fa-users',
    permiso: 'ver_rrhh',
    subItems: [
      { path: '/rrhh/dashboard', label: 'Dashboard', permiso: 'ver_rrhh_dashboard', icon: 'fas fa-house' },
      {
        path: '/rrhh/grupo-personal',
        pestanas: true,
        label: 'Personal',
        icon: 'fas fa-user-group',
        children: [
          { path: '/rrhh/personal/resumen', label: 'Resumen', permiso: 'ver_rrhh_personal' },
          { path: '/rrhh/personal', label: 'Listado de Personal', permiso: 'ver_rrhh_personal' }
        ]
      },
      {
        path: '/rrhh/grupo-asistencia',
        label: 'Asistencia',
        icon: 'fas fa-calendar-check',
        children: [
          { path: '/rrhh/asistencia', label: 'Asistencia', permiso: 'ver_rrhh_asistencia' },
          { path: '/rrhh/horarios', label: 'Horarios', permiso: 'ver_rrhh_horarios' },
          { path: '/rrhh/huelleros', label: 'Huelleros', permiso: 'ver_rrhh_huelleros' }
        ]
      },
      { path: '/rrhh/subcontratistas', label: 'Subcontratistas', permiso: 'ver_rrhh_subcontratistas', icon: 'fas fa-helmet-safety' },
      { path: '/rrhh/contratos', label: 'Contratos (Personal)', permiso: 'ver_rrhh_contratos', icon: 'fas fa-file-signature' },
      {
        path: '/rrhh/grupo-evaluaciones',
        pestanas: true,
        label: 'Evaluaciones',
        icon: 'fas fa-clipboard-check',
        children: [
          { path: '/rrhh/evaluaciones', label: 'Dashboard', permiso: 'ver_rrhh_evaluaciones' },
          { path: '/rrhh/evaluaciones/pendientes', label: 'Pendientes', permiso: 'ver_rrhh_evaluaciones' },
          { path: '/rrhh/evaluaciones/planes', label: 'Planes de mejora', permiso: 'ver_rrhh_evaluaciones' },
          { path: '/rrhh/evaluaciones/historial', label: 'Historial', permiso: 'ver_rrhh_evaluaciones' },
          { path: '/rrhh/evaluaciones/competencias', label: 'Competencias', permiso: 'ver_rrhh_evaluaciones' },
          { path: '/rrhh/evaluaciones/objetivos', label: 'Objetivos (KPIs)', permiso: 'ver_rrhh_evaluaciones' },
          { path: '/rrhh/evaluaciones/reportes', label: 'Reportes', permiso: 'ver_rrhh_evaluaciones' }
        ]
      },
      {
        path: '/rrhh/grupo-bonos',
        pestanas: true,
        label: 'Bonos e Incentivos',
        icon: 'fas fa-gift',
        children: [
          { path: '/rrhh/bonos', label: 'Resumen', permiso: 'ver_rrhh_bonos' },
          { path: '/rrhh/bonos/programas', label: 'Programas', permiso: 'ver_rrhh_bonos' },
          { path: '/rrhh/bonos/solicitudes', label: 'Solicitudes', permiso: 'ver_rrhh_bonos' },
          { path: '/rrhh/bonos/aprobaciones', label: 'Aprobaciones', permiso: 'aprobar_bonos' },
          { path: '/rrhh/bonos/pagos', label: 'Historial', permiso: 'ver_rrhh_bonos' },
          { path: '/rrhh/bonos/reportes', label: 'Reportes', permiso: 'ver_rrhh_bonos' }
        ]
      },
      {
        path: '/rrhh/grupo-formacion',
        pestanas: 'propias',
        label: 'Formación',
        icon: 'fas fa-graduation-cap',
        children: [
          // 22/12/2026: Mis cursos y Mis actividades, para cada trabajador (solo ve los suyos); Biblioteca = catálogo.
          { path: '/rrhh/formacion/resumen', label: 'Resumen' },
          { path: '/rrhh/formacion/mis-cursos', label: 'Mis cursos' },
          { path: '/rrhh/formacion/mis-actividades', label: 'Mis actividades' },
          { path: '/rrhh/formacion', label: 'Biblioteca', permiso: 'ver_rrhh_formacion' },
          { path: '/rrhh/formacion/seguimiento', label: 'Seguimiento', permiso: 'ver_rrhh_formacion' },
          { path: '/rrhh/formacion/rutas', label: 'Rutas de capacitación', permiso: 'ver_rrhh_formacion' },
          { path: '/rrhh/formacion/asignaciones', label: 'Asignaciones', permiso: 'ver_rrhh_formacion' }
        ]
      },
      {
        path: '/rrhh/grupo-desempeno',
        pestanas: 'propias',
        label: 'Desempeño',
        icon: 'fas fa-chart-column',
        children: [
          { path: '/rrhh/desempeno-obra', label: 'Evaluación de desempeño', permiso: 'ver_rrhh_desempeno' },
          { path: '/rrhh/desempeno-obra/datos', label: 'Datos por completar', permiso: 'ver_rrhh_desempeno' },
          { path: '/rrhh/desempeno-obra/configuracion', label: 'Pesos y competencias', permiso: 'aprobar_evaluaciones' }
        ]
      }
    ]
  },
  {
    path: '/soporte',
    label: 'Soporte',
    icon: 'fas fa-life-ring',
    permiso: 'ver_soporte',
    subItems: [
      // 'ver_soporte_tickets' se otorga a TODOS los roles en ticket_module_migration.sql — cualquier
      // usuario debe poder reportar un reclamo/incidencia/sugerencia/requerimiento, no solo
      // developer/admin.
      { path: '/soporte/tickets', label: 'Mis Tickets', permiso: 'ver_soporte_tickets' },
      // Bandeja completa (todos los tickets, aprobar/rechazar, releases) — solo developer/admin.
      { path: '/soporte/developer', label: 'Panel Developer', permiso: 'ver_soporte_developer' }
    ]
  }
];

/**
 * Find the required permission key for a given pathname.
 * Returns null if no module matches (public route).
 */
export function getRequiredPermiso(pathname: string): string | null {
  for (const mod of MODULE_REGISTRY) {
    if (pathname.startsWith(mod.path)) {
      // 22/12/2026: gana el submódulo más específico (el de ruta más larga). Así /rrhh/formacion/mis-cursos (sin
      // permiso propio: solo el del módulo) no hereda el permiso de /rrhh/formacion (Biblioteca).
      const sub = subItemsPlanos(mod.subItems)
        .filter((s) => pathname === s.path || pathname.startsWith(`${s.path}/`))
        .sort((a, b) => b.path.length - a.path.length)[0];
      return sub?.permiso ?? mod.permiso;
    }
  }
  return null;
}

/**
 * Finds the first path the user actually has permission to see, walking MODULE_REGISTRY in
 * order. Used to redirect somewhere useful after login (or after a denied-route redirect)
 * instead of hardcoding '/dashboard' — a user without ver_dashboard would otherwise get bounced
 * back to the very page that just denied them, stuck on the loading spinner forever (that page's
 * own onMount never re-fires, since goto() to the SAME path is a no-op in SvelteKit).
 * Takes `hasPermisoFn` as a parameter (not imported directly) to avoid a circular import with
 * $lib/stores/permisos.svelte, which itself imports ADMIN_ROLE from this file.
 * Returns null if the user has no access to anything — caller must show a "no access" screen,
 * NOT redirect again (that would just recreate the same stuck-loop bug from another angle).
 */
export function getFirstAccessiblePath(hasPermisoFn: (key: string) => boolean): string | null {
  for (const mod of MODULE_REGISTRY) {
    if (mod.subItems) {
      for (const sub of subItemsPlanos(mod.subItems)) {
        if (hasPermisoFn(sub.permiso ?? mod.permiso)) return sub.path;
      }
    } else if (hasPermisoFn(mod.permiso)) {
      return mod.path;
    }
  }
  return null;
}

/** The bypass role name — sees everything regardless of permissions */
export const ADMIN_ROLE = 'administrador';
/** Rol del desarrollador del ERP. A pedido del usuario (22/10/2026) tiene automáticamente los mismos permisos
 * que el administrador (en la base: is_admin(), ver 20261022150000_developer_igual_admin.sql) y además lo
 * exclusivo de desarrollo (cambiar entre Prod y Dev, vaciar Dev). */
export const DEVELOPER_ROLE = 'developer';
/** Roles con todos los permisos. */
export const ROLES_ADMIN = [ADMIN_ROLE, DEVELOPER_ROLE];
