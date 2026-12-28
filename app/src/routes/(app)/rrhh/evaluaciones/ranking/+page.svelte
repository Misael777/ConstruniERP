<script lang="ts">
	/** Ticket #202: el ranking dejó de ser un submódulo; ahora está en el Dashboard de Evaluaciones (Top 5 / ranking
	 * completo y ranking por proyecto). Esta ruta queda solo para enlaces antiguos. */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	onMount(() => void goto('/rrhh/evaluaciones#ranking', { replaceState: true }));
</script>
