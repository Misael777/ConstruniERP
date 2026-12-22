/** Archivos de Recursos Humanos → Formación: Excel del catálogo y del seguimiento, y constancia en PDF. Todo se genera en
 * el dispositivo y se guarda con guardarArchivoBinario: igual en navegador, Windows y Android. */
import { EMPRESA_DIRECCION_LINEAS, EMPRESA_NOMBRE, EMPRESA_RUC } from '$lib/shared/empresaConstantes';
import { ESTADOS_ASIGNACION, ESTADOS_CURSO, MODALIDADES_CURSO, etiquetaDe, fechaCorta, responsableCurso, type Curso, type FilaAsignacion } from './formacion.service';
import { fechaLarga } from './contratoPdf';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export type Celda = string | number | Date;
const fecha = (f: string | null): Celda => (f ? new Date(`${f}T12:00:00`) : '');

export async function guardar(buffer: ArrayBuffer, archivo: string, mime: string) {
	const [{ guardarArchivoBinario }, { arrayBufferToBase64 }] = await Promise.all([import('$lib/shared/saveFile'), import('$lib/shared/base64')]);
	await guardarArchivoBinario(arrayBufferToBase64(buffer), archivo, mime);
}

export async function tabla(titulo: string, hoja: string, columnas: [string, number][], filas: Celda[][]): Promise<ArrayBuffer> {
	const ExcelJS = (await import('exceljs')).default;
	const wb = new ExcelJS.Workbook();
	wb.creator = 'Construni ERP';
	const ws = wb.addWorksheet(hoja, { views: [{ state: 'frozen', ySplit: 3 }] });
	ws.columns = columnas.map(([, width]) => ({ width }));
	ws.mergeCells(1, 1, 1, columnas.length);
	const t = ws.getCell('A1');
	t.value = titulo;
	t.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
	t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
	ws.getRow(1).height = 24;
	columnas.forEach(([h], i) => {
		const c = ws.getRow(3).getCell(i + 1);
		c.value = h;
		c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
		c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
		c.alignment = { horizontal: 'center', vertical: 'middle' };
	});
	filas.forEach((f, i) => {
		const r = ws.getRow(4 + i);
		r.values = f;
		f.forEach((v, j) => v instanceof Date && (r.getCell(j + 1).numFmt = 'dd/mm/yyyy'));
	});
	ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + filas.length, column: columnas.length } };
	return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function exportarCursosXLSX(cursos: Curso[], archivo: string): Promise<void> {
	const b = await tabla('Catálogo de cursos', 'Cursos',
		[['Código', 12], ['Curso', 42], ['Categoría', 20], ['Modalidad', 13], ['Duración (h)', 13], ['Responsable', 34], ['Costo por participante (S/)', 26], ['Vigencia del certificado (meses)', 30], ['Estado', 12]],
		cursos.map((c) => [c.codigo, c.nombre, c.categoria, etiquetaDe(MODALIDADES_CURSO, c.modalidad), Number(c.horas), responsableCurso(c), Number(c.costo), c.vigencia_meses ?? '', ESTADOS_CURSO[c.estado].texto])
	);
	await guardar(b, archivo, XLSX_MIME);
}

export async function exportarSeguimientoXLSX(filas: FilaAsignacion[], archivo: string): Promise<void> {
	const b = await tabla('Seguimiento de la formación', 'Seguimiento',
		[['Empleado', 34], ['Documento', 14], ['Cargo', 28], ['Área', 14], ['Ruta', 36], ['Avance (%)', 12], ['Etapa actual', 38], ['Inicio', 13], ['Fecha límite', 13], ['Completada', 13], ['Estado', 13]],
		filas.map((f) => [f.nombre, f.p.numero_documento ?? '', f.cargo, f.area, f.a.titulo, f.pct, f.etapa, fecha(f.a.fecha_inicio), fecha(f.a.fecha_limite), fecha(f.a.completada_at), ESTADOS_ASIGNACION[f.estado].texto])
	);
	await guardar(b, archivo, XLSX_MIME);
}

