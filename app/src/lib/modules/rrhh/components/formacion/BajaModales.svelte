<script lang="ts" module>
	/** Dar de baja y restaurar (confirmación simple) o eliminar para siempre (correo y contraseña de un administrador). */
	export interface AccionBaja {
		tipo: 'baja' | 'restaurar' | 'eliminar';
		/** Con artículo: "el curso «Excel»". */
		rotulo: string;
		detalle?: string;
		ejecutar: () => Promise<void>;
	}
</script>

<script lang="ts">
	import { toast } from '$lib/stores/toast';
	import { describeError } from '$lib/shared/describeError';
	import { verifyAdminCredentials } from '$lib/shared/adminAuth';
	import ConfirmModal from '$lib/shared/components/ConfirmModal.svelte';
	import AdminConfirmModal from '$lib/shared/components/AdminConfirmModal.svelte';
	let { accion = $bindable(null), onListo }: { accion: AccionBaja | null; onListo: () => unknown } = $props();
	const TEXTOS = {
		baja: ['Dar de baja', 'Se ocultará', 'Un administrador puede restaurarlo desde «Ver eliminados».', 'Baja registrada.'],
		restaurar: ['Restaurar', 'Volverá a la lista', '', 'Registro restaurado.'],
		eliminar: ['Eliminar permanentemente', 'Se borrará', 'No se puede deshacer. Ingresa el correo y la contraseña de un administrador.', 'Eliminado permanentemente.']
	} as const;
	const tx = $derived(TEXTOS[accion?.tipo ?? 'baja']);
	const mensaje = $derived(accion ? [`${tx[1]} ${accion.rotulo}.`, accion.detalle, tx[2]].filter(Boolean).join(' ') : '');
	async function ejecutar() {
		if (!accion) return;
		try {
			await accion.ejecutar();
			toast.success(tx[3]);
			accion = null;
			await onListo();
		} catch (err) {
			toast.error(describeError(err));
		}
	}
	async function eliminar(correo: string, clave: string) {
		const v = await verifyAdminCredentials(correo, clave);
		if (!v.success) return void toast.error(v.message);
		await ejecutar();
	}
</script>

<ConfirmModal open={!!accion && accion.tipo !== 'eliminar'} title={tx[0]} message={mensaje} confirmLabel={tx[0]} danger={accion?.tipo === 'baja'} onConfirm={ejecutar} onClose={() => (accion = null)} />
<AdminConfirmModal open={accion?.tipo === 'eliminar'} title={tx[0]} message={mensaje} confirmLabel={tx[0]} onConfirm={eliminar} onClose={() => (accion = null)} />
