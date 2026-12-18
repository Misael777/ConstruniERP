-- Recursos Humanos → Contratos: la pantalla usa la misma tabla que la ficha de Personal (personal_contrato).
--  - tipo: indefinido / plazo_fijo / practicante. NULL = registrado desde la ficha, sin tipo (la app lo deduce).
--  - firmado + fecha_firma: "Por firmar". Los contratos que ya existen quedan como firmados.
--  - estado: activo / baja (dar de baja, restaurar; borrado permanente solo con contraseña de administrador).
--  - id_contrato_origen: el contrato que renueva.
--  - fn_push_vencimientos: no avisa por contratos dados de baja, sin firmar o ya reemplazados por uno indefinido.
-- Requiere 20261125120000_rechazados_tareo_cxp_personal y 20261130090000_push_finanzas_personal_obras. Idempotente.

ALTER TABLE public.personal_contrato
    ADD COLUMN IF NOT EXISTS tipo varchar(20),
    ADD COLUMN IF NOT EXISTS firmado boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS fecha_firma date,
    ADD COLUMN IF NOT EXISTS estado varchar(10) NOT NULL DEFAULT 'activo',
    ADD COLUMN IF NOT EXISTS id_contrato_origen bigint REFERENCES public.personal_contrato (id_contrato) ON DELETE SET NULL;

ALTER TABLE public.personal_contrato DROP CONSTRAINT IF EXISTS personal_contrato_tipo_check;
ALTER TABLE public.personal_contrato ADD CONSTRAINT personal_contrato_tipo_check
    CHECK (tipo IS NULL OR tipo IN ('indefinido', 'plazo_fijo', 'practicante'));
ALTER TABLE public.personal_contrato DROP CONSTRAINT IF EXISTS personal_contrato_estado_check;
ALTER TABLE public.personal_contrato ADD CONSTRAINT personal_contrato_estado_check CHECK (estado IN ('activo', 'baja'));

CREATE INDEX IF NOT EXISTS personal_contrato_origen_idx ON public.personal_contrato (id_contrato_origen);

-- Igual que en 20261130090000; solo cambia el bloque de contratos.
CREATE OR REPLACE FUNCTION public.fn_push_vencimientos() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
    v_hoy date := (now() AT TIME ZONE 'America/Lima')::date;
    v_n int := 0;
    r record;
BEGIN
    FOR r IN
        WITH venc AS (
            SELECT pe.id_personal, 'SCTR'::text AS etq, pe.sctr_vencimiento AS fecha, true AS corto FROM personal pe WHERE pe.estado <> 'baja' AND pe.sctr_vencimiento IS NOT NULL
            UNION ALL
            SELECT pe.id_personal, 'Examen médico', pe.examen_medico_vencimiento, false FROM personal pe WHERE pe.estado <> 'baja' AND pe.examen_medico_vencimiento IS NOT NULL
            UNION ALL
            (SELECT DISTINCT ON (s.id_personal, s.tipo) s.id_personal,
                   CASE s.tipo WHEN 'sctr_salud' THEN 'SCTR salud' WHEN 'sctr_pension' THEN 'SCTR pensión' WHEN 'vida_ley' THEN 'Vida Ley' ELSE initcap(replace(s.tipo, '_', ' ')) END,
                   s.fecha_fin, s.tipo IN ('sctr_salud', 'sctr_pension')
            FROM personal_seguro s JOIN personal pe ON pe.id_personal = s.id_personal AND pe.estado <> 'baja'
            WHERE s.fecha_fin IS NOT NULL ORDER BY s.id_personal, s.tipo, s.fecha_fin DESC)
            UNION ALL
            (SELECT DISTINCT ON (c.id_personal) c.id_personal, 'Contrato', c.fecha_fin, false
            FROM personal_contrato c JOIN personal pe ON pe.id_personal = c.id_personal AND pe.estado <> 'baja'
            WHERE c.fecha_fin IS NOT NULL AND c.estado = 'activo' AND c.firmado
              AND NOT EXISTS (SELECT 1 FROM personal_contrato i
                  WHERE i.id_personal = c.id_personal AND i.estado = 'activo' AND i.firmado AND i.tipo = 'indefinido' AND i.fecha_fin IS NULL)
            ORDER BY c.id_personal, c.fecha_fin DESC)
        )
        SELECT * FROM venc
        WHERE (fecha - v_hoy) = ANY (CASE WHEN corto THEN ARRAY[7, 1, 0] ELSE ARRAY[30, 7, 1, 0] END)
    LOOP
        PERFORM fn_push_enviar('vencimiento', r.id_personal, r.etq || '|' || r.fecha::text);
        v_n := v_n + 1;
    END LOOP;
    RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.fn_push_vencimientos() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
