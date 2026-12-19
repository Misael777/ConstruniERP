/** Ticket #172 — filas de Flujo y financiamiento por apartado y a qué fila va cada categoría del ERP (según las imágenes de la clienta). */
export type Ambito = 'obra' | 'consultoria' | 'corporativo';
export type Bloque = 'ingreso' | 'directo' | 'indirecto' | 'operativo' | 'utilidad';

export interface Grupo {
	clave: string;
	bloque: Bloque;
	titulo: string;
}
export interface Concepto {
	clave: string;
	grupo: string;
	nombre: string;
	oculto?: boolean;
	/** Fila agregada por el usuario. */
	propio?: boolean;
}

const g = (clave: string, bloque: Bloque, titulo: string): Grupo => ({ clave, bloque, titulo });
/** Títulos fijos: no se editan. */
export const GRUPOS: Record<Ambito, Grupo[]> = {
	obra: [
		g('ing', 'ingreso', 'Ingresos'),
		g('cd', 'directo', 'Costo directo'),
		g('mat', 'directo', 'Materiales, EPP y otros'),
		g('sub', 'directo', 'Subcontratos'),
		g('alq', 'directo', 'Alquileres'),
		g('ci', 'indirecto', 'Costo indirecto'),
		g('uti', 'utilidad', 'Utilidad')
	],
	consultoria: [
		g('ing', 'ingreso', 'Ingresos'),
		g('hon', 'directo', 'Honorarios'),
		g('alq', 'operativo', 'Alquileres'),
		g('ser', 'operativo', 'Servicios'),
		g('sub', 'operativo', 'Subcontratos'),
		g('com', 'operativo', 'Compras'),
		g('mov', 'operativo', 'Movilidad')
	],
	corporativo: [
		g('hon', 'operativo', 'Honorarios'),
		g('alq', 'operativo', 'Alquileres'),
		g('ser', 'operativo', 'Servicios'),
		g('pre', 'operativo', 'Pagos de préstamos y tarjetas'),
		g('com', 'operativo', 'Compras'),
		g('mov', 'operativo', 'Movilidad'),
		g('imp', 'operativo', 'Impuestos')
	]
};

const c = (grupo: string, filas: Record<string, string>): Concepto[] => Object.entries(filas).map(([k, nombre]) => ({ clave: `${grupo}_${k}`, grupo, nombre }));
export const CONCEPTOS: Record<Ambito, Concepto[]> = {
	obra: [
		...c('ing', { venta: 'Venta contractual', adelanto: 'Adelanto en efectivo', amortizacion: 'Amortización de adelanto', otros: 'Otros pagos del cliente' }),
		...c('cd', { varios: 'Gastos varios' }),
		...c('mat', { acero: 'Acero corrugado', otros: 'Otros materiales' }),
		...c('sub', { principal: 'Subcontratista principal', otros: 'Otros subcontratistas', sindicato: 'Sindicato' }),
		...c('alq', { alquileres: 'Alquileres' }),
		...c('ci', { planillas: 'Planillas', inspector: 'Inspector municipal', seguros: 'Seguros y pólizas', epp: 'EPP y preventivos', caja_chica: 'Caja chica', varios: 'Gastos varios' }),
		...c('uti', { tecnica: 'Oficina técnica', varios: 'Gastos varios' })
	],
	consultoria: [
		...c('ing', { adelanto: 'Adelanto', abonos: 'Abonos' }),
		...c('hon', { tecnica: 'Oficina técnica', firma: 'Honorarios firma', comision: 'Comisión ventas', gestoria: 'Gestoría de proyectos', otros: 'Otros honorarios' }),
		...c('alq', { otros: 'Otros alquileres' }),
		...c('ser', { internet: 'Internet', imprenta: 'Imprenta', almacenamiento: 'Almacenamiento', municipalidad: 'Municipalidad', sunarp: 'SUNARP', otros: 'Otros servicios' }),
		...c('sub', { calicatas: 'Calicatas', laboratorio: 'Ensayos de laboratorio', topografico: 'Equipo topográfico', otros: 'Otros subcontratos' }),
		...c('com', { limpieza: 'Útiles de limpieza', oficina: 'Útiles de oficina', alimentos: 'Alimentos', peajes: 'Peajes', otros: 'Otras compras' }),
		...c('mov', { visita: 'Visita técnica', envios: 'Envíos y recojos', otros: 'Otras movilidades' })
	],
	corporativo: [
		...c('hon', { administracion: 'Administración', gestion: 'Gestión de obra', coordinacion: 'Coordinación de obra', comercial: 'Comercial', marketing: 'Marketing', otros: 'Otros honorarios' }),
		...c('alq', { oficina: 'Oficina' }),
		...c('ser', { agua_luz: 'Agua y luz', ascensor: 'Mantenimiento ascensor', publicidad: 'Publicidad', emergencia: 'Emergencia', limpieza: 'Limpieza', otros: 'Otros servicios' }),
		...c('pre', { tarjeta_pierina: 'Tarjeta de crédito Pierina', tarjeta_primo: 'Tarjeta de primo de Willy', otros: 'Otros pagos de préstamos' }),
		...c('com', { comida: 'Comida', otros: 'Otras compras' }),
		...c('mov', { prospectos: 'Prospectos de ventas', oficina: 'Oficina', produccion: 'Producción', otros: 'Otras movilidades' }),
		...c('imp', { igv: 'IGV', renta: 'Renta', tasas: 'Tasas municipales' })
	]
};

