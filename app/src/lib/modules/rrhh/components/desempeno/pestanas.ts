/** Pestañas de Desempeño (para el Marco común). «Pesos y competencias» solo para RR. HH. */
export const pestanasDesempeno = (rrhh: boolean) => [
	{ href: '/rrhh/desempeno-obra', texto: 'Evaluación de desempeño', tambien: '/rrhh/desempeno-obra/evaluacion' },
	{ href: '/rrhh/desempeno-obra/datos', texto: 'Datos por completar', tambien: '' },
	...(rrhh ? [{ href: '/rrhh/desempeno-obra/configuracion', texto: 'Pesos y competencias', tambien: '' }] : [])
];
