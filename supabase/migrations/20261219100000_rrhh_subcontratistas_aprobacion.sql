-- Recursos Humanos → Subcontratistas: control de aprobación y pago de valorizaciones (revisión del 18/12/2026).
--  - Permiso nuevo aprobar_subcontratistas: aprobar u observar valorizaciones, registrar o anular su pago y eliminarlas.
--    ver_rrhh_subcontratistas sigue permitiendo ver todo y registrar o corregir valorizaciones pendientes u observadas.
--    El administrador tiene ambos (is_admin en tiene_permiso). A los demás roles no se les asigna nada: se otorga en
--    IAM → Roles y Permisos.
--  - Flujo obligatorio (trigger): pendiente → aprobada → pagada. Observar (con motivo) devuelve a quien la registró, que
--    la corrige y vuelve a pendiente. "Anular pago" devuelve de pagada a aprobada. No se puede saltar la aprobación ni
--    cambiar los montos de una valorización ya aprobada o pagada.
--  - Se guarda quién y cuándo revisó y pagó (lo pone la base, no la app).
--  - rrhh_subcontrato.estado_previo: estado antes de dar de baja, para restaurar el contrato tal como estaba.
--  - El borrado permanente de subcontratistas y contratos queda solo para el administrador también en la base.
-- No modifica filas existentes. Requiere 20261218130000. Idempotente.

INSERT INTO permisos (nombre, descripcion) VALUES
    ('aprobar_subcontratistas', 'Recursos Humanos → Subcontratistas: aprobar u observar valorizaciones, registrar o anular pagos y eliminarlas')
ON CONFLICT (nombre) DO NOTHING;

ALTER TABLE public.rrhh_valorizacion
    ADD COLUMN IF NOT EXISTS revisado_por        varchar(150),
    ADD COLUMN IF NOT EXISTS fecha_revision      timestamptz,
    ADD COLUMN IF NOT EXISTS comentario_revision text,
    ADD COLUMN IF NOT EXISTS pagado_por          varchar(150);

ALTER TABLE public.rrhh_subcontrato
    ADD COLUMN IF NOT EXISTS estado_previo varchar(12);
ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_estado_previo_check;
ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_estado_previo_check
    CHECK (estado_previo IS NULL OR estado_previo IN ('borrador', 'activo', 'finalizado', 'resuelto'));

-- ───────────── Flujo de la valorización ─────────────
CREATE OR REPLACE FUNCTION public.fn_rrhh_valorizacion_flujo() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_usuario text := (SELECT nombre FROM empleados WHERE auth_user_id = auth.uid() LIMIT 1);
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.estado <> 'pendiente' THEN
            RAISE EXCEPTION 'Una valorización nueva se registra como pendiente.' USING ERRCODE = 'P0001';
        END IF;
        NEW.revisado_por := NULL; NEW.fecha_revision := NULL; NEW.comentario_revision := NULL;
        NEW.fecha_pago := NULL; NEW.referencia_pago := NULL; NEW.pagado_por := NULL;
        RETURN NEW;
    END IF;

    IF NEW.estado IS DISTINCT FROM OLD.estado AND NOT (
           (OLD.estado = 'pendiente' AND NEW.estado IN ('aprobada', 'observada'))
        OR (OLD.estado = 'observada' AND NEW.estado = 'pendiente')
        OR (OLD.estado = 'aprobada'  AND NEW.estado IN ('pagada', 'observada'))
        OR (OLD.estado = 'pagada'    AND NEW.estado = 'aprobada')
    ) THEN
        RAISE EXCEPTION 'No se puede pasar una valorización de "%" a "%".', OLD.estado, NEW.estado USING ERRCODE = 'P0001';
    END IF;

    -- Los datos aprobados o pagados no cambian; para corregirlos primero se observa la valorización.
    IF OLD.estado IN ('aprobada', 'pagada') AND
       (NEW.id_subcontrato, NEW.numero, NEW.fecha, NEW.monto_bruto, NEW.amortizacion, NEW.retencion, NEW.penalidad, NEW.monto_neto)
       IS DISTINCT FROM
       (OLD.id_subcontrato, OLD.numero, OLD.fecha, OLD.monto_bruto, OLD.amortizacion, OLD.retencion, OLD.penalidad, OLD.monto_neto) THEN
        RAISE EXCEPTION 'La valorización ya está %: para corregirla primero hay que observarla.', OLD.estado USING ERRCODE = 'P0001';
    END IF;

    IF NEW.estado IN ('aprobada', 'observada') AND NEW.estado <> OLD.estado AND OLD.estado <> 'pagada' THEN
        -- Revisión: quién y cuándo. Al observar, el motivo es obligatorio.
        IF NEW.estado = 'observada' AND btrim(coalesce(NEW.comentario_revision, '')) = '' THEN
            RAISE EXCEPTION 'Indica el motivo de la observación.' USING ERRCODE = 'P0001';
        END IF;
        IF NEW.estado = 'aprobada' THEN NEW.comentario_revision := NULL; END IF;
        NEW.revisado_por := v_usuario;
        NEW.fecha_revision := now();
    ELSE
        -- En cualquier otro cambio se conservan los datos de la última revisión.
        NEW.revisado_por := OLD.revisado_por;
        NEW.fecha_revision := OLD.fecha_revision;
        NEW.comentario_revision := OLD.comentario_revision;
    END IF;
    NEW.pagado_por := CASE WHEN NEW.estado = 'pagada' AND OLD.estado <> 'pagada' THEN v_usuario ELSE OLD.pagado_por END;
    IF NEW.estado <> 'pagada' THEN
        NEW.fecha_pago := NULL; NEW.referencia_pago := NULL; NEW.pagado_por := NULL;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_rrhh_valorizacion_flujo ON public.rrhh_valorizacion;
