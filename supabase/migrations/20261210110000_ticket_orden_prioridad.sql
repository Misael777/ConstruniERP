-- Pedido de Romina (10/12/2026): un orden de prioridad para los tickets pendientes, que se pueda mover
-- (arrastrar) desde el Panel Developer, para que se vea en qué orden se van a atender.
-- orden_prioridad: 1 = lo primero a atender. NULL = todavía sin ordenar (ticket nuevo): se muestra al final.

ALTER TABLE public.ticket ADD COLUMN IF NOT EXISTS orden_prioridad integer;

CREATE INDEX IF NOT EXISTS idx_ticket_orden_prioridad ON public.ticket (orden_prioridad);

-- Orden inicial de lo que está pendiente hoy: primero por la prioridad que ya tenían (crítica, alta, media,
-- baja) y luego por antigüedad. Abiertos/en progreso y rechazados se numeran cada uno por su lado, igual
-- que los grupos del Panel Developer.
WITH numerados AS (
	SELECT id_ticket,
		row_number() OVER (
			PARTITION BY (estado = 'rechazado')
			ORDER BY CASE prioridad WHEN 'critica' THEN 1 WHEN 'alta' THEN 2 WHEN 'media' THEN 3 ELSE 4 END, created_at
		) AS n
	FROM public.ticket
	WHERE estado IN ('abierto', 'en_progreso', 'rechazado') AND orden_prioridad IS NULL
)
UPDATE public.ticket t SET orden_prioridad = numerados.n FROM numerados WHERE t.id_ticket = numerados.id_ticket;
