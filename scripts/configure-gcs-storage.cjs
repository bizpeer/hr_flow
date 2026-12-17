#!/usr/bin/env node
/**
 * Configures Google Cloud Storage bucket CORS (for V4 Signed URL direct PUT/GET)
 * and Lifecycle rules (staging/ 1-day auto-delete + companies/ 90d Nearline / 365d Coldline).
 *
 * Usage:
 *   node scripts/configure-gcs-storage.cjs             # Dry-run preview (safe default)
 *   node scripts/configure-gcs-storage.cjs --apply     # Apply to configured GCS bucket
 */
const fs = require('node:fs');
const path = require('node:path');
const { Storage } = require('../functions/node_modules/@google-cloud/storage');

const BUCKET_NAME = process.env.GCS_BUCKET_NAME || 'weberp-8f25f.firebasestorage.app';
const APPLY = process.argv.includes('--apply');

const corsConfig = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../config/gcs-cors.json'), 'utf8'),
);
const lifecycleConfig = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../config/gcs-lifecycle.json'), 'utf8'),
);

async function main() {
  console.log(`[GCS Config] Target bucket: ${BUCKET_NAME}`);
  console.log(`[GCS Config] Mode: ${APPLY ? 'APPLY' : 'DRY-RUN (pass --apply to write)'}`);
  console.log('[GCS Config] CORS rules:', JSON.stringify(corsConfig, null, 2));
  console.log('[GCS Config] Lifecycle rules:', JSON.stringify(lifecycleConfig, null, 2));

  if (!APPLY) {
    console.log('[GCS Config] Dry-run complete. Re-run with --apply when ready.');
    return;
  }

  const storage = new Storage();
  const bucket = storage.bucket(BUCKET_NAME);
  await bucket.setCorsConfiguration(corsConfig);
  await bucket.setMetadata({ lifecycle: lifecycleConfig });

  const [meta] = await bucket.getMetadata();
  console.log('[GCS Config] Applied successfully.');
  console.log('[GCS Config] Verified CORS count:', (meta.cors || []).length);
  console.log('[GCS Config] Verified Lifecycle rule count:', (meta.lifecycle?.rule || []).length);
}

main().catch(err => {
  console.error('[GCS Config] Failed:', err.message || err);
  process.exit(1);
});
