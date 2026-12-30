#!/usr/bin/env node
// Regenerate .github/CODEOWNERS from the board and module files, so a pull
// request that touches one automatically requests its maintainer for review.
import path from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildFromDirectory, renderCodeowners, renderModuleCodeowners } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const boardsDir = path.join(here, '..', 'boards');
const target = path.join(repoRoot, '.github', 'CODEOWNERS');
const marker = '# --- board catalog (generated) ---';

const { catalog, issues, sources, moduleSources } = await buildFromDirectory(boardsDir);
if (!catalog) {
  console.error('Cannot generate CODEOWNERS while board files are invalid:');
  for (const i of issues) console.error(`  ${i.file}: ${i.path} ${i.message}`);
  process.exit(1);
}

const generated = renderCodeowners(catalog.boards, 'boards', sources) + renderModuleCodeowners(catalog.modules, moduleSources);
let existing = '';
try {
  existing = await readFile(target, 'utf8');
} catch { /* first run */ }

const head = existing.split(marker)[0]?.trimEnd() ?? '';
const next = `${head ? `${head}\n\n` : ''}${marker}\n${generated}`;

if (process.argv.includes('--check')) {
  if (existing.trim() !== next.trim()) {
    console.error('::error::CODEOWNERS is out of date — run `npm run codeowners`');
    process.exit(1);
  }
  console.log('✓ CODEOWNERS is up to date');
} else {
  // A fresh repository has no .github folder yet.
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, next, 'utf8');
  console.log(`✓ wrote ${target} (${catalog.boards.length} boards, ${catalog.modules.length} modules)`);
}
