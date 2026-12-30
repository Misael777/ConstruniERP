-- Finanzas → Planificación Financiera (Fase 0, 31/12/2026): submódulo nuevo con Deudas, Gastos, Inversiones,
-- Requerimiento de liquidez, Metas de ingresos y Proyecciones (diseños de Miro de la clienta).
--
--   ver_finanzas_planificacion     → entra al submódulo y ve todo
--   editar_finanzas_planificacion  → registra, edita, genera cuotas y da de baja
--
-- Otorgamiento inicial: quien hoy entra a Control Financiero (ver_finanzas_dashboard) recibe los dos; el
-- Administrador entra por el comodín. Después se ajusta en IAM → Roles y Permisos. Idempotente.

INSERT INTO public.permisos (nombre, descripcion)
SELECT v.nombre, v.descripcion
FROM (VALUES
    ('ver_finanzas_planificacion', 'Planificación Financiera: ver (deudas, gastos, inversiones, liquidez, metas y proyecciones)'),
    ('editar_finanzas_planificacion', 'Planificación Financiera: registrar, editar, generar cuotas y dar de baja')
) AS v(nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM public.permisos p WHERE p.nombre = v.nombre);

INSERT INTO public.roles_permisos (rol_id, permiso_id)
SELECT DISTINCT rp.rol_id, nuevo.id
FROM public.roles_permisos rp
JOIN public.permisos viejo ON viejo.id = rp.permiso_id AND viejo.nombre = 'ver_finanzas_dashboard'
JOIN public.permisos nuevo ON nuevo.nombre IN ('ver_finanzas_planificacion', 'editar_finanzas_planificacion')
WHERE NOT EXISTS (SELECT 1 FROM public.roles_permisos x WHERE x.rol_id = rp.rol_id AND x.permiso_id = nuevo.id);

-- Área de un centro de costo, con la MISMA regla que Flujo y financiamiento (ticket #172, flujo.service.ts):
-- bolsa general = corporativo; consultoría o proyecto con tipo_venta consultoría = consultoria; proyecto u obra =
-- obra; el resto (empleado, cliente, proveedor, subcontratista) = NULL (sin área).
CREATE OR REPLACE FUNCTION public.fin_ambito_centro(p_id_centro_costo bigint) RETURNS text
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
    SELECT CASE
        WHEN c.tipo = 'consultoria' OR (c.tipo = 'proyecto' AND p.tipo_venta = 'consultoria') THEN 'consultoria'
        WHEN c.tipo IN ('proyecto', 'obra') THEN 'obra'
        WHEN c.tipo = 'bolsa general' THEN 'corporativo'
    END
    FROM centro_costo c
    LEFT JOIN proyecto p ON p.id_proyecto = c.id_proyecto
    WHERE c.id_centro_costo = p_id_centro_costo;
$$;

GRANT EXECUTE ON FUNCTION public.fin_ambito_centro(bigint) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
