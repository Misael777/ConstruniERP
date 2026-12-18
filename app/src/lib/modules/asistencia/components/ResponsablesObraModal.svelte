<script lang="ts">
	/**
	 * Ticket #170: responsables del tareo de una obra (solo administrador). "Solo ven" = ven la ficha y el tareo del
	 * personal obrero de la obra. "Revisan y aprueban" = además corrigen y aprueban el tareo de esa obra.
	 */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { getUsuariosErp } from '$lib/modules/personal/services/personal.service';
	import { getResponsablesObra, guardarResponsablesObra, type RolResponsable } from '../services/responsables.service';

	let {
		obra,
		onClose,
		onSaved
	}: {
		/** null = cerrado. */
		obra: { id_centro_costo: number; nombre: string } | null;
		onClose: () => void;
		onSaved?: () => void;
	} = $props();

	let usuarios = $state<{ value: string; label: string }[]>([]);
	let asignados = $state<Record<number, RolResponsable>>({});
	let buscar = $state('');
	let cargando = $state(false);
	let guardando = $state(false);

	$effect(() => {
		if (obra) void cargar(obra.id_centro_costo);
	});

	async function cargar(id: number) {
		cargando = true;
		buscar = '';
		try {
			const [us, rs] = await Promise.all([usuarios.length ? usuarios : getUsuariosErp(supabase), getResponsablesObra(supabase, id)]);
			usuarios = us;
			asignados = Object.fromEntries(rs.map((r) => [r.id_empleado, r.rol]));
		} catch (err) {
			toast.error(`No se pudieron cargar los responsables. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	}

	const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
	const visibles = $derived(usuarios.filter((u) => !buscar.trim() || normalizar(u.label).includes(normalizar(buscar.trim()))));
	const cuenta = (rol: RolResponsable) => Object.values(asignados).filter((r) => r === rol).length;

	function poner(id: number, rol: RolResponsable | '') {
		const copia = { ...asignados };
		if (rol) copia[id] = rol;
		else delete copia[id];
		asignados = copia;
	}

	async function guardar() {
		if (!obra) return;
		guardando = true;
		try {
			await guardarResponsablesObra(
				supabase,
				obra.id_centro_costo,
				Object.entries(asignados).map(([id, rol]) => ({ id_empleado: Number(id), rol }))
			);
			toast.success('Responsables de la obra guardados.');
			onSaved?.();
			onClose();
		} catch (err) {
			toast.error(`No se pudieron guardar. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
</script>

{#if obra}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-label="Responsables de la obra">
		<div class="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl">
			<div class="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100">
				<div>
					<h2 class="text-lg font-bold text-[#0f3b5e]"><i class="fas fa-user-shield mr-2 text-orange-500"></i>Responsables de la obra</h2>
					<p class="text-sm text-slate-500">{obra.nombre}</p>
				</div>
				<button type="button" onclick={onClose} class="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Cerrar"><i class="fas fa-times"></i></button>
			</div>
			<div class="px-5 pt-3 space-y-2 text-xs text-slate-600">
				<p><b class="text-slate-800">Solo ven:</b> la ficha y el tareo del personal obrero de esta obra, sin cambiar nada.</p>
				<p><b class="text-slate-800">Revisan y aprueban:</b> además corrigen los días y aprueban el tareo de esta obra.</p>
				<p class="text-slate-400">Necesitan tener «Asistencia (entrar al módulo)» en su rol. Quien tiene «Obra: ver» u «Obra: editar» en su rol ya accede a todas las obras.</p>
				<input type="search" bind:value={buscar} placeholder="Buscar usuario…" class="w-full h-9 px-3 border border-slate-200 rounded-lg text-sm" aria-label="Buscar usuario" />
			</div>
			<div class="flex-1 overflow-y-auto px-5 py-3">
				{#if cargando}
					<p class="py-8 text-center text-slate-400">Cargando…</p>
				{:else}
					<table class="w-full text-sm">
						<thead class="text-[11px] uppercase text-slate-400">
							<tr><th class="text-left py-1.5 font-semibold">Usuario</th><th class="py-1.5 font-semibold w-20">Ninguno</th><th class="py-1.5 font-semibold w-20">Solo ven</th><th class="py-1.5 font-semibold w-24">Revisan y aprueban</th></tr>
						</thead>
						<tbody>
							{#each visibles as u (u.value)}
								{@const id = Number(u.value)}
								<tr class={`border-t border-slate-100 ${asignados[id] ? 'bg-orange-50/40' : ''}`}>
									<td class="py-1.5 pr-2 text-slate-700">{u.label}</td>
									{#each [['', 'Ninguno'], ['ver', 'Solo ven'], ['aprobar', 'Revisan y aprueban']] as [rol, etiqueta] (rol)}
										<td class="py-1.5 text-center">
											<input type="radio" name={`resp-${id}`} checked={(asignados[id] ?? '') === rol} onchange={() => poner(id, rol as RolResponsable | '')} aria-label={`${u.label}: ${etiqueta}`} />
										</td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
			<div class="flex items-center justify-between gap-2 px-5 py-3 border-t border-slate-100">
				<span class="text-xs text-slate-500">{cuenta('ver')} solo ven · {cuenta('aprobar')} revisan y aprueban</span>
				<div class="flex gap-2">
					<button type="button" onclick={onClose} class="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
					<button type="button" onclick={guardar} disabled={guardando || cargando} class="px-4 py-2 rounded-lg bg-[#0f3b5e] text-sm font-semibold text-white hover:bg-[#0c304d] disabled:opacity-50">{guardando ? 'Guardando…' : 'Guardar'}</button>
				</div>
			</div>
		</div>
	</div>
{/if}
