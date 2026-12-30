import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCatalogService, type Catalog } from '../src/index.ts';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');

/**
 * The catalog can be hosted two ways — a container or a CDN. Clients must not
 * be able to tell the difference, so the static build is checked against what
 * the service returns for the same board files.
 */
test('the static build serves the same document as the container', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'runeweave-static-'));
  const service = await createCatalogService({ boardsDir: path.join(pkgRoot, 'boards') });
  const { url } = await service.listen(0, '127.0.0.1');
  try {
    await run(process.execPath, [path.join(pkgRoot, 'bin', 'build-static.js'), out]);

    const fromService = await (await fetch(`${url}/v1/boards`)).json() as Catalog;
    const fromStatic = JSON.parse(await readFile(path.join(out, 'v1', 'boards.json'), 'utf8')) as Catalog;
    assert.equal(fromStatic.revision, fromService.revision, 'same revision for the same files');
    assert.deepEqual(fromStatic.boards.map((b) => b.id), fromService.boards.map((b) => b.id));

    const singleStatic = JSON.parse(await readFile(path.join(out, 'v1', 'boards', 'clickclack-spark.json'), 'utf8') ) as { fqbn: string };
    const singleService = await (await fetch(`${url}/v1/boards/clickclack-spark`)).json() as { fqbn: string };
    assert.equal(singleStatic.fqbn, singleService.fqbn);

    const modulesStatic = JSON.parse(await readFile(path.join(out, 'v1', 'modules.json'), 'utf8')) as { modules: { id: string }[] };
    const modulesService = await (await fetch(`${url}/v1/modules`)).json() as { modules: { id: string }[] };
    assert.deepEqual(modulesStatic.modules.map((m) => m.id), modulesService.modules.map((m) => m.id));
    const oneModule = JSON.parse(await readFile(path.join(out, 'v1', 'modules', 'motionsense.json'), 'utf8')) as { part: string };
    assert.equal(oneModule.part, 'LIS2DH12');

    const healthStatic = JSON.parse(await readFile(path.join(out, 'health.json'), 'utf8')) as { ok: boolean; boards: number; hosting: string };
    const healthService = await (await fetch(`${url}/health`)).json() as { ok: boolean; boards: number };
    assert.equal(healthStatic.boards, healthService.boards);
    assert.equal(healthStatic.hosting, 'static');

    // Extensionless routes and caching rules must be published with it.
    const redirects = await readFile(path.join(out, '_redirects'), 'utf8');
    assert.match(redirects, /\/v1\/boards\s+\/v1\/boards\.json\s+200/);
    assert.match(redirects, /\/v1\/boards\/clickclack-spark\s+\/v1\/boards\/clickclack-spark\.json\s+200/);
    assert.match(redirects, /\/v1\/modules\/motionsense\s+\/v1\/modules\/motionsense\.json\s+200/);
    assert.doesNotMatch(redirects, /:id/);
    const headers = await readFile(path.join(out, '_headers'), 'utf8');
    assert.match(headers, /Access-Control-Allow-Origin: \*/);
    assert.match(headers, /Cache-Control: public, max-age=300/);

    assert.match(headers, /\/_app\/immutable\/\*\s+Cache-Control: public, max-age=31536000, immutable/);
  } finally {
    await service.close();
    await rm(out, { recursive: true, force: true });
  }
});

test('an invalid catalog is never published', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runeweave-bad-'));
  const out = await mkdtemp(path.join(os.tmpdir(), 'runeweave-bad-out-'));
  try {
    await (await import('node:fs/promises')).writeFile(path.join(dir, 'broken.json'), '{ "id": "broken" }', 'utf8');
    await assert.rejects(
      run(process.execPath, [path.join(pkgRoot, 'bin', 'build-static.js'), out], { env: { ...process.env, RUNEWEAVE_BOARDS_DIR: dir } }),
      (err: unknown) => /Refusing to publish an invalid catalog/.test(String((err as { stderr?: string }).stderr))
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(out, { recursive: true, force: true });
  }
});
