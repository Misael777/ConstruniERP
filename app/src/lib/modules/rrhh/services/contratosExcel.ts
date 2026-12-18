/** Excel de Recursos Humanos → Contratos (lo que se ve con los filtros). ExcelJS + guardarArchivoBinario: igual en
 * navegador, Windows y Android. */
import { etiquetaTipo, nombreEmpleado, textoEstado, type FilaContrato } from './contratos.service';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function generarContratosXLSX(filas: FilaContrato[]): Promise<ArrayBuffer> {
	const ExcelJS = (await import('exceljs')).default;
	const wb = new ExcelJS.Workbook();
	wb.creator = 'Construni ERP';
	const ws = wb.addWorksheet('Contratos', { views: [{ state: 'frozen', ySplit: 3 }] });
	ws.columns = [34, 14, 28, 14, 16, 14, 13, 13, 20, 13, 40].map((width) => ({ width }));
	ws.mergeCells('A1:K1');
	const titulo = ws.getCell('A1');
	titulo.value = 'Contratos de empleados';
	titulo.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
	titulo.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
	ws.getRow(1).height = 24;
	['Empleado', 'Documento', 'Cargo', 'Área', 'N.º de contrato', 'Tipo', 'Inicio', 'Fin', 'Estado', 'Firma', 'Observación'].forEach((h, i) => {
		const c = ws.getRow(3).getCell(i + 1);
		c.value = h;
		c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
		c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
		c.alignment = { horizontal: 'center', vertical: 'middle' };
	});
	const fecha = (f: string | null) => (f ? new Date(`${f}T12:00:00`) : '');
	filas.forEach((f, i) => {
		const r = ws.getRow(4 + i);
		r.values = [
			nombreEmpleado(f.p), f.p.numero_documento ?? '', f.cargo, f.area, f.c.numero ?? '', etiquetaTipo(f.tipo),
			fecha(f.c.fecha_inicio), fecha(f.c.fecha_fin), textoEstado(f), fecha(f.c.fecha_firma), f.c.observacion ?? ''
		];
		for (const c of [7, 8, 10]) r.getCell(c).numFmt = 'dd/mm/yyyy';
	});
	ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + filas.length, column: 11 } };
	return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function exportarContratosXLSX(filas: FilaContrato[], archivo: string): Promise<void> {
	const buffer = await generarContratosXLSX(filas);
	const [{ guardarArchivoBinario }, { arrayBufferToBase64 }] = await Promise.all([import('$lib/shared/saveFile'), import('$lib/shared/base64')]);
	await guardarArchivoBinario(arrayBufferToBase64(buffer), archivo, XLSX_MIME);
}
