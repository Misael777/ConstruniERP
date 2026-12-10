-- Ticket #160 (05/12/2026): cada cargo tiene un color (lo elige el usuario; se repite en Tareo Real, Proyección y
-- Personal), y en el tareo un trabajador puede trabajar un día con su cargo SECUNDARIO (por defecto cuenta con el
-- principal). Requiere 20261125120000 (fn_tareo_es_jefe). No modifica datos existentes. Idempotente.

-- ── Color de cada cargo (clave = nombre del cargo en minúsculas y sin espacios de más) ──
CREATE TABLE IF NOT EXISTS public.cargo_color (
    cargo_clave  varchar(120) PRIMARY KEY,
    cargo        varchar(120) NOT NULL,
    color        varchar(7) NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cargo_color ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'cargo_color' AND policyname = 'cargo_color_leer') THEN
        CREATE POLICY cargo_color_leer ON public.cargo_color FOR SELECT TO authenticated USING (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'cargo_color' AND policyname = 'cargo_color_escribir') THEN
        CREATE POLICY cargo_color_escribir ON public.cargo_color FOR ALL TO authenticated
            USING (is_admin() OR tiene_permiso('aprobar_tareo') OR tiene_permiso('ver_rrhh_personal'))
            WITH CHECK (is_admin() OR tiene_permiso('aprobar_tareo') OR tiene_permiso('ver_rrhh_personal'));
    END IF;
END $$;
REVOKE ALL ON public.cargo_color FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cargo_color TO authenticated;

-- ── Cargo con el que trabajó (o trabajará, en Proyección) un día: solo se guarda cuando NO es el principal ──
CREATE TABLE IF NOT EXISTS public.tareo_cargo_dia (
    id_cargo_dia     bigserial PRIMARY KEY,
    id_personal      bigint NOT NULL REFERENCES public.personal(id_personal) ON DELETE CASCADE,
    id_centro_costo  bigint NOT NULL REFERENCES public.centro_costo(id_centro_costo) ON DELETE CASCADE,
    fecha            date NOT NULL,
    cargo            varchar(120) NOT NULL,
    registrado_por   varchar(200),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id_personal, id_centro_costo, fecha)
);
ALTER TABLE public.tareo_cargo_dia ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'tareo_cargo_dia' AND policyname = 'tareo_cargo_dia_leer') THEN
        CREATE POLICY tareo_cargo_dia_leer ON public.tareo_cargo_dia FOR SELECT TO authenticated USING (tiene_permiso('ver_rrhh_asistencia'));
    END IF;
END $$;
REVOKE ALL ON public.tareo_cargo_dia FROM anon;
GRANT SELECT ON public.tareo_cargo_dia TO authenticated;

-- p_cargo NULL o vacío = vuelve al cargo principal (borra la excepción). Quien aprueba/envía el tareo, el jefe
-- inmediato del trabajador o un administrador.
CREATE OR REPLACE FUNCTION public.fn_tareo_cargo_dia(p_id_personal bigint, p_id_centro_costo bigint, p_fecha date, p_cargo text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_quien text;
BEGIN
    IF NOT (is_admin() OR tiene_permiso('aprobar_tareo') OR fn_tareo_es_jefe(p_id_personal)) THEN
        RAISE EXCEPTION 'Solo el jefe inmediato del trabajador (o quien aprueba el tareo) cambia su cargo del día.' USING ERRCODE = '42501', HINT = 'NO_ES_JEFE';
    END IF;
    IF NULLIF(btrim(p_cargo), '') IS NULL THEN
        DELETE FROM tareo_cargo_dia WHERE id_personal = p_id_personal AND id_centro_costo = p_id_centro_costo AND fecha = p_fecha;
        RETURN;
    END IF;
    SELECT nombre INTO v_quien FROM empleados WHERE auth_user_id = auth.uid() LIMIT 1;
    INSERT INTO tareo_cargo_dia (id_personal, id_centro_costo, fecha, cargo, registrado_por, updated_at)
    VALUES (p_id_personal, p_id_centro_costo, p_fecha, left(btrim(p_cargo), 120), left(COALESCE(v_quien, 'Administrador'), 200), now())
    ON CONFLICT (id_personal, id_centro_costo, fecha) DO UPDATE
        SET cargo = EXCLUDED.cargo, registrado_por = EXCLUDED.registrado_por, updated_at = now();
END $$;
REVOKE ALL ON FUNCTION public.fn_tareo_cargo_dia(bigint, bigint, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_tareo_cargo_dia(bigint, bigint, date, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
