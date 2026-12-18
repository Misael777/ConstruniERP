<script lang="ts">
	/** Página provisional de un submódulo de Recursos Humanos que todavía no se construye (pedido del usuario,
	 * 17/12/2026: primero el menú, luego cada submódulo uno por uno). */
	let { titulo, icono, descripcion }: { titulo: string; icono: string; descripcion: string } = $props();
</script>

<svelte:head>
	<title>{titulo} | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<div class="flex-shrink-0 px-4 sm:px-6 py-5 border-b border-slate-100 bg-white">
		<span class="font-bold text-slate-800 text-2xl">{titulo}</span>
		<p class="text-sm text-slate-500 mt-1">Recursos Humanos</p>
	</div>
	<div class="flex-1 p-4 sm:p-6 flex items-start justify-center">
		<div class="w-full max-w-lg bg-white border border-slate-100 rounded-2xl shadow-sm px-6 py-12 flex flex-col items-center text-center gap-3">
			<div class="w-16 h-16 rounded-2xl bg-orange-50 border border-orange-100 flex items-center justify-center">
				<i class={`${icono} text-2xl text-orange-500`}></i>
			</div>
			<span class="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
				<i class="fas fa-person-digging"></i> En construcción
			</span>
			<h2 class="text-lg font-bold text-slate-800">{titulo}</h2>
			<p class="text-sm text-slate-500">{descripcion}</p>
		</div>
	</div>
</div>
