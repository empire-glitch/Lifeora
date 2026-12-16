import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');

rmSync(DIST_DIR, { recursive: true, force: true });
mkdirSync(DIST_DIR, { recursive: true });
cpSync(PUBLIC_DIR, DIST_DIR, { recursive: true });
writeFileSync(
  path.join(DIST_DIR, 'build-info.json'),
  JSON.stringify({ name: 'lifeora', builtAt: new Date().toISOString() }, null, 2),
  'utf8',
);

console.log('Lifeora build complete → dist/');
