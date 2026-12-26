<script lang="ts">
	/** Marco de las páginas de Formación (y de Desempeño, con sus propias pestañas): encabezado, pestañas y estados de carga o error. */
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import { hasPermiso } from '$lib/stores/permisos.svelte';
	import { BTN } from './estilos';
	// 22/12/2026 (diseño «Formación y Desarrollo»): Mis cursos y Mis actividades son de cada trabajador; el resto, de RR. HH.
	const FORMACION: { href: string; texto: string; tambien: string; permiso?: string }[] = [
		{ href: '/rrhh/formacion/resumen', texto: 'Resumen', tambien: '' },
		{ href: '/rrhh/formacion/mis-cursos', texto: 'Mis cursos', tambien: '' },
		{ href: '/rrhh/formacion/mis-actividades', texto: 'Mis actividades', tambien: '' },
		{ href: '/rrhh/formacion', texto: 'Biblioteca', tambien: '/rrhh/formacion/curso', permiso: 'ver_rrhh_formacion' },
		{ href: '/rrhh/formacion/seguimiento', texto: 'Seguimiento', tambien: '/rrhh/formacion/seguimiento/avance', permiso: 'ver_rrhh_formacion' },
		{ href: '/rrhh/formacion/rutas', texto: 'Rutas de capacitación', tambien: '/rrhh/formacion/rutas/editar', permiso: 'ver_rrhh_formacion' },
		{ href: '/rrhh/formacion/asignaciones', texto: 'Asignaciones', tambien: '', permiso: 'ver_rrhh_formacion' }
	];
	let {
		titulo,
		subtitulo,
		modulo = 'Formación',
		icono,
		pestanas = FORMACION,
		cargando = false,
		fallo = '',
		onReintentar,
		acciones,
		children
	}: { titulo: string; subtitulo: string; modulo?: string; icono?: string; pestanas?: typeof FORMACION; cargando?: boolean; fallo?: string; onReintentar?: () => void; acciones?: Snippet; children: Snippet } = $props();
	const ruta = $derived(page.url.pathname.replace(/\/$/, ''));
</script>

<svelte:head><title>{titulo} | {modulo} - Construni ERP</title></svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<!-- Con ícono (diseño «Formación y Desarrollo»), el subtítulo va sin migas. -->
	<Encabezado {titulo} {icono} subtitulo={icono ? subtitulo : `RRHH / ${modulo} · ${subtitulo}`} {acciones} />
	<nav class="bg-white border-b border-slate-100 px-4 sm:px-6 flex gap-5 overflow-x-auto" aria-label={`Secciones de ${modulo}`}>
		{#each pestanas.filter((t) => !t.permiso || hasPermiso(t.permiso)) as t}
			{@const activa = ruta === t.href || ruta === t.tambien}
			<a href={t.href} aria-current={activa ? 'page' : undefined} class={`py-3 text-sm font-semibold whitespace-nowrap border-b-2 ${activa ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{t.texto}</a>
		{/each}
	</nav>
	<div class="p-4 sm:p-6 flex flex-col gap-4">
		{#if cargando}
			<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
		{:else if fallo}
			<div class="py-12 px-4 flex flex-col items-center gap-3 text-center text-sm text-slate-500">
				<span>No se pudo cargar la información. {fallo}</span>
				{#if onReintentar}<button type="button" onclick={onReintentar} class={BTN}>Reintentar</button>{/if}
			</div>
		{:else}
			{@render children()}
		{/if}
	</div>
</div>
