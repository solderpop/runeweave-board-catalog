/**
 * The catalog's data shapes: boards, ClickClack modules and the served
 * document. Pure zod, no Node built-ins, so a browser app (Learn) can parse
 * and type the catalog without pulling in the service or the file loader.
 */
import { z } from 'zod';

export const CATALOG_VERSION = 1;

const Identifier = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'lower-case kebab-case');

const Pull = z.enum(['up', 'down', 'none']);

export const PinSchema = z
  .object({
    /** Name as printed on the silk screen / used in programs: "D13", "A0", "IO2". */
    name: z.string().min(1),
    /**
     * Pin number the toolchain expects (Arduino pin number / GPIO number). On
     * an FPGA board, the n of the port Dn that Runeweave programs use.
     */
    number: z.number().int().min(0),
    capabilities: z.array(z.enum(['digital', 'analog-in', 'analog-out', 'pwm', 'i2c-sda', 'i2c-scl', 'spi', 'uart-tx', 'uart-rx', 'touch', 'dac'])).default([]),
    /** e.g. "input only", "wired to flash — do not use". */
    note: z.string().optional(),
    /** FPGA, required there: where the pin is on the chip, "10" on a QFN, "B11" on a BGA. */
    site: z.string().min(1).optional(),
    /** FPGA: how the pin is wired. An LED is an output, a button an input. */
    direction: z.enum(['input', 'output', 'inout']).optional(),
    /**
     * FPGA, outputs: the pin is active when low (an LED wired to the supply),
     * so it is held high until the program first writes it.
     */
    activeLow: z.boolean().optional(),
    /** FPGA: the pad's I/O standard, e.g. "LVCMOS33". Not for iCE40, whose banks decide it. */
    ioStandard: z.string().min(1).optional(),
    /** FPGA: the chip's built-in pull resistor. */
    pull: Pull.optional(),
  })
  .strict();

/** What an FPGA build needs: the chip and its toolchain, the clock, the programmer. */
export const FpgaSchema = z
  .object({
    /**
     * The open toolchain: gowin (synth_gowin, nextpnr-himbaechel, gowin_pack),
     * ice40 (synth_ice40, nextpnr-ice40, icepack). ecp5 entries are accepted;
     * popc does not build them yet.
     */
    flow: z.enum(['gowin', 'ice40', 'ecp5']),
    /** The chip as place and route names it: "GW1NR-LV9QN88PC6/I5", "up5k". */
    device: z.string().min(1),
    /** Gowin, required there: the chip family, "GW1N-9C". */
    family: z.string().min(1).optional(),
    /** iCE40 and ECP5, required there: the package, "sg48". */
    package: z.string().min(1).optional(),
    clock: z
      .object({
        site: z.string().min(1),
        hz: z.number().int().positive(),
        ioStandard: z.string().min(1).optional(),
        pull: Pull.optional(),
      })
      .strict(),
    /** How a bitstream gets onto the board. */
    programmer: z
      .object({
        tool: z.enum(['openFPGALoader', 'iceprog']),
        /** openFPGALoader's -b name for the board, e.g. "tangnano9k". Required for openFPGALoader. */
        board: z.string().min(1).optional(),
      })
      .strict(),
  })
  .strict();

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

/**
 * Who is responsible for this entry. A board without an accountable person
 * rots: cores get renamed, FQBNs change, options are deprecated, and the first
 * anyone hears about it is a user whose build stopped working. So the
 * maintainer is required, is attached to the file (which drives CODEOWNERS, so
 * they are asked to review any change to their own board), and is expected to
 * re-verify periodically.
 *
 * This is responsibility, not copyright: contributions are licensed under the
 * repository's licence like any other. "Owning" a board means being the person
 * we ask when it breaks.
 */
export const MaintainerSchema = z
  .object({
    name: z.string().min(1),
    /** Used for CODEOWNERS and review requests; no "@". */
    github: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/, 'a GitHub username'),
    email: z.string().email().optional(),
    url: z.string().url().optional(),
  })
  .strict();

