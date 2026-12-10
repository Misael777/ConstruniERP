-- Ticket #161 (05/12/2026): cada obra / área (centro de costo) puede tener un color propio, elegido desde Personal
-- (puntito al lado del nombre del grupo). Hex tipo #14B8A6. No modifica datos existentes. Idempotente.

ALTER TABLE public.centro_costo ADD COLUMN IF NOT EXISTS color text;

DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'centro_costo_color_hex') THEN
		ALTER TABLE public.centro_costo ADD CONSTRAINT centro_costo_color_hex CHECK (color IS NULL OR color ~ '^#[0-9A-Fa-f]{6}$');
	END IF;
END $$;

NOTIFY pgrst, 'reload schema';
