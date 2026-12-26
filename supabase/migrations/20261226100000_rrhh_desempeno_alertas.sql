-- Recursos Humanos → Desempeño → Pesos y competencias: alertas para no olvidar evaluar (pedido 25/12/2026).
--  - Cada alerta: grupo, periodicidad (sin fecha, 1 semana, 1 mes, 3 meses, 6 meses), tipo (principal = primer aviso,
--    secundaria = recordatorio más cercano) y días de aviso (sugeridos por la periodicidad, editables).
--  - El plazo cuenta desde la última evaluación cerrada del trabajador (o su ingreso si nunca fue evaluado).
--    Las alertas se calculan en la app (campana de la cabecera); aquí solo se guarda la configuración.
--  - Leer: ver_rrhh_desempeno o aprobar_evaluaciones. Cambiar: aprobar_evaluaciones (RR. HH.).

CREATE TABLE IF NOT EXISTS public.desempeno_alerta (
    id_alerta bigserial PRIMARY KEY,
    grupo text NOT NULL CHECK (grupo IN ('obrero', 'oficina', 'jefatura')),
    periodicidad text NOT NULL CHECK (periodicidad IN ('sin_fecha', 'semana', 'mes', 'trimestre', 'semestre')),
    tipo text NOT NULL CHECK (tipo IN ('principal', 'secundaria')),
    dias_aviso smallint NOT NULL DEFAULT 0 CHECK (dias_aviso BETWEEN 0 AND 90),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT desempeno_alerta_unica UNIQUE (grupo, periodicidad, tipo),
    -- Sin fecha no avisa: no lleva días.
    CONSTRAINT desempeno_alerta_sin_fecha CHECK (periodicidad <> 'sin_fecha' OR dias_aviso = 0),
    -- El aviso tiene que caer dentro del plazo (1 semana: hasta 6 días antes; 1 mes: hasta 27).
    CONSTRAINT desempeno_alerta_dentro CHECK ((periodicidad <> 'semana' OR dias_aviso < 7) AND (periodicidad <> 'mes' OR dias_aviso < 28))
);

ALTER TABLE public.desempeno_alerta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.desempeno_alerta FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.desempeno_alerta TO authenticated;
GRANT USAGE ON SEQUENCE public.desempeno_alerta_id_alerta_seq TO authenticated;
GRANT ALL ON public.desempeno_alerta TO service_role;
GRANT USAGE ON SEQUENCE public.desempeno_alerta_id_alerta_seq TO service_role;

DROP POLICY IF EXISTS desempeno_alerta_leer ON public.desempeno_alerta;
CREATE POLICY desempeno_alerta_leer ON public.desempeno_alerta FOR SELECT TO authenticated
    USING (tiene_permiso('ver_rrhh_desempeno') OR tiene_permiso('aprobar_evaluaciones'));
DROP POLICY IF EXISTS desempeno_alerta_crear ON public.desempeno_alerta;
CREATE POLICY desempeno_alerta_crear ON public.desempeno_alerta FOR INSERT TO authenticated
    WITH CHECK (tiene_permiso('aprobar_evaluaciones'));
DROP POLICY IF EXISTS desempeno_alerta_editar ON public.desempeno_alerta;
CREATE POLICY desempeno_alerta_editar ON public.desempeno_alerta FOR UPDATE TO authenticated
    USING (tiene_permiso('aprobar_evaluaciones')) WITH CHECK (tiene_permiso('aprobar_evaluaciones'));
DROP POLICY IF EXISTS desempeno_alerta_borrar ON public.desempeno_alerta;
CREATE POLICY desempeno_alerta_borrar ON public.desempeno_alerta FOR DELETE TO authenticated
    USING (tiene_permiso('aprobar_evaluaciones'));

NOTIFY pgrst, 'reload schema';
