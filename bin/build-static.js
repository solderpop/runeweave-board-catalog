#!/usr/bin/env node
/**
 * Render the catalog as a static site.
 *
 * The served document is immutable per revision and a few hundred kilobytes at
 * most, so a CDN is a better host than a running process: nothing to patch, no
 * cold starts, no bill when nobody is looking, and it cannot be down in a way
 * that a container can. The container in this package remains the right answer
 * only when you want server-side filtering, live merging of upstream package
 * indexes, auth or analytics.
 *
 *   node bin/build-static.js [outDir]        # default: ./public
 */
import path from 'node:path';
import { mkdir, writeFile, cp, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildFromDirectory, maintenanceOf } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const boardsDir = process.env.RUNEWEAVE_BOARDS_DIR ?? path.join(pkgRoot, 'boards');
const modulesDir = process.env.RUNEWEAVE_MODULES_DIR ?? path.join(path.dirname(boardsDir), 'modules');
const outDir = path.resolve(process.argv[2] ?? process.env.RUNEWEAVE_OUT_DIR ?? path.join(pkgRoot, 'public'));
const publicUrl = (process.env.RUNEWEAVE_CATALOG_PUBLIC_URL ?? '').replace(/\/$/, '');

const { catalog, issues } = await buildFromDirectory(boardsDir, modulesDir);
if (!catalog) {
  console.error('Refusing to publish an invalid catalog:');
  for (const i of issues) console.error(`  ${i.file}: ${i.path} ${i.message}`);
  process.exit(1);
}

const write = async (rel, body) => {
  const file = path.join(outDir, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
};

if (publicUrl) {
  catalog.boards = catalog.boards.map((b) =>
    b.image ? { ...b, image: `${publicUrl}/${String(b.image).replace(/^\//, '')}` } : b);
  catalog.modules = catalog.modules.map((m) =>
    m.image ? { ...m, image: `${publicUrl}/${String(m.image).replace(/^\//, '')}` } : m);
}

// The canonical document, plus aliases so older clients keep working.
await write('v1/boards.json', catalog);
await write('v1/index.json', catalog);
for (const board of catalog.boards) await write(`v1/boards/${board.id}.json`, board);
await write('v1/modules.json', { catalogVersion: catalog.catalogVersion, revision: catalog.revision, generatedAt: catalog.generatedAt, modules: catalog.modules });
for (const mod of catalog.modules) await write(`v1/modules/${mod.id}.json`, mod);

// Static health: the same shape the service returns, so monitoring does not
// have to care which way it is deployed.
const states = catalog.boards.reduce((acc, b) => {
  const s = b.maintenance?.state ?? maintenanceOf(b).state;
  return { ...acc, [s]: (acc[s] ?? 0) + 1 };
}, {});
await write('health.json', {
  ok: true,
  revision: catalog.revision,
  boards: catalog.boards.length,
  modules: catalog.modules.length,
  generatedAt: catalog.generatedAt,
  maintenance: states,
  hosting: 'static',
});

// Extensionless routes, so /v1/boards works exactly as it does on the service.
// The host applies these rules even when a file exists at the path, so
// every route is an exact match: a placeholder rule such as /v1/boards/:id
// would also catch /v1/boards/<id>.json and rewrite it to <id>.json.json.
await write('_redirects', [
  '/v1/boards   /v1/boards.json   200',
  '/v1/modules  /v1/modules.json  200',
  '/health      /health.json      200',
  '/v1/health   /health.json      200',
  ...catalog.boards.map((b) => `/v1/boards/${b.id}  /v1/boards/${b.id}.json  200`),
  ...catalog.modules.map((m) => `/v1/modules/${m.id}  /v1/modules/${m.id}.json  200`),
  '',
].join('\n'));

// Public, immutable-per-revision data. The CDN adds ETag and handles 304s.
await write('_headers', [
  '/*',
  '  Access-Control-Allow-Origin: *',
  '  Access-Control-Allow-Headers: if-none-match, accept',
  '  X-Content-Type-Options: nosniff',
  '',
  '/v1/*',
  '  Content-Type: application/json; charset=utf-8',
  '  Cache-Control: public, max-age=300, stale-while-revalidate=86400',
  '',
  '/_app/immutable/*',
  '  Cache-Control: public, max-age=31536000, immutable',
  '',
  '/health*',
  '  Content-Type: application/json; charset=utf-8',
  '  Cache-Control: public, max-age=60',
  '',
].join('\n'));

// The page humans see is the SvelteKit site in site/, built to site/build
// (pnpm build:site). Copy it in when it has been built; the API above does not
// depend on it.
const siteBuild = process.env.RUNEWEAVE_SITE_DIR ?? path.join(pkgRoot, 'site', 'build');
let site = false;
try {
  if ((await stat(siteBuild)).isDirectory()) {
    await cp(siteBuild, outDir, { recursive: true });
    site = true;
  }
} catch { /* not built */ }
if (!site) console.warn(`No website at ${path.relative(process.cwd(), siteBuild)}; run pnpm build:site to include it.`);

// Board images, if any are committed alongside the data.
try {
  const assets = path.join(pkgRoot, 'boards', 'images');
  if ((await stat(assets)).isDirectory()) await cp(assets, path.join(outDir, 'images'), { recursive: true });
} catch { /* no images yet */ }

console.log(`✓ ${catalog.boards.length} boards, ${catalog.modules.length} modules${site ? ', website' : ''} → ${outDir} (revision ${catalog.revision})`);
