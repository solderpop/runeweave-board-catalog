/**
 * The Runeweave board catalog.
 *
 * Source of truth is a git repository — one file per board, under
 * `boards/<maker>/<id>.json` —
 * so that adding a board is a pull request a human can review and CI can
 * validate. The service in `service.ts` compiles those files into a single
 * index and serves it; Runeweave Studio caches it and falls back to a bundled
 * copy when offline, and popc reads a board file from a copy of it
 * (`popc build --board-catalog <folder>`).
 *
 * Why a catalog at all, when arduino-cli already lists boards: arduino-cli
 * tells you what a *core* provides (an FQBN and a name). It does not know that
 * a ClickClack Spark is an ESP32-C3 with these named ports, this LED on this
 * pin, this upload speed and this picture. That is the curated layer, and it
 * is what lets the IDE offer "plug in a board, get the right target" rather
 * than "choose from 400 FQBNs".
 *
 * FPGA boards have no arduino-cli at all. Their entry is everything popc
 * needs to build for them: the chip and its open toolchain, the clock, the
 * programmer, and where each pin is on the chip. popc generates the board's
 * top module and pin constraints from it, so adding an FPGA board is a JSON
 * file too, with no Verilog.
 */
import {
  BoardSchema, ModuleSchema, CATALOG_VERSION, maintenanceOf,
  type Board, type Catalog, type ClickClackModule,
} from './schema.ts';

export * from './schema.ts';

// ---------------------------------------------------------------- validation

export interface ValidationIssue {
  readonly file: string;
  readonly path: string;
  readonly message: string;
}

/**
 * Validate one board file. Returns issues rather than throwing so that CI can
 * report every problem in a pull request at once instead of one per push.
 */
export const validateBoard = (file: string, data: unknown): { board?: Board; issues: ValidationIssue[] } => {
  const parsed = BoardSchema.safeParse(data);
  if (!parsed.success) {
    return {
      issues: parsed.error.issues.map((i) => ({ file, path: i.path.join('.') || '(root)', message: i.message })),
    };
  }
  const board = parsed.data;
  const issues: ValidationIssue[] = [];
  const expected = `${board.id}.json`;
  if (file.split(/[\\/]/).pop() !== expected) {
    issues.push({ file, path: 'id', message: `File should be named "${expected}" to match the board id` });
  }
  const seen = new Set<string>();
  const numbers = new Set<number>();
  for (const pin of board.pins) {
    if (seen.has(pin.name)) issues.push({ file, path: 'pins', message: `Duplicate pin name "${pin.name}"` });
    seen.add(pin.name);
    if (numbers.has(pin.number)) issues.push({ file, path: 'pins', message: `Duplicate pin number ${pin.number}` });
    numbers.add(pin.number);
  }
  issues.push(...(board.platform === 'fpga' ? fpgaIssues(file, board) : mcuIssues(file, board)));
  if (board.builtinLed && !seen.has(board.builtinLed)) {
    issues.push({ file, path: 'builtinLed', message: `builtinLed "${board.builtinLed}" is not one of the declared pins` });
  }
  board.onboard.forEach((part, index) => {
    if (!seen.has(part.pin)) {
      issues.push({ file, path: `onboard.${index}.pin`, message: `onboard ${part.role} pin "${part.pin}" is not one of the declared pins` });
    }
  });
  if (board.official && board.status !== 'official') {
    issues.push({ file, path: 'status', message: 'Boards marked official must have status "official"' });
  }
  const today = new Date().toISOString().slice(0, 10);
  if (board.addedAt > today) issues.push({ file, path: 'addedAt', message: 'addedAt is in the future' });
  if (board.lastVerified.date > today) issues.push({ file, path: 'lastVerified.date', message: 'lastVerified.date is in the future' });
  if (board.lastVerified.date < board.addedAt) {
    issues.push({ file, path: 'lastVerified.date', message: 'lastVerified.date is before addedAt' });
  }
  if (board.orphaned && board.status === 'official') {
    issues.push({ file, path: 'orphaned', message: 'An official board cannot be orphaned — reassign the maintainer instead' });
  }
  const owners = [board.maintainer, ...board.coMaintainers].map((m) => m.github.toLowerCase());
  if (new Set(owners).size !== owners.length) {
    issues.push({ file, path: 'coMaintainers', message: 'The same person is listed twice as maintainer' });
  }
  return { board, issues };
};

