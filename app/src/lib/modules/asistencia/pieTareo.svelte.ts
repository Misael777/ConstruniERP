/**
 * Ticket #149 (rechazo 05/12/2026): candado del pie del Tareo (Real, Proyección y Consultoría). Cerrado (por defecto) =
 * el pie queda fijo abajo, al final de la tabla; abierto = flota y acompaña al bajar con el cursor. Se recuerda en este
 * equipo (localStorage), mejor esfuerzo.
 */
const CLAVE = 'tareo-pie-flotante';

function leer(): boolean {
	try {
		return typeof localStorage !== 'undefined' && localStorage.getItem(CLAVE) === '1';
	} catch {
		return false;
	}
}

export const pieTareo = $state({ flotante: leer() });

export function alternarPieTareo() {
	pieTareo.flotante = !pieTareo.flotante;
	try {
		localStorage.setItem(CLAVE, pieTareo.flotante ? '1' : '0');
	} catch {
		/* sin almacenamiento: solo dura la sesión */
	}
}

/** Clases del contenedor del pie según el candado. */
export const clasePieTareo = (flotante: boolean) => (flotante ? 'lg:sticky bottom-0 z-10' : 'relative');