/** Constancia con los cursos aprobados de la asignación (todas las etapas o las que lleve hasta hoy). */
export async function generarConstancia(f: FilaAsignacion, cursos: Map<number, Curso>, hoy: string): Promise<ArrayBuffer> {
	const { jsPDF } = await import('jspdf');
	const doc = new jsPDF({ unit: 'mm', format: 'a4' });
	const aprobados = f.a.avances.filter((e) => e.resultado === 'aprobado');
	const horas = aprobados.reduce((s, e) => s + Number(cursos.get(e.id_curso)?.horas ?? 0), 0);
	const IZQ = 25;
	const ANCHO = 160;
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(13);
	doc.text(EMPRESA_NOMBRE, 105, 24, { align: 'center' });
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(8.5);
	[`RUC ${EMPRESA_RUC}`, ...EMPRESA_DIRECCION_LINEAS].forEach((l, i) => doc.text(l, 105, 29 + i * 4, { align: 'center' }));
	doc.setDrawColor(37, 99, 235);
	doc.setLineWidth(0.6);
	doc.line(IZQ, 43, IZQ + ANCHO, 43);
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(18);
	doc.text('CONSTANCIA DE CAPACITACIÓN', 105, 60, { align: 'center' });
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(11);
	const documento = f.p.numero_documento ? `, identificado(a) con ${{ DNI: 'DNI', CE: 'carné de extranjería', PAS: 'pasaporte' }[f.p.tipo_documento]} N.° ${f.p.numero_documento}` : '';
	const puesto = f.cargo ? `, ${f.cargo}` : '';
	const hecho = f.a.completada_at
		? `completó «${f.a.titulo}» el ${fechaLarga(f.a.completada_at)}`
		: `aprobó ${aprobados.length} de ${f.a.avances.length} etapas de «${f.a.titulo}», que tiene en curso a la fecha de esta constancia`;
	const texto = `Se deja constancia de que ${f.nombre}${documento}${puesto}, ${hecho}. Los cursos aprobados suman ${Math.round(horas * 10) / 10} horas:`;
	const lineas = doc.splitTextToSize(texto, ANCHO) as string[];
	doc.text(lineas, IZQ, 76, { lineHeightFactor: 1.5 });
	let y = 76 + lineas.length * 5.9 + 6;
	const X = [IZQ + 2, IZQ + 86, IZQ + 101, IZQ + 124, IZQ + 158]; // curso · horas · fecha · vence · nota (der.)
	const cabecera = () => {
		doc.setFillColor(37, 99, 235);
		doc.rect(IZQ, y, ANCHO, 8, 'F');
		doc.setTextColor(255);
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(9);
		['Curso', 'Horas', 'Aprobado', 'Vence'].forEach((h, i) => doc.text(h, X[i], y + 5.4));
		doc.text('Nota', X[4], y + 5.4, { align: 'right' });
		doc.setTextColor(0);
		doc.setFont('helvetica', 'normal');
		y += 8;
	};
	cabecera();
	doc.setLineWidth(0.2);
	doc.setDrawColor(203, 213, 225);
	for (const e of aprobados) {
		const c = cursos.get(e.id_curso);
		const nombre = doc.splitTextToSize(c?.nombre ?? '', 80) as string[];
		const alto = nombre.length * 4.2 + 4;
		if (y + alto > 235) {
			doc.addPage();
			y = 25;
			cabecera();
		}
		doc.text(nombre, X[0], y + 5.2);
		doc.text(String(Number(c?.horas ?? 0)), X[1], y + 5.2);
		doc.text(fechaCorta(e.fecha_fin), X[2], y + 5.2);
		doc.text(e.certificado_vence ? fechaCorta(e.certificado_vence) : 'No vence', X[3], y + 5.2);
		doc.text(e.nota == null ? '—' : String(Number(e.nota)), X[4], y + 5.2, { align: 'right' });
		y += alto;
		doc.line(IZQ, y, IZQ + ANCHO, y);
	}
	doc.setFontSize(11);
	doc.text(`Lima, ${fechaLarga(hoy)}`, IZQ + ANCHO, y + 14, { align: 'right' });
	doc.setDrawColor(0);
	doc.line(70, 262, 140, 262);
	doc.setFontSize(9.5);
	doc.text('Recursos Humanos', 105, 267, { align: 'center' });
	doc.text(EMPRESA_NOMBRE, 105, 272, { align: 'center' });
	return doc.output('arraybuffer');
}
export async function descargarConstancia(f: FilaAsignacion, cursos: Map<number, Curso>, hoy: string): Promise<void> {
	const nombre = f.nombre.replace(/[\\/:*?"<>|]+/g, ' ').trim();
	await guardar(await generarConstancia(f, cursos, hoy), `Constancia ${nombre} ${hoy}.pdf`, 'application/pdf');
}
