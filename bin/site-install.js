#!/usr/bin/env node
/**
 * Install the website's dependencies (site/), which include SolderPop's
 * private kit from GitHub Packages.
 *
 * The token comes from RW_KIT_TOKEN in the environment (CI) or from
 * .env.localsecrets at the repository root (your machine; never committed).
 * pnpm ignores ${VARIABLE} tokens in a project .npmrc, and on the GitHub runner it
 * also ignored the token in an npm_config_ environment variable. So the token is
 * written to a temporary user-level config (readable by this user only, deleted
 * afterwards) that pnpm reads through NPM_CONFIG_USERCONFIG; credentials from a
 * user-level config are trusted. The registry line is in it too, so it does not
 * depend on the project .npmrc being read.
 *
 *   node bin/site-install.js [extra pnpm install arguments]
 *
 * Installs with --frozen-lockfile unless an argument says otherwise.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const secretsFile = path.join(root, '.env.localsecrets');

/** KEY=value lines; blank lines and # comments ignored, optional quotes removed. */
const readSecrets = (file) => {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return {};
  }
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || line.trimStart().startsWith('#')) continue;
    out[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
};

const token = process.env.RW_KIT_TOKEN || readSecrets(secretsFile).RW_KIT_TOKEN;
if (!token) {
  console.error(`No RW_KIT_TOKEN. The website needs SolderPop's private kit (@solderpop/ui).
Put a GitHub token with read:packages from the solderpop org in .env.localsecrets:

  RW_KIT_TOKEN=ghp_...

or set RW_KIT_TOKEN in the environment.`);
  process.exit(1);
}

const args = process.argv.slice(2);
if (!args.some((a) => a.includes('frozen-lockfile'))) args.unshift('--frozen-lockfile');

const dir = mkdtempSync(path.join(os.tmpdir(), 'rw-kit-'));
const userconfig = path.join(dir, 'npmrc');
writeFileSync(
  userconfig,
  `@solderpop:registry=https://npm.pkg.github.com\n//npm.pkg.github.com/:_authToken=${token}\n`,
  { mode: 0o600 },
);

let status = 1;
try {
  const result = spawnSync('pnpm', ['--dir', path.join(root, 'site'), 'install', ...args], {
    stdio: 'inherit',
    env: { ...process.env, NPM_CONFIG_USERCONFIG: userconfig, npm_config_userconfig: userconfig },
  });
  status = result.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.exit(status);