/** Evidence that the entry still works, and against what. */
export const VerificationSchema = z
  .object({
    date: IsoDate,
    /** Runeweave version it was flashed from. */
    runeweave: z.string().optional(),
    /** Core version it was built against, e.g. "esp32:esp32@3.0.7". */
    core: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

export const UsbIdSchema = z
  .object({
    vid: z.string().regex(/^0x[0-9a-fA-F]{4}$/),
    pid: z.string().regex(/^0x[0-9a-fA-F]{4}$/),
    /**
     * The id of a USB-serial chip that many boards use (CH340, CP2102,
     * FT232R), not of this board. Such an id finds the board a project
     * names, but says nothing about which board is plugged in, so it is
     * never used to guess one. Several boards may list the same id only
     * when all of them mark it shared.
     */
    shared: z.boolean().optional(),
  })
  .strict();

export const OnboardPartSchema = z
  .object({
    /** What it is: a push button, a plain LED, an addressable RGB LED. */
    role: z.enum(['button', 'led', 'rgb-led']),
    /** The pin name it is wired to; one of the board's `pins`. */
    pin: z.string().min(1),
    /** Reads (button) or lights (LED) when the pin is low. */
    activeLow: z.boolean().default(false),
    /** The part, for people: "EVQ switch", "SK6802". */
    part: z.string().min(1).optional(),
    note: z.string().optional(),
  })
  .strict();

export const BoardSchema = z
  .object({
    /** Stable catalog id, never reused: "clickclack-spark". */
    id: Identifier,
    name: z.string().min(1),
    vendor: z.string().min(1),
    /** Marks the boards we make, so the IDE can feature them. */
    official: z.boolean().default(false),
    /** The chip, for people: "ESP32-C3", "Gowin GW1NR-LV9QN88PC6/I6". */
    chip: z.string().min(1),
    /** Microcontroller or FPGA: the same split as `platform` in runeweave.toml. */
    platform: z.enum(['mcu', 'fpga']).default('mcu'),
    /** Microcontrollers: 'arduino' today; 'zephyr' entries are accepted and simply not offered yet. */
    toolchain: z.enum(['arduino', 'zephyr']).optional(),
    /** Microcontrollers, required there: the arduino-cli board name, e.g. "esp32:esp32:esp32c3". */
    fqbn: z.string().min(1).optional(),
    /** Microcontrollers, required there: the core package that provides the FQBN, e.g. "esp32:esp32". */
    core: z.string().min(1).optional(),
    /** Extra package index URL when the core is not in Arduino's default index. */
    coreIndexUrl: z.string().url().optional(),
    /** Board-specific FQBN options, e.g. { UploadSpeed: "921600" }. */
    fqbnOptions: z.record(z.string(), z.string()).default({}),
    /** FPGAs, required there: the chip's toolchain, clock and programmer. */
    fpga: FpgaSchema.optional(),
    /** USB identifiers, so a plugged-in board can be recognised automatically. */
    usb: z.array(UsbIdSchema).default([]),
    pins: z.array(PinSchema).default([]),
    /**
     * Parts soldered to the board that programs and simulators drive by pin:
     * the Spark's button and RGB LED. Each names one of `pins`.
     */
    onboard: z.array(OnboardPartSchema).default([]),
    /** Boards that take stacked modules (ClickClack mainboards): how many fit. */
    stack: z.object({ maxModules: z.number().int().positive() }).strict().optional(),
    /** Pin that drives the on-board LED, if any — used by the first-run demo. */
    builtinLed: z.string().optional(),
    flashKb: z.number().int().positive().optional(),
    ramKb: z.number().int().positive().optional(),
    tags: z.array(Identifier).default([]),
    docsUrl: z.string().url().optional(),
    /** Path relative to the catalog root; the service rewrites it to an absolute URL. */
    image: z.string().optional(),
    /** The person accountable for this entry. Required — see MaintainerSchema. */
    maintainer: MaintainerSchema,
    /** Optional co-maintainers; also added to CODEOWNERS. */
    coMaintainers: z.array(MaintainerSchema).default([]),
    /** When the entry first landed. Set once, never edited. */
    addedAt: IsoDate,
    /** Last time the maintainer confirmed the entry against real hardware. */
    lastVerified: VerificationSchema,
    /** Set by a maintainer; unreviewed community boards stay `community`. */
    status: z.enum(['official', 'verified', 'community']).default('community'),
    deprecated: z.boolean().default(false),
    /**
     * Set by a maintainer when they step down, or by the project when a
     * maintainer is unreachable. An orphaned board keeps working but is
     * labelled, and is open for anyone to adopt in a pull request.
     */
    orphaned: z.boolean().default(false),
  })
  .strict();

export type Board = z.infer<typeof BoardSchema>;
export type Pin = z.infer<typeof PinSchema>;
export type OnboardPart = z.infer<typeof OnboardPartSchema>;

// ----------------------------------------------------------- ClickClack modules

const I2cAddress = z.string().regex(/^0x[0-9a-fA-F]{2}$/, 'a 7-bit I2C address, "0x6A"');

/**
 * A ClickClack snap-on module: a board that stacks on a mainboard through the
 * 34-pin connector. The facts here are the hardware's (ClickClack_Pin_Allocation,
 * "Master I2C Address Map" and "Connector Spec v3"): which bus it is on, at
 * which address, through which connector pins, and whether a bus scan can
 * find it. Apps read this instead of keeping their own module list.
 */
export const ModuleSchema = z
  .object({
    /** Stable id, never reused: "motionsense". */
    id: Identifier,
    name: z.string().min(1),
    vendor: z.string().min(1),
    family: z.enum(['clickclack']),
    /** The main chip, for people: "LSM6DS3". */
    part: z.string().min(1).optional(),
    role: z.enum(['sensor', 'display', 'actuator', 'power', 'radio']),
    /** Displays have no connector on top: nothing stacks above them. */
    display: z.boolean().default(false),
    /** How the mainboard talks to it. */
    interface: z.enum(['i2c', 'uart', 'spi', 'gpio', 'adc', 'pdm', 'passive']),
    i2c: z
      .object({
        /** primary = sensor bus (connector 7/9), secondary = power-IC bus (24/26). */
        bus: z.enum(['primary', 'secondary']),
        /** Default address, or null while the hardware has not fixed one. */
        address: I2cAddress.nullable(),
        /** Addresses a strap or jumper selects instead. */
        alternates: z.array(I2cAddress).default([]),
        /** The strap that selects them: "SA0", "SDO". */
        select: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    /** Connector pins (1–34) the module uses, with the signal on each. */
    connectorPins: z
      .array(z.object({ pin: z.number().int().min(1).max(34), signal: z.string().min(1) }).strict())
      .default([]),
    /** i2c-scan: the mainboard finds it by address. manual: it is added by hand in the IDE. */
    detection: z.enum(['i2c-scan', 'manual']),
    /** Fields the hardware source does not confirm yet ("i2c.address"). Warned about, not rejected. */
    unverified: z.array(z.string().min(1)).default([]),
    /** Where the facts come from, so a reviewer can check them. */
    source: z.string().min(1),
    docsUrl: z.string().url().optional(),
    image: z.string().optional(),
    maintainer: MaintainerSchema,
    coMaintainers: z.array(MaintainerSchema).default([]),
    addedAt: IsoDate,
    lastVerified: VerificationSchema,
    status: z.enum(['official', 'verified', 'community']).default('community'),
    deprecated: z.boolean().default(false),
    orphaned: z.boolean().default(false),
  })
  .strict();

export type ClickClackModule = z.infer<typeof ModuleSchema>;

/**
 * How long an entry may go unverified before the catalog flags it. Twelve
 * months is roughly the cadence at which Arduino cores make breaking changes;
 * a flagged board still works, it just carries a visible "last checked" date
 * so a user can judge it and a maintainer gets nudged.
 */
export const STALE_AFTER_DAYS = 365;
export const OVERDUE_AFTER_DAYS = 550;

export type MaintenanceState = 'fresh' | 'stale' | 'overdue' | 'orphaned';

export interface Maintenance {
  readonly state: MaintenanceState;
  readonly daysSinceVerified: number;
  readonly lastVerified: string;
  /** GitHub handle to ask, or null when orphaned. */
  readonly owner: string | null;
}

export const daysBetween = (from: string, to: Date): number =>
  Math.floor((to.getTime() - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Derived, never stored: recomputed on every build so it cannot go stale itself. */
/** What freshness needs: boards and modules both carry these. */
type Maintained = Pick<Board, 'lastVerified' | 'orphaned' | 'maintainer'>;

export const maintenanceOf = (board: Maintained, now = new Date()): Maintenance => {
  const days = daysBetween(board.lastVerified.date, now);
  const state: MaintenanceState = board.orphaned
    ? 'orphaned'
    : days >= OVERDUE_AFTER_DAYS
      ? 'overdue'
      : days >= STALE_AFTER_DAYS
        ? 'stale'
        : 'fresh';
  return {
    state,
    daysSinceVerified: days,
    lastVerified: board.lastVerified.date,
    owner: board.orphaned ? null : board.maintainer.github,
  };
};

export const CatalogSchema = z
  .object({
    catalogVersion: z.literal(CATALOG_VERSION),
    /** ISO timestamp of the build. */
    generatedAt: z.string(),
    /** Content hash — the IDE uses it to skip work when nothing changed. */
    revision: z.string(),
    boards: z.array(BoardSchema.extend({ maintenance: z.custom<Maintenance>().optional() })),
    /** ClickClack modules that stack on the mainboards. */
    modules: z.array(ModuleSchema.extend({ maintenance: z.custom<Maintenance>().optional() })).default([]),
  })
  .strict();

export type Catalog = z.infer<typeof CatalogSchema>;

/** A board as served: the file plus the maintenance state derived at build time. */
export type CatalogBoard = Board & { maintenance?: Maintenance };
export type CatalogModule = ClickClackModule & { maintenance?: Maintenance };

