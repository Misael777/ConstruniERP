/**
 * Reordenar filas arrastrando, con eventos de puntero. NO usa el drag & drop de HTML5 (draggable/ondrop): en la app de
 * Windows, Tauri captura ese mecanismo para los archivos y el "soltar" nunca llega a la página (Romina, 14/12/2026).
 *
 * Cada fila lleva data-fila-grupo y data-fila-pos. Con mouse se arrastra desde cualquier parte de la fila; con el dedo
 * solo desde el asa (data-asa), para que el resto de la fila siga sirviendo para desplazar la pantalla.
 */
export interface OpcionesArrastre {
	grupo: string;
	desde: number;
	/** Posición sobre la que está el puntero; se llama también al empezar (pos = desde). */
	alMover: (pos: number) => void;
	/** Al terminar: posición donde se soltó, o null si no hubo arrastre o se canceló. */
	alTerminar: (pos: number | null) => void;
}

/** Píxeles que hay que mover antes de considerarlo arrastre (menos que eso es un clic normal). */
const UMBRAL = 6;

export function iniciarArrastre(e: PointerEvent, op: OpcionesArrastre): void {
	if (e.button !== 0 || !e.isPrimary) return;
	if (e.pointerType !== 'mouse' && !(e.target as Element).closest('[data-asa]')) return;

	const { pointerId, clientX: x0, clientY: y0 } = e;
	let activo = false;
	let pos = op.desde;

	const mover = (ev: PointerEvent) => {
		if (ev.pointerId !== pointerId) return;
		if (!activo) {
			if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < UMBRAL) return;
			activo = true;
			op.alMover(pos);
		}
		ev.preventDefault();
		const fila = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-fila-pos]');
		if (!fila || fila.dataset.filaGrupo !== op.grupo) return;
		const nueva = Number(fila.dataset.filaPos);
		if (nueva === pos) return;
		pos = nueva;
		op.alMover(pos);
		fila.scrollIntoView({ block: 'nearest' }); // lista más larga que la pantalla
	};
	const limpiar = () => {
		window.removeEventListener('pointermove', mover);
		window.removeEventListener('pointerup', soltar);
		window.removeEventListener('pointercancel', cancelar);
		window.removeEventListener('keydown', tecla);
	};
	const soltar = (ev: PointerEvent) => {
		if (ev.pointerId !== pointerId) return;
		limpiar();
		if (activo) {
			// El clic que sigue a soltar no debe abrir el detalle de la fila.
			const frenar = (c: MouseEvent) => {
				c.preventDefault();
				c.stopPropagation();
			};
			window.addEventListener('click', frenar, { capture: true, once: true });
			setTimeout(() => window.removeEventListener('click', frenar, { capture: true }), 50);
		}
		op.alTerminar(activo ? pos : null);
	};
	const cancelar = (ev: PointerEvent) => {
		if (ev.pointerId !== pointerId) return;
		limpiar();
		op.alTerminar(null);
	};
	const tecla = (ev: KeyboardEvent) => {
		if (ev.key !== 'Escape') return;
		limpiar();
		op.alTerminar(null);
	};
	window.addEventListener('pointermove', mover, { passive: false });
	window.addEventListener('pointerup', soltar);
	window.addEventListener('pointercancel', cancelar);
	window.addEventListener('keydown', tecla);
}
