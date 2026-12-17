const { FieldValue } = require('firebase-admin/firestore');

const MANAGED_CATEGORIES = new Set(['expenses', 'leaves', 'notices']);

function isSafeCompanyAttachmentPath(pathValue, companyId, category) {
  if (typeof pathValue !== 'string' || !pathValue || !companyId || !MANAGED_CATEGORIES.has(category)) {
    return false;
  }
  const prefix = `companies/${companyId}/${category}/`;
  return (
    pathValue.startsWith(prefix) &&
    pathValue.length > prefix.length &&
    !pathValue.includes('..') &&
    !/[\u0000-\u001f\\]/.test(pathValue)
  );
}

/**
 * Safely increments or decrements companies/{companyId}/storageMetrics/usage.
 * Kept in a dedicated subdocument so frequent uploads never mutate the root
 * companies/{companyId} document or trigger client authStore session rechecks.
 */
async function adjustCompanyStorageUsage(db, companyId, deltaBytes) {
  const delta = Math.round(Number(deltaBytes) || 0);
  if (!companyId || !delta || !db || typeof db.collection !== 'function') return;
  try {
    const companyDoc = db.collection('companies').doc(companyId);
    if (typeof companyDoc?.collection !== 'function') return;
    const usageRef = companyDoc.collection('storageMetrics').doc('usage');
    if (typeof usageRef?.set !== 'function') return;
    if (delta > 0) {
      await usageRef.set({
        companyId,
        storageUsageBytes: FieldValue.increment(delta),
        storageUpdatedAt: new Date().toISOString(),
      }, { merge: true });
      return;
    }
    // Clamp decrement to 0 via safe read-and-set
    const snap = await usageRef.get();
    const current = Number(snap?.data?.()?.storageUsageBytes) || 0;
    const next = Math.max(0, current + delta);
    await usageRef.set({
      companyId,
      storageUsageBytes: next,
      storageUpdatedAt: new Date().toISOString(),
    }, { merge: true });
  } catch {
    // Non-critical usage counter failure must never block core business transactions.
  }
}

/**
 * Cleans up an orphaned GCS attachment object when its Firestore document is deleted
 * or when its attachmentPath is replaced by a newer upload.
 */
async function cleanupAttachmentObject({ db, bucket, companyId, category, attachmentPath }) {
  if (!isSafeCompanyAttachmentPath(attachmentPath, companyId, category)) {
    return { deleted: false, reclaimedBytes: 0 };
  }
  const file = bucket.file(attachmentPath);
  let reclaimedBytes = 0;
  try {
    const [meta] = await file.getMetadata();
    reclaimedBytes = Number(meta?.size) || 0;
  } catch (err) {
    if (err?.code === 404) return { deleted: false, reclaimedBytes: 0 };
  }
  try {
    await file.delete({ ignoreNotFound: true });
    if (reclaimedBytes > 0) {
      await adjustCompanyStorageUsage(db, companyId, -reclaimedBytes);
    }
    return { deleted: true, reclaimedBytes };
  } catch (err) {
    if (err?.code === 404) return { deleted: false, reclaimedBytes: 0 };
    console.error('[AttachmentCleanupError]', category, err?.code || 'unknown');
    return { deleted: false, reclaimedBytes: 0 };
  }
}

module.exports = {
  isSafeCompanyAttachmentPath,
  adjustCompanyStorageUsage,
  cleanupAttachmentObject,
};
