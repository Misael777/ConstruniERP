/** Formato de montos y fechas de Planificación Financiera. */
const nf = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const soles = (n: number | null | undefined) => `S/ ${nf.format(Number(n) || 0)}`;
export const dolares = (n: number | null | undefined) => `US$ ${nf.format(Number(n) || 0)}`;
export const porcentaje = (f: number) => `${Math.round((Number(f) || 0) * 100)}%`;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
/** 'YYYY-MM-DD' → 'dd/mm/aaaa'. */
export const fecha = (f: string | null | undefined) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '—');
/** 'YYYY-MM-DD' → { dia: '15', mes: 'JUN' }. */
export const diaMes = (f: string) => ({ dia: f.slice(8, 10), mes: MESES[Number(f.slice(5, 7)) - 1].toUpperCase() });
/** 'YYYY-MM' → 'junio 2027'. */
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
export const nombreMes = (ym: string) => `${MESES_LARGOS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
