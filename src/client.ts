/**
 * The client apps use to read the catalog. Browser-safe: it imports no Node
 * built-ins at all, so Learn and Studio's web build can use it as is. Where
 * the last good copy is kept is up to the app (`cache`); in Node, the
 * package's main entry point adds `cacheFile` for a file on disk.
 *
 * Apps import it from the package's `./client` entry point.
 */
import { CatalogSchema, type Board, type Catalog, type ClickClackModule } from './schema.ts';

export * from './schema.ts';

// ------------------------------------------------------------------- client

export interface CatalogClientOptions {
  /** Service base URL. Defaults to RUNEWEAVE_CATALOG_URL or the public instance. */
  readonly url?: string | undefined;
  /** Where to keep the last good catalog, so the app works offline. */
  readonly cache?: CatalogCache | undefined;
  /** Catalog shipped inside the application, used on a cold offline start. */
  readonly bundled?: Catalog | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
}

export type CatalogSource = 'network' | 'cache' | 'bundled';

/** Somewhere to keep the last good catalog as text: a file, localStorage, IndexedDB. */
export interface CatalogCache {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

export const DEFAULT_CATALOG_URL = 'https://boards.solderpop.dev';

/**
 * Reads the catalog with the failure modes an IDE actually meets: offline,
 * captive portal, service down, corporate proxy. It never throws for those —
 * a stale board list is far better than a broken board picker.
 */
export const createCatalogClient = (opts: CatalogClientOptions = {}) => {
  const env = typeof process === 'undefined' ? undefined : process.env?.['RUNEWEAVE_CATALOG_URL'];
  const base = (opts.url ?? env ?? DEFAULT_CATALOG_URL).replace(/\/$/, '');
  const doFetch = opts.fetchImpl ?? fetch;
  let etag: string | null = null;
  let memo: Catalog | null = null;

  const readCache = async (): Promise<Catalog | null> => {
    if (!opts.cache) return null;
    try {
      const text = await opts.cache.read();
      if (text === null) return null;
      const parsed = CatalogSchema.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  };

  const writeCache = async (catalog: Catalog): Promise<void> => {
    if (!opts.cache) return;
    try {
      await opts.cache.write(JSON.stringify(catalog));
    } catch {
      /* a cache we cannot write is not a reason to fail */
    }
  };

  return {
    /** Fetch the catalog, falling back through cache and bundled copy. */
    async get(): Promise<{ catalog: Catalog; source: CatalogSource; error?: string }> {
      const cached = memo ?? (await readCache());
      try {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), opts.timeoutMs ?? 5000);
        const res = await doFetch(`${base}/v1/boards`, {
          signal: controller.signal,
          headers: etag ? { 'if-none-match': etag } : {},
        }).finally(() => clearTimeout(t));

        if (res.status === 304 && cached) return { catalog: cached, source: 'cache' };
        if (!res.ok) throw new Error(`catalog service returned ${res.status}`);

        const parsed = CatalogSchema.safeParse(await res.json());
        if (!parsed.success) throw new Error('catalog service returned an unreadable document');
        etag = res.headers.get('etag');
        memo = parsed.data;
        await writeCache(parsed.data);
        return { catalog: parsed.data, source: 'network' };
      } catch (err) {
        const error = (err as Error).message;
        if (cached) {
          memo = cached;
          return { catalog: cached, source: 'cache', error };
        }
        if (opts.bundled) return { catalog: opts.bundled, source: 'bundled', error };
        throw new Error(`No board catalog available: ${error}`);
      }
    },

    /** A ClickClack module by id, or null. */
    async module(id: string): Promise<ClickClackModule | null> {
      const { catalog } = await this.get();
      return catalog.modules.find((m) => m.id === id) ?? null;
    },

    /** Find the catalog entry for a connected board by USB identifiers. */
    async identify(vid: string, pid: string): Promise<Board | null> {
      const { catalog } = await this.get();
      const key = `${vid.toLowerCase()}:${pid.toLowerCase()}`;
      // A shared id is a USB-serial chip's, on many boards: it names none of them.
      return catalog.boards.find((b) => b.usb.some((u) => !u.shared && `${u.vid.toLowerCase()}:${u.pid.toLowerCase()}` === key)) ?? null;
    },
  };
};
