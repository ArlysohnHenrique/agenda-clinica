/**
 * Google Drive (só o necessário para o backup diário), sem bibliotecas extras.
 * A permissão drive.file só enxerga os arquivos criados pelo próprio sistema: o resto do Drive fica invisível.
 */
import { FetchFn, readJson } from '../google/google.client';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveFile {
  id: string;
  name: string;
  size: number | null;
  createdTime: string;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Pasta dos backups: reaproveita a guardada (se ainda existir e não estiver na lixeira) ou cria uma nova. */
export async function ensureFolder(token: string, folderId: string | null, name: string, fetchFn: FetchFn = fetch): Promise<string> {
  if (folderId) {
    const res = await fetchFn(`${FILES_URL}/${encodeURIComponent(folderId)}?fields=id,trashed`, { headers: auth(token) });
    if (res.ok) {
      const data = (await res.json()) as { trashed?: boolean };
      if (!data.trashed) return folderId;
    } else if (res.status !== 404) {
      await readJson(res);
    }
  }
  const res = await fetchFn(`${FILES_URL}?fields=id`, {
    method: 'POST',
    headers: { ...auth(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME }),
  });
  const data = await readJson(res);
  if (typeof data.id !== 'string') throw new Error('O Google Drive não devolveu a pasta criada');
  return data.id;
}

/** Envia o arquivo (upload "resumable": um pedido abre a sessão, outro manda o conteúdo). */
export async function uploadFile(token: string, folderId: string, name: string, content: Buffer, fetchFn: FetchFn = fetch): Promise<DriveFile> {
  const start = await fetchFn(`${UPLOAD_URL}?uploadType=resumable&fields=id,name,size,createdTime`, {
    method: 'POST',
    headers: {
      ...auth(token),
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'application/octet-stream',
      'X-Upload-Content-Length': String(content.length),
    },
    body: JSON.stringify({ name, parents: [folderId], mimeType: 'application/octet-stream' }),
  });
  if (!start.ok) await readJson(start);
  const location = start.headers.get('Location');
  if (!location) throw new Error('O Google Drive não abriu o envio do arquivo');

  const res = await fetchFn(location, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(content.length) },
    body: new Uint8Array(content),
    signal: AbortSignal.timeout(10 * 60_000),
  });
  return toFile(await readJson(res));
}

/** Arquivos da pasta, do mais novo para o mais antigo. */
export async function listFiles(token: string, folderId: string, fetchFn: FetchFn = fetch): Promise<DriveFile[]> {
  // Ids do Drive só têm letras, números, - e _: nada que quebre a consulta.
  if (!/^[\w-]+$/.test(folderId)) throw new Error('Pasta do Drive inválida');
  const params = new URLSearchParams({
    q: `'${folderId}' in parents and trashed = false`,
    orderBy: 'createdTime desc',
    fields: 'files(id,name,size,createdTime)',
    pageSize: '200',
  });
  const data = await readJson(await fetchFn(`${FILES_URL}?${params.toString()}`, { headers: auth(token) }));
  return Array.isArray(data.files) ? (data.files as Record<string, unknown>[]).map(toFile) : [];
}

/** Manda para a lixeira do Drive (o Google apaga de vez depois de 30 dias). */
export async function trashFile(token: string, fileId: string, fetchFn: FetchFn = fetch): Promise<void> {
  const res = await fetchFn(`${FILES_URL}/${encodeURIComponent(fileId)}`, {
    method: 'PATCH',
    headers: { ...auth(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
  if (res.status === 404) return;
  await readJson(res);
}

function toFile(data: Record<string, unknown>): DriveFile {
  return {
    id: String(data.id),
    name: String(data.name ?? ''),
    size: data.size != null ? Number(data.size) : null,
    createdTime: String(data.createdTime ?? ''),
  };
}
