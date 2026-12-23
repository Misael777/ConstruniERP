-- Egreso financiado por otro proyecto o área (pedido de la clienta, 22/12/2026): la transferencia interna que
-- se crea junto con el egreso guarda a qué egreso financia, para mostrar "Transacción externa vinculada: N° X"
-- al consultarla (y, del lado del egreso, con qué transferencia interna se financió).
ALTER TABLE public.transaccion
	ADD COLUMN IF NOT EXISTS id_transaccion_egreso_financiado bigint
	REFERENCES public.transaccion (id_transaccion) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transaccion_egreso_financiado
	ON public.transaccion (id_transaccion_egreso_financiado)
	WHERE id_transaccion_egreso_financiado IS NOT NULL;

COMMENT ON COLUMN public.transaccion.id_transaccion_egreso_financiado IS
	'Solo en transferencias internas creadas con "¿Financiado por otro proyecto o área? = Sí": el egreso externo que financian.';

NOTIFY pgrst, 'reload schema';
