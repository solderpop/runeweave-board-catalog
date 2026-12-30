import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, cp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateCatalog, validateModules, buildFromDirectory, createCatalogService, createCatalogClient,
  maintenanceOf, renderCodeowners, renderModuleCodeowners, STALE_AFTER_DAYS, OVERDUE_AFTER_DAYS,
  type Catalog, type CatalogBoard,
} from '../src/index.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const BOARDS = path.resolve(here, '..', 'boards');

const daysAgo = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const valid = {
  id: 'demo-board', name: 'Demo', vendor: 'Acme', chip: 'ESP32-C3',
  fqbn: 'esp32:esp32:esp32c3', core: 'esp32:esp32',
  pins: [{ name: 'D2', number: 2, capabilities: ['digital'] }], builtinLed: 'D2',
  maintainer: { name: 'Ada Lovelace', github: 'ada' },
  addedAt: daysAgo(400), lastVerified: { date: daysAgo(10) },
};

test('the shipped board files are valid', async () => {
  const { catalog, issues } = await buildFromDirectory(BOARDS);
  assert.deepEqual(issues, []);
  assert.ok(catalog);
  const ids = catalog!.boards.map((b) => b.id);
  assert.ok(ids.includes('clickclack-spark'));
  assert.ok(ids.includes('arduino-uno'));
  assert.ok(ids.includes('tangnano9k'));
  assert.ok(ids.includes('rpi-pico'));
  const spark = catalog!.boards.find((b) => b.id === 'clickclack-spark')!;
  assert.equal(spark.status, 'official');
  assert.equal(spark.fqbn, 'esp32:esp32:esp32c6');
});

test('a contributor gets every problem at once, not one per push', async () => {
  const { issues } = validateCatalog([
    { file: 'boards/demo-board.json', data: valid },
    // wrong file name, unknown field, bad led reference, duplicate id
    { file: 'boards/wrong-name.json', data: { ...valid, id: 'other-board', builtinLed: 'D99' } },
    { file: 'boards/dup.json', data: { ...valid, id: 'demo-board' } },
    { file: 'boards/broken.json', data: { ...valid, id: 'broken', colour: 'red' } },
    { file: 'boards/missing.json', data: { id: 'missing' } },
  ]);
  const messages = issues.map((i) => `${path.basename(i.file)} ${i.path} ${i.message}`).join('\n');
  assert.match(messages, /wrong-name\.json id .*other-board\.json/);
  assert.match(messages, /builtinLed .*not one of the declared pins/);
  assert.match(messages, /Duplicate board id "demo-board"/);
  assert.match(messages, /broken\.json/);
  assert.match(messages, /missing\.json/);
  assert.ok(issues.length >= 5, 'reports all of them');
});

