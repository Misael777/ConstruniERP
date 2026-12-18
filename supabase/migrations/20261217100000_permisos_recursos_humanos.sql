-- Recursos Humanos (pedido del usuario, 17/12/2026, con imagen): "Personal y Asistencia" pasa a llamarse
-- "Recursos Humanos" y suma submódulos nuevos en el menú (ver MODULE_REGISTRY en app/src/lib/config/modules.ts).
-- Cada submódulo nuevo tiene su permiso propio. Por ahora son páginas "En construcción": el administrador ya los ve
-- (is_admin) y a los demás roles NO se les asigna nada; se otorgan por rol en IAM → Roles y Permisos cuando cada
-- submódulo esté listo. No cambia ningún permiso existente. Idempotente.

INSERT INTO permisos (nombre, descripcion) VALUES
    ('ver_rrhh_dashboard', 'Ver Recursos Humanos → Dashboard'),
    ('ver_rrhh_subcontratistas', 'Ver Recursos Humanos → Subcontratistas'),
    ('ver_rrhh_contratos', 'Ver Recursos Humanos → Contratos'),
    ('ver_rrhh_evaluaciones', 'Ver Recursos Humanos → Evaluaciones'),
    ('ver_rrhh_bonos', 'Ver Recursos Humanos → Bonos e Incentivos'),
    ('ver_rrhh_desempeno', 'Ver Recursos Humanos → Desempeño en Obra'),
    ('ver_rrhh_anuncios', 'Ver Recursos Humanos → Anuncios'),
    ('ver_rrhh_reportes', 'Ver Recursos Humanos → Reportes'),
    ('ver_rrhh_configuracion', 'Ver Recursos Humanos → Configuración')
ON CONFLICT (nombre) DO NOTHING;
