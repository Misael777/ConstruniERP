<script lang="ts">
	/**
	 * Recursos Humanos → Bonos e Incentivos → Reportes. Resumen de bonos otorgados (aprobados + pagados) por rango de
	 * periodos: por tipo, por proyecto y ranking de colaboradores, con exportación a Excel (también el detalle).
	 */
	import { onMount } from 'svelte';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { hoyLima } from '$lib/modules/personal/services/personal.service';
	import Encabezado from '$lib/modules/evaluaciones/components/Encabezado.svelte';
	import {
		MODALIDADES,
		MODALIDADES_LISTA,
		detalleBono,
		distribucionPorTipo,
		estadoBono,
		tipoIncentivo,
		getBonos,
		nombreCentro,
		nombrePeriodoMes,
		nombrePersona,
		otorgado,
		sumarMesesPeriodo,
		sumarPor,
		tipoBono,
		type Bono
	} from '$lib/modules/rrhh/services/bonos.service';

	const hoy = hoyLima();
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';
	let cargando = $state(true);
	let bonos = $state<Bono[]>([]);
	let desde = $state(sumarMesesPeriodo(hoy.slice(0, 7), -5));
	let hasta = $state(hoy.slice(0, 7));
	let incluir = $state<'otorgados' | 'pagados'>('otorgados');

	onMount(async () => {
		try {
			bonos = await getBonos(supabase);
		} catch (err) {
			toast.error(`No se pudieron cargar los bonos. ${describeError(err)}`);
		} finally {
			cargando = false;
		}
	});

	const opcionesMes = $derived.by(() => {
		const set = new Set([...bonos.map((b) => b.periodo), ...Array.from({ length: 13 }, (_, i) => sumarMesesPeriodo(hoy.slice(0, 7), -i))]);
		return [...set].sort().reverse().map((p) => ({ value: p, label: nombrePeriodoMes(p) }));
	});
	const filtrados = $derived(bonos.filter((b) => b.periodo >= (desde <= hasta ? desde : hasta) && b.periodo <= (desde <= hasta ? hasta : desde) && (incluir === 'pagados' ? b.estado === 'pagado' : otorgado(b))));
	const total = $derived(filtrados.reduce((t, b) => t + b.monto, 0));
	const porTipo = $derived(distribucionPorTipo(filtrados));
	const porMod = $derived(
		MODALIDADES_LISTA.map((m) => {
			const xs = filtrados.filter((b) => b.modalidad === m);
			const monto = xs.reduce((t, b) => t + b.monto, 0);
			return { m, cantidad: xs.length, monto, pct: total ? Math.round((monto / total) * 100) : 0 };
		})
	);
	const porProyecto = $derived(sumarPor(filtrados, (b) => b.id_centro_costo ?? 0, 100));
	const porPersona = $derived(sumarPor(filtrados, (b) => b.id_personal, 100));
	const porMes = $derived(sumarPor(filtrados, (b) => b.periodo, 100).sort((a, b) => a.clave.localeCompare(b.clave)));
	const maxMes = $derived(Math.max(1, ...porMes.map((m) => m.monto)));

	const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	const fecha = (f: string | null) => (f ? f.split('-').reverse().join('/') : '');
	const centroDe = (x: { clave: number; muestra: Bono }) => (x.clave ? nombreCentro(x.muestra.centro) : 'Sin proyecto / obra');

	let exportando = $state(false);
	async function exportar() {
		exportando = true;
		try {
			const ExcelJS = (await import('exceljs')).default;
			const wb = new ExcelJS.Workbook();
			wb.creator = 'Construni ERP';
			const hoja = (nombre: string, cols: [string, number][], filas: (string | number)[][]) => {
				const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
				ws.columns = cols.map(([header, width]) => ({ header, width }));
				ws.getRow(1).eachCell((c) => {
					c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
					c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
				});
				filas.forEach((f) => ws.addRow(f));
			};
			hoja('Detalle', [['N°', 7], ['Colaborador', 30], ['Cargo', 22], ['Modalidad', 13], ['Tipo de incentivo', 22], ['Detalle', 30], ['Cantidad', 9], ['Valor unitario (S/)', 14], ['Programa', 26], ['Motivo', 22], ['Proyecto / Obra', 28], ['Periodo', 14], ['Monto (S/)', 13], ['Estado', 11], ['Solicitado por', 20], ['Fecha solicitud', 13], ['Aprobado por', 20], ['Fecha prevista', 13], ['Fecha de entrega', 13], ['Vencimiento del vale', 13], ['Referencia', 16], ['Comentario', 40]],
				filtrados.map((b) => [b.id_bono, nombrePersona(b.personal), b.personal?.cargo ?? '', MODALIDADES[b.modalidad].texto, tipoIncentivo(b.tipo_incentivo).label, detalleBono(b), b.cantidad, b.valor_unitario, b.programa?.nombre ?? 'Individual', tipoBono(b.tipo).label, nombreCentro(b.centro), nombrePeriodoMes(b.periodo), b.monto, estadoBono(b).texto, b.solicitado_por ?? '', fecha(b.fecha_solicitud), b.revisado_por ?? '', fecha(b.fecha_pago_programada), fecha(b.fecha_pago), fecha(b.fecha_vencimiento), b.referencia_pago ?? '', b.motivo ?? '']));
			hoja('Por modalidad', [['Modalidad', 16], ['Incentivos', 11], ['Monto (S/)', 14], ['%', 8]], porMod.map((x) => [MODALIDADES[x.m].texto, x.cantidad, x.monto, x.pct]));
			hoja('Por motivo', [['Motivo', 28], ['Monto (S/)', 14], ['%', 8]], porTipo.map((t) => [t.label, t.monto, t.pct]));
			hoja('Por proyecto', [['Proyecto / Obra', 34], ['Bonos', 8], ['Monto (S/)', 14]], porProyecto.map((p) => [centroDe(p), p.cantidad, p.monto]));
			hoja('Por colaborador', [['#', 5], ['Colaborador', 32], ['Cargo', 24], ['Bonos', 8], ['Monto (S/)', 14]], porPersona.map((p, i) => [i + 1, nombrePersona(p.muestra.personal), p.muestra.personal?.cargo ?? '', p.cantidad, p.monto]));
			const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
			const [{ guardarArchivoBinario }, { arrayBufferToBase64 }] = await Promise.all([import('$lib/shared/saveFile'), import('$lib/shared/base64')]);
			await guardarArchivoBinario(arrayBufferToBase64(buffer), `Bonos_${desde}_${hasta}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
		} catch (err) {
			toast.error(`No se pudo generar el reporte. ${describeError(err)}`);
		} finally {
			exportando = false;
		}
	}
</script>

<svelte:head>
	<title>Reportes de Bonos | Recursos Humanos - Construni ERP</title>
</svelte:head>

<div class="flex flex-col min-h-[calc(100vh-80px)] bg-slate-50/50">
	<Encabezado titulo="Reportes de Bonos" subtitulo="Bonos e Incentivos · Resumen por modalidad, motivo, proyecto y colaborador">
		{#snippet acciones()}
			<button type="button" onclick={exportar} disabled={exportando || cargando || !filtrados.length} class="h-10 px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700 disabled:opacity-50">
				{#if exportando}<i class="fas fa-spinner fa-spin"></i>{:else}<i class="fas fa-file-excel"></i>{/if} Exportar a Excel
			</button>
		{/snippet}
	</Encabezado>

	<div class="p-4 sm:p-6 flex flex-col gap-4">
		<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
			<div class={LB}><span>Desde</span><SelectConSaldo options={opcionesMes} value={desde} onchange={(v) => (desde = v)} /></div>
			<div class={LB}><span>Hasta</span><SelectConSaldo options={opcionesMes} value={hasta} onchange={(v) => (hasta = v)} /></div>
			<div class={LB}><span>Incluir</span><SelectConSaldo options={[{ value: 'otorgados', label: 'Otorgados (aprobados y entregados)' }, { value: 'pagados', label: 'Solo pagados / entregados' }]} value={incluir} onchange={(v) => (incluir = v as typeof incluir)} /></div>
		</div>

		{#if cargando}
			<div class="py-16 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
		{:else}
			<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
				{#each [['Monto total', soles(total)], ['Bonos', String(filtrados.length)], ['Colaboradores', String(porPersona.length)], ['Promedio por bono', soles(filtrados.length ? total / filtrados.length : 0)]] as [t, v]}
					<div class="bg-white border border-slate-100 rounded-2xl shadow-sm p-3"><div class="text-xs text-slate-500">{t}</div><div class="text-xl font-bold text-slate-800 tabular-nums">{v}</div></div>
				{/each}
			</div>

			<div class="rp-grid">
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-3">Por mes</h3>
					<ul class="flex flex-col gap-2 text-xs">
						{#each porMes as m}
							<li class="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-2"><span class="text-slate-600">{nombrePeriodoMes(m.clave)}</span><span class="h-2 rounded-full bg-slate-100 overflow-hidden"><span class="block h-full bg-blue-600 rounded-full" style:width={`${(m.monto / maxMes) * 100}%`}></span></span><span class="font-semibold tabular-nums">{soles(m.monto)}</span></li>
						{:else}<li class="py-6 text-center text-slate-400">Sin datos en el rango.</li>{/each}
					</ul>
				</section>
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-3">Por modalidad</h3>
					<ul class="flex flex-col gap-2 text-xs">
						{#each porMod as x}
							<li class="grid grid-cols-[auto_minmax(0,1fr)_auto_2.5rem_auto] items-center gap-2"><span class={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${MODALIDADES[x.m].chip}`}><i class={`fas ${MODALIDADES[x.m].icono}`}></i></span><span class="text-slate-700">{MODALIDADES[x.m].texto}</span><span class="text-slate-400">{x.cantidad}</span><span class="text-slate-500 text-right">{x.pct}%</span><span class="font-semibold tabular-nums">{soles(x.monto)}</span></li>
						{/each}
					</ul>
				</section>
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-3">Por motivo</h3>
					<ul class="flex flex-col gap-2 text-xs">
						{#each porTipo as t}
							<li class="grid grid-cols-[auto_minmax(0,1fr)_2.5rem_auto] items-center gap-2"><span class="w-2.5 h-2.5 rounded-full" style:background-color={t.color}></span><span class="text-slate-700">{t.label}</span><span class="text-slate-500 text-right">{t.pct}%</span><span class="font-semibold tabular-nums">{soles(t.monto)}</span></li>
						{:else}<li class="py-6 text-center text-slate-400">Sin datos en el rango.</li>{/each}
					</ul>
				</section>
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-3">Por proyecto / obra</h3>
					<ul class="flex flex-col gap-2 text-xs">
						{#each porProyecto as p}
							<li class="flex items-center justify-between gap-2"><span class="text-slate-700 truncate">{centroDe(p)}</span><span class="shrink-0 text-slate-400">{p.cantidad}</span><span class="font-semibold tabular-nums shrink-0">{soles(p.monto)}</span></li>
						{:else}<li class="py-6 text-center text-slate-400">Sin datos en el rango.</li>{/each}
					</ul>
				</section>
				<section class="bg-white border border-slate-100 rounded-2xl shadow-sm p-4 min-w-0">
					<h3 class="text-sm font-bold text-slate-800 mb-3">Ranking de colaboradores</h3>
					<ol class="flex flex-col gap-2 text-xs">
						{#each porPersona.slice(0, 15) as p, i}
							<li class="flex items-center gap-2"><span class={`w-5 text-center font-bold ${i < 3 ? 'text-amber-500' : 'text-slate-400'}`}>{i + 1}</span><span class="flex-1 min-w-0 truncate text-slate-700">{nombrePersona(p.muestra.personal)}</span><span class="text-slate-400">{p.cantidad}</span><span class="font-semibold tabular-nums">{soles(p.monto)}</span></li>
						{:else}<li class="py-6 text-center text-slate-400">Sin datos en el rango.</li>{/each}
					</ol>
				</section>
			</div>
		{/if}
	</div>
</div>

<style>
	.rp-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		align-items: start;
	}
	@media (min-width: 768px) {
		.rp-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
