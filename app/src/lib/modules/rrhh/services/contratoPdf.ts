/**
 * PDF del contrato según la plantilla (plazo fijo, indefinido o convenio de prácticas). Texto real con jsPDF (se puede
 * buscar y copiar), igual en navegador, Windows y Android. Lo que el ERP no conoce (representante legal, centro de
 * estudios) sale con una línea para completarlo a mano.
 * Los textos son una base general: los debe revisar el asesor legal de la empresa antes de usarlos.
 */
import { EMPRESA_DIRECCION_LINEAS, EMPRESA_NOMBRE, EMPRESA_RUC } from '$lib/shared/empresaConstantes';
import { montoEnLetras } from '$lib/shared/numeroALetras';
import type { DatosContrato } from './contratos.service';
import { JORNADAS, duracionTexto, etiquetaModalidad, type DetalleContratoDatos } from './contratoNuevo.service';

export interface PersonaContrato {
	nombre: string;
	tipoDocumento: string;
	numeroDocumento: string;
	direccion: string;
}
export interface TextoContrato {
	titulo: string;
	intro: string;
	clausulas: { titulo: string; texto: string }[];
	cierre: string;
	rotulos: [string, string];
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const fechaLarga = (f: string) => {
	const [a, m, d] = f.split('-').map(Number);
	return `${d} de ${MESES[m - 1]} de ${a}`;
};
const LINEA = '______________________';
const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${montoEnLetras(n)})`;
const ORDINAL = ['PRIMERA', 'SEGUNDA', 'TERCERA', 'CUARTA', 'QUINTA', 'SEXTA', 'SÉPTIMA', 'OCTAVA', 'NOVENA', 'DÉCIMA', 'UNDÉCIMA', 'DUODÉCIMA'];

export function textoContrato(d: DatosContrato, det: DetalleContratoDatos, p: PersonaContrato, hoy: string): TextoContrato {
	const practicas = d.tipo === 'practicante';
	const ella = practicas ? 'EL PRACTICANTE' : 'EL TRABAJADOR';
	const modalidad = etiquetaModalidad(det.modalidad);
	const jornada = JORNADAS.find((j) => j.value === det.jornada)?.texto ?? 'jornada acordada por las partes';
	const abono = det.cuenta_abono.trim() ? `mediante abono en la cuenta ${det.cuenta_abono.trim()}` : 'mediante abono en la cuenta bancaria que se indique';
	const jefe = det.jefe.trim() ? ` Reportará a ${det.jefe.trim()}.` : '';
	const vigencia = d.fecha_fin
		? `Rige desde el ${fechaLarga(d.fecha_inicio)} hasta el ${fechaLarga(d.fecha_fin)} (${duracionTexto(d.fecha_inicio, d.fecha_fin)}). Concluye al vencer ese plazo, sin necesidad de aviso previo. Toda prórroga o renovación se acordará por escrito antes del vencimiento.`
		: `Se celebra a plazo indeterminado y rige desde el ${fechaLarga(d.fecha_inicio)}.`;
	const datos = { titulo: 'PROTECCIÓN DE DATOS PERSONALES', texto: `${ella} toma conocimiento de que sus datos personales serán tratados para gestionar esta relación y cumplir las obligaciones legales de LA EMPRESA, conforme a la Ley N.° 29733 y su reglamento.` };
	const puesto = `${ella} desempeñará ${practicas ? 'sus prácticas como' : 'el cargo de'} ${det.cargo.trim()}, en el área ${det.area ?? LINEA}.${jefe}`;
	const lugar = `El lugar ${practicas ? 'de las prácticas' : 'de trabajo'} será ${det.lugar.trim()}. Se cumplirá una ${jornada}, en el horario que LA EMPRESA comunique dentro de los límites legales.`;

	const partes = practicas
		? [
				{ titulo: 'OBJETO', texto: `Por este convenio, LA EMPRESA brinda a EL PRACTICANTE capacitación en la modalidad de ${modalidad.toLowerCase()}, conforme a la Ley N.° 28518 y su reglamento. Centro de estudios: ${LINEA}. Especialidad: ${LINEA}.` },
				{ titulo: 'PUESTO', texto: puesto },
				{ titulo: 'VIGENCIA', texto: vigencia },
				{ titulo: 'LUGAR Y JORNADA', texto: lugar },
				{ titulo: 'SUBVENCIÓN', texto: `LA EMPRESA otorgará una subvención económica mensual de ${soles(det.sueldo ?? 0)}, ${abono}. No tiene carácter remunerativo.` },
				{ titulo: 'COMPROMISOS', texto: 'LA EMPRESA dirigirá y supervisará las prácticas y contará con el seguro que exige la ley. EL PRACTICANTE cumplirá las actividades formativas, las normas internas y las de seguridad, y guardará reserva de la información a la que acceda.' },
				datos
			]
		: [
				...(d.tipo === 'plazo_fijo'
					? [{ titulo: 'MODALIDAD Y CAUSA OBJETIVA', texto: `El contrato se celebra bajo la modalidad de ${modalidad.toLowerCase()}, regulada en el TUO del Decreto Legislativo N.° 728, aprobado por D.S. N.° 003-97-TR. La causa objetiva que justifica la contratación temporal es: ${det.causa_objetiva.trim()}` }]
					: []),
				{ titulo: 'CARGO', texto: puesto },
				{ titulo: 'VIGENCIA', texto: vigencia },
				{
					titulo: 'PERIODO DE PRUEBA',
					texto: !det.periodo_prueba
						? 'Las partes acuerdan que no habrá periodo de prueba.'
						: `El periodo de prueba es de ${det.periodo_prueba} meses desde el inicio de labores.${det.periodo_prueba > 3 ? ` Se amplía sobre el plazo general de tres meses por tratarse de un puesto ${det.periodo_prueba === 12 ? 'de dirección' : 'calificado o de confianza'}.` : ''}`
				},
				{ titulo: 'LUGAR Y JORNADA', texto: lugar },
				{
					titulo: 'REMUNERACIÓN',
					texto: `EL TRABAJADOR percibirá una remuneración bruta mensual de ${soles(det.sueldo ?? 0)}, ${abono}, sujeta a los descuentos de ley.${det.asignacion_familiar ? ' Percibirá además la asignación familiar que establece la Ley N.° 25129.' : ''} Los beneficios sociales se otorgarán según el régimen laboral aplicable.`
				},
				{ titulo: 'SISTEMA DE PENSIONES', texto: `EL TRABAJADOR está afiliado o se afiliará a: ${det.sistema_pension ?? LINEA}.` },
				{ titulo: 'OBLIGACIONES', texto: 'EL TRABAJADOR cumplirá sus funciones de buena fe, el reglamento interno y las normas de seguridad y salud en el trabajo, y guardará reserva de la información de LA EMPRESA. LA EMPRESA cumplirá las obligaciones que le impone la legislación laboral.' },
				datos,
				{ titulo: 'NORMAS APLICABLES', texto: 'En lo no previsto, se aplica la legislación laboral peruana vigente.' }
			];
	return {
		titulo: practicas ? `CONVENIO DE ${modalidad.toUpperCase()}` : d.tipo === 'indefinido' ? 'CONTRATO DE TRABAJO A PLAZO INDETERMINADO' : `CONTRATO DE TRABAJO SUJETO A MODALIDAD: ${modalidad.toUpperCase()}`,
		intro: `Conste por el presente documento que celebran, de una parte, ${EMPRESA_NOMBRE}, con RUC N.° ${EMPRESA_RUC}, con domicilio en ${EMPRESA_DIRECCION_LINEAS.join(', ')}, representada por ${LINEA}, con DNI N.° ______________, a quien se denominará LA EMPRESA; y de la otra parte, ${p.nombre}, con ${p.tipoDocumento} N.° ${p.numeroDocumento || LINEA}, con domicilio en ${p.direccion.trim() || LINEA}, a quien se denominará ${ella}; en los términos siguientes:`,
		clausulas: partes.map((c, i) => ({ titulo: `${ORDINAL[i]}: ${c.titulo}`, texto: c.texto })),
		cierre: `Leído el documento, las partes lo suscriben ${det.firma === 'digital' ? 'con firma digital' : 'en dos ejemplares de igual valor'}. Fecha de emisión: ${fechaLarga(hoy)}.`,
		rotulos: ['LA EMPRESA', ella]
	};
}

export async function generarContratoPdf(d: DatosContrato, det: DetalleContratoDatos, p: PersonaContrato, hoy: string): Promise<ArrayBuffer> {
	const { default: JsPDF } = await import('jspdf');
	const doc = new JsPDF({ unit: 'mm', format: 'a4' });
	const tx = textoContrato(d, det, p, hoy);
	const X = 25;
	const ANCHO = 160;
	const FIN = 272;
	const ALTO = 5.2;
	let y = 25;
	const espacio = (mm: number) => {
		if (y + mm <= FIN) return;
		doc.addPage();
		y = 25;
	};
	const parrafo = (texto: string, negrita = false, centrado = false) => {
		doc.setFont('helvetica', negrita ? 'bold' : 'normal');
		for (const linea of doc.splitTextToSize(texto, ANCHO) as string[]) {
			espacio(ALTO);
			doc.text(linea, centrado ? 105 : X, y, centrado ? { align: 'center' } : undefined);
			y += ALTO;
		}
	};
	doc.setFontSize(13);
	parrafo(tx.titulo, true, true);
	doc.setFontSize(10.5);
	parrafo(`N.° ${d.numero.trim()}`, false, true);
	y += 4;
	parrafo(tx.intro);
	for (const c of tx.clausulas) {
		y += 3;
		espacio(ALTO * 3); // el título no queda solo al pie de la hoja
		parrafo(c.titulo, true);
		parrafo(c.texto);
	}
	y += 3;
	parrafo(tx.cierre);
	espacio(45);
	y += 28;
	doc.setFontSize(9.5);
	const firmas: [number, string, string, string][] = [
		[60, tx.rotulos[0], EMPRESA_NOMBRE, `RUC ${EMPRESA_RUC}`],
		[150, tx.rotulos[1], p.nombre, `${p.tipoDocumento} ${p.numeroDocumento}`]
	];
	for (const [cx, rotulo, nombre, numero] of firmas) {
		doc.line(cx - 32, y, cx + 32, y);
		doc.setFont('helvetica', 'bold');
		doc.text(rotulo, cx, y + 5, { align: 'center' });
		doc.setFont('helvetica', 'normal');
		const lineas = doc.splitTextToSize(nombre, 66) as string[];
		doc.text(lineas, cx, y + 10, { align: 'center' });
		doc.text(numero, cx, y + 10 + lineas.length * 4.2, { align: 'center' });
	}
	const total = doc.getNumberOfPages();
	for (let i = 1; i <= total; i++) {
		doc.setPage(i);
		doc.setFontSize(8);
		doc.text(`Página ${i} de ${total}`, 105, 287, { align: 'center' });
	}
	return doc.output('arraybuffer');
}
