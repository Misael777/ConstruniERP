-- Ticket #158 (05/12/2026): adjuntar en la ficha del trabajador su DNI (PDF o imagen) y su Certiadulto / Certijoven
-- (PDF; es el mismo certificado, Certijoven si tiene menos de 28 años). Enlaces de Drive, igual que foto_url.
-- No modifica datos existentes. Idempotente.

ALTER TABLE public.personal ADD COLUMN IF NOT EXISTS dni_url text;
ALTER TABLE public.personal ADD COLUMN IF NOT EXISTS certiadulto_url text;

NOTIFY pgrst, 'reload schema';
