-- Recursos Humanos: correcciones de la revisión del 18/12/2026 (Documentacion/tests/recursos-humanos.md, RH10, RH14 y RH15).
--  - rrhh_bono.creado_por: quién hizo la solicitud. Quien solo tiene ver_rrhh_bonos corrige o anula únicamente las
--    suyas; antes podía cambiar la de cualquiera. Quien tiene aprobar_bonos sigue pudiendo con todas.
--  - rrhh_subcontrato.id_supervisor: enlace a Personal. El texto `supervisor` se conserva como nombre escrito.
--  - fn_rrhh_dias_corregidos: feriados y correcciones del Tareo de un trabajador (solo fecha y estado, sin montos), para
--    que quien evalúa vea la asistencia real aunque no tenga permiso de Tareo.
-- Los registros anteriores se enlazan solo si el nombre coincide con una única persona; si no, quedan sin enlace.
-- Requiere 20261218140000_rrhh_bonos, 20261218100000_rrhh_subcontratistas y 20261106120000_tareo_planilla. Idempotente.

-- ───────────── Bonos: autor de la solicitud ─────────────
ALTER TABLE public.rrhh_bono ADD COLUMN IF NOT EXISTS creado_por uuid REFERENCES auth.users (id) ON DELETE SET NULL;

UPDATE public.rrhh_bono b
SET creado_por = e.uid
FROM (
    SELECT lower(btrim(nombre)) AS nombre, min(auth_user_id::text)::uuid AS uid
    FROM public.empleados
    WHERE auth_user_id IS NOT NULL
    GROUP BY 1
    HAVING count(*) = 1
) e
WHERE b.creado_por IS NULL AND lower(btrim(b.solicitado_por)) = e.nombre;

-- El autor lo pone la base y no se puede cambiar después.
CREATE OR REPLACE FUNCTION public.fn_rrhh_bono_autor() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN NEW; -- mantenimiento (service role / SQL Editor)
    END IF;
    IF TG_OP = 'INSERT' THEN
        NEW.creado_por := auth.uid();
    ELSE
        NEW.creado_por := OLD.creado_por;
        NEW.solicitado_por := OLD.solicitado_por;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS rrhh_bono_autor ON public.rrhh_bono;
CREATE TRIGGER rrhh_bono_autor BEFORE INSERT OR UPDATE ON public.rrhh_bono
    FOR EACH ROW EXECUTE FUNCTION public.fn_rrhh_bono_autor();

DROP POLICY IF EXISTS rrhh_bono_editar ON public.rrhh_bono;
CREATE POLICY rrhh_bono_editar ON public.rrhh_bono FOR UPDATE TO authenticated
    USING (tiene_permiso('aprobar_bonos')
        OR (tiene_permiso('ver_rrhh_bonos') AND creado_por = (SELECT auth.uid()) AND estado IN ('pendiente', 'rechazado')))
    WITH CHECK (tiene_permiso('aprobar_bonos')
        OR (tiene_permiso('ver_rrhh_bonos') AND creado_por = (SELECT auth.uid()) AND estado IN ('pendiente', 'baja')));

-- ───────────── Contratos: supervisor enlazado a Personal ─────────────
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS id_supervisor integer REFERENCES public.personal (id_personal) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS rrhh_subcontrato_supervisor_idx ON public.rrhh_subcontrato (id_supervisor);

UPDATE public.rrhh_subcontrato c
SET id_supervisor = p.id
FROM (
    SELECT lower(btrim(nombre)) AS nombre, min(id_personal) AS id
    FROM public.personal
    WHERE btrim(coalesce(nombre, '')) <> ''
    GROUP BY 1
    HAVING count(*) = 1
) p
WHERE c.id_supervisor IS NULL AND lower(btrim(c.supervisor)) = p.nombre;

-- ───────────── Evaluaciones: asistencia del periodo ─────────────
-- Con correcciones en dos obras el mismo día, basta que en una haya asistido. La corrección manda sobre el feriado.
CREATE OR REPLACE FUNCTION public.fn_rrhh_dias_corregidos(p_id_personal integer, p_desde date, p_hasta date)
RETURNS TABLE (fecha date, estado text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT DISTINCT ON (x.fecha) x.fecha, x.estado
    FROM (
        SELECT a.fecha, a.estado::text AS estado, CASE WHEN a.estado = 'asistio' THEN 1 ELSE 2 END AS orden
        FROM tareo_ajuste a
        WHERE a.id_personal = p_id_personal
        UNION ALL
        SELECT f.fecha, 'feriado', 3
        FROM tareo_feriado f
        WHERE f.id_centro_costo IS NULL
           OR f.id_centro_costo = (SELECT p.id_centro_costo FROM personal p WHERE p.id_personal = p_id_personal)
    ) x
    WHERE x.fecha BETWEEN p_desde AND p_hasta
      AND (tiene_permiso('ver_rrhh_evaluaciones') OR tiene_permiso('aprobar_evaluaciones'))
    ORDER BY x.fecha, x.orden, x.estado
$$;
REVOKE ALL ON FUNCTION public.fn_rrhh_dias_corregidos(integer, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_rrhh_dias_corregidos(integer, date, date) TO authenticated;

NOTIFY pgrst, 'reload schema';
