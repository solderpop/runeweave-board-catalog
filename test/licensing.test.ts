import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');

/**
 * The catalog is Apache-2.0 code and CC-BY-4.0 data (LICENSING.md). That
 * stays true only while everything it runs is under licences compatible with
 * that, so its code may import Node's built-ins, zod, and itself — nothing
 * else. Adding anything is a deliberate licensing decision, made here.
 */
const ALLOWED_IMPORTS = new Set(['zod']);

const sourceFiles = async (dir: string): Promise<string[]> => {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sourceFiles(full)));
    else if (/\.(ts|js)$/.test(entry.name)) out.push(full);
  }
  return out;
};

/** The packages a file imports: `zod`, `node:fs`, `../dist/index.js`. */
const importsOf = (text: string): string[] =>
  [...text.matchAll(/(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g)].map((match) => match[1]!);

test('the catalog imports only Node built-ins, zod and itself', async () => {
  const files = [...(await sourceFiles(path.join(pkgRoot, 'src'))), ...(await sourceFiles(path.join(pkgRoot, 'bin')))];
  assert.ok(files.length > 0);
  for (const file of files) {
    for (const imported of importsOf(await readFile(file, 'utf8'))) {
      const allowed = imported.startsWith('node:') || imported.startsWith('.') || ALLOWED_IMPORTS.has(imported);
      assert.ok(
        allowed,
        `${path.relative(pkgRoot, file)} imports ${imported}; review its licence against LICENSING.md and add it to ALLOWED_IMPORTS`
      );
    }
  }
});

test('declared dependencies stay permissive', async () => {
  const pkg = JSON.parse(await readFile(path.join(pkgRoot, 'package.json'), 'utf8')) as {
    license: string; dependencies?: Record<string, string>;
  };
  assert.equal(pkg.license, 'Apache-2.0');
  for (const dep of Object.keys(pkg.dependencies ?? {})) {
    assert.ok(ALLOWED_IMPORTS.has(dep), `Dependency "${dep}" is not on the reviewed allow-list in test/licensing.test.ts`);
  }
});