/** What a microcontroller entry needs, and what it must not have. */
const mcuIssues = (file: string, board: Board): ValidationIssue[] => {
  const issues: ValidationIssue[] = [];
  if (!board.fqbn) issues.push({ file, path: 'fqbn', message: 'A microcontroller board needs its fqbn' });
  if (!board.core) issues.push({ file, path: 'core', message: 'A microcontroller board needs its core' });
  if (board.fpga) issues.push({ file, path: 'fpga', message: 'Only FPGA boards have an fpga section' });
  const fpgaPin = board.pins.find((pin) => pin.site || pin.direction || pin.activeLow !== undefined || pin.ioStandard || pin.pull);
  if (fpgaPin) {
    issues.push({ file, path: 'pins', message: `Pin "${fpgaPin.name}" has FPGA fields (site, direction, activeLow, ioStandard, pull) on a microcontroller board` });
  }
  return issues;
};

/** A Verilog port name: popc names each pin's port after the pin, in lower case. */
const PORT_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

/**
 * What an FPGA entry needs: popc builds the board's top module and pin file
 * from it, so every pin needs a site and a name that makes a Verilog port,
 * and each toolchain its own fields. The same checks as popc's
 * (runeweave-board's `Board::fpga`), so a board that validates here builds there.
 */
const fpgaIssues = (file: string, board: Board): ValidationIssue[] => {
  const issues: ValidationIssue[] = [];
  const fpga = board.fpga;
  if (!fpga) return [{ file, path: 'fpga', message: 'An FPGA board needs its fpga section' }];
  if (board.fqbn || board.core || board.toolchain) {
    issues.push({ file, path: 'fqbn', message: 'fqbn, core and toolchain are for microcontroller boards' });
  }
  if (fpga.flow === 'gowin' && !fpga.family) issues.push({ file, path: 'fpga.family', message: 'The gowin flow needs the chip family' });
  if (fpga.flow !== 'gowin' && !fpga.package) issues.push({ file, path: 'fpga.package', message: `The ${fpga.flow} flow needs the package` });
  if (fpga.programmer.tool === 'openFPGALoader' && !fpga.programmer.board) {
    issues.push({ file, path: 'fpga.programmer.board', message: 'openFPGALoader needs the board name for its -b option' });
  }
  board.pins.forEach((pin, index) => {
    const where = `pins.${index}`;
    if (!pin.site) issues.push({ file, path: `${where}.site`, message: `Pin "${pin.name}" needs its site on the chip` });
    if (!PORT_NAME.test(pin.name)) {
      issues.push({ file, path: `${where}.name`, message: `Pin "${pin.name}" must be letters, digits and _, starting with a letter: it names a Verilog port` });
    }
    if (pin.name.toLowerCase() === 'clk') issues.push({ file, path: `${where}.name`, message: 'No pin may be named clk: the clock port is' });
    if (fpga.flow === 'ice40' && pin.ioStandard) {
      issues.push({ file, path: `${where}.ioStandard`, message: 'iCE40 pads have no selectable I/O standard; their bank decides it' });
    }
    if (fpga.flow === 'ice40' && pin.pull === 'down') {
      issues.push({ file, path: `${where}.pull`, message: 'iCE40 pads can pull up, not down' });
    }
  });
  return issues;
};

