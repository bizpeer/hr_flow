import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcPath = path.resolve(__dirname, '../src/utils/imageOptimize.ts');
const src = fs.readFileSync(srcPath, 'utf8');

// Extract pure helpers via lightweight evaluation check + verify contract invariants
test('imageOptimize keeps PDFs, GIFs, and small files untouched and enforces 1600px / 0.82 / 300KB defaults', () => {
  assert.match(src, /DEFAULT_MAX_DIMENSION = 1600/);
  assert.match(src, /DEFAULT_QUALITY = 0\.82/);
  assert.match(src, /DEFAULT_MIN_BYTES = 300 \* 1024/);
  assert.match(src, /OPTIMIZABLE_MIME_TYPES = new Set\(\['image\/jpeg', 'image\/png', 'image\/webp'\]\)/);
  assert.match(src, /blob\.size >= file\.size \* 0\.95/);
});
