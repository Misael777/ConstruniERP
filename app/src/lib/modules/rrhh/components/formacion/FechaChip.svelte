<script lang="ts">
	/**
	 * Fecha como etiqueta («22 sep») según el diseño de «Organizar curso». Encima va un <input type="date"> transparente:
	 * al tocarla se abre el calendario del sistema (navegador, Windows y Android), que también permite borrarla.
	 */
	import { fechaMes } from '$lib/modules/rrhh/services/formacionMisCursos.service';

	export type TonoFecha = 'programada' | 'limite' | 'vencida' | 'apagada';
	let { value, onchange, tono = 'programada', max, etiqueta }: { value: string | null; onchange: (v: string | null) => void; tono?: TonoFecha; max?: string; etiqueta: string } = $props();
	const CLASES: Record<TonoFecha, string> = {
		programada: 'border-blue-200 bg-blue-50 text-blue-700',
		limite: 'border-orange-200 bg-orange-50 text-orange-700',
		vencida: 'border-rose-300 bg-rose-50 text-rose-700',
		apagada: 'border-slate-200 bg-slate-50 text-slate-400'
	};
	const icono = $derived(tono === 'programada' ? 'far fa-calendar' : 'fas fa-flag');
	function abrir(ev: MouseEvent) {
		try {
			(ev.currentTarget as HTMLInputElement).showPicker?.();
		} catch {
			/* sin showPicker: el propio campo abre el calendario */
		}
	}
</script>

<span class={`relative inline-flex items-center gap-1.5 h-8 w-full min-w-0 rounded-lg border px-2 text-sm font-medium ${CLASES[tono]}`}>
	<i class={`${icono} text-xs`}></i>
	<span class={`truncate ${value ? '' : 'opacity-60 font-normal'}`}>{value ? fechaMes(value) : 'Elegir'}</span>
	<input
		type="date"
		value={value ?? ''}
		{max}
		onchange={(e) => onchange(e.currentTarget.value || null)}
		onclick={abrir}
		aria-label={`${etiqueta}${value ? `: ${fechaMes(value, true)}` : ''}`}
		class="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
	/>
</span>