/** Validate a whole set of board files and detect cross-file conflicts. */
export const validateCatalog = (files: { file: string; data: unknown }[]): { boards: Board[]; issues: ValidationIssue[] } => {
  const boards: Board[] = [];
  const issues: ValidationIssue[] = [];
  const ids = new Map<string, string>();
  const usb = new Map<string, { file: string; shared: boolean }>();

  for (const { file, data } of files) {
    const result = validateBoard(file, data);
    issues.push(...result.issues);
    if (!result.board) continue;
    const board = result.board;
    const previous = ids.get(board.id);
    if (previous) {
      issues.push({ file, path: 'id', message: `Duplicate board id "${board.id}" (also in ${previous})` });
      continue;
    }
    ids.set(board.id, file);
    for (const { vid, pid, shared = false } of board.usb) {
      const key = `${vid.toLowerCase()}:${pid.toLowerCase()}`;
      const owner = usb.get(key);
      // A USB-serial chip's id is on many boards, and fine to list on each
      // when every board says so with "shared": true. An id that is not
      // shared identifies its board, so it must be on one board only.
      if (owner && !(shared && owner.shared)) {
        issues.push({
          file,
          path: 'usb',
          message: `USB ${key} is also claimed by ${owner.file}; automatic detection will be ambiguous. If it is a USB-serial chip's id (CH340, CP2102, FT232R), mark it "shared": true on every board that lists it`,
        });
      } else if (!owner) usb.set(key, { file, shared });
    }
    boards.push(board);
  }
  return { boards: boards.sort((a, b) => a.id.localeCompare(b.id)), issues };
};

// ------------------------------------------------------------------ modules

/** Validate one ClickClack module file. Like `validateBoard`, it collects every issue. */
export const validateModule = (file: string, data: unknown): { module?: ClickClackModule; issues: ValidationIssue[] } => {
  const parsed = ModuleSchema.safeParse(data);
  if (!parsed.success) {
    return {
      issues: parsed.error.issues.map((i) => ({ file, path: i.path.join('.') || '(root)', message: i.message })),
    };
  }
  const mod = parsed.data;
  const issues: ValidationIssue[] = [];
  if (file.split(/[\\/]/).pop() !== `${mod.id}.json`) {
    issues.push({ file, path: 'id', message: `File should be named "${mod.id}.json" to match the module id` });
  }
  if (mod.interface === 'i2c' && !mod.i2c) issues.push({ file, path: 'i2c', message: 'An I2C module needs its i2c section (bus and address)' });
  if (mod.interface !== 'i2c' && mod.i2c) issues.push({ file, path: 'i2c', message: 'Only I2C modules have an i2c section' });
  if (mod.i2c?.address === null && !mod.unverified.includes('i2c.address')) {
    issues.push({ file, path: 'i2c.address', message: 'An unknown address (null) must be listed in unverified as "i2c.address"' });
  }
  if (mod.detection === 'i2c-scan' && mod.interface !== 'i2c') {
    issues.push({ file, path: 'detection', message: 'Only I2C modules can be found by a bus scan; use "manual"' });
  }
  const pins = new Set<number>();
  for (const { pin } of mod.connectorPins) {
    if (pins.has(pin)) issues.push({ file, path: 'connectorPins', message: `Connector pin ${pin} is listed twice` });
    pins.add(pin);
  }
  const today = new Date().toISOString().slice(0, 10);
  if (mod.lastVerified.date > today) issues.push({ file, path: 'lastVerified.date', message: 'lastVerified.date is in the future' });
  if (mod.lastVerified.date < mod.addedAt) issues.push({ file, path: 'lastVerified.date', message: 'lastVerified.date is before addedAt' });
  return { module: mod, issues };
};

/**
 * Validate every module file, and keep I2C addresses unique per bus: the
 * mainboard tells modules apart by scanning the bus, so two modules answering
 * at the same default address could never both be detected.
 */
