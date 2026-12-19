<script lang="ts">
	/** Recursos Humanos → Formación → Asignar ruta a empleados (?ruta=). Quien ya tiene la ruta se excluye. */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import { getPersonal, getUsuariosErp, hoyLima, type Personal } from '$lib/modules/personal/services/personal.service';
	import { areaDeCentro, cargoDe, getCentrosInfo, type CentroInfo } from '$lib/modules/rrhh/services/resumenPersonal.service';
	import Marco from '$lib/modules/rrhh/components/formacion/Marco.svelte';
	import { BTN, BTN_AZUL, IN, LB, SEL, TARJETA, TH, TR } from '$lib/modules/rrhh/components/formacion/estilos';
	import {
		AREAS_FORMACION, asignable, asignarRuta, contiene, cumplePublico, fechaCorta, getAsignaciones, getCursos, getRutas, nombreEmpleado, situacionEnRuta, sumarDias, totalesRuta,
		type Asignacion, type Curso, type Ruta
	} from '$lib/modules/rrhh/services/formacion.service';

	const hoy = hoyLima();
	let cargando = $state(true);
	let fallo = $state('');
	let rutas = $state.raw<Ruta[]>([]);
	let cursos = $state.raw<Map<number, Curso>>(new Map());
	let personal = $state.raw<Personal[]>([]);
	let centros = $state.raw<Map<number, CentroInfo>>(new Map());
	let asignaciones = $state.raw<Asignacion[]>([]);
	let usuarios = $state.raw<{ value: string; label: string }[]>([]);

	let idRuta = $state('');
	let modo = $state('individual');
	let f = $state({ q: '', area: '', ingreso: '' });
	let elegidos = $state<Record<number, boolean>>({});
	let inicio = $state(hoy);
	let limite = $state('');
	let responsable = $state('');
	let recordatorio = $state('3');
	let avisarEmpleado = $state(true);
	let avisarJefe = $state(true);

	async function cargar() {
		try {
			const [r, c, p, a, u] = await Promise.all([getRutas(supabase), getCursos(supabase), getPersonal(supabase), getAsignaciones(supabase), getUsuariosErp(supabase)]);
			centros = await getCentrosInfo(supabase, p.map((x) => x.id_centro_costo).filter((x): x is number => !!x));
			rutas = r.filter((x) => x.estado === 'publicada');
			cursos = new Map(c.map((x) => [x.id_curso, x]));
			personal = p.filter((x) => asignable(x, hoy));
			asignaciones = a.filter((x) => x.estado === 'activa');
			usuarios = u;
			const pedida = page.url.searchParams.get('ruta') ?? '';
			if (!idRuta && rutas.some((x) => String(x.id_ruta) === pedida)) elegirRuta(pedida);
			fallo = '';
		} catch (err) {
			fallo = describeError(err);
		} finally {
			cargando = false;
		}
	}
	onMount(cargar);

	const ruta = $derived(rutas.find((r) => String(r.id_ruta) === idRuta) ?? null);
	const total = $derived(totalesRuta(ruta?.etapas ?? [], cursos));
	const situacion = $derived(situacionEnRuta(asignaciones, ruta?.id_ruta ?? 0));
	const activas = $derived.by(() => {
		const m = new Map<number, number>();
		for (const a of asignaciones) if (!a.completada_at) m.set(a.id_personal, (m.get(a.id_personal) ?? 0) + 1);
		return m;
	});
	const area = (p: Personal) => areaDeCentro(p.id_centro_costo ? centros.get(p.id_centro_costo) : null);
	const lista = $derived(
		personal.filter(
			(p) =>
				(modo !== 'publico' || !ruta || cumplePublico(ruta, p, centros)) &&
				(!f.q || contiene(`${nombreEmpleado(p)} ${p.numero_documento ?? ''} ${cargoDe(p)}`, f.q)) &&
				(!f.area || area(p) === f.area) &&
				(!f.ingreso || (!!p.fecha_ingreso && p.fecha_ingreso >= sumarDias(hoy, -Number(f.ingreso))))
		)
	);
	const disponibles = $derived(lista.filter((p) => !situacion.has(p.id_personal)));
	const seleccion = $derived(personal.filter((p) => elegidos[p.id_personal] && !situacion.has(p.id_personal)));
	const cuenta = (s: 'completada' | 'en_curso') => lista.filter((p) => situacion.get(p.id_personal) === s).length;
	const yaCompletaron = $derived(cuenta('completada'));
	const yaEnCurso = $derived(cuenta('en_curso'));
	const todos = $derived(disponibles.length > 0 && disponibles.every((p) => elegidos[p.id_personal]));
	const sinApp = $derived(seleccion.filter((p) => !p.id_empleado).length);

	/** "Público objetivo" y "Todos los que cumplen los filtros" marcan solos; luego se puede desmarcar a alguien. */
	function marcar() {
		if (modo !== 'individual') elegidos = Object.fromEntries(disponibles.map((p) => [p.id_personal, true]));
	}
	function filtrar(cambio: Partial<typeof f>) {
		Object.assign(f, cambio);
		marcar();
	}
	function proponerLimite() {
		if (ruta && inicio) limite = sumarDias(inicio, ruta.plazo_dias);
	}
	function elegirRuta(v: string) {
		idRuta = v;
		proponerLimite();
		marcar();
	}
	function cambiarModo(v: string) {
		modo = v;
		if (v === 'individual') elegidos = {};
		marcar();
	}
	function alternarTodos() {
		const v = !todos;
		for (const p of disponibles) elegidos[p.id_personal] = v;
	}

	const fechasOk = $derived(!!inicio && !!limite && limite >= inicio && limite >= hoy);
	const listo = $derived(!!ruta && seleccion.length > 0 && fechasOk);
	const pasos = $derived([
		{ t: 'Ruta', ok: !!ruta },
		{ t: 'Empleados', ok: seleccion.length > 0 },
		{ t: 'Fechas y avisos', ok: fechasOk && !!ruta },
		{ t: 'Confirmar', ok: listo }
	]);
	const aQuien = $derived([avisarEmpleado && 'a los empleados', avisarJefe && 'a sus jefes directos'].filter(Boolean).join(' y '));
	const avisoSinApp = $derived(
		!avisarEmpleado || !sinApp
			? ''
			: sinApp === seleccion.length
				? ` ${sinApp === 1 ? 'El empleado seleccionado no tiene' : 'Ninguno de los seleccionados tiene'} usuario del ERP en su ficha, así que no lo ${sinApp === 1 ? 'recibirá' : 'recibirán'}.`
				: ` ${sinApp} de los ${seleccion.length} seleccionados no ${sinApp === 1 ? 'tiene' : 'tienen'} usuario del ERP en su ficha, así que no lo ${sinApp === 1 ? 'recibirá' : 'recibirán'}.`
	);

	let guardando = $state(false);
	async function asignar() {
		if (!ruta || !listo) return;
		guardando = true;
		try {
			const n = await asignarRuta(supabase, ruta.id_ruta, seleccion.map((p) => p.id_personal), { inicio, limite, responsable: Number(responsable) || null, recordatorio: Number(recordatorio), empleado: avisarEmpleado, jefe: avisarJefe });
			const saltados = seleccion.length - n;
			toast.success(`${n === 1 ? 'Se creó 1 asignación' : `Se crearon ${n} asignaciones`}${saltados ? `; ${saltados} ya ${saltados === 1 ? 'tenía' : 'tenían'} la ruta` : ''}.`);
			await goto(`/rrhh/formacion/seguimiento?ruta=${ruta.id_ruta}`);
		} catch (err) {
			toast.error(`No se pudo asignar la ruta. ${describeError(err)}`);
		} finally {
			guardando = false;
		}
	}
	const opcionesRecordatorio = [{ value: '0', label: 'Sin recordatorio' }, ...[1, 3, 5, 7].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? 'día' : 'días'} antes de cada plazo` }))];
</script>

{#snippet seccion(n: number, texto: string)}
	<h2 class="text-sm font-bold text-slate-800 flex items-center gap-2"><span class="w-6 h-6 rounded-full bg-blue-50 text-blue-700 text-xs flex items-center justify-center">{n}</span>{texto}</h2>
{/snippet}

<Marco titulo="Asignar ruta a empleados" subtitulo="Elige la ruta, las personas y las fechas" {cargando} {fallo} onReintentar={cargar}>
	{#snippet acciones()}
		<a href="/rrhh/formacion/seguimiento" class={BTN}><i class="fas fa-list-check"></i> Ver asignaciones existentes</a>
	{/snippet}

	<ol class="grid grid-cols-2 lg:grid-cols-4 gap-2">
		{#each pasos as p, i}
			<li class={`h-10 px-3 rounded-xl border text-sm font-semibold flex items-center gap-2 min-w-0 ${p.ok ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-white border-slate-200 text-slate-500'}`}>
				<span class={`w-5 h-5 rounded-full text-[11px] flex items-center justify-center shrink-0 ${p.ok ? 'bg-blue-600 text-white' : 'bg-slate-100'}`}>{#if p.ok}<i class="fas fa-check text-[9px]"></i>{:else}{i + 1}{/if}</span><span class="truncate">{p.t}</span>
			</li>
		{/each}
	</ol>

	<section class={`${TARJETA} p-4 flex flex-col gap-3`}>
		{@render seccion(1, 'Ruta')}
		{#if rutas.length}
			<SelectConSaldo claseBoton={SEL} options={rutas.map((r) => ({ value: String(r.id_ruta), label: r.nombre }))} value={idRuta} placeholder="Elige una ruta publicada…" onchange={elegirRuta} />
		{:else}
			<p class="text-sm text-slate-500">No hay rutas publicadas. <a href="/rrhh/formacion/rutas/editar" class="text-blue-600 hover:underline">Crea y publica una ruta</a> para poder asignarla.</p>
		{/if}
		{#if ruta}
			<div class="flex flex-wrap gap-2 text-xs font-semibold">
				{#each [`${total.etapas} ${total.etapas === 1 ? 'etapa' : 'etapas'}`, `${Math.round(total.horas * 10) / 10} horas`, `Plazo: ${ruta.plazo_dias} días`, ruta.obligatoria ? 'Obligatoria' : 'Opcional'] as t}<span class="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">{t}</span>{/each}
			</div>
		{/if}
	</section>

	<section class={`${TARJETA} flex flex-col overflow-hidden`}>
		<div class="p-4 flex flex-col gap-3">
			{@render seccion(2, 'Empleados')}
			<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[16rem_minmax(0,1fr)_11rem_12rem] gap-3">
				<div class={LB}>
					<span>Asignar por</span>
					<SelectConSaldo claseBoton={SEL} options={[{ value: 'individual', label: 'Empleados individuales' }, { value: 'publico', label: 'Público objetivo de la ruta' }, { value: 'filtros', label: 'Todos los que cumplen los filtros' }]} value={modo} onchange={cambiarModo} />
				</div>
				<label class={LB}>Buscar empleado<input class={IN} value={f.q} oninput={(e) => filtrar({ q: e.currentTarget.value })} placeholder="Nombre, documento o cargo" /></label>
				<div class={LB}><span>Área</span><SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Todas' }, ...AREAS_FORMACION]} value={f.area} onchange={(v) => filtrar({ area: v })} /></div>
				<div class={LB}>
					<span>Ingreso</span>
					<SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Cualquier fecha' }, { value: '30', label: 'Últimos 30 días' }, { value: '90', label: 'Últimos 90 días' }, { value: '365', label: 'Último año' }]} value={f.ingreso} onchange={(v) => filtrar({ ingreso: v })} />
				</div>
			</div>
			<div class="rounded-xl bg-blue-50 text-blue-800 px-3 py-2 text-xs font-medium">
				<strong>{seleccion.length} {seleccion.length === 1 ? 'empleado seleccionado' : 'empleados seleccionados'}</strong>{yaCompletaron ? ` · ${yaCompletaron} ya ${yaCompletaron === 1 ? 'completó esta ruta y se excluye' : 'completaron esta ruta y se excluyen'}` : ''}{yaEnCurso ? ` · ${yaEnCurso} ya la ${yaEnCurso === 1 ? 'tiene' : 'tienen'} en curso` : ''}
			</div>
		</div>
		<div class="overflow-auto max-h-[26rem] border-t border-slate-100">
			<table class="w-full text-sm min-w-[50rem]">
				<thead class="sticky top-0 z-10">
					<tr class={TH}><th class="w-10"><input type="checkbox" class="w-4 h-4 accent-blue-600" checked={todos} onchange={alternarTodos} disabled={!disponibles.length} aria-label="Seleccionar todos los de la lista" /></th><th>Empleado</th><th>Cargo</th><th>Área</th><th>Fecha de ingreso</th><th>Rutas activas</th></tr>
				</thead>
				<tbody>
					{#each lista as p (p.id_personal)}
						{@const s = situacion.get(p.id_personal)}
						<tr class={`${TR} ${s ? 'opacity-60' : 'cursor-pointer'}`} onclick={(e) => !s && !(e.target instanceof HTMLInputElement) && (elegidos[p.id_personal] = !elegidos[p.id_personal])}>
							<td><input type="checkbox" class="w-4 h-4 accent-blue-600" checked={!s && !!elegidos[p.id_personal]} disabled={!!s} onchange={(e) => (elegidos[p.id_personal] = e.currentTarget.checked)} aria-label={`Seleccionar a ${nombreEmpleado(p)}`} /></td>
							<td class="font-semibold text-slate-800">{nombreEmpleado(p)}{#if s}<span class="block text-[11px] font-medium text-slate-500">{s === 'completada' ? 'Ya completó esta ruta' : 'Ya la tiene en curso'}</span>{/if}</td>
							<td class="text-slate-600">{cargoDe(p) || '—'}</td>
							<td class="text-slate-600 whitespace-nowrap">{area(p)}</td>
							<td class="text-slate-600 whitespace-nowrap tabular-nums">{fechaCorta(p.fecha_ingreso)}</td>
							<td class="text-slate-600 tabular-nums">{activas.get(p.id_personal) ?? 0}</td>
						</tr>
					{:else}
						<tr><td colspan="6" class="py-10 text-center text-slate-400">Ningún empleado coincide.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<section class={`${TARJETA} p-4 flex flex-col gap-4`}>
		{@render seccion(3, 'Fechas y avisos')}
		<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
			<label class={LB}>Fecha de inicio *<input class={IN} type="date" bind:value={inicio} onchange={proponerLimite} /></label>
			<label class={LB}>Fecha límite *<input class={IN} type="date" min={inicio} bind:value={limite} /></label>
			<div class={LB}><span>Responsable del seguimiento</span><SelectConSaldo claseBoton={SEL} options={[{ value: '', label: 'Jefe directo de cada empleado' }, ...usuarios]} value={responsable} onchange={(v) => (responsable = v)} /></div>
			<div class={LB}><span>Recordatorios</span><SelectConSaldo claseBoton={SEL} options={opcionesRecordatorio} value={recordatorio} onchange={(v) => (recordatorio = v)} /></div>
		</div>
		<div class="flex flex-col gap-2 text-sm text-slate-700">
			<label class="flex items-center gap-3 cursor-pointer"><input type="checkbox" class="w-4 h-4 accent-blue-600" bind:checked={avisarEmpleado} />Notificar a los empleados</label>
			<label class="flex items-center gap-3 cursor-pointer"><input type="checkbox" class="w-4 h-4 accent-blue-600" bind:checked={avisarJefe} />Notificar a los jefes directos</label>
		</div>
		<p class="text-xs text-slate-500"><i class="fas fa-mobile-screen text-slate-400 mr-1"></i>Los avisos llegan al celular de quienes usan la app del ERP.{avisoSinApp}</p>
	</section>

	<section class={`${TARJETA} p-4 flex flex-wrap items-center justify-between gap-3`}>
		<p class="text-sm text-slate-600 flex-1 min-w-[16rem]">
			{#if listo && ruta}
				{seleccion.length === 1 ? 'Se creará 1 asignación' : `Se crearán ${seleccion.length} asignaciones`} de <strong>{ruta.nombre}</strong> del {fechaCorta(inicio)} al {fechaCorta(limite)}.{aQuien ? ` Se avisará ${aQuien}.` : ' No se enviarán avisos.'}
			{:else}
				{!ruta ? 'Elige una ruta para continuar.' : !seleccion.length ? 'Selecciona a los empleados.' : 'Revisa las fechas: el límite debe ser posterior al inicio y no estar vencido.'}
			{/if}
		</p>
		<div class="flex gap-2">
			<a href="/rrhh/formacion/rutas" class={BTN}>Cancelar</a>
			<button type="button" onclick={asignar} disabled={!listo || guardando} class={BTN_AZUL}>{#if guardando}<i class="fas fa-spinner fa-spin"></i>{/if}{seleccion.length ? `Asignar a ${seleccion.length} ${seleccion.length === 1 ? 'empleado' : 'empleados'}` : 'Asignar'}</button>
		</div>
	</section>
</Marco>
