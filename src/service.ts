/**
 * The hosted side of the catalog. The client apps use lives in `client.ts`.
 *
 * Deployment shape: the container holds a compiled catalog baked in at image
 * build time and re-reads the board directory on a timer, so a merged pull
 * request becomes a new image (or a volume update) without code changes. The
 * payload is small and immutable per revision, so everything is driven by
 * ETags — clients that already have the current revision get a 304 and
 * transfer nothing.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { buildFromDirectory, maintenanceOf, type Board, type Catalog, type CatalogBoard } from './catalog.ts';

import { createCatalogClient as createClient, type CatalogCache, type CatalogClientOptions as ClientOptions } from './client.ts';

export { DEFAULT_CATALOG_URL, type CatalogCache, type CatalogSource } from './client.ts';

// ------------------------------------------------------------------ service

export interface ServiceOptions {
  /** Directory of board files; re-read on the refresh interval. */
  readonly boardsDir: string;
  /** Directory of ClickClack module files; defaults to `modules` beside `boardsDir`. */
  readonly modulesDir?: string | undefined;
  /** Absolute base for image URLs, e.g. "https://boards.solderpop.dev". */
  readonly publicUrl?: string | undefined;
  /** How often to re-read the directory, ms. 0 disables (useful in tests). */
  readonly refreshMs?: number | undefined;
}

const json = (res: http.ServerResponse, status: number, payload: unknown, headers: Record<string, string> = {}): void => {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
};

