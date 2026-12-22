-- Recursos Humanos → Subcontratistas → Nuevo Subcontrato, paso 4 "Pago y Costos" (pedido del usuario, 21/12/2026,
-- con imagen). Amplía rrhh_subcontrato:
--  - esquema_pago: cómo se paga (valorizaciones | hitos | horas). No reemplaza a modalidad_pago (partidas/planilla),
--    que sigue diciendo cómo se calcula el precio del contrato.
--  - amortizar_adelanto: el adelanto se descuenta proporcionalmente en cada valorización (como hasta hoy).
--  - incluye_mano_obra / incluye_materiales / incluye_equipos: true = a cargo del subcontratista (incluido en el precio).
--  - suministros (jsonb): [{descripcion, unidad, cantidad, observacion}] materiales que entrega CONSTRUNI (no suman al precio).
--  - tratamiento_tributario, comprobante_pago, condiciones_pago (≤ 1000 caracteres).
-- Los contratos existentes quedan con los valores por defecto (esquema "hitos" si su forma de pago ya decía hitos).
-- Idempotente.

ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS esquema_pago varchar(15) NOT NULL DEFAULT 'valorizaciones';
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS amortizar_adelanto boolean NOT NULL DEFAULT true;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS incluye_mano_obra boolean NOT NULL DEFAULT true;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS incluye_materiales boolean NOT NULL DEFAULT true;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS incluye_equipos boolean NOT NULL DEFAULT true;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS suministros jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS tratamiento_tributario varchar(20) NOT NULL DEFAULT 'por_definir';
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS comprobante_pago varchar(20) NOT NULL DEFAULT 'factura';
ALTER TABLE public.rrhh_subcontrato ADD COLUMN IF NOT EXISTS condiciones_pago text;

-- Solo la primera vez (mientras ningún contrato tenga otro esquema): los que ya pactaban pago por hitos.
UPDATE public.rrhh_subcontrato SET esquema_pago = 'hitos'
 WHERE esquema_pago = 'valorizaciones' AND (forma_pago ILIKE '%hito%' OR periodicidad_pago ILIKE '%hito%')
   AND NOT EXISTS (SELECT 1 FROM public.rrhh_subcontrato x WHERE x.esquema_pago <> 'valorizaciones');

DO $$ BEGIN
    ALTER TABLE public.rrhh_subcontrato DROP CONSTRAINT IF EXISTS rrhh_subcontrato_pago_check;
    ALTER TABLE public.rrhh_subcontrato ADD CONSTRAINT rrhh_subcontrato_pago_check
        CHECK (esquema_pago IN ('valorizaciones', 'hitos', 'horas')
               AND tratamiento_tributario IN ('por_definir', 'detraccion', 'retencion_igv', 'renta_4ta', 'no_afecto')
               AND comprobante_pago IN ('factura', 'recibo_honorarios', 'boleta', 'otro')
               AND jsonb_typeof(suministros) = 'array'
               AND char_length(coalesce(condiciones_pago, '')) <= 1000);
END $$;

NOTIFY pgrst, 'reload schema';
