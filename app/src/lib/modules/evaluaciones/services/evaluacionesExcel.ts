/** Excel del reporte de evaluaciones (Evaluaciones → Reportes). Hoja "Evaluaciones" (una fila por evaluación) y hoja
 * "Detalle" (competencias y KPIs de cada una). ExcelJS + guardarArchivoBinario: igual en navegador, Windows y Android. */
import { nivelDe, nombreColaborador, nombrePeriodo, nombreProyecto, ESTADOS_EVALUACION, type EvaluacionLista } from './evaluaciones.service';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const AZUL = 'FF1E3A5F';

export async function generarEvaluacionesXLSX(lista: EvaluacionLista[], titulo: string): Promise<ArrayBuffer> {
	const ExcelJS = (await import('exceljs')).default;
	const wb = new ExcelJS.Workbook();
	wb.creator = 'Construni ERP';

	const ws = wb.addWorksheet('Evaluaciones', { views: [{ state: 'frozen', ySplit: 3 }] });
	ws.columns = [
		{ width: 32 }, { width: 24 }, { width: 14 }, { width: 30 }, { width: 10 }, { width: 18 }, { width: 12 }, { width: 24 },
		{ width: 13 }, { width: 10 }, { width: 11 }, { width: 12 }, { width: 13 }
	];
	ws.mergeCells('A1:M1');
	ws.getCell('A1').value = titulo;
	ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
	ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
	ws.getRow(1).height = 24;
	const encabezados = ['Colaborador', 'Puesto', 'Área', 'Proyecto / Obra', 'Tipo', 'Periodo', 'Fecha', 'Evaluador', 'Competencias', 'KPIs', 'Final', 'Nivel', 'Estado'];
	const h = ws.getRow(3);
	encabezados.forEach((t, i) => {
		const c = h.getCell(i + 1);
		c.value = t;
		c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
		c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
		c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
	});
	lista.forEach((e, i) => {
		const r = ws.getRow(4 + i);
		const n = nivelDe(e.puntaje_final);
		r.values = [
			nombreColaborador(e.personal),
			e.puesto ?? '',
			e.area ?? '',
			nombreProyecto(e.centro_costo),
			e.tipo === 'mensual' ? 'Mensual' : '6 Meses',
			nombrePeriodo(e.tipo, e.periodo),
			e.fecha_evaluacion ? new Date(`${e.fecha_evaluacion}T12:00:00`) : '',
			e.evaluador?.nombre ?? '',
			e.puntaje_competencias ?? '',
			e.puntaje_kpis ?? '',
			e.puntaje_final ?? '',
			n?.texto ?? '',
			ESTADOS_EVALUACION[e.estado].texto
		];
		r.getCell(7).numFmt = 'dd/mm/yyyy';
		for (const c of [9, 10, 11]) r.getCell(c).numFmt = '0.0';
		if (n) r.getCell(12).font = { bold: true, color: { argb: `FF${n.color.slice(1).toUpperCase()}` } };
		if (i % 2) r.eachCell({ includeEmpty: true }, (c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }));
	});
	ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + lista.length, column: 13 } };

	const det = wb.addWorksheet('Detalle');
	det.columns = [{ width: 32 }, { width: 18 }, { width: 12 }, { width: 30 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 10 }, { width: 40 }];
	const hd = det.getRow(1);
	['Colaborador', 'Periodo', 'Tipo', 'Competencia / KPI', 'Calificación', 'Meta', 'Resultado', 'Peso', 'Comentario / Descripción'].forEach((t, i) => {
		const c = hd.getCell(i + 1);
		c.value = t;
		c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
		c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
	});
	let fila = 2;
	for (const e of lista) {
		const nombre = nombreColaborador(e.personal);
		const periodo = nombrePeriodo(e.tipo, e.periodo);
		for (const c of e.competencias) det.getRow(fila++).values = [nombre, periodo, c.tipo === 'tecnica' ? 'Técnica' : 'Blanda', c.nombre, c.calificacion || '', '', '', '', c.comentario || ''];
		for (const k of e.kpis) det.getRow(fila++).values = [nombre, periodo, 'KPI', k.nombre, k.puntaje ?? '', `${k.meta}%`, k.resultado != null ? `${k.resultado}%` : '', `${k.peso}%`, k.descripcion ?? ''];
	}
	return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function exportarEvaluacionesXLSX(lista: EvaluacionLista[], titulo: string, archivo: string): Promise<void> {
	const buffer = await generarEvaluacionesXLSX(lista, titulo);
	const [{ guardarArchivoBinario }, { arrayBufferToBase64 }] = await Promise.all([import('$lib/shared/saveFile'), import('$lib/shared/base64')]);
	await guardarArchivoBinario(arrayBufferToBase64(buffer), archivo, XLSX_MIME);
}
