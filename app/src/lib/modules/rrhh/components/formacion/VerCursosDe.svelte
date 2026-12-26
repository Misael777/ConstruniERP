<script lang="ts">
	/**
	 * Solo para quien tiene ver_rrhh_formacion: elegir de quién ver «Resumen», «Mis cursos» y «Mis actividades»
	 * (los trabajadores con una asignación activa). '' = los propios. fn_formacion_mis_cursos valida el permiso.
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { getPersonal } from '$lib/modules/personal/services/personal.service';
	import { getAsignaciones } from '$lib/modules/rrhh/services/formacion.service';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';

	let { value, onchange, conPropios = true, ancho = 'w-64' }: { value: number | null; onchange: (id: number | null) => void; conPropios?: boolean; ancho?: string } = $props();
	let opciones = $state<{ value: string; label: string; icono?: string; detalle?: string }[]>([]);

	onMount(async () => {
		try {
			const [per, asig] = await Promise.all([getPersonal(supabase), getAsignaciones(supabase)]);
			const conCursos = new Map<number, number>();
			for (const a of asig) if (a.estado === 'activa') conCursos.set(a.id_personal, (conCursos.get(a.id_personal) ?? 0) + a.avances.length);
			opciones = [
				...(conPropios ? [{ value: '', label: 'Mis cursos', icono: 'fa-user' }] : []),
				...per
					.filter((p) => conCursos.has(p.id_personal))
					.map((p) => ({ value: String(p.id_personal), label: `${p.apellidos ?? ''}, ${p.nombres ?? ''}`.replace(/^, |, $/g, ''), detalle: `${conCursos.get(p.id_personal)} curso(s) asignado(s)${p.cargo ? ` · ${p.cargo}` : ''}` }))
					.sort((a, b) => a.label.localeCompare(b.label, 'es'))
			];
		} catch {
			opciones = conPropios ? [{ value: '', label: 'Mis cursos', icono: 'fa-user' }] : [];
		}
	});
</script>

<div class={ancho}>
	<SelectConSaldo
		claseBoton="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 bg-white focus:ring-2 focus:ring-blue-200"
		placeholder="Ver cursos de…"
		encabezadoNombre="Trabajador"
		options={opciones}
		value={value == null ? '' : String(value)}
		onchange={(v) => onchange(v ? Number(v) : null)}
	/>
</div>
