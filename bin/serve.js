#!/usr/bin/env node
// Container entry point.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCatalogService } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const service = await createCatalogService({
  boardsDir: process.env.RUNEWEAVE_BOARDS_DIR ?? path.join(here, '..', 'boards'),
  publicUrl: process.env.RUNEWEAVE_CATALOG_PUBLIC_URL,
  refreshMs: Number(process.env.RUNEWEAVE_CATALOG_REFRESH_MS ?? 60_000),
});
const { url } = await service.listen(Number(process.env.PORT ?? 8080));
console.log(`board catalog on ${url} (${service.catalog?.boards.length ?? 0} boards)`);
const stop = async () => { await service.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
