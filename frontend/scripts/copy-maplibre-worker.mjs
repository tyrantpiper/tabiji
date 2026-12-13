import { copyFileSync, mkdirSync, existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '..');

const req = createRequire(import.meta.url);

let pkgPath;
try {
    pkgPath = req.resolve('maplibre-gl/package.json');
} catch {
    // maplibre-gl not yet installed
    process.exit(0);
}

const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
const version = String(pkg.version || '').replace(/[^0-9A-Za-z._-]/g, '');
if (!version) {
    throw new Error('[copy-maplibre-worker] Failed to resolve valid maplibre-gl version');
}

const dist = path.join(path.dirname(pkgPath), 'dist');
const dest = path.join(frontendDir, 'public', 'maplibre');
const versionedWorkerFile = `maplibre-gl-worker-${version}.mjs`;

mkdirSync(dest, { recursive: true });

// Purge stale/unversioned worker, shared & source map artifacts so sw.js precache manifest only tracks the active versioned worker
for (const existing of readdirSync(dest)) {
    if (
        existing === 'maplibre-gl-worker.mjs' ||
        existing === 'maplibre-gl-shared.mjs' ||
        /^maplibre-gl-worker-.*\.mjs$/.test(existing) ||
        /^maplibre-gl-.*\.map$/.test(existing)
    ) {
        rmSync(path.join(dest, existing), { force: true });
    }
}

const workerSrc = path.join(dist, 'maplibre-gl-worker.mjs');
if (!existsSync(workerSrc) || statSync(workerSrc).size === 0) {
    throw new Error(`[copy-maplibre-worker] Missing or empty source worker: ${workerSrc}`);
}
// Strip dangling sourceMappingURL pointing to unversioned/unshipped maplibre-gl-worker.mjs.map (avoids DevTools 404)
const rawWorkerCode = readFileSync(workerSrc, 'utf-8');
const cleanWorkerCode = rawWorkerCode.replace(/\r?\n?\/\/[#@]\s*sourceMappingURL=[^\r\n]*/g, '');
writeFileSync(path.join(dest, versionedWorkerFile), cleanWorkerCode, 'utf-8');

// MapLibre v6.22.0 inlines shared code and ships a 0-byte maplibre-gl-shared.mjs stub; skip 0-byte stubs
const sharedSrc = path.join(dist, 'maplibre-gl-shared.mjs');
if (existsSync(sharedSrc) && statSync(sharedSrc).size > 0) {
    copyFileSync(sharedSrc, path.join(dest, 'maplibre-gl-shared.mjs'));
}

console.log(`[copy-maplibre-worker] ✅ Synced ${versionedWorkerFile} (${(statSync(path.join(dest, versionedWorkerFile)).size / 1024).toFixed(1)} KiB)`);
