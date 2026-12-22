<script lang="ts">
	/** Foto del colaborador (de su ficha de Personal) o sus iniciales. */
	import { toDriveThumbnailUrl } from '$lib/shared/drivePreview';
	import { nombrePersona, type PersonalBono } from '$lib/modules/rrhh/services/bonos.service';

	let { p, clase = 'w-8 h-8' }: { p: PersonalBono | null | undefined; clase?: string } = $props();
	const iniciales = $derived(
		nombrePersona(p)
			.split(/\s+/)
			.filter((x) => x && x !== '—')
			.slice(0, 2)
			.map((x) => x[0]!.toUpperCase())
			.join('')
	);
</script>

<span class={`${clase} rounded-full overflow-hidden shrink-0 flex items-center justify-center bg-blue-100 text-blue-700 text-[11px] font-bold`}>
	{#if p?.foto_url}<img src={toDriveThumbnailUrl(p.foto_url, 96)} alt="" referrerpolicy="no-referrer" class="w-full h-full object-cover" />{:else}{iniciales || '?'}{/if}
</span>
