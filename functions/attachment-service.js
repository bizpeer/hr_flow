const { randomUUID } = require('node:crypto');
const { authorizeContext, fail } = require('./security-context');
const { createDraftingAttachments, MAX_BYTES, TYPES, filename, fileType } = require('./drafting-attachments');
const { adjustCompanyStorageUsage } = require('./attachment-lifecycle');

const origins = new Set([
  'https://hr-flow.pages.dev',
  'https://hr-flow-chj.pages.dev',
  'https://work-flow.trade',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5176',
  'http://127.0.0.1:5176',
]);
const SIGNED_UPLOAD_TTL_MS = 120 * 1000; // 2 minutes
const SIGNED_READ_TTL_MS = 90 * 1000; // 90 seconds

const MIGRATED_LEGACY_BUCKETS = {
  'weberp-8f25f-seoul': ['weberp-8f25f-seoul', 'weberp-8f25f.firebasestorage.app'],
};

function legacyAttachmentPath(url, bucketName) {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'firebasestorage.googleapis.com' ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) return null;
    const allowedBuckets = MIGRATED_LEGACY_BUCKETS[bucketName] || [bucketName];
    for (const candidate of allowedBuckets) {
      const prefix = `/v0/b/${candidate}/o/`;
      if (parsed.pathname.startsWith(prefix)) {
        return decodeURIComponent(parsed.pathname.slice(prefix.length));
      }
    }
    return null;
  } catch { return null; }
}

function parseJsonRequest(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (Buffer.isBuffer(req.rawBody) && req.rawBody.length > 0 && req.rawBody.length <= 64 * 1024) {
    try { return JSON.parse(req.rawBody.toString('utf8')); }
    catch { fail('invalid-argument', '요청 형식을 확인해 주세요.'); }
  }
  fail('invalid-argument', '요청 본문을 확인해 주세요.');
}

function canIssueSignedUrl(file) {
  if (process.env.FIREBASE_STORAGE_EMULATOR_HOST) return false;
  return Boolean(file && typeof file.getSignedUrl === 'function');
}

