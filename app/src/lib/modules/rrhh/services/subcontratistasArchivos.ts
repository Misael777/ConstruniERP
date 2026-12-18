/** Subida de archivos de Subcontratistas a Google Drive (aparte del servicio para que sus cálculos se prueben sin SvelteKit). */
import { isRunningInTauri, uploadToDriveClient } from '$lib/driveUploadClient';
import { resolveApiUrl, parseJsonResponse } from '$lib/apiClient';

/** Sube un archivo (contrato, documento, sustento de valorización) a Google Drive y devuelve su enlace. */
export async function subirArchivoSub(archivo: File, ruc: string, tipo: string): Promise<string> {
	const doc = (ruc || 'sin-ruc').replace(/[^A-Za-z0-9]/g, '');
	const ext = (archivo.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '');
	const nombre = `subcontratista-${tipo}-${doc}-${Date.now()}.${ext}`;
	if (isRunningInTauri()) {
		const { url } = await uploadToDriveClient(archivo, nombre, 'documento');
		return url;
	}
	const formData = new FormData();
	formData.append('file', new File([archivo], nombre, { type: archivo.type || 'application/octet-stream' }));
	formData.append('type', 'documento');
	formData.append('documentType', `subcontratista_${tipo}`);
	formData.append('documentName', doc);
	formData.append('projectName', 'Subcontratistas');
	const response = await fetch(resolveApiUrl('/api/upload-document'), { method: 'POST', body: formData });
	const result = await parseJsonResponse(response);
	if (!response.ok || !result.success) throw new Error(result.details || result.error || 'Error al subir el archivo.');
	return result.url as string;
}
