#!/usr/bin/env node
// CI entry point for pull requests: validate every board and module file and print all
// problems at once, so a contributor fixes them in one pass.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFromDirectory, maintenanceOf } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] ?? path.join(here, '..', 'boards'));
const modulesDir = path.resolve(process.argv[3] ?? path.join(path.dirname(dir), 'modules'));
const { catalog, issues, sources, moduleSources } = await buildFromDirectory(dir, modulesDir);

if (issues.length) {
  console.error(`\u2717 ${issues.length} problem${issues.length > 1 ? 's' : ''} in ${dir} and ${modulesDir}\n`);
  for (const i of issues) {
    // GitHub Actions renders this as an inline annotation on the pull request.
    console.error(`::error file=${i.file}::${i.path}: ${i.message}`);
    console.error(`  ${path.relative(path.dirname(dir), i.file) || i.file} \u2192 ${i.path}: ${i.message}`);
  }
  process.exit(1);
}
console.log(`\u2713 ${catalog.boards.length} boards valid (revision ${catalog.revision})\n`);
const mark = { fresh: '\u2713', stale: '!', overdue: '!!', orphaned: '?' };
const needing = [];
for (const b of catalog.boards) {
  const m = maintenanceOf(b);
  if (m.state !== 'fresh') needing.push({ b, m });
  console.log(
    `  ${mark[m.state]} ${b.id.padEnd(22)} ${b.status.padEnd(10)} ` +
    `${(m.owner ? '@' + m.owner : 'unowned').padEnd(18)} verified ${m.daysSinceVerified}d ago`
  );
}
if (needing.length) {
  console.log('');
  for (const { b, m } of needing) {
    const who = m.owner ? `@${m.owner}` : 'nobody (orphaned)';
    console.log(`::warning file=boards/${sources[b.id]}::${b.id} is ${m.state} — last verified ${m.daysSinceVerified} days ago, owned by ${who}`);
  }
}

console.log(`\n\u2713 ${catalog.modules.length} modules valid\n`);
for (const m of catalog.modules) {
  const where = m.i2c ? `${m.i2c.bus} ${m.i2c.address ?? '0x??'}` : m.interface;
  console.log(`  ${m.unverified.length ? '!' : '\u2713'} ${m.id.padEnd(22)} ${(m.part ?? '?').padEnd(10)} ${where}`);
}
// Unconfirmed hardware facts are allowed, so a module can be listed before
// its board is final, but every pull request shows them until they are fixed.
for (const m of catalog.modules.filter((x) => x.unverified.length)) {
  console.log(`::warning file=modules/${moduleSources[m.id]}::${m.id} has unconfirmed hardware facts: ${m.unverified.join(', ')}`);
}