/** Categoría (sin tildes, en minúsculas) → fila habitual. Solo las evidentes; el resto queda en "Por clasificar". */
export const REGLAS: Record<Ambito, { entrada: [RegExp, string][]; salida: [RegExp, string][] }> = {
	obra: {
		entrada: [
			[/^adelanto/, 'ing_adelanto'],
			[/^(valorizacion|venta|abonos?$)/, 'ing_venta'],
			[/^detraccion/, 'ing_otros']
		],
		salida: [
			[/^acero/, 'mat_acero'],
			[/^(compras|otras compras|material|otros materiales|reembolso - compra de materiales|premezclado|ladrillo|concreto|arena|confitillo|piedra)/, 'mat_otros'],
			[/^sindicato/, 'sub_sindicato'],
			[/^maestro de obra principal/, 'sub_principal'],
			[/^(sub ?contrata|otras subcontratos|otros subcontratos)/, 'sub_otros'],
			[/^(alquiler|otros alquiler)/, 'alq_alquileres'],
			[/^planilla/, 'ci_planillas'],
			[/^(inspeccion de obra|inspector|municipalidad)/, 'ci_inspector'],
			[/^(sctr|seguro)/, 'ci_seguros'],
			[/^(epp|equipo de seguridad)/, 'ci_epp'],
			[/^caja chica/, 'ci_caja_chica'],
			[/^gastos generales/, 'ci_varios'],
			[/^utilidad/, 'uti_varios'],
			[/^oficina tecnica/, 'uti_tecnica']
		]
	},
	consultoria: {
		entrada: [
			[/^adelanto/, 'ing_adelanto'],
			[/^(abono|honorario|servicio|valorizacion|detraccion)/, 'ing_abonos']
		],
		salida: [
			[/^oficina tecnica/, 'hon_tecnica'],
			[/^honorarios firma/, 'hon_firma'],
			[/^comision/, 'hon_comision'],
			[/^gestor/, 'hon_gestoria'],
			[/^(honorarios|otros honorarios)/, 'hon_otros'],
			[/^(alquiler|otros alquiler)/, 'alq_otros'],
			[/^internet/, 'ser_internet'],
			[/^imprenta/, 'ser_imprenta'],
			[/^almacenamiento/, 'ser_almacenamiento'],
			[/^municipalidad/, 'ser_municipalidad'],
			[/^sunarp/, 'ser_sunarp'],
			[/^(servicio|otros servicios)/, 'ser_otros'],
			[/^calicatas/, 'sub_calicatas'],
			[/^ensayos/, 'sub_laboratorio'],
			[/^equipo topografico/, 'sub_topografico'],
			[/^(sub ?contrata|otros subcontratos)/, 'sub_otros'],
			[/^utiles de limpieza/, 'com_limpieza'],
			[/^utiles de oficina/, 'com_oficina'],
			[/^alimentos/, 'com_alimentos'],
			[/^peajes/, 'com_peajes'],
			[/^(compras|otras compras|ferreteria)/, 'com_otros'],
			[/^visita tecnica/, 'mov_visita'],
			[/^envios/, 'mov_envios'],
			[/^(movilidad|otras movilidades)/, 'mov_otros']
		]
	},
	corporativo: {
		entrada: [],
		salida: [
			[/^administracion/, 'hon_administracion'],
			[/^gestion de obra/, 'hon_gestion'],
			[/^coordinacion/, 'hon_coordinacion'],
			[/^comercial/, 'hon_comercial'],
			[/^marketing/, 'hon_marketing'],
			[/^(honorarios|otros honorarios)/, 'hon_otros'],
			[/^alquiler/, 'alq_oficina'],
			[/^agua y luz/, 'ser_agua_luz'],
			[/^mantenimiento ascensor/, 'ser_ascensor'],
			[/^publicidad/, 'ser_publicidad'],
			[/^emergencia/, 'ser_emergencia'],
			[/^limpieza/, 'ser_limpieza'],
			[/^(servicio|otros servicios)/, 'ser_otros'],
			[/^tarjeta de credito pierina/, 'pre_tarjeta_pierina'],
			[/^tarjeta de primo/, 'pre_tarjeta_primo'],
			[/^(prestamos?|reembolso)$/, 'pre_otros'],
			[/^comida/, 'com_comida'],
			[/^(compras|otras compras)/, 'com_otros'],
			[/^prospectos/, 'mov_prospectos'],
			[/^produccion/, 'mov_produccion'],
			[/^movilidad/, 'mov_otros'],
			[/^igv/, 'imp_igv'],
			[/^renta/, 'imp_renta'],
			[/^tasas/, 'imp_tasas']
		]
	}
};