test('board files live one folder deep, grouped by maker', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runeweave-layout-'));
  try {
    await mkdir(path.join(dir, 'acme'), { recursive: true });
    await mkdir(path.join(dir, 'images'), { recursive: true });
    await writeFile(path.join(dir, 'acme', 'demo-board.json'), JSON.stringify(valid), 'utf8');
    await writeFile(path.join(dir, 'images', 'ignored.json'), '{ assets are not boards', 'utf8');
    const good = await buildFromDirectory(dir);
    assert.deepEqual(good.issues, [], 'images/ is not read as boards');
    assert.deepEqual(good.sources, { 'demo-board': 'acme/demo-board.json' });

    await writeFile(path.join(dir, 'loose.json'), JSON.stringify({ ...valid, id: 'loose' }), 'utf8');
    await mkdir(path.join(dir, 'acme', 'nested'));
    const { issues } = await buildFromDirectory(dir);
    const messages = issues.map((i) => i.message).join('\n');
    assert.match(messages, /move it to boards\/<maker>\/loose\.json/);
    assert.match(messages, /one folder deep/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('duplicate USB ids are flagged so board detection stays unambiguous', () => {
  const { issues } = validateCatalog([
    { file: 'boards/a.json', data: { ...valid, id: 'a', usb: [{ vid: '0x303a', pid: '0x1001' }] } },
    { file: 'boards/b.json', data: { ...valid, id: 'b', usb: [{ vid: '0x303A', pid: '0x1001' }] } },
  ]);
  assert.match(issues.map((i) => i.message).join(' '), /also claimed by/);
});

test('a USB-serial chip id may be on several boards when every one marks it shared', () => {
  const ch340 = { vid: '0x1a86', pid: '0x7523', shared: true };
  const both = validateCatalog([
    { file: 'boards/a.json', data: { ...valid, id: 'a', usb: [ch340] } },
    { file: 'boards/b.json', data: { ...valid, id: 'b', usb: [ch340] } },
  ]);
  assert.deepEqual(both.issues, []);

  const one = validateCatalog([
    { file: 'boards/a.json', data: { ...valid, id: 'a', usb: [ch340] } },
    { file: 'boards/b.json', data: { ...valid, id: 'b', usb: [{ vid: '0x1a86', pid: '0x7523' }] } },
  ]);
  assert.match(one.issues.map((i) => i.message).join(' '), /mark it "shared": true/);
});

test('the service serves, filters and answers 304 for an unchanged revision', async () => {
  const service = await createCatalogService({ boardsDir: BOARDS });
  const { url } = await service.listen(0, '127.0.0.1');
  try {
    const health = await (await fetch(`${url}/health`)).json() as { ok: boolean; boards: number };
    assert.equal(health.ok, true);
    assert.equal(health.boards, 10);

    const res = await fetch(`${url}/v1/boards`);
    const etag = res.headers.get('etag');
    assert.ok(etag);
    assert.match(res.headers.get('cache-control') ?? '', /max-age/);
    const body = await res.json() as Catalog;
    assert.equal(body.catalogVersion, 1);

    const again = await fetch(`${url}/v1/boards`, { headers: { 'if-none-match': etag! } });
    assert.equal(again.status, 304, 'unchanged revision transfers nothing');

    const mcus = await (await fetch(`${url}/v1/boards?platform=mcu`)).json() as Catalog;
    assert.deepEqual(mcus.boards.map((b) => b.id).sort(), ['arduino-nano', 'arduino-uno', 'clickclack-spark', 'esp32-devkit-v1', 'nodemcu-v3', 'pro-micro', 'rpi-pico', 'ttgo-t-camera-plus']);
    const fpgas = await (await fetch(`${url}/v1/boards?platform=fpga`)).json() as Catalog;
    assert.deepEqual(fpgas.boards.map((b) => b.id).sort(), ['icebreaker', 'tangnano9k']);
    const search = await (await fetch(`${url}/v1/boards?q=bluetooth`)).json() as Catalog;
    assert.ok(search.boards.every((b) => b.tags.includes('bluetooth')));

    const one = await fetch(`${url}/v1/boards/clickclack-spark`);
    assert.equal(one.status, 200);
    assert.equal((await one.json() as { chip: string }).chip, 'ESP32-C6');
    assert.equal((await fetch(`${url}/v1/boards/nope`)).status, 404);
  } finally {
    await service.close();
  }
});

test('a broken board file never takes the service down', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runeweave-cat-'));
  try {
    await cp(BOARDS, dir, { recursive: true });
    const service = await createCatalogService({ boardsDir: dir });
    const { url } = await service.listen(0, '127.0.0.1');
    const before = (await (await fetch(`${url}/v1/boards`)).json() as Catalog).revision;

    // Somebody merges a bad file, or a volume mount goes half-written.
    await writeFile(path.join(dir, 'solderpop', 'broken.json'), '{ not json', 'utf8');
    await service.refresh();

    const after = await fetch(`${url}/v1/boards`);
    assert.equal(after.status, 200, 'keeps serving the last good catalog');
    assert.equal((await after.json() as Catalog).revision, before);
    const health = await (await fetch(`${url}/health`)).json() as { ok: boolean; lastError?: string };
    assert.equal(health.ok, true);
    assert.match(health.lastError ?? '', /broken\.json/, 'but reports the problem');
    await service.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the client survives being offline: network, then cache, then bundled', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runeweave-cache-'));
  const cacheFile = path.join(dir, 'catalog.json');
  const service = await createCatalogService({ boardsDir: BOARDS });
  const { url } = await service.listen(0, '127.0.0.1');
  try {
    const online = createCatalogClient({ url, cacheFile });
    const first = await online.get();
    assert.equal(first.source, 'network');
    assert.equal(first.catalog.boards.length, 10);

    // identification by USB is what turns "plug in a board" into a target
    const spark = await online.identify('0x303A', '0x1001');
    assert.equal(spark?.id, 'clickclack-spark');
    assert.equal(await online.identify('0xdead', '0xbeef'), null);
    // a CH340 is on the Nano and the NodeMCU alike: it identifies neither
    assert.equal(await online.identify('0x1a86', '0x7523'), null);

    // service unreachable, but the cache on disk is still good
    const offline = createCatalogClient({ url: 'http://127.0.0.1:1', cacheFile, timeoutMs: 300 });
    const cached = await offline.get();
    assert.equal(cached.source, 'cache');
    assert.equal(cached.catalog.boards.length, 10);
    assert.ok(cached.error, 'reports why it fell back');

    // cold start, offline, no cache: the copy shipped with the app
    const bundled = { ...first.catalog, boards: first.catalog.boards.slice(0, 1) };
    const cold = createCatalogClient({ url: 'http://127.0.0.1:1', cacheFile: path.join(dir, 'none.json'), bundled, timeoutMs: 300 });
    const result = await cold.get();
    assert.equal(result.source, 'bundled');

    // nothing at all: this is the only case that throws
    const nothing = createCatalogClient({ url: 'http://127.0.0.1:1', timeoutMs: 300 });
    await assert.rejects(nothing.get(), /No board catalog available/);
  } finally {
    await service.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('a board without an accountable maintainer is rejected', () => {
  const { maintainer, ...noOwner } = valid as Record<string, unknown>;
  const { issues } = validateCatalog([{ file: 'boards/demo-board.json', data: noOwner }]);
  assert.match(issues.map((i) => i.path).join(' '), /maintainer/);

  const badHandle = validateCatalog([{ file: 'boards/demo-board.json', data: { ...valid, maintainer: { name: 'X', github: '@nope!' } } }]);
  assert.match(badHandle.issues.map((i) => i.message).join(' '), /GitHub username/);

  const twice = validateCatalog([{ file: 'boards/demo-board.json', data: { ...valid, coMaintainers: [{ name: 'Ada', github: 'ADA' }] } }]);
  assert.match(twice.issues.map((i) => i.message).join(' '), /listed twice/);
});

test('verification dates must be coherent', () => {
  const future = validateCatalog([{ file: 'boards/demo-board.json', data: { ...valid, lastVerified: { date: daysAgo(-5) } } }]);
  assert.match(future.issues.map((i) => i.message).join(' '), /in the future/);

  const backwards = validateCatalog([{ file: 'boards/demo-board.json', data: { ...valid, addedAt: daysAgo(5), lastVerified: { date: daysAgo(50) } } }]);
  assert.match(backwards.issues.map((i) => i.message).join(' '), /before addedAt/);
});

test('staleness is computed from the clock, so an entry rots without anyone editing it', () => {
  const board = validateCatalog([{ file: 'boards/demo-board.json', data: valid }]).boards[0]!;
  assert.equal(maintenanceOf(board).state, 'fresh');
  assert.equal(maintenanceOf({ ...board, lastVerified: { date: daysAgo(STALE_AFTER_DAYS + 1) } }).state, 'stale');
  assert.equal(maintenanceOf({ ...board, lastVerified: { date: daysAgo(OVERDUE_AFTER_DAYS + 1) } }).state, 'overdue');

  const orphan = maintenanceOf({ ...board, orphaned: true });
  assert.equal(orphan.state, 'orphaned');
  assert.equal(orphan.owner, null, 'an orphaned board has nobody to ask');
  assert.equal(maintenanceOf(board).owner, 'ada');
});

test('CODEOWNERS makes ownership enforceable: the maintainer reviews their own board', () => {
  const { boards } = validateCatalog([
    { file: 'boards/demo-board.json', data: { ...valid, coMaintainers: [{ name: 'Grace', github: 'grace' }] } },
    { file: 'boards/old-board.json', data: { ...valid, id: 'old-board', orphaned: true } },
  ]);
  const out = renderCodeowners(boards);
  assert.match(out, /boards\/demo-board\.json @ada @grace/);
  assert.match(out, /boards\/old-board\.json @solderpop\/maintainers\s+# orphaned/);

  const nested = renderCodeowners(boards, 'boards', { 'demo-board': 'acme/demo-board.json' });
  assert.match(nested, /^boards\/acme\/demo-board\.json @ada @grace$/m, 'points at the real file');
});

test('the shipped CODEOWNERS names every board file where it actually is', async () => {
  const { catalog, sources } = await buildFromDirectory(BOARDS);
  const out = renderCodeowners(catalog!.boards, 'boards', sources);
  assert.match(out, /^boards\/solderpop\/clickclack-spark\.json @solderpop\/maintainers$/m);
  assert.match(out, /^boards\/gowin\/tangnano9k\.json @mikkrohde$/m);
});

test('the service reports and filters by maintenance state and owner', async () => {
  const service = await createCatalogService({ boardsDir: BOARDS });
  const { url } = await service.listen(0, '127.0.0.1');
  try {
    const health = await (await fetch(`${url}/health`)).json() as { maintenance: Record<string, number> };
    assert.ok(health.maintenance['fresh'] >= 1, 'operators can see how many entries are rotting');

    const mine = await (await fetch(`${url}/v1/boards?maintainer=solderpop`)).json() as Catalog;
    assert.equal(mine.boards.length, 2);
    const nobody = await (await fetch(`${url}/v1/boards?maintainer=ada`)).json() as Catalog;
    assert.equal(nobody.boards.length, 0);

    const fresh = await (await fetch(`${url}/v1/boards?maintenance=fresh`)).json() as Catalog;
    assert.equal(fresh.boards.length, 10);
    assert.equal((await (await fetch(`${url}/v1/boards?maintenance=overdue`)).json() as Catalog).boards.length, 0);

    // every served board carries its owner and last-checked date
    const all = await (await fetch(`${url}/v1/boards`)).json() as { boards: CatalogBoard[] };
    for (const b of all.boards) {
      assert.ok(b.maintainer.github, `${b.id} has an owner`);
      assert.ok(b.maintenance?.lastVerified, `${b.id} says when it was last checked`);
    }
  } finally {
    await service.close();
  }
});

// ------------------------------------------------------------------ FPGA boards

const fpgaBoard = {
  id: 'demo-fpga', name: 'Demo FPGA', vendor: 'Acme', chip: 'Gowin GW1NR-9', platform: 'fpga',
  fpga: {
    flow: 'gowin', device: 'GW1NR-LV9QN88PC6/I5', family: 'GW1N-9C',
    clock: { site: '52', hz: 27_000_000 },
    programmer: { tool: 'openFPGALoader', board: 'tangnano9k' },
  },
  pins: [{ name: 'D10', number: 10, site: '10', direction: 'output', activeLow: true }],
  builtinLed: 'D10',
  maintainer: { name: 'Ada Lovelace', github: 'ada' },
  addedAt: daysAgo(10), lastVerified: { date: daysAgo(1) },
};

const messagesOf = (file: string, data: unknown): string =>
  validateCatalog([{ file, data }]).issues.map((i) => `${i.path} ${i.message}`).join('\n');

test('an FPGA board is everything popc needs to build for it', () => {
  assert.equal(messagesOf('boards/demo-fpga.json', fpgaBoard), '');
});

test('an FPGA board needs its fpga section, and pins with sites that name ports', () => {
  const { fpga, ...noFpga } = fpgaBoard;
  assert.match(messagesOf('boards/demo-fpga.json', noFpga), /needs its fpga section/);

  const pins = [
    { name: 'D10', number: 10 },
    { name: 'LED-1', number: 11, site: '11' },
    { name: 'CLK', number: 12, site: '12' },
    { name: 'D13', number: 10, site: '13' },
  ];
  const messages = messagesOf('boards/demo-fpga.json', { ...fpgaBoard, pins, builtinLed: undefined });
  assert.match(messages, /pins\.0\.site .*needs its site/);
  assert.match(messages, /pins\.1\.name .*Verilog port/);
  assert.match(messages, /No pin may be named clk/);
  assert.match(messages, /Duplicate pin number 10/);
});

test('each FPGA toolchain asks for its own fields', () => {
  const gowin = { ...fpgaBoard, fpga: { ...fpgaBoard.fpga, family: undefined } };
  assert.match(messagesOf('boards/demo-fpga.json', gowin), /gowin flow needs the chip family/);

  const ice40 = {
    ...fpgaBoard,
    fpga: { flow: 'ice40', device: 'up5k', clock: { site: '35', hz: 12_000_000 }, programmer: { tool: 'iceprog' } },
    pins: [{ name: 'D11', number: 11, site: '11', ioStandard: 'LVCMOS33', pull: 'down' }],
    builtinLed: 'D11',
  };
  const messages = messagesOf('boards/demo-fpga.json', ice40);
  assert.match(messages, /ice40 flow needs the package/);
  assert.match(messages, /no selectable I\/O standard/);
  assert.match(messages, /can pull up, not down/);

  const noProgrammerBoard = { ...fpgaBoard, fpga: { ...fpgaBoard.fpga, programmer: { tool: 'openFPGALoader' } } };
  assert.match(messagesOf('boards/demo-fpga.json', noProgrammerBoard), /needs the board name for its -b option/);
});

test('microcontroller and FPGA fields do not mix', () => {
  assert.match(messagesOf('boards/demo-fpga.json', { ...fpgaBoard, fqbn: 'arduino:avr:uno' }), /for microcontroller boards/);
  const { fqbn, core, ...noBuild } = valid;
  const mcuMessages = messagesOf('boards/demo-board.json', noBuild);
  assert.match(mcuMessages, /needs its fqbn/);
  assert.match(mcuMessages, /needs its core/);
  const withSite = { ...valid, pins: [{ name: 'D2', number: 2, site: '2' }] };
  assert.match(messagesOf('boards/demo-board.json', withSite), /FPGA fields .* on a microcontroller board/);
});

// ------------------------------------------------------------ ClickClack modules

const motion = {
  id: 'motionsense', name: 'MotionSense', vendor: 'SolderPop', family: 'clickclack', part: 'LSM6DS3',
  role: 'sensor', interface: 'i2c', i2c: { bus: 'primary', address: '0x6A', alternates: ['0x6B'], select: 'SA0' },
  connectorPins: [{ pin: 7, signal: 'SDA' }, { pin: 9, signal: 'SCL' }], detection: 'i2c-scan',
  source: 'ClickClack_Pin_Allocation.ods', maintainer: { name: 'Ada', github: 'ada' },
  addedAt: daysAgo(10), lastVerified: { date: daysAgo(1) },
};

test('the shipped modules are what Learn offers, with the hardware facts', async () => {
  const { catalog, issues, moduleSources } = await buildFromDirectory(BOARDS);
  assert.deepEqual(issues, []);
  const ids = catalog!.modules.map((m) => m.id);
  for (const id of ['airqual', 'motionsense', 'oled']) assert.ok(ids.includes(id), `${id} is in the catalog`);
  const ms = catalog!.modules.find((m) => m.id === 'motionsense')!;
  assert.equal(ms.part, 'LIS2DH12');
  assert.equal(ms.i2c?.address, '0x18');
  assert.equal(ms.detection, 'i2c-scan');
  assert.equal(moduleSources['motionsense'], 'solderpop/motionsense.json');
  assert.equal(catalog!.modules.find((m) => m.id === 'oled')!.display, true, 'oled is a display');

  const spark = catalog!.boards.find((b) => b.id === 'clickclack-spark')!;
  const button = spark.onboard.find((p) => p.role === 'button')!;
  const light = spark.onboard.find((p) => p.role === 'rgb-led')!;
  assert.equal(spark.pins.find((p) => p.name === button.pin)?.number, 9);
  assert.equal(button.activeLow, true);
  assert.equal(spark.pins.find((p) => p.name === light.pin)?.number, 4);
  assert.equal(spark.stack?.maxModules, 4);
});

test('a module needs its bus facts, and an unknown address is declared, not silent', () => {
  const { issues } = validateModules([
    { file: 'modules/x/no-bus.json', data: { ...motion, id: 'no-bus', i2c: undefined } },
    { file: 'modules/x/silent.json', data: { ...motion, id: 'silent', i2c: { bus: 'primary', address: null } } },
    { file: 'modules/x/declared.json', data: { ...motion, id: 'declared', detection: 'manual', i2c: { bus: 'primary', address: null }, unverified: ['i2c.address'] } },
    { file: 'modules/x/scan-uart.json', data: { ...motion, id: 'scan-uart', interface: 'uart', i2c: undefined } },
    { file: 'modules/x/off-connector.json', data: { ...motion, id: 'off-connector', i2c: { bus: 'secondary', address: '0x10' }, connectorPins: [{ pin: 35, signal: 'X' }] } },
  ]);
  const by = (f: string) => issues.filter((i) => i.file.includes(f)).map((i) => `${i.path} ${i.message}`).join('\n');
  assert.match(by('no-bus'), /needs its i2c section/);
  assert.match(by('silent'), /must be listed in unverified/);
  assert.equal(by('declared'), '', 'a declared unknown is allowed');
  assert.match(by('scan-uart'), /Only I2C modules can be found by a bus scan/);
  assert.match(by('off-connector'), /connectorPins/);
});

test('two modules at one address on one bus are rejected: a bus scan could not tell them apart', () => {
  const { issues } = validateModules([
    { file: 'modules/x/motionsense.json', data: motion },
    { file: 'modules/x/clash.json', data: { ...motion, id: 'clash', i2c: { bus: 'primary', address: '0x6a' } } },
    { file: 'modules/x/other-bus.json', data: { ...motion, id: 'other-bus', i2c: { bus: 'secondary', address: '0x6A' } } },
  ]);
  assert.equal(issues.length, 1);
  assert.match(issues[0]!.message, /0x6a on the primary bus is also used by motionsense/);
});

test('an onboard part must name one of the board pins', () => {
  const { issues } = validateCatalog([
    { file: 'boards/demo-board.json', data: { ...valid, onboard: [{ role: 'button', pin: 'D7' }] } },
  ]);
  assert.match(issues.map((i) => i.message).join(' '), /onboard button pin "D7" is not one of the declared pins/);
});

test('module files get review rules too', () => {
  const out = renderModuleCodeowners([{ ...motion, coMaintainers: [], unverified: [], alternates: [] } as never], { motionsense: 'solderpop/motionsense.json' });
  assert.equal(out, 'modules/solderpop/motionsense.json @ada\n');
});

test('the service serves modules, and the client reads them', async () => {
  const service = await createCatalogService({ boardsDir: BOARDS });
  const { url } = await service.listen(0, '127.0.0.1');
  try {
    const all = await (await fetch(`${url}/v1/modules`)).json() as { modules: { id: string }[]; revision: string };
    assert.equal(all.modules.length, 5);
    const one = await fetch(`${url}/v1/modules/motionsense`);
    assert.equal(one.status, 200);
    assert.equal((await one.json() as { part: string }).part, 'LIS2DH12');
    assert.equal((await fetch(`${url}/v1/modules/nope`)).status, 404);
    const health = await (await fetch(`${url}/health`)).json() as { modules: number };
    assert.equal(health.modules, 5);

    const client = createCatalogClient({ url });
    assert.equal((await client.module('oled'))?.display, true);
    assert.equal(await client.module('nope'), null);
  } finally {
    await service.close();
  }
});

test('the client entry point is safe for a browser bundle', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const file of ['client.ts', 'schema.ts']) {
    const text = await readFile(path.resolve(here, '..', 'src', file), 'utf8');
    assert.doesNotMatch(text, /(from\s+|import\s*\(\s*)['"]node:/, `${file} imports no Node built-ins`);
    assert.doesNotMatch(text, /from ['"]\.\/(catalog|service)\.ts['"]/, `${file} does not pull in the loader or the server`);
  }
  const client = await import('../src/client.ts');
  assert.equal(typeof client.createCatalogClient, 'function');
  assert.ok(client.CatalogSchema);
});
