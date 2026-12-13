import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distIndex = path.join(root, 'dist', 'index.html');

// Render free instances have 512 MB of RAM while `vite build` needs roughly 1 GB
// of heap and dies with "JavaScript heap out of memory". The committed `dist/`
// folder is therefore served as-is on Render (the server already serves it
// statically). Build locally with `npm run build` and commit `dist/`, or set
// FORCE_BUILD=1 in the Render dashboard to attempt the build anyway.
const onRender = process.env.RENDER === 'true' || Boolean(process.env.RENDER_SERVICE_ID);
const forceBuild = process.env.FORCE_BUILD === '1' || process.env.FORCE_BUILD === 'true';

if (onRender && !forceBuild && existsSync(distIndex)) {
  console.log('[build] Render detected: serving the committed dist/ instead of running vite build.');
  process.exit(0);
}

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
if (!existsSync(viteBin)) {
  console.error(`[build] vite is not installed (${viteBin}). Run npm install first.`);
  process.exit(1);
}

const result = spawnSync(process.execPath, [viteBin, 'build'], { cwd: root, stdio: 'inherit' });
process.exit(result.status ?? 1);