export const validateModules = (files: { file: string; data: unknown }[]): { modules: ClickClackModule[]; issues: ValidationIssue[] } => {
  const modules: ClickClackModule[] = [];
  const issues: ValidationIssue[] = [];
  const ids = new Map<string, string>();
  const addresses = new Map<string, string>();
  for (const { file, data } of files) {
    const result = validateModule(file, data);
    issues.push(...result.issues);
    if (!result.module) continue;
    const mod = result.module;
    const previous = ids.get(mod.id);
    if (previous) {
      issues.push({ file, path: 'id', message: `Duplicate module id "${mod.id}" (also in ${previous})` });
      continue;
    }
    ids.set(mod.id, file);
    if (mod.i2c?.address) {
      const key = `${mod.i2c.bus}:${mod.i2c.address.toLowerCase()}`;
      const owner = addresses.get(key);
      if (owner) issues.push({ file, path: 'i2c.address', message: `I2C ${mod.i2c.address} on the ${mod.i2c.bus} bus is also used by ${owner}` });
      else addresses.set(key, mod.id);
    }
    modules.push(mod);
  }
  return { modules: modules.sort((a, b) => a.id.localeCompare(b.id)), issues };
};

// ------------------------------------------------------------------- build

/** Deterministic content hash of the board set. */
export const revisionOf = async (boards: readonly Board[], modules: readonly ClickClackModule[] = []): Promise<string> => {
  const { createHash } = await import('node:crypto');
  // A catalog without modules hashes exactly as it did before modules existed.
  const content = modules.length ? JSON.stringify({ boards, modules }) : JSON.stringify(boards);
  return createHash('sha256').update(content).digest('hex').slice(0, 16);
};

export const buildCatalog = async (
  boards: readonly Board[],
  now = new Date(),
  modules: readonly ClickClackModule[] = [],
): Promise<Catalog> => ({
  catalogVersion: CATALOG_VERSION,
  generatedAt: now.toISOString(),
  revision: await revisionOf(boards, modules),
  // Maintenance is derived from the clock, so it is attached here rather than
  // stored — an entry can become stale without anyone editing a file.
  boards: boards.map((b) => ({ ...b, maintenance: maintenanceOf(b, now) })),
  modules: modules.map((m) => ({ ...m, maintenance: maintenanceOf(m, now) })),
});

/** Folders under `boards/` and `modules/` that hold assets rather than entries. */
const ASSET_FOLDERS = new Set(['images']);

type Entries = { files: { file: string; data: unknown }[]; rels: Map<string, string>; issues: ValidationIssue[] };

/**
 * Read `<dir>/<maker>/<id>.json`, one folder deep. The folder is for people
 * browsing the repository; the id inside the file is what everything else uses.
 */
const readEntries = async (dir: string, what: 'boards' | 'modules'): Promise<Entries | null> => {
  const { readdir, readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const issues: ValidationIssue[] = [];
  const found: string[] = [];
  try {
    for (const top of await readdir(dir, { withFileTypes: true })) {
      if (top.isFile() && top.name.endsWith('.json')) {
        issues.push({ file: path.join(dir, top.name), path: '(root)', message: `Files live in a folder named after the maker: move it to ${what}/<maker>/${top.name}` });
        continue;
      }
      if (!top.isDirectory() || ASSET_FOLDERS.has(top.name)) continue;
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(top.name)) {
        issues.push({ file: path.join(dir, top.name), path: '(root)', message: 'Maker folders are lower-case kebab-case' });
        continue;
      }
      for (const entry of await readdir(path.join(dir, top.name), { withFileTypes: true })) {
        if (entry.isDirectory()) {
          issues.push({ file: path.join(dir, top.name, entry.name), path: '(root)', message: `Files live one folder deep: ${what}/${top.name}/<id>.json` });
        } else if (entry.isFile() && entry.name.endsWith('.json')) {
          found.push(`${top.name}/${entry.name}`);
        }
      }
    }
  } catch {
    return null;
  }
  const files: Entries['files'] = [];
  const rels = new Map<string, string>();
  for (const rel of found.sort()) {
    const file = path.join(dir, rel);
    rels.set(file, rel);
    try {
      files.push({ file, data: JSON.parse(await readFile(file, 'utf8')) });
    } catch (err) {
      issues.push({ file, path: '(root)', message: `Not valid JSON: ${(err as Error).message}` });
    }
  }
  return { files, rels, issues };
};