CREATE TRIGGER trg_rrhh_valorizacion_flujo BEFORE INSERT OR UPDATE ON public.rrhh_valorizacion
    FOR EACH ROW EXECUTE FUNCTION public.fn_rrhh_valorizacion_flujo();

-- ───────────── Estado anterior del contrato dado de baja ─────────────
CREATE OR REPLACE FUNCTION public.fn_rrhh_subcontrato_estado_previo() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF NEW.estado = 'baja' AND OLD.estado <> 'baja' THEN NEW.estado_previo := OLD.estado;
    ELSIF NEW.estado <> 'baja' THEN NEW.estado_previo := NULL;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_rrhh_subcontrato_estado_previo ON public.rrhh_subcontrato;
CREATE TRIGGER trg_rrhh_subcontrato_estado_previo BEFORE UPDATE ON public.rrhh_subcontrato
    FOR EACH ROW EXECUTE FUNCTION public.fn_rrhh_subcontrato_estado_previo();

-- ───────────── RLS de valorizaciones ─────────────
DROP POLICY IF EXISTS rrhh_valorizacion_acceso ON public.rrhh_valorizacion;
DROP POLICY IF EXISTS rrhh_valorizacion_leer ON public.rrhh_valorizacion;
CREATE POLICY rrhh_valorizacion_leer ON public.rrhh_valorizacion FOR SELECT TO authenticated
    USING (tiene_permiso('ver_rrhh_subcontratistas'));
DROP POLICY IF EXISTS rrhh_valorizacion_crear ON public.rrhh_valorizacion;
CREATE POLICY rrhh_valorizacion_crear ON public.rrhh_valorizacion FOR INSERT TO authenticated
    WITH CHECK (tiene_permiso('ver_rrhh_subcontratistas') AND estado = 'pendiente');
DROP POLICY IF EXISTS rrhh_valorizacion_editar ON public.rrhh_valorizacion;
CREATE POLICY rrhh_valorizacion_editar ON public.rrhh_valorizacion FOR UPDATE TO authenticated
    USING (tiene_permiso('ver_rrhh_subcontratistas') AND (tiene_permiso('aprobar_subcontratistas') OR estado IN ('pendiente', 'observada')))
    WITH CHECK (tiene_permiso('ver_rrhh_subcontratistas') AND (tiene_permiso('aprobar_subcontratistas') OR estado = 'pendiente'));
DROP POLICY IF EXISTS rrhh_valorizacion_borrar ON public.rrhh_valorizacion;
CREATE POLICY rrhh_valorizacion_borrar ON public.rrhh_valorizacion FOR DELETE TO authenticated
    USING (tiene_permiso('ver_rrhh_subcontratistas') AND tiene_permiso('aprobar_subcontratistas') AND estado <> 'pagada');

-- ───────────── Borrado permanente de fichas y contratos: solo administrador ─────────────
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['rrhh_subcontratista', 'rrhh_subcontrato']
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_borrar', t);
        EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (is_admin())', t || '_borrar', t);
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
