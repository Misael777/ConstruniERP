<script lang="ts">
	/** Estado de una deuda (guardado + calculado). */
	import type { EstadoVisible } from '../services/deudaCalculo';
	let { estado }: { estado: EstadoVisible } = $props();
	const ESTILO: Record<EstadoVisible, [string, string]> = {
		activa: ['Activa', 'bg-green-50 text-green-700'],
		vencida: ['Vencida', 'bg-red-50 text-red-600'],
		pagada: ['Pagada', 'bg-slate-100 text-slate-600'],
		cancelada: ['Cancelada', 'bg-slate-100 text-slate-600'],
		refinanciada: ['Refinanciada', 'bg-violet-50 text-violet-700'],
		baja: ['Dada de baja', 'bg-slate-200 text-slate-600']
	};
</script>

<span class={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${ESTILO[estado][1]}`}>{ESTILO[estado][0]}</span>