/** Entry id to its file, relative to the folder it was read from. */
const sourcesOf = ({ files, rels }: Entries): Record<string, string> => {
  const sources: Record<string, string> = {};
  for (const { file, data } of files) {
    const id = (data as { id?: unknown } | null)?.id;
    if (typeof id === 'string' && !(id in sources)) sources[id] = rels.get(file)!;
  }
  return sources;
};

/**
 * Read every board and module file and compile the catalog.
 *
 * Boards live at `boards/<maker>/<id>.json`, ClickClack modules at
 * `modules/<maker>/<id>.json` (by default the `modules` folder beside
 * `boards`; a missing modules folder means no modules). `sources` and
 * `moduleSources` map each id to its file, relative to its folder with
 * forward slashes, so CODEOWNERS and CI annotations point at the real file.
 */
export const buildFromDirectory = async (
  dir: string,
  modulesDir?: string,
): Promise<{
  catalog?: Catalog;
  issues: ValidationIssue[];
  sources: Record<string, string>;
  moduleSources: Record<string, string>;
}> => {
  const path = await import('node:path');
  const boardEntries = await readEntries(dir, 'boards');
  if (!boardEntries) {
    return { issues: [{ file: dir, path: '(root)', message: `Board directory not found: ${dir}` }], sources: {}, moduleSources: {} };
  }
  const moduleEntries = (await readEntries(modulesDir ?? path.join(path.dirname(dir), 'modules'), 'modules')) ??
    { files: [], rels: new Map(), issues: [] };
  const boards = validateCatalog(boardEntries.files);
  const modules = validateModules(moduleEntries.files);
  const issues = [...boardEntries.issues, ...boards.issues, ...moduleEntries.issues, ...modules.issues];
  const sources = sourcesOf(boardEntries);
  const moduleSources = sourcesOf(moduleEntries);
  if (issues.length) return { issues, sources, moduleSources };
  return { catalog: await buildCatalog(boards.boards, new Date(), modules.modules), issues, sources, moduleSources };
};

// -------------------------------------------------------------- CODEOWNERS

/** An organisation cannot own code, so SolderPop's own entries go to its maintainers team. */
const codeOwner = (github: string): string => `@${github === 'solderpop' ? 'solderpop/maintainers' : github}`;

/**
 * Turn maintainers into review rules: any pull request touching a board file
 * automatically requests its maintainer. This is what makes ownership real
 * rather than decorative — nobody's board is changed behind their back, and
 * nobody else is left guessing who to ask.
 */
export const renderCodeowners = (
  boards: readonly Board[],
  boardsPath = 'boards',
  /** Board id to file, relative to `boardsPath` (from `buildFromDirectory`). Defaults to `<id>.json`. */
  sources: Readonly<Record<string, string>> = {},
): string => {
  const lines = [
    '# Generated by `npm run codeowners` — do not edit by hand.',
    '# Every board file is owned by the maintainer declared inside it.',
    '',
  ];
  for (const b of [...boards].sort((x, y) => x.id.localeCompare(y.id))) {
    const owners = b.orphaned
      ? '@solderpop/maintainers'
      : [b.maintainer, ...b.coMaintainers].map((m) => codeOwner(m.github)).join(' ');
    const note = b.orphaned ? '  # orphaned — open for adoption' : '';
    lines.push(`${boardsPath}/${sources[b.id] ?? `${b.id}.json`} ${owners}${note}`);
  }
  return `${lines.join('\n')}\n`;
};

/** The same review rules for module files: `modules/<maker>/<id>.json`. */
export const renderModuleCodeowners = (
  modules: readonly ClickClackModule[],
  sources: Readonly<Record<string, string>>,
  modulesPath = 'modules',
): string =>
  [...modules]
    .sort((x, y) => x.id.localeCompare(y.id))
    .map((m) => {
      const owners = m.orphaned ? '@solderpop/maintainers' : [m.maintainer, ...m.coMaintainers].map((o) => codeOwner(o.github)).join(' ');
      return `${modulesPath}/${sources[m.id] ?? `${m.id}.json`} ${owners}${m.orphaned ? '  # orphaned — open for adoption' : ''}\n`;
    })
    .join('');
