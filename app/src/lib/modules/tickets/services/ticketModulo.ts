/** Ticket #175: módulo del menú al que pertenece un ticket, a partir de la ruta donde se reportó (`ticket.modulo`). */
import { MODULE_REGISTRY } from '$lib/config/modules';

export const SIN_MODULO = 'Sin módulo';

/** "Recursos Humanos", "Finanzas"… o SIN_MODULO si no se registró la ruta o ya no existe en el menú. */
export function moduloDeTicket(ruta: string | null | undefined): string {
	const r = (ruta ?? '').trim().split(/[?#]/)[0].replace(/\/+$/, '');
	if (!r) return SIN_MODULO;
	const m = MODULE_REGISTRY.find((x) => r === x.path || r.startsWith(`${x.path}/`));
	return m?.label ?? SIN_MODULO;
}

/** Opciones del filtro: "Todos" + los módulos que aparecen en la lista, en el orden del menú. */
export function opcionesModulo(tickets: { modulo?: string | null }[]): { value: string; label: string }[] {
	const presentes = new Set(tickets.map((t) => moduloDeTicket(t.modulo)));
	const orden = [...MODULE_REGISTRY.map((m) => m.label), SIN_MODULO];
	return [{ value: '', label: 'Todos' }, ...orden.filter((m) => presentes.has(m)).map((m) => ({ value: m, label: m }))];
}
