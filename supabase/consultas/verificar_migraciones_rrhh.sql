-- SOLO LECTURA. Pegar en el SQL Editor de PRODUCCIÓN: dice qué falta correr, en orden.
WITH col(v, t, c) AS (VALUES
  ('20261103150000_horario_libre', 'horario', 'tipo'),
  ('20261107120000_personal_foto', 'personal', 'foto_url'),
  ('20261107140000_personal_referente', 'personal', 'referente_nombre'),
  ('20261110120000_personal_cargo_historial', 'personal_cargo_historial', 'cargo'),
  ('20261111120100_personal_vinculo_empleador', 'personal', 'vinculo'),
  ('20261112120100_personal_historial_asignacion', 'personal_historial_asignacion', 'tipo'),
  ('20261116120000_personal_obras', 'personal_obra', 'id_personal'),
  ('20261106120000_tareo_planilla', 'tareo_feriado', 'fecha'),
  ('20261106130000_mi_asistencia', 'personal', 'id_empleado'),
  ('20261210110000_ticket_orden_prioridad', 'ticket', 'orden_prioridad'),
  ('20261212110000_jefes_y_responsables_obra', 'personal_jefe', 'id_personal'),
  ('20261217120000_rrhh_evaluaciones', 'rrhh_evaluacion', 'id_evaluacion'),
  ('20261218100000_rrhh_subcontratistas', 'rrhh_subcontrato', 'id_subcontrato'),
  ('20261218110000_rrhh_subcontrato_detalle', 'rrhh_subcontrato', 'garantia_pct'),
  ('20261218120000_rrhh_subcontrato_condiciones', 'rrhh_subcontrato', 'plazo_ejecucion'),
  ('20261218130000_rrhh_subcontrato_alcance', 'rrhh_subcontrato', 'objetivo'),
  ('20261218140000_rrhh_bonos', 'rrhh_bono', 'id_bono'),
  ('20261219100000_rrhh_subcontratistas_aprobacion', 'rrhh_valorizacion', 'revisado_por'),
  ('20261219110000_rrhh_bono_autor_y_supervisor', 'rrhh_bono', 'creado_por')
), r AS (
  SELECT v, EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = t AND i.column_name = c) AS ok FROM col
  UNION ALL
  SELECT '20261105120000_personal_pin_correlativo', to_regclass('public.personal_pin_seq') IS NOT NULL
  UNION ALL
  SELECT '20261104120000_comprobante_venta', to_regclass('public.comprobante_venta_folio_seq') IS NOT NULL
  UNION ALL
  SELECT '20261211100000_areas_obra_consultoria_corporativo', (SELECT count(DISTINCT lower(btrim(a.nombre))) = 3 FROM public.area a WHERE lower(btrim(a.nombre)) IN ('obra', 'consultoría', 'corporativo'))
  UNION ALL
  SELECT '20261217100000_permisos_recursos_humanos', EXISTS (SELECT 1 FROM public.permisos WHERE nombre = 'ver_rrhh_subcontratistas')
)
SELECT v AS migracion, CASE WHEN ok THEN 'ya está' ELSE 'FALTA' END AS estado FROM r ORDER BY v;
