import { describe, expect, it } from 'vitest';
import { moduloDeTicket, opcionesModulo, SIN_MODULO } from './ticketModulo';

describe('moduloDeTicket', () => {
	it('toma el módulo del menú por la ruta', () => {
		expect(moduloDeTicket('/rrhh/subcontratistas')).toBe('Recursos Humanos');
		expect(moduloDeTicket('/rrhh')).toBe('Recursos Humanos');
		expect(moduloDeTicket('/finanzas/control-financiero?tab=flujo')).toBe('Finanzas');
		expect(moduloDeTicket('/soporte/tickets/')).toBe('Soporte');
	});
	it('sin ruta o con una ruta que no está en el menú', () => {
		expect(moduloDeTicket(null)).toBe(SIN_MODULO);
		expect(moduloDeTicket('')).toBe(SIN_MODULO);
		expect(moduloDeTicket('/rrhhx')).toBe(SIN_MODULO);
	});
	it('opciones solo con los módulos presentes, en el orden del menú', () => {
		const o = opcionesModulo([{ modulo: '/soporte/tickets' }, { modulo: '/finanzas/tranzacciones' }, { modulo: null }]);
		expect(o.map((x) => x.label)).toEqual(['Todos', 'Finanzas', 'Soporte', SIN_MODULO]);
	});
});
