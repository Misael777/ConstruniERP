<script lang="ts">
	/**
	 * "Nuevo bono o incentivo" (diseño de la clienta, 22/12/2026): modalidad (monetario, en especie, beneficio), uno o
	 * varios beneficiarios, motivo, tipo de incentivo, cantidad y valor por persona, fecha de entrega y vencimiento del
	 * vale, con el "Resumen de entrega" a la derecha. Guardar borrador o Enviar a aprobación (queda pendiente).
	 * Con `idBono` corrige un borrador o una solicitud pendiente o rechazada (un solo beneficiario).
	 */
	import { supabase } from '$lib/supabaseClient';
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { hasPermiso, permisosState } from '$lib/stores/permisos.svelte';
	import SelectConSaldo from '$lib/shared/components/SelectConSaldo.svelte';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import AvatarBono from './AvatarBono.svelte';
	import {
		ESTADOS_BONO,
		MODALIDADES,
		MODALIDADES_LISTA,
		TIPOS_BONO,
		crearBonos,
		ejecucionPrograma,
		getBono,
		getBonos,
		getCentrosBonos,
		getPersonalBonos,
		getProgramas,
		guardarBono,
		idUsuarioActual,
		montoDe,
		nombrePeriodoMes,
		nombrePersona,
		periodoPrograma,
		programaVigente,
		puedeCorregirBono,
		sumarMesesPeriodo,
		tipoBono,
		tipoIncentivo,
		tiposDe,
		validarBono,
		type Bono,
		type CentroBono,
		type DatosBono,
		type Modalidad,
		type PersonalBono,
		type ProgramaBono,
		type TipoBono,
		type TipoIncentivo
	} from '$lib/modules/rrhh/services/bonos.service';

	let {
		open,
		idBono = null,
		personalInicial = null,
		hoy,
		onClose,
		onGuardado
	}: {
		open: boolean;
		/** Corregir este bono (borrador, pendiente o rechazado). */
		idBono?: number | null;
		/** Dejar elegido a este colaborador al abrir. */
		personalInicial?: number | null;
		hoy: string;
		onClose: () => void;
		onGuardado: () => unknown;
	} = $props();

	const IN = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
	const LB = 'flex flex-col gap-1 text-xs font-semibold text-slate-600 min-w-0';

	type Form = Omit<DatosBono, 'id_personal' | 'valor_unitario'> & { valor_unitario: number | null };
	const vacio = (): Form => ({
		id_programa: null,
		tipo: 'metas',
		id_centro_costo: null,
		periodo: hoy.slice(0, 7),
		motivo: '',
		fecha_pago_programada: null,
		modalidad: 'monetario',
		tipo_incentivo: 'transferencia',
		detalle: '',
		cantidad: 1,
		valor_unitario: null,
		fecha_vencimiento: null
	});
	let d = $state<Form>(vacio());
	let beneficiarios = $state<number[]>([]);
	let original = $state<Bono | null>(null);
	let cargando = $state(false);
	let guardando = $state(false);
	let personal = $state<PersonalBono[]>([]);
	let programas = $state<ProgramaBono[]>([]);
	let centros = $state<CentroBono[]>([]);
	let bonos = $state<Bono[]>([]);
	let inicial = $state('');
	let masDatos = $state(false);
	let periodoManual = $state(false);

	// Al abrir: carga las listas y, si se corrige, el bono.
	let abiertoAntes = false;
	$effect(() => {
		if (open && !abiertoAntes) void abrir();
		abiertoAntes = open;
	});
	async function abrir() {
		cargando = true;
		d = vacio();
		beneficiarios = [];
		original = null;
		masDatos = false;
		periodoManual = false;
		try {
			[personal, programas, centros, bonos] = await Promise.all([getPersonalBonos(supabase), getProgramas(supabase), getCentrosBonos(supabase), getBonos(supabase)]);
			if (idBono) {
				const b = await getBono(supabase, idBono);
				if (!puedeCorregirBono(b, await idUsuarioActual(supabase), hasPermiso('aprobar_bonos'))) {
					toast.error(b.estado === 'borrador' || b.estado === 'pendiente' || b.estado === 'rechazado' ? 'Este bono lo registró otra persona: solo puede corregirlo esa persona o quien aprueba los bonos.' : `Este bono está ${ESTADOS_BONO[b.estado].texto.toLowerCase()}: ya no se puede modificar.`);
					onClose();
					return;
				}
				original = b;
				d = {
					id_programa: b.id_programa,
					tipo: b.tipo,
					id_centro_costo: b.id_centro_costo,
					periodo: b.periodo,
					motivo: b.motivo ?? '',
					fecha_pago_programada: b.fecha_pago_programada,
					modalidad: b.modalidad,
					tipo_incentivo: b.tipo_incentivo,
					detalle: b.detalle ?? '',
					cantidad: b.cantidad,
					valor_unitario: b.valor_unitario,
					fecha_vencimiento: b.fecha_vencimiento
				};
				beneficiarios = [b.id_personal];
				periodoManual = true;
				masDatos = !!(b.id_programa || b.id_centro_costo || b.motivo);
				if (b.personal && !personal.some((p) => p.id_personal === b.id_personal)) personal = [b.personal, ...personal];
			} else if (personalInicial && personal.some((p) => p.id_personal === personalInicial)) {
				agregar(String(personalInicial));
			}
		} catch (err) {
			toast.error(`No se pudo abrir el formulario. ${describeError(err)}`);
		} finally {
			inicial = JSON.stringify([d, beneficiarios]);
			cargando = false;
		}
	}

	const m = $derived(MODALIDADES[d.modalidad]);
	const ti = $derived(tipoIncentivo(d.tipo_incentivo));
	const esVale = $derived(!!ti.vale);
	const elegidos = $derived(beneficiarios.map((id) => personal.find((p) => p.id_personal === id)).filter(Boolean) as PersonalBono[]);
	const porPersona = $derived(montoDe({ cantidad: d.cantidad, valor_unitario: d.valor_unitario ?? 0 }));
	const total = $derived(Math.round(porPersona * beneficiarios.length * 100) / 100);
	const programa = $derived(programas.find((p) => p.id_programa === d.id_programa) ?? null);
	const ejecucion = $derived(programa ? ejecucionPrograma(programa, bonos.filter((b) => b.id_bono !== idBono && b.estado !== 'baja')) : null);
	const excede = $derived(!!programa && !!ejecucion && programa.presupuesto > 0 && total > ejecucion.disponible);
	const sucio = $derived(!cargando && JSON.stringify([d, beneficiarios]) !== inicial);
	const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

	const opcionesPersonal = $derived(personal.filter((p) => !beneficiarios.includes(p.id_personal)).map((p) => ({ value: String(p.id_personal), label: nombrePersona(p), detalle: p.cargo ?? undefined })));
	const opcionesMotivo = TIPOS_BONO.map((t) => ({ value: t.value, label: t.value === 'otro' ? 'Otro motivo' : t.label }));
	const opcionesTipo = $derived(tiposDe(d.modalidad).map((t) => ({ value: t.value, label: t.label })));
	const opcionesPrograma = $derived([
		{ value: '', label: 'Sin programa (individual)' },
		...programas.filter((p) => programaVigente(p, hoy) || p.id_programa === d.id_programa).map((p) => ({ value: String(p.id_programa), label: p.nombre, detalle: `${tipoBono(p.tipo).label} · ${periodoPrograma(p)}` }))
	]);
	const opcionesCentro = $derived([{ value: '', label: 'Sin proyecto / obra' }, ...centros.map((c) => ({ value: String(c.id_centro_costo), label: c.nombre, detalle: c.codigo }))]);
	const opcionesPeriodo = $derived.by(() => {
		const lista = Array.from({ length: 15 }, (_, i) => sumarMesesPeriodo(hoy.slice(0, 7), 2 - i));
		if (!lista.includes(d.periodo)) lista.push(d.periodo);
		return lista.map((p) => ({ value: p, label: nombrePeriodoMes(p) }));
	});

	function elegirModalidad(x: Modalidad) {
		if (x === d.modalidad) return;
		d.modalidad = x;
		d.tipo_incentivo = tiposDe(x)[0].value;
		if (x === 'monetario') d.cantidad = 1;
		if (x !== 'especie') d.fecha_vencimiento = null;
		if (x === 'monetario') d.detalle = '';
	}
	function elegirTipo(v: string) {
		d.tipo_incentivo = v as TipoIncentivo;
		if (!tipoIncentivo(d.tipo_incentivo).vale) d.fecha_vencimiento = null;
	}
	function agregar(v: string) {
		const id = Number(v);
		if (!id || beneficiarios.includes(id)) return;
		beneficiarios = [...beneficiarios, id];
		const p = personal.find((x) => x.id_personal === id);
		if (beneficiarios.length === 1 && p?.id_centro_costo && !d.id_centro_costo && centros.some((c) => c.id_centro_costo === p.id_centro_costo)) d.id_centro_costo = p.id_centro_costo;
	}
	const quitar = (id: number) => (beneficiarios = beneficiarios.filter((x) => x !== id));
	function elegirPrograma(v: string) {
		d.id_programa = v ? Number(v) : null;
		const p = programas.find((x) => x.id_programa === Number(v));
		if (!p) return;
		d.tipo = p.tipo;
		if (p.id_centro_costo) d.id_centro_costo = p.id_centro_costo;
		if (p.monto_referencial && !(Number(d.valor_unitario) > 0)) d.valor_unitario = p.monto_referencial;
	}
	function cambiarFecha(f: string) {
		d.fecha_pago_programada = f || null;
		if (f && !periodoManual) d.periodo = f.slice(0, 7);
	}
	function pasoCantidad(n: number) {
		d.cantidad = Math.min(999, Math.max(1, (Number(d.cantidad) || 1) + n));
	}

	async function guardar(enviar: boolean) {
		if (!beneficiarios.length) return void toast.error('Agrega al menos un beneficiario.');
		const datos = { ...($state.snapshot(d) as Form), valor_unitario: Number(d.valor_unitario) || 0 } as Omit<DatosBono, 'id_personal'>;
		const e = validarBono({ ...datos, id_personal: beneficiarios[0] });
		if (e) return void toast.error(e);
		guardando = true;
		try {
			if (idBono) await guardarBono(supabase, { ...datos, id_personal: beneficiarios[0] }, idBono, enviar);
			else await crearBonos(supabase, datos, beneficiarios, enviar, permisosState.userName || null);
			const n = beneficiarios.length;
			toast.success(enviar ? (n === 1 ? 'Enviado a aprobación.' : `${n} incentivos enviados a aprobación.`) : n === 1 ? 'Borrador guardado.' : `${n} borradores guardados.`);
			inicial = JSON.stringify([d, beneficiarios]);
			await onGuardado();
		} catch (err) {
			toast.error(describeError(err));
		} finally {
			guardando = false;
		}
	}
	let confirmarSalir = $state(false);
	const cerrar = () => (sucio ? (confirmarSalir = true) : onClose());
	const soles = (n: number) => `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

	/** Ilustración de cada modalidad (íconos, sin imágenes externas). */
	const ILUSTRACION: Record<Modalidad, { icono: string; extra: string; fondo: string; borde: string; activo: string }> = {
		monetario: { icono: 'fa-wallet', extra: 'fa-money-bill-wave', fondo: 'from-blue-50 to-sky-100', borde: 'border-blue-100', activo: 'border-blue-500 ring-2 ring-blue-200' },
		especie: { icono: 'fa-gift', extra: 'fa-ticket', fondo: 'from-emerald-50 to-teal-100', borde: 'border-emerald-100', activo: 'border-emerald-500 ring-2 ring-emerald-200' },
		beneficio: { icono: 'fa-calendar-check', extra: 'fa-graduation-cap', fondo: 'from-violet-50 to-fuchsia-100', borde: 'border-violet-100', activo: 'border-violet-500 ring-2 ring-violet-200' }
	};
	const RESUMEN: Record<Modalidad, string> = {
		monetario: 'bg-blue-50/70 border-blue-100 text-blue-700',
		especie: 'bg-emerald-50/70 border-emerald-100 text-emerald-700',
		beneficio: 'bg-violet-50/70 border-violet-100 text-violet-700'
	};
</script>

{#if open}
	<div class="fixed inset-0 bg-black/50 backdrop-blur-sm z-[140] flex items-end sm:items-center justify-center sm:p-4">
		<div class="bg-white w-full max-w-5xl sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col max-h-[95vh]" role="dialog" aria-modal="true" aria-labelledby="nb-titulo">
			<div class="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100">
				<div class="flex items-center gap-3 min-w-0">
					<span class="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"><i class="fas fa-gift"></i></span>
					<h2 id="nb-titulo" class="text-lg sm:text-xl font-bold text-slate-800 truncate">{idBono ? 'Corregir bono o incentivo' : 'Nuevo bono o incentivo'}</h2>
				</div>
				<button type="button" onclick={cerrar} class="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Cerrar"><i class="fas fa-xmark"></i></button>
			</div>

			{#if cargando}
				<div class="py-24 flex items-center justify-center gap-3 text-slate-400"><i class="fas fa-spinner fa-spin text-blue-500"></i>Cargando…</div>
			{:else}
				<div class="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4 min-w-0">
					{#if original?.estado === 'rechazado'}
						<div class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><i class="fas fa-circle-xmark mr-1"></i><b>Rechazado</b>{original.revisado_por ? ` por ${original.revisado_por}` : ''}: {original.comentario_revision}</div>
					{/if}
					<div>
						<h3 class="text-sm font-bold text-slate-800 mb-2">Selecciona una modalidad</h3>
						<div class="grid grid-cols-3 gap-2 sm:gap-3" role="radiogroup" aria-label="Modalidad">
							{#each MODALIDADES_LISTA as x}
								{@const il = ILUSTRACION[x]}
								{@const activa = d.modalidad === x}
								<button type="button" role="radio" aria-checked={activa} onclick={() => elegirModalidad(x)} class={`relative h-20 sm:h-24 rounded-2xl border bg-gradient-to-br ${il.fondo} ${activa ? il.activo : il.borde} px-3 sm:px-4 flex items-center justify-between gap-2 text-left overflow-hidden transition-shadow hover:shadow-md`}>
									<span class="text-sm sm:text-lg font-bold text-slate-800 leading-tight">{MODALIDADES[x].texto}</span>
									<span class={`hidden sm:flex relative text-4xl ${MODALIDADES[x].acento}`}><i class={`fas ${il.icono}`}></i><i class={`fas ${il.extra} text-base absolute -top-2 -right-3 opacity-70`}></i></span>
									{#if activa}<span class={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-white flex items-center justify-center text-[11px] ${MODALIDADES[x].acento}`}><i class="fas fa-circle-check text-base"></i></span>{/if}
								</button>
							{/each}
						</div>
					</div>

					<div class="nb-cuerpo">
						<div class="flex flex-col gap-3 min-w-0">
							<div class={LB}>
								<span>Beneficiarios *</span>
								<div class="rounded-xl border border-slate-200 p-1.5 flex flex-wrap items-center gap-1.5 min-h-10">
									{#each elegidos as p (p.id_personal)}
										<span class="flex items-center gap-1.5 rounded-full bg-slate-100 pl-1 pr-2 py-0.5 text-xs font-semibold text-slate-700 max-w-full">
											<AvatarBono {p} clase="w-6 h-6" /><span class="truncate">{nombrePersona(p)}</span>
											{#if !idBono}<button type="button" onclick={() => quitar(p.id_personal)} class="text-slate-400 hover:text-rose-600" aria-label={`Quitar a ${nombrePersona(p)}`}><i class="fas fa-xmark"></i></button>{/if}
										</span>
									{/each}
									{#if !idBono}
										<div class="flex-1 min-w-[12rem]">
											<SelectConSaldo options={opcionesPersonal} value="" onchange={agregar} placeholder={beneficiarios.length ? 'Agregar otro…' : 'Busca y agrega beneficiarios…'} encabezadoNombre="Colaborador" />
										</div>
									{/if}
								</div>
							</div>
							<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
								<div class={LB}><span>Motivo *</span><SelectConSaldo options={opcionesMotivo} value={d.tipo} onchange={(v) => (d.tipo = v as TipoBono)} /></div>
								<div class={LB}><span>Tipo de incentivo *</span><SelectConSaldo options={opcionesTipo} value={d.tipo_incentivo} onchange={elegirTipo} /></div>
							</div>
							{#if d.modalidad !== 'monetario'}
								<label class={LB}>{d.modalidad === 'beneficio' ? 'Beneficio *' : 'Descripción'}<input class={IN} bind:value={d.detalle} maxlength="200" placeholder={d.modalidad === 'beneficio' ? 'Ej. Curso de Revit' : 'Ej. Canasta navideña (opcional)'} /></label>
							{/if}
							<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
								{#if d.modalidad !== 'monetario'}
									<div class={LB}>
										<span>{cap(ti.plural)} por persona</span>
										<div class="h-10 rounded-xl border border-slate-200 flex items-center justify-between px-1.5">
											<button type="button" onclick={() => pasoCantidad(-1)} disabled={d.cantidad <= 1} class="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 disabled:opacity-40" aria-label="Menos"><i class="fas fa-minus text-xs"></i></button>
											<input type="number" min="1" max="999" step="1" bind:value={d.cantidad} class="w-16 text-center text-sm font-semibold tabular-nums focus:outline-none" aria-label={`${cap(ti.plural)} por persona`} />
											<button type="button" onclick={() => pasoCantidad(1)} disabled={d.cantidad >= 999} class="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 disabled:opacity-40" aria-label="Más"><i class="fas fa-plus text-xs"></i></button>
										</div>
									</div>
								{/if}
								<label class={LB}>
									{d.modalidad === 'monetario' ? 'Monto por persona (S/) *' : d.modalidad === 'beneficio' ? `Costo por ${ti.unidad} (S/) *` : `Valor por ${ti.unidad} (S/) *`}
									<input class={`${IN} tabular-nums`} type="number" min="0.01" step="0.01" bind:value={d.valor_unitario} placeholder="0.00" />
								</label>
							</div>
							<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
								<label class={LB}>{d.modalidad === 'monetario' ? 'Fecha de pago' : 'Fecha de entrega'}<input class={IN} type="date" value={d.fecha_pago_programada ?? ''} onchange={(e) => cambiarFecha((e.currentTarget as HTMLInputElement).value)} /></label>
								{#if esVale}<label class={LB}>Vencimiento del vale<input class={IN} type="date" min={d.fecha_pago_programada || undefined} bind:value={d.fecha_vencimiento} /></label>{/if}
							</div>

							<div class="rounded-xl border border-slate-100">
								<button type="button" onclick={() => (masDatos = !masDatos)} aria-expanded={masDatos} class="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-slate-600">
									<span><i class="fas fa-sliders mr-1.5 text-slate-400"></i>Programa, obra, periodo y comentario</span><i class={`fas ${masDatos ? 'fa-chevron-up' : 'fa-chevron-down'} text-slate-400`}></i>
								</button>
								{#if masDatos}
									<div class="px-3 pb-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
										<div class={`${LB} sm:col-span-2`}><span>Programa de bonos</span><SelectConSaldo options={opcionesPrograma} value={d.id_programa ? String(d.id_programa) : ''} onchange={elegirPrograma} /></div>
										<div class={LB}><span>Proyecto / Obra</span><SelectConSaldo options={opcionesCentro} value={d.id_centro_costo ? String(d.id_centro_costo) : ''} onchange={(v) => (d.id_centro_costo = v ? Number(v) : null)} encabezadoNombre="Proyecto / Obra" /></div>
										<div class={LB}><span>Periodo</span><SelectConSaldo options={opcionesPeriodo} value={d.periodo} onchange={(v) => { d.periodo = v; periodoManual = true; }} /></div>
										<label class={`${LB} sm:col-span-2`}>Comentario<textarea class="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal" rows="2" maxlength="1000" bind:value={d.motivo} placeholder="Ej. Cumplió el 105 % de la meta de avance del mes"></textarea></label>
									</div>
								{/if}
							</div>
						</div>

						<aside class={`rounded-2xl border p-4 flex flex-col gap-3 min-w-0 ${RESUMEN[d.modalidad]}`}>
							<h3 class="text-base font-bold text-slate-800">Resumen de entrega</h3>
							<div class="h-20 flex items-center justify-center gap-4 text-5xl opacity-80"><i class={`fas ${ti.icono}`}></i></div>
							<dl class="flex flex-col gap-2 text-sm text-slate-700">
								<div class="flex justify-between gap-2"><dt>Beneficiarios</dt><dd class="font-semibold tabular-nums">{beneficiarios.length}</dd></div>
								{#if d.modalidad !== 'monetario'}<div class="flex justify-between gap-2"><dt>Total de {ti.plural}</dt><dd class="font-semibold tabular-nums">{beneficiarios.length * (Number(d.cantidad) || 0)}</dd></div>{/if}
								<div class="flex justify-between gap-2"><dt>Valor por persona</dt><dd class="font-semibold tabular-nums">{soles(porPersona)}</dd></div>
							</dl>
							<div class="mt-auto border-t border-current/10 pt-3 flex items-end justify-between gap-2">
								<span class="text-sm font-bold text-slate-800">Valor total</span>
								<span class="text-2xl font-bold tabular-nums">{soles(total)}</span>
							</div>
							{#if excede && ejecucion}<p class="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-800"><i class="fas fa-triangle-exclamation mr-1"></i>Supera lo disponible del programa ({soles(ejecucion.disponible)}). Quien aprueba lo verá.</p>{/if}
							<p class="text-[10px] text-slate-500">En soles, con los impuestos de ley incluidos. Periodo: {nombrePeriodoMes(d.periodo)}.</p>
						</aside>
					</div>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-slate-100 bg-slate-50/60 sm:rounded-b-2xl">
					<button type="button" onclick={cerrar} disabled={guardando} class="h-10 px-4 rounded-xl text-sm font-semibold text-blue-700 hover:bg-blue-50">Cancelar</button>
					<div class="flex gap-2">
						<button type="button" onclick={() => guardar(false)} disabled={guardando} class="h-10 px-4 rounded-xl border border-blue-200 bg-white text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50">Guardar borrador</button>
						<button type="button" onclick={() => guardar(true)} disabled={guardando} class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 shadow-sm disabled:opacity-50">
							{#if guardando}<i class="fas fa-spinner fa-spin"></i>{:else}<i class="fas fa-paper-plane"></i>{/if}Enviar a aprobación
						</button>
					</div>
				</div>
			{/if}
		</div>
	</div>
{/if}

<ConfirmModal open={confirmarSalir} title="Salir sin guardar" message="Hay cambios sin guardar. ¿Salir de todas formas? Se perderán." confirmLabel="Salir" onConfirm={() => { confirmarSalir = false; onClose(); }} onClose={() => (confirmarSalir = false)} />

<style>
	.nb-cuerpo {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1rem;
		align-items: stretch;
	}
	@media (min-width: 900px) {
		.nb-cuerpo {
			grid-template-columns: minmax(0, 1.3fr) minmax(16rem, 1fr);
		}
	}
</style>
