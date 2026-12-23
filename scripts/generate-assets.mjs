#!/usr/bin/env node
// Wrapper so `pnpm build` / `pnpm generate:artwork` runs the Python WebP generator
// incrementally when local tools are available, without breaking CI builds that
// already have generated artwork checked into `public/`.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const script = resolve(root, 'scripts/generate-project-artwork.py');
const args = process.argv.slice(2);

const expected = [
  'public/project-artwork/Penguins.webp',
  'public/project-artwork/Penguins-anim.webp',
  'public/assets/backgrounds/nord_valley.webp',
  'public/project-artwork/igloo.webp',
  'public/project-artwork/igloo-anim.webp',
  'public/project-artwork/PengWM.webp',
  'public/project-artwork/PengWM-anim.webp',
  'public/project-artwork/ONotes.webp',
  'public/project-artwork/ONotes-anim.webp',
  'public/project-artwork/Iceberg.webp',
  'public/project-artwork/Iceberg-anim.webp',
];

const hasAllOutputs = expected.every((rel) => existsSync(resolve(root, rel)));

try {
  execFileSync('python3', [script, ...args], { stdio: 'inherit', cwd: root });
} catch (error) {
  if (args.includes('--check') || args.includes('--force') || !hasAllOutputs) {
    process.exit(error?.status ?? 1);
  }
  console.warn('[generate-assets] python3/Pillow unavailable; keeping existing checked-in WebP assets.');
}
