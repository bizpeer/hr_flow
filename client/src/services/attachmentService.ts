import { auth, functions, functionsRegion } from '../firebase';
import { useAuthStore } from '../store/authStore';
import { optimizeAttachmentImage } from '../utils/imageOptimize';
import type { DraftingAttachment } from './officialLetterService';

export type AttachmentCategory = 'expenses' | 'leaves' | 'notices';
export interface AttachmentMeta {
  path: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}
export interface PrivateAttachment { path: string; name: string; meta?: AttachmentMeta }
export interface AttachmentDownload { blob: Blob; name: string }

interface SignedUploadInitResponse {
  mode: 'signed-upload' | 'proxy';
  uploadUrl?: string;
  stagingPath?: string;
  contentType?: string;
  name?: string;
}
interface SignedDownloadResponse {
  mode: 'signed-url' | 'proxy';
  url?: string;
  name?: string;
  contentType?: string;
  sizeBytes?: number;
}

const maxBytes = 10 * 1024 * 1024;
const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isTrustedSignedStorageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname === 'storage.googleapis.com';
  } catch {
    return false;
  }
}

export function validateDraftingFile(file: File): void {
  if (!file.size || file.size > maxBytes || !allowedTypes.includes(file.type)) throw new Error('10MB 이하 PNG, JPEG, WebP, GIF 또는 PDF 파일을 선택해 주세요.');
  const extensions: Record<string, string[]> = { 'application/pdf': ['pdf'], 'image/png': ['png'], 'image/jpeg': ['jpg', 'jpeg'], 'image/webp': ['webp'], 'image/gif': ['gif'] };
  if (!extensions[file.type]?.includes(file.name.toLowerCase().split('.').at(-1) || '')) throw new Error('파일 확장자와 형식이 일치하는 PDF 또는 이미지 파일을 선택해 주세요.');
}

export function attachmentSessionKey(): string {
  const profile = useAuthStore.getState().userData;
  return JSON.stringify([auth.currentUser?.uid, profile?.uid, profile?.companyId, profile?.role,
    profile?.divisionId, profile?.status, profile?.mustChangePassword]);
}

function filename(value: string): string {
  const characters = Array.from(value.replace(/[\\/]/g, '_')).map(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? '_' : character);
  if (!characters.length) return '첨부파일';
  if (characters.length <= 240) return characters.join('');
  const suffix = /\.(?:pdf|png|jpe?g|webp|gif)$/i.exec(characters.join(''))?.[0] || '';
  return characters.slice(0, 240 - Array.from(suffix).length).join('') + suffix;
}

