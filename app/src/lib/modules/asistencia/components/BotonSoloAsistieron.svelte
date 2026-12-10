<script lang="ts">
	/** Ticket #159: alterna entre ver a todos los trabajadores relacionados o solo a los que marcaron asistencia. */
	let { activo = $bindable(false), conMarca, total, periodo = 'esta semana' }: { activo?: boolean; conMarca: number; total: number; periodo?: string } = $props();
</script>

<button
	type="button"
	onclick={() => (activo = !activo)}
	aria-pressed={activo}
	title={activo ? 'Ver a todos los trabajadores' : `Ver solo a los que marcaron asistencia ${periodo}`}
	class={`px-3 py-1.5 rounded-xl border text-sm font-semibold flex items-center gap-2 ${activo ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}
>
	<i class="fas fa-fingerprint"></i>
	Solo los que marcaron
	<span class={`min-w-6 h-5 px-1.5 rounded-full text-[11px] font-bold inline-flex items-center justify-center ${activo ? 'bg-white/25' : 'bg-emerald-50 text-emerald-700'}`}>{conMarca}/{total}</span>
</button>
