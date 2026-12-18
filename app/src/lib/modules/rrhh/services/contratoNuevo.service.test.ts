import { describe, expect, it } from 'vitest';
import type { DatosContrato } from './contratos.service';
import { alCambiarTipo, detalleVacio, duracionTexto, validarGeneracion } from './contratoNuevo.service';
import { generarContratoPdf, textoContrato } from './contratoPdf';

const d: DatosContrato = { id_personal: 1, numero: '015-2027', tipo: 'plazo_fijo', fecha_inicio: '2027-01-11', fecha_fin: '2027-07-10', firmado: false, fecha_firma: null, archivo_url: null, observacion: '', id_contrato_origen: null };
const det = { ...detalleVacio(), causa_objetiva: 'Apertura de la obra Los Álamos.', cargo: 'Asistente de ventas', area: 'Corporativo', jefe: 'Carla Medina', lugar: 'Oficina principal', sueldo: 2200, sistema_pension: 'ONP' };
const p = { nombre: 'Luis Quispe Ramos', tipoDocumento: 'DNI', numeroDocumento: '45781236', direccion: '' };
const todo = (x: ReturnType<typeof textoContrato>) => [x.titulo, x.intro, ...x.clausulas.flatMap((c) => [c.titulo, c.texto]), x.cierre].join('\n');

describe('nuevo contrato', () => {
	it('duración calculada, con ambas fechas incluidas', () => {
		expect(duracionTexto('2027-01-11', '2027-07-10')).toBe('6 meses');
		expect(duracionTexto('2027-01-01', '2027-12-31')).toBe('1 año');
		expect(duracionTexto('2027-01-01', '2028-02-03')).toBe('1 año, 1 mes y 3 días');
		expect(duracionTexto('2027-01-31', '2027-02-27')).toBe('1 mes');
		expect(duracionTexto('2027-01-01', '2027-01-01')).toBe('1 día');
		expect(duracionTexto('2027-02-01', '2027-01-01')).toBe('');
		expect(duracionTexto('2027-02-01', null)).toBe('');
	});
	it('lo que se exige para generar', () => {
		const v = (o = {}, e = {}) => validarGeneracion({ ...d, ...o }, { ...det, ...e }, [], null);
		expect(v()).toBeNull();
		expect(v({}, { causa_objetiva: ' ' })).toMatch(/causa objetiva/);
		expect(v({}, { sueldo: 0 })).toMatch(/sueldo/);
		expect(v({}, { sistema_pension: null })).toMatch(/pensiones/);
		expect(v({}, { plantilla: 'indefinido' })).toMatch(/plantilla/);
		expect(v({ tipo: 'practicante' }, { ...alCambiarTipo('practicante', det), sistema_pension: null })).toBeNull();
		expect(v({ tipo: 'indefinido', fecha_fin: null }, { ...alCambiarTipo('indefinido', det), causa_objetiva: '' })).toBeNull();
	});
	it('cambiar de tipo ajusta modalidad, prueba, jornada y plantilla', () => {
		const pr = { ...det, ...alCambiarTipo('practicante', det) };
		expect(pr).toMatchObject({ modalidad: 'preprofesional', periodo_prueba: 0, jornada: 'practicas', plantilla: 'practicante' });
		expect(alCambiarTipo('plazo_fijo', pr)).toEqual({ modalidad: 'inicio_actividad', periodo_prueba: 3, jornada: 'completa', plantilla: 'plazo_fijo' });
		expect(alCambiarTipo('indefinido', det).modalidad).toBeNull();
	});
	it('texto por plantilla', () => {
		const fijo = todo(textoContrato(d, det, p, '2026-12-18'));
		for (const x of ['INICIO O INCREMENTO DE ACTIVIDAD', 'Los Álamos', '11 de enero de 2027', '(6 meses)', '2,200.00', 'Carla Medina', '45781236']) expect(fijo).toContain(x);
		expect(fijo).not.toContain('asignación familiar');
		const ind = todo(textoContrato({ ...d, tipo: 'indefinido', fecha_fin: null }, { ...det, ...alCambiarTipo('indefinido', det), asignacion_familiar: true }, p, '2026-12-18'));
		expect(ind).toContain('PLAZO INDETERMINADO');
		expect(ind).toContain('asignación familiar');
		expect(ind).not.toContain('CAUSA OBJETIVA');
		const pra = todo(textoContrato({ ...d, tipo: 'practicante' }, { ...det, ...alCambiarTipo('practicante', det) }, p, '2026-12-18'));
		expect(pra).toContain('28518');
		expect(pra).not.toMatch(/TRABAJADOR|PENSIONES/);
		for (const s of [fijo, ind, pra]) expect(s).not.toMatch(/undefined|null|NaN/);
	});
	it('genera el PDF', async () => {
		const b = new Uint8Array(await generarContratoPdf(d, det, p, '2026-12-18'));
		expect(String.fromCharCode(...b.slice(0, 5))).toBe('%PDF-');
	});
});
