-- Ticket #170 (12/12/2026) "Ficha del trabajador y tareo":
--   1) El jefe inmediato puede ser VARIOS y su función es editar la ficha del trabajador (ya no aprueba el tareo).
--      Tabla personal_jefe (personal.id_jefe_inmediato se mantiene como el primero, por compatibilidad).
--   2) Por OBRA (no por trabajador): quiénes solo VEN la ficha y el tareo del personal obrero de esa obra, y quiénes
--      REVISAN Y APRUEBAN el tareo de esa obra (incluye ver). Tabla obra_responsable, la asigna el administrador
--      desde Tareo → Obra → "Responsables de la obra".
-- Las casillas de Roles y Permisos (Obra: ver / Obra: editar) siguen dando acceso a TODAS las obras; la asignación por
-- obra da acceso solo a esa obra. Se suman. Requiere 20261212100000. Idempotente.

-- 1) Jefes inmediatos (varios) ---------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.personal_jefe (
    id_personal  bigint  NOT NULL REFERENCES public.personal (id_personal) ON DELETE CASCADE,
    id_empleado  integer NOT NULL REFERENCES public.empleados (id) ON DELETE CASCADE,
    created_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (id_personal, id_empleado)
);
CREATE INDEX IF NOT EXISTS idx_personal_jefe_empleado ON public.personal_jefe (id_empleado);

INSERT INTO public.personal_jefe (id_personal, id_empleado)
SELECT id_personal, id_jefe_inmediato FROM public.personal WHERE id_jefe_inmediato IS NOT NULL
ON CONFLICT DO NOTHING;

ALTER TABLE public.personal_jefe ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS personal_jefe_leer ON public.personal_jefe;
CREATE POLICY personal_jefe_leer ON public.personal_jefe FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS personal_jefe_escribir ON public.personal_jefe;
CREATE POLICY personal_jefe_escribir ON public.personal_jefe FOR ALL TO authenticated
    USING (is_admin() OR tiene_permiso('ver_rrhh_personal')) WITH CHECK (is_admin() OR tiene_permiso('ver_rrhh_personal'));
REVOKE ALL ON public.personal_jefe FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.personal_jefe TO authenticated;

-- "¿Soy jefe inmediato de este trabajador?" ahora mira la lista de jefes (y el campo de siempre).
CREATE OR REPLACE FUNCTION public.fn_tareo_es_jefe(p_id_personal bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    SELECT EXISTS (
        SELECT 1 FROM personal_jefe pj JOIN empleados e ON e.id = pj.id_empleado
        WHERE pj.id_personal = p_id_personal AND e.auth_user_id = auth.uid()
    ) OR EXISTS (
        SELECT 1 FROM personal p JOIN empleados e ON e.id = p.id_jefe_inmediato
        WHERE p.id_personal = p_id_personal AND e.auth_user_id = auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.fn_es_jefe_de(p_id_personal bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    SELECT fn_tareo_es_jefe(p_id_personal);
$$;

-- 2) Responsables por obra -------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.obra_responsable (
    id_centro_costo bigint  NOT NULL REFERENCES public.centro_costo (id_centro_costo) ON DELETE CASCADE,
    id_empleado     integer NOT NULL REFERENCES public.empleados (id) ON DELETE CASCADE,
    rol             varchar(10) NOT NULL CHECK (rol IN ('ver', 'aprobar')),
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (id_centro_costo, id_empleado)
);
CREATE INDEX IF NOT EXISTS idx_obra_responsable_empleado ON public.obra_responsable (id_empleado);

ALTER TABLE public.obra_responsable ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS obra_responsable_leer ON public.obra_responsable;
CREATE POLICY obra_responsable_leer ON public.obra_responsable FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS obra_responsable_escribir ON public.obra_responsable;
CREATE POLICY obra_responsable_escribir ON public.obra_responsable FOR ALL TO authenticated
    USING (is_admin()) WITH CHECK (is_admin());
REVOKE ALL ON public.obra_responsable FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.obra_responsable TO authenticated;

-- Editar/aprobar el tareo: además de la casilla del rol, quien está asignado como "revisa y aprueba" en esa obra.
CREATE OR REPLACE FUNCTION public.fn_tareo_puede_editar(p_id_centro_costo bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    SELECT is_admin() OR CASE
        WHEN p_id_centro_costo IS NULL THEN
            tiene_permiso('editar_tareo_obra') OR tiene_permiso('editar_tareo_consultoria') OR tiene_permiso('editar_tareo_corporativo')
        ELSE tiene_permiso('editar_tareo_' || fn_tareo_ambito(p_id_centro_costo))
            OR EXISTS (
                SELECT 1 FROM obra_responsable r JOIN empleados e ON e.id = r.id_empleado
                WHERE r.id_centro_costo = p_id_centro_costo AND r.rol = 'aprobar' AND e.auth_user_id = auth.uid() AND e.estado = 'activo')
    END;
$$;

NOTIFY pgrst, 'reload schema';