async function request<T>(endpoint: string, query: URLSearchParams, init: RequestInit, read: (response: Response) => Promise<T>, signal?: AbortSignal): Promise<T> {
  const user = auth.currentUser;
  const profile = useAuthStore.getState().userData;
  if (!user || profile?.uid !== user.uid) throw new Error('로그인 상태를 확인해 주세요.');
  const scope = attachmentSessionKey();
  const projectId = functions.app.options.projectId;
  if (!projectId || !/^[a-z0-9-]+$/.test(projectId)) throw new Error('첨부파일 서비스 설정을 확인해 주세요.');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = window.setTimeout(cancel, 60000);
  try {
    const token = await user.getIdToken();
    if (scope !== attachmentSessionKey()) throw new Error('로그인 또는 소속 정보가 변경되었습니다. 다시 시도해 주세요.');
    const response = await fetch(`https://${functionsRegion}-${projectId}.cloudfunctions.net/${endpoint}?${query}`, {
      ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` },
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    });
    if (scope !== attachmentSessionKey()) throw new Error('로그인 또는 소속 정보가 변경되었습니다. 다시 시도해 주세요.');
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('첨부파일 접근 권한 또는 계정 상태가 변경되었습니다. 다시 로그인한 후 확인해 주세요.');
      if (response.status === 413) throw new Error('첨부파일은 10MB 이하여야 합니다.');
      if (response.status === 404) throw new Error('첨부파일이나 신청 기록을 찾을 수 없습니다.');
      throw new Error('첨부파일을 처리하지 못했습니다. 파일 형식과 네트워크 상태를 확인하고 다시 시도해 주세요.');
    }
    const result = await read(response);
    if (scope !== attachmentSessionKey()) throw new Error('로그인 또는 소속 정보가 변경되었습니다. 다시 시도해 주세요.');
    return result;
  } catch (error) {
    if (controller.signal.aborted && !signal?.aborted) throw new Error('첨부파일 처리 시간이 초과되었습니다. 네트워크 상태를 확인하고 다시 시도해 주세요.');
    throw error;
  } finally { window.clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}

function validateUploadedResult(
  data: PrivateAttachment,
  companyId: string | undefined,
  category: AttachmentCategory,
): PrivateAttachment {
  if (
    typeof data.path !== 'string' ||
    !data.path.startsWith(`companies/${companyId}/${category}/`) ||
    data.path.includes('..') ||
    typeof data.name !== 'string'
  ) {
    throw new Error('첨부파일 저장 결과를 확인하지 못했습니다. 다시 시도해 주세요.');
  }
  const safeName = filename(data.name);
  return {
    path: data.path,
    name: safeName,
    ...(data.meta ? { meta: { ...data.meta, name: safeName } } : {}),
  };
}

export async function uploadCompanyAttachment(category: AttachmentCategory, rawFile: File, signal?: AbortSignal): Promise<PrivateAttachment> {
  if (!rawFile.size || rawFile.size > maxBytes || !allowedTypes.includes(rawFile.type)) {
    throw new Error('10MB 이하 PNG, JPEG, WebP, GIF 또는 PDF 파일을 선택해 주세요.');
  }
  const file = await optimizeAttachmentImage(rawFile);
  if (!file.size || file.size > maxBytes || !allowedTypes.includes(file.type)) {
    throw new Error('10MB 이하 PNG, JPEG, WebP, GIF 또는 PDF 파일을 선택해 주세요.');
  }
  const scope = attachmentSessionKey();
  const companyId = useAuthStore.getState().userData?.companyId;

  // Phase 2: Attempt direct GCS V4 Signed URL upload (zero Functions memory buffering)
  const initData = await request<SignedUploadInitResponse>(
    'uploadCompanyAttachment',
    new URLSearchParams({ category, mode: 'signed-upload' }),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contentType: file.type, size: file.size, name: file.name }),
    },
    response => response.json() as Promise<SignedUploadInitResponse>,
    signal,
  );

  if (
    initData.mode === 'signed-upload' &&
    typeof initData.uploadUrl === 'string' &&
    typeof initData.stagingPath === 'string' &&
    isTrustedSignedStorageUrl(initData.uploadUrl)
  ) {
    try {
      const putResponse = await fetch(initData.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal,
      });
      if (putResponse.ok) {
        if (scope !== attachmentSessionKey()) {
          throw new Error('로그인 또는 소속 정보가 변경되었습니다. 다시 시도해 주세요.');
        }
        const finalized = await request<PrivateAttachment>(
          'uploadCompanyAttachment',
          new URLSearchParams({ category, mode: 'finalize' }),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stagingPath: initData.stagingPath, name: file.name }),
          },
          response => response.json() as Promise<PrivateAttachment>,
          signal,
        );
        if (scope !== attachmentSessionKey()) {
          throw new Error('로그인 또는 소속 정보가 변경되었습니다. 다시 시도해 주세요.');
        }
        return validateUploadedResult(finalized, companyId, category);
      }
    } catch (directError) {
      if (signal?.aborted) throw directError;
      if (directError instanceof Error && directError.message.includes('로그인 또는 소속 정보가 변경')) {
        throw directError;
      }
      // Fall back seamlessly to authenticated proxy upload if direct GCS PUT is blocked (e.g. CORS/network)
    }
  }

  // Fallback: authenticated Cloud Functions proxy upload
  const data = await request('uploadCompanyAttachment', new URLSearchParams({ category }), {
    method: 'POST', headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) }, body: file,
  }, response => response.json() as Promise<PrivateAttachment>, signal);
  if (scope !== attachmentSessionKey()) throw new Error('로그인 또는 소속 정보가 변경되었습니다. 다시 시도해 주세요.');
  return validateUploadedResult(data, companyId, category);
}

export async function downloadCompanyAttachment(category: AttachmentCategory, documentId: string, signal?: AbortSignal): Promise<AttachmentDownload> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(documentId)) throw new Error('신청 기록을 다시 선택해 주세요.');
  const scope = attachmentSessionKey();

  // Phase 2: Attempt short-lived GCS V4 Signed Read URL direct download
  const signed = await request<SignedDownloadResponse>(
    'downloadCompanyAttachment',
    new URLSearchParams({ category, documentId, mode: 'signed-url' }),
    { method: 'GET' },
    response => response.json() as Promise<SignedDownloadResponse>,
    signal,
  );

  if (
    signed.mode === 'signed-url' &&
    typeof signed.url === 'string' &&
    isTrustedSignedStorageUrl(signed.url)
  ) {
    try {
      const directRes = await fetch(signed.url, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal,
      });
      if (directRes.ok) {
        if (Number(directRes.headers.get('Content-Length') || 0) > maxBytes) {
          throw new Error('첨부파일은 10MB 이하여야 합니다.');
        }
        const blob = await directRes.blob();
        if (scope !== attachmentSessionKey()) {
          throw new Error('로그인 또는 소속 정보가 변경되었습니다. 다시 시도해 주세요.');
        }
        const mimeType = (blob.type || signed.contentType || '').split(';')[0];
        if (!blob.size || blob.size > maxBytes || !allowedTypes.includes(mimeType)) {
          throw new Error('첨부파일의 형식 또는 크기를 확인하지 못했습니다.');
        }
        return { blob, name: filename(signed.name || '첨부파일') };
      }
    } catch (directError) {
      if (signal?.aborted) throw directError;
      if (directError instanceof Error && directError.message.includes('로그인 또는 소속 정보가 변경')) {
        throw directError;
      }
      // Fall back seamlessly to authenticated proxy download
    }
  }

  // Fallback: authenticated Cloud Functions proxy download
  const { blob, disposition } = await request('downloadCompanyAttachment', new URLSearchParams({ category, documentId }), { method: 'GET' }, async response => {
    if (Number(response.headers.get('Content-Length') || 0) > maxBytes) throw new Error('첨부파일은 10MB 이하여야 합니다.');
    return { blob: await response.blob(), disposition: response.headers.get('Content-Disposition') || '' };
  }, signal);
  if (scope !== attachmentSessionKey()) throw new Error('로그인 또는 소속 정보가 변경되었습니다. 다시 시도해 주세요.');
  if (!blob.size || blob.size > maxBytes || !allowedTypes.includes(blob.type.split(';')[0])) throw new Error('첨부파일의 형식 또는 크기를 확인하지 못했습니다.');
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename="([^"]+)"/i.exec(disposition)?.[1];
  let name = plain || '첨부파일';
  if (encoded) { try { name = decodeURIComponent(encoded); } catch { /* Keep the safe fallback. */ } }
  return { blob, name: filename(name) };
}

export async function uploadDraftingAttachment(rawFile: File, context: { requestId?: string; documentId?: string; revision?: number }, signal?: AbortSignal): Promise<DraftingAttachment> {
  validateDraftingFile(rawFile);
  const file = await optimizeAttachmentImage(rawFile);
  validateDraftingFile(file);
  const query = new URLSearchParams({ category: 'drafting' });
  if (context.documentId) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(context.documentId) || !Number.isInteger(context.revision) || Number(context.revision) < 1) throw new Error('첨부할 기안서의 최신 개정을 확인해 주세요.');
    query.set('documentId', context.documentId); query.set('revision', String(context.revision));
  } else {
    if (!uuid.test(context.requestId || '')) throw new Error('새 기안서의 생성 요청을 확인해 주세요.');
    query.set('requestId', context.requestId!);
  }
  const data = await request('uploadCompanyAttachment', query, {
    method: 'POST', headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) }, body: file,
  }, response => response.json() as Promise<DraftingAttachment>, signal);
  if (!uuid.test(data.id) || typeof data.name !== 'string' || !allowedTypes.includes(data.contentType) || data.contentType !== file.type || data.size !== file.size) throw new Error('첨부자료 저장 결과를 확인하지 못했습니다. 다시 시도해 주세요.');
  return { id: data.id, name: filename(data.name), contentType: data.contentType, size: data.size };
}

export async function downloadDraftingAttachment(input: { documentId: string; revision: number; attachmentId: string; historyId?: string }, signal?: AbortSignal): Promise<AttachmentDownload> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(input.documentId) || !Number.isInteger(input.revision) || input.revision < 1 || !uuid.test(input.attachmentId) || input.historyId !== undefined && !/^[a-zA-Z0-9_-]{1,128}$/.test(input.historyId)) throw new Error('기안서와 첨부자료를 다시 선택해 주세요.');
  const query = new URLSearchParams({ category: 'drafting', documentId: input.documentId, revision: String(input.revision), attachmentId: input.attachmentId });
  if (input.historyId) query.set('historyId', input.historyId);
  const { blob, disposition } = await request('downloadCompanyAttachment', query, { method: 'GET' }, async response => {
    if (Number(response.headers.get('Content-Length') || 0) > maxBytes) throw new Error('첨부자료는 10MB 이하여야 합니다.');
    return { blob: await response.blob(), disposition: response.headers.get('Content-Disposition') || '' };
  }, signal);
  if (!blob.size || blob.size > maxBytes || !allowedTypes.includes(blob.type.split(';')[0])) throw new Error('첨부자료의 형식 또는 크기를 확인하지 못했습니다.');
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  let name = /filename="([^"]+)"/i.exec(disposition)?.[1] || '첨부자료';
  if (encoded) { try { name = decodeURIComponent(encoded); } catch { /* Keep the safe fallback. */ } }
  return { blob, name: filename(name) };
}
