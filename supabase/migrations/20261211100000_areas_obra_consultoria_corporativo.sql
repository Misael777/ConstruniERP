-- Área / Departamento del empleado (IAM → Empleados): las opciones pasan a ser Obra, Consultoría y Corporativo,
-- las mismas tres de Asistencia y de los Centros de Costos.
-- Solo agrega las tres áreas. No borra ni cambia las áreas anteriores (Gerencia, Oficina Técnica, Operaciones…) ni el
-- área de ningún empleado: el formulario deja de ofrecerlas, pero quien ya tenga una la conserva hasta que se edite.
-- Idempotente.

INSERT INTO public.area (id, nombre)
SELECT COALESCE((SELECT max(id) FROM public.area), 0) + v.orden, v.nombre
FROM (VALUES (1, 'Obra'), (2, 'Consultoría'), (3, 'Corporativo')) AS v(orden, nombre)
WHERE NOT EXISTS (SELECT 1 FROM public.area a WHERE lower(a.nombre) = lower(v.nombre))
ON CONFLICT DO NOTHING;

-- La secuencia del id sigue después de las filas insertadas con id explícito.
SELECT setval('public.area_id_seq', GREATEST((SELECT max(id) FROM public.area), 1));