function createAttachmentService({ db, auth, bucket, now = () => new Date(), uuid = randomUUID }) {
  const authorize = request => authorizeContext({ db, request, now });
  const drafting = createDraftingAttachments({ db, bucket, now, uuid });

  async function identity(req) {
    const match = /^Bearer ([^\s]+)$/.exec(req.get('Authorization') || '');
    if (!match) fail('unauthenticated', '로그인이 필요합니다.');
    let token;
    try { token = await auth.verifyIdToken(match[1], true); }
    catch { fail('unauthenticated', '로그인을 다시 확인해 주세요.'); }
    return { auth: { uid: token.uid, token } };
  }

  function prepare(req, res, method) {
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    const origin = req.get('Origin');
    if (origin && !origins.has(origin)) { res.status(403).json({ error: '허용되지 않은 요청입니다.' }); return false; }
    if (origin) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Methods', `${method}, OPTIONS`);
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-File-Name');
      res.set('Access-Control-Expose-Headers', 'Content-Disposition, Content-Type');
    }
    if (req.method === 'OPTIONS') { res.status(204).send(''); return false; }
    if (req.method !== method) { res.status(405).json({ error: '허용되지 않은 요청입니다.' }); return false; }
    return true;
  }

  function categoryInput(req) {
    const category = req.query.category;
    if (!['expenses', 'leaves', 'notices', 'drafting'].includes(category)) fail('invalid-argument', '첨부 구분을 확인해 주세요.');
    return category;
  }

  async function recordAccess(request, category, documentId) {
    const user = await authorize(request);
    const record = await db.collection(category).doc(documentId).get();
    const data = record.data();
    if (!record.exists || data.companyId !== user.companyId) fail('permission-denied', '첨부파일 접근 권한이 없습니다.');
    if (
      category !== 'notices' &&
      user.role !== 'ADMIN' &&
      data.userId !== user.uid &&
      !(user.role === 'SUB_ADMIN' && user.divisionId && data.divisionId === user.divisionId)
    ) fail('permission-denied', '첨부파일 접근 권한이 없습니다.');
    const path = data.attachmentPath || legacyAttachmentPath(data.attachmentUrl, bucket.name);
    const prefix = `companies/${user.companyId}/${category}/${category === 'notices' ? '' : `${data.userId}/`}`;
    if (
      typeof path !== 'string' ||
      !path.startsWith(prefix) ||
      path.length <= prefix.length ||
      path.includes('..') ||
      /[\u0000-\u001f\\]/.test(path)
    ) fail('not-found', '첨부파일을 찾을 수 없습니다.');
    return { user, data, path };
  }

  function errorResponse(error, res) {
    const status = {
      unauthenticated: 401,
      'permission-denied': 403,
      'failed-precondition': 403,
      'not-found': 404,
      'invalid-argument': 400,
      'resource-exhausted': 413,
      aborted: 409,
    }[error.code] || (error.code === 404 ? 404 : 500);
    if (status === 500) console.error('[AttachmentError]', error.code || 'internal');
    res.status(status).json({
      error: status === 500
        ? '첨부파일을 처리하지 못했습니다.'
        : '첨부파일 접근 권한, 파일 형식 또는 크기를 확인해 주세요.',
    });
  }

  async function handleSignedUploadInit(req, res, user, category) {
    const body = parseJsonRequest(req);
    const contentType = String(body.contentType || '').split(';')[0].trim();
    const size = Number(body.size);
    if (!TYPES[contentType]) fail('invalid-argument', '지원하지 않는 파일입니다.');
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_BYTES) {
      fail('resource-exhausted', '10MB 이하 파일이 필요합니다.');
    }
    const safeName = filename(String(body.name || '첨부파일'));
    const stagingPath = `staging/${user.companyId}/${category}/${category === 'notices' ? '' : `${user.uid}/`}${uuid()}.${TYPES[contentType]}`;
    const stagingFile = bucket.file(stagingPath);
    if (!canIssueSignedUrl(stagingFile)) {
      res.status(200).json({ mode: 'proxy' });
      return;
    }
    const expiresMs = now().getTime() + SIGNED_UPLOAD_TTL_MS;
    try {
      const [uploadUrl] = await stagingFile.getSignedUrl({
        version: 'v4',
        action: 'write',
        expires: expiresMs,
        contentType,
      });
      res.status(200).json({
        mode: 'signed-upload',
        uploadUrl,
        stagingPath,
        contentType,
        name: safeName,
        expiresAt: new Date(expiresMs).toISOString(),
      });
    } catch {
      // Fallback gracefully when IAM SignBlob permission or signing credentials are absent
      res.status(200).json({ mode: 'proxy' });
    }
  }

  async function handleSignedUploadFinalize(req, res, request, user, category) {
    const body = parseJsonRequest(req);
    const stagingPath = String(body.stagingPath || '');
    const safeName = filename(String(body.name || '첨부파일'));
    const expectedPrefix = `staging/${user.companyId}/${category}/${category === 'notices' ? '' : `${user.uid}/`}`;
    if (
      !stagingPath.startsWith(expectedPrefix) ||
      stagingPath.length <= expectedPrefix.length ||
      stagingPath.includes('..') ||
      /[\u0000-\u001f\\]/.test(stagingPath)
    ) {
      fail('permission-denied', '유효하지 않은 임시 업로드 경로입니다.');
    }

    const stagingFile = bucket.file(stagingPath);
    let metadata;
    try {
      [metadata] = await stagingFile.getMetadata();
    } catch (error) {
      if (error?.code === 404) fail('not-found', '업로드된 임시 파일을 찾을 수 없습니다.');
      throw error;
    }

    const contentType = String(metadata?.contentType || '').split(';')[0].trim();
    const size = Number(metadata?.size || 0);
    if (!TYPES[contentType] || !Number.isSafeInteger(size) || size < 1 || size > MAX_BYTES) {
      await stagingFile.delete({ ignoreNotFound: true }).catch(() => {});
      fail(size > MAX_BYTES ? 'resource-exhausted' : 'invalid-argument', '지원하지 않는 파일 형식 또는 크기입니다.');
    }

    // Read only the first 16 bytes for magic-byte verification (never buffer full 10MB in memory)
    const [headBytes] = await stagingFile.download({ start: 0, end: Math.min(15, size - 1) });
    if (fileType(headBytes) !== contentType) {
      await stagingFile.delete({ ignoreNotFound: true }).catch(() => {});
      fail('invalid-argument', '파일 내용과 형식이 일치하지 않습니다.');
    }

    const finalPath = `companies/${user.companyId}/${category}/${category === 'notices' ? '' : `${user.uid}/`}${uuid()}.${TYPES[contentType]}`;
    const finalFile = bucket.file(finalPath);
    const uploadedAt = now().toISOString();

    if (typeof stagingFile.copy === 'function') {
      await stagingFile.copy(finalFile, { preconditionOpts: { ifGenerationMatch: 0 } });
      if (typeof finalFile.setMetadata === 'function') {
        await finalFile.setMetadata({
          contentType,
          cacheControl: 'private, no-store',
          metadata: {
            ownerUid: user.uid,
            companyId: user.companyId,
            sizeBytes: String(size),
            uploadedAt,
          },
        });
      }
      await stagingFile.delete({ ignoreNotFound: true }).catch(() => {});
    } else {
      const [bytes] = await stagingFile.download({ validation: 'crc32c' });
      await finalFile.save(bytes, {
        resumable: false,
        preconditionOpts: { ifGenerationMatch: 0 },
        metadata: {
          contentType,
          cacheControl: 'private, no-store',
          metadata: { ownerUid: user.uid, companyId: user.companyId, sizeBytes: String(size), uploadedAt },
        },
      });
      await stagingFile.delete({ ignoreNotFound: true }).catch(() => {});
    }

    try {
      const current = await authorize(request);
      if (current.companyId !== user.companyId || current.role !== user.role || current.divisionId !== user.divisionId) {
        fail('permission-denied', '소속 정보가 변경되었습니다.');
      }
    } catch (error) {
      await finalFile.delete({ ignoreNotFound: true }).catch(() => {});
      throw error;
    }

    await adjustCompanyStorageUsage(db, user.companyId, size);
    res.status(200).json({
      path: finalPath,
      name: safeName,
      meta: {
        path: finalPath,
        name: safeName,
        contentType,
        sizeBytes: size,
        uploadedAt,
      },
    });
  }

  return {
    async upload(req, res) {
      if (!prepare(req, res, 'POST')) return;
      try {
        const request = await identity(req);
        const user = await authorize(request);
        const category = categoryInput(req);
        if (category === 'notices' && !['ADMIN', 'SUB_ADMIN'].includes(user.role)) {
          fail('permission-denied', '공지를 작성할 권한이 없습니다.');
        }

        const mode = String(req.query.mode || '');
        if (category !== 'drafting' && mode === 'signed-upload') {
          await handleSignedUploadInit(req, res, user, category);
          return;
        }
        if (category !== 'drafting' && mode === 'finalize') {
          await handleSignedUploadFinalize(req, res, request, user, category);
          return;
        }

        const bytes = req.rawBody;
        if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES) {
          fail('resource-exhausted', '10MB 이하 파일이 필요합니다.');
        }
        const type = fileType(bytes);
        if (!type || req.get('Content-Type')?.split(';')[0] !== type) {
          fail('invalid-argument', '지원하지 않는 파일입니다.');
        }
        let name;
        try { name = filename(decodeURIComponent(req.get('X-File-Name') || '')); }
        catch { fail('invalid-argument', '파일 이름을 확인해 주세요.'); }
        if (category === 'drafting') {
          res.status(200).json(await drafting.upload(request, req.query, bytes, req.get('Content-Type'), name));
          return;
        }
        const path = `companies/${user.companyId}/${category}/${category === 'notices' ? '' : `${user.uid}/`}${uuid()}.${TYPES[type]}`;
        const file = bucket.file(path);
        const uploadedAt = now().toISOString();
        await file.save(bytes, {
          resumable: false,
          preconditionOpts: { ifGenerationMatch: 0 },
          metadata: {
            contentType: type,
            cacheControl: 'private, no-store',
            metadata: { ownerUid: user.uid, companyId: user.companyId, sizeBytes: String(bytes.length), uploadedAt },
          },
        });
        try {
          const current = await authorize(request);
          if (current.companyId !== user.companyId || current.role !== user.role || current.divisionId !== user.divisionId) {
            fail('permission-denied', '소속 정보가 변경되었습니다.');
          }
        } catch (error) {
          await file.delete().catch(() => {});
          throw error;
        }
        await adjustCompanyStorageUsage(db, user.companyId, bytes.length);
        res.status(200).json({
          path,
          name,
          meta: {
            path,
            name,
            contentType: type,
            sizeBytes: bytes.length,
            uploadedAt,
          },
        });
      } catch (error) { errorResponse(error, res); }
    },

    async download(req, res) {
      if (!prepare(req, res, 'GET')) return;
      try {
        const request = await identity(req);
        const category = categoryInput(req);
        const documentId = req.query.documentId;
        if (typeof documentId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(documentId)) {
          fail('invalid-argument', '신청 기록을 확인해 주세요.');
        }
        if (category === 'drafting') {
          const result = await drafting.download(request, req.query);
          res.set('Content-Type', result.contentType);
          res.set('Content-Disposition', `attachment; filename="attachment.${TYPES[result.contentType]}"; filename*=UTF-8''${encodeURIComponent(result.name)}`);
          res.status(200).send(result.bytes);
          return;
        }

        const initial = await recordAccess(request, category, documentId);
        const file = bucket.file(initial.path);
        const [metadata] = await file.getMetadata();
        const sizeBytes = Number(metadata.size);
        if (!TYPES[metadata.contentType] || !sizeBytes || sizeBytes > MAX_BYTES) {
          fail('invalid-argument', '지원하지 않는 파일입니다.');
        }

        const mode = String(req.query.mode || '');
        if (mode === 'signed-url') {
          const current = await recordAccess(request, category, documentId);
          if (current.path !== initial.path || current.user.companyId !== initial.user.companyId) {
            fail('permission-denied', '첨부파일 정보가 변경되었습니다.');
          }
          if (!canIssueSignedUrl(file)) {
            res.status(200).json({ mode: 'proxy' });
            return;
          }
          const name = filename(current.data.attachmentName || current.data.fileName || initial.path.split('/').at(-1));
          const disposition = `attachment; filename="attachment.${TYPES[metadata.contentType]}"; filename*=UTF-8''${encodeURIComponent(name)}`;
          const expiresMs = now().getTime() + SIGNED_READ_TTL_MS;
          try {
            const [signedUrl] = await file.getSignedUrl({
              version: 'v4',
              action: 'read',
              expires: expiresMs,
              responseDisposition: disposition,
              responseType: metadata.contentType,
            });
            res.status(200).json({
              mode: 'signed-url',
              url: signedUrl,
              name,
              contentType: metadata.contentType,
              sizeBytes,
              expiresAt: new Date(expiresMs).toISOString(),
            });
          } catch {
            res.status(200).json({ mode: 'proxy' });
          }
          return;
        }

        const [bytes] = await file.download({ validation: 'crc32c' });
        if (bytes.length > MAX_BYTES || fileType(bytes) !== metadata.contentType) {
          fail('invalid-argument', '파일 형식을 확인해 주세요.');
        }
        const current = await recordAccess(request, category, documentId);
        if (current.path !== initial.path || current.user.companyId !== initial.user.companyId) {
          fail('permission-denied', '첨부파일 정보가 변경되었습니다.');
        }
        const name = filename(current.data.attachmentName || current.data.fileName || initial.path.split('/').at(-1));
        res.set('Content-Type', metadata.contentType);
        res.set('Content-Disposition', `attachment; filename="attachment.${TYPES[metadata.contentType]}"; filename*=UTF-8''${encodeURIComponent(name)}`);
        res.status(200).send(bytes);
      } catch (error) { errorResponse(error, res); }
    },
  };
}

module.exports = { createAttachmentService, legacyAttachmentPath, fileType, MAX_BYTES };