export const createCatalogService = async (opts: ServiceOptions) => {
  let catalog: Catalog | null = null;
  let etag = '';
  let lastError: string | null = null;

  const publicBase = opts.publicUrl?.replace(/\/$/, '');
  const withPublicImages = (c: Catalog): Catalog =>
    publicBase
      ? {
          ...c,
          boards: c.boards.map((b) => (b.image ? { ...b, image: `${publicBase}/${b.image.replace(/^\//, '')}` } : b)),
          modules: c.modules.map((m) => (m.image ? { ...m, image: `${publicBase}/${m.image.replace(/^\//, '')}` } : m)),
        }
      : c;

  const refresh = async (): Promise<void> => {
    const { catalog: built, issues } = await buildFromDirectory(opts.boardsDir, opts.modulesDir);
    if (!built) {
      // Never serve a broken catalog: keep the last good one and report.
      lastError = issues.map((i) => `${i.file}: ${i.path} ${i.message}`).join('; ');
      return;
    }
    lastError = null;
    catalog = withPublicImages(built);
    etag = `W/"${built.revision}"`;
  };

  await refresh();
  const timer = opts.refreshMs ? setInterval(() => void refresh(), opts.refreshMs) : null;
  if (timer) timer.unref();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    // Public, read-only, cacheable by anything.
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', 'if-none-match, accept');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      json(res, 405, { error: 'METHOD_NOT_ALLOWED' });
      return;
    }

    if (url.pathname === '/health' || url.pathname === '/v1/health') {
      const states = (catalog?.boards ?? []).reduce<Record<string, number>>((acc, b) => {
        const state = (b as CatalogBoard).maintenance?.state ?? maintenanceOf(b as Board).state;
        acc[state] = (acc[state] ?? 0) + 1;
        return acc;
      }, {});
      json(res, catalog ? 200 : 503, {
        ok: Boolean(catalog),
        revision: catalog?.revision ?? null,
        boards: catalog?.boards.length ?? 0,
        modules: catalog?.modules.length ?? 0,
        generatedAt: catalog?.generatedAt ?? null,
        // Operational visibility: entries nobody has checked in a year are a
        // support problem waiting to happen, so they are counted here.
        maintenance: states,
        ...(lastError ? { lastError } : {}),
      });
      return;
    }

    if (!catalog) {
      json(res, 503, { error: 'CATALOG_UNAVAILABLE', message: lastError ?? 'Catalog has not been built' });
      return;
    }

    if (url.pathname === '/v1/boards' || url.pathname === '/v1/index.json') {
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { etag, 'cache-control': 'public, max-age=300' });
        res.end();
        return;
      }
      const platform = url.searchParams.get('platform');
      const q = url.searchParams.get('q')?.toLowerCase();
      const maintainer = url.searchParams.get('maintainer')?.toLowerCase();
      const state = url.searchParams.get('maintenance');
      let boards: CatalogBoard[] = catalog.boards as CatalogBoard[];
      if (platform) boards = boards.filter((b) => b.platform === platform);
      if (q) boards = boards.filter((b) => `${b.id} ${b.name} ${b.vendor} ${b.chip} ${b.tags.join(' ')}`.toLowerCase().includes(q));
      if (maintainer) {
        boards = boards.filter((b) =>
          [b.maintainer, ...b.coMaintainers].some((m) => m.github.toLowerCase() === maintainer));
      }
      if (state) boards = boards.filter((b) => (b.maintenance?.state ?? maintenanceOf(b).state) === state);
      // Filtered responses are not the canonical document, so they carry no ETag.
      const filtered = platform || q || maintainer || state;
      json(res, 200, { ...catalog, boards }, filtered ? { 'cache-control': 'public, max-age=60' } : { etag, 'cache-control': 'public, max-age=300' });
      return;
    }

    const single = /^\/v1\/boards\/([a-z0-9-]+)$/.exec(url.pathname);
    if (single) {
      const board = catalog.boards.find((b) => b.id === single[1]);
      if (!board) {
        json(res, 404, { error: 'BOARD_NOT_FOUND', message: `No board "${single[1]}" in the catalog` });
        return;
      }
      json(res, 200, board, { 'cache-control': 'public, max-age=300' });
      return;
    }

    if (url.pathname === '/v1/modules') {
      json(res, 200, { catalogVersion: catalog.catalogVersion, revision: catalog.revision, generatedAt: catalog.generatedAt, modules: catalog.modules },
        { etag: `W/"${catalog.revision}-modules"`, 'cache-control': 'public, max-age=300' });
      return;
    }

    const oneModule = /^\/v1\/modules\/([a-z0-9-]+)$/.exec(url.pathname);
    if (oneModule) {
      const mod = catalog.modules.find((m) => m.id === oneModule[1]);
      if (!mod) {
        json(res, 404, { error: 'MODULE_NOT_FOUND', message: `No module "${oneModule[1]}" in the catalog` });
        return;
      }
      json(res, 200, mod, { 'cache-control': 'public, max-age=300' });
      return;
    }

    json(res, 404, { error: 'NOT_FOUND', message: url.pathname });
  });

  return {
    server,
    refresh,
    get catalog() {
      return catalog;
    },
    listen: (port = 0, host = '0.0.0.0'): Promise<{ port: number; url: string }> =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          const { port: actual } = server.address() as AddressInfo;
          resolve({ port: actual, url: `http://${host}:${actual}` });
        });
      }),
    close: (): Promise<void> =>
      new Promise((resolve) => {
        if (timer) clearInterval(timer);
        server.close(() => resolve());
      }),
  };
};


// ------------------------------------------------------------------- client

export interface CatalogClientOptions extends ClientOptions {
  /** A file to keep the last good catalog in, so the IDE works offline. */
  readonly cacheFile?: string | undefined;
}

/** A cache in a file on disk, for apps that run in Node (the IDE, popc tooling). */
export const fileCache = (file: string): CatalogCache => ({
  async read() {
    const { readFile } = await import('node:fs/promises');
    try {
      return await readFile(file, 'utf8');
    } catch {
      return null;
    }
  },
  async write(text) {
    const { writeFile, mkdir } = await import('node:fs/promises');
    const path = await import('node:path');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text, 'utf8');
  },
});

/**
 * The catalog client, with `cacheFile` for Node apps. Browser apps import the
 * same client from the package's `./client` entry point and pass a `cache`.
 */
export const createCatalogClient = (opts: CatalogClientOptions = {}) =>
  createClient({ ...opts, cache: opts.cache ?? (opts.cacheFile ? fileCache(opts.cacheFile) : undefined) });
