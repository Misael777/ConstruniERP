<script lang="ts">
	/** Barra "Accesos Rápidos" al pie de las páginas de Evaluaciones. */
	const ACCESOS = [
		// Ticket #203: «Nueva evaluación» queda solo en el dashboard (se evalúa en la ficha del trabajador).
		{ href: '/rrhh/evaluaciones/planes', icono: 'fa-bullseye', texto: 'Planes de Mejora' },
		{ href: '/rrhh/evaluaciones/historial', icono: 'fa-clock-rotate-left', texto: 'Historial' },
		{ href: '/rrhh/evaluaciones/pendientes', icono: 'fa-hourglass-half', texto: 'Evaluaciones Pendientes' },
		{ href: '/rrhh/evaluaciones/pendientes?ver=vencer', icono: 'fa-calendar-xmark', texto: 'Evaluaciones por Vencer' },
		{ href: '/rrhh/evaluaciones#ranking', icono: 'fa-ranking-star', texto: 'Ranking por Proyectos' },
		{ href: '/rrhh/evaluaciones/reportes', icono: 'fa-file-export', texto: 'Reportes de Evaluaciones' },
		{ href: '/rrhh/evaluaciones/competencias', icono: 'fa-award', texto: 'Competencias' },
		{ href: '/rrhh/evaluaciones/objetivos', icono: 'fa-bullseye', texto: 'Objetivos (KPIs)' }
	];
</script>

<div class="bg-white border border-slate-100 rounded-2xl shadow-sm px-4 py-3">
	<div class="text-sm font-bold text-slate-800 mb-2">Accesos Rápidos</div>
	<div class="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2">
		{#each ACCESOS as a}
			<a href={a.href} class="flex items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs text-slate-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-100 transition-colors">
				<i class={`fas ${a.icono} text-blue-600`}></i><span class="leading-tight">{a.texto}</span>
			</a>
		{/each}
	</div>
</div>
