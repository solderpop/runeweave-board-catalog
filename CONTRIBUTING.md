# Adding a board

Adding a board to Runeweave is a pull request with one JSON file — no code, for
microcontrollers and FPGAs alike.

1. Copy `boards/arduino/arduino-uno.json` (a microcontroller) or
   `boards/gowin/tangnano9k.json` (an FPGA) to
   `boards/<maker>/<your-board-id>.json`. The folder groups boards by maker
   (lower-case, kebab-case, e.g. `raspberrypi`); create it if it does not
   exist. The file name must match the `id` inside it (lower-case,
   kebab-case).
2. Fill it in. The fields that matter most:

   | Field | Why it matters |
   | --- | --- |
   | `fqbn`, `core` | What the build actually uses. Get them from `arduino-cli board listall`. |
   | `coreIndexUrl` | Needed when the core is not in Arduino's default index (ESP32, RP2040, …). |
   | `usb` | Lets the IDE recognise the board when it is plugged in and pick the target for the user. A board that talks USB through a separate USB-serial chip (CH340, CP2102, FT232R) shows that chip's id, the same on many boards: list it with `"shared": true`. It then finds the board a project names, but never guesses one. |
   | `pins` | Drives the pin picker and the wiring diagram. Note input-only or reserved pins. |
   | `builtinLed` | The first-run "make it blink" demo uses this. |

   For an **FPGA board** (`"platform": "fpga"`) there is no `fqbn` or `core`.
   popc builds the board's top module and pin file from the entry instead, so
   it needs:

   | Field | Why it matters |
   | --- | --- |
   | `fpga.flow` | The open toolchain: `gowin` or `ice40` (`ecp5` is accepted, not built yet). |
   | `fpga.device`, `fpga.family` / `fpga.package` | The chip, as nextpnr names it. Gowin needs the family (`GW1N-9C`), iCE40 the package (`sg48`). |
   | `fpga.clock` | The site the board's oscillator enters at, and its frequency. Timers count with it and place and route checks timing against it. |
   | `fpga.programmer` | `openFPGALoader` with its `-b` board name, or `iceprog`. |
   | `pins[].site` | Where the pin is on the chip: a number on QFN packages, a ball name (`B11`) on BGAs. `number` stays the `Dn` programs use. |
   | `pins[].direction`, `activeLow`, `ioStandard`, `pull` | How the board wires the pin. An LED to the supply is an `output` with `activeLow`, so it starts off. |

   Before opening the pull request, build a blink for it:
   `popc build <project> --board-file boards/<maker>/<your-board-id>.json`. It must
   end with nextpnr's `PASS` at the board's clock.

   A `coreIndexUrl` makes everyone who picks the board download and run that
   toolchain, so only the indexes listed in `test/core-index.test.ts` are
   accepted. For a new one, add it there and say in the pull request who
   publishes it; SolderPop reviews it before merging.

3. Run `pnpm install && pnpm build && pnpm validate`. It prints every problem
   at once, and the same check runs on your pull request.
4. Open the pull request. Please say how you tested it — ideally "built and
   flashed Blink from Runeweave on this hardware".

## Adding a ClickClack module

A snap-on module is one file too, at `modules/<maker>/<module-id>.json` (copy
`modules/solderpop/motionsense.json`). Its facts come from the hardware
spreadsheet, `clickclack-hardware/docs/ClickClack_Pin_Allocation.ods`; say
which sheet in `source`.

| Field | Why it matters |
| --- | --- |
| `interface`, `i2c` | The bus, default address and strap-selected alternates. Addresses must be unique per bus: the mainboard tells modules apart by scanning it. |
| `connectorPins` | The 34-pin connector positions the module uses, and the signal on each. |
| `detection` | `i2c-scan` if the mainboard can find it by address, `manual` if it is added by hand. |
| `display` | `true` for displays: nothing stacks above them. |
| `unverified` | Fields the hardware has not settled yet (`"i2c.address"` with `"address": null`). Allowed, and warned about on every pull request until fixed. |

Apps (Learn, Studio) read the module list from the catalog, so a new module
here shows up in them without an app change, once the kit can draw it.

## You own the board you add

Every board file names a **maintainer**, and it is required. Adding a board is
not a drop-off: cores get renamed, FQBNs change, upload options are deprecated,
and when that happens the first person to notice is a user whose build stopped
working. The maintainer is who we ask.

```json
"maintainer": { "name": "Ada Lovelace", "github": "ada" },
"coMaintainers": [{ "name": "Grace Hopper", "github": "grace" }],
"addedAt": "2026-09-01",
"lastVerified": {
  "date": "2026-09-12",
  "runeweave": "0.1.0",
  "core": "esp32:esp32@3.0.7",
  "notes": "Blink and an I2C sensor flashed on real hardware"
}
```

What ownership means in practice:

- **You review changes to your board.** `.github/CODEOWNERS` is generated from
  these files, so any pull request touching `boards/<maker>/<your-board>.json`
  automatically requests you. Nobody changes your entry behind your back.
- **You re-verify roughly once a year.** Flash something to the real board,
  then update `lastVerified`. The catalog computes freshness from that date, so
  an entry goes `stale` after 365 days and `overdue` after 550 — *without
  anyone editing the file*. Stale boards keep working; they are simply labelled
  with when they were last checked, so users can judge for themselves.
- **You can hand it over or step down.** Open a pull request changing
  `maintainer`, or set `"orphaned": true`. An orphaned board keeps working, is
  labelled in the interface, falls to the project maintainers in CODEOWNERS,
  and is open for anyone to adopt.

This is responsibility, not copyright. You keep copyright in what you write —
"owning" a board means being the person who keeps it honest.

## Licensing your contribution

Board data is **CC-BY-4.0**, code is **Apache-2.0**. See
[LICENSING.md](./LICENSING.md) for why.

Sign your commits off so the inbound terms are explicit:

```bash
git commit -s -m "Add the Foo devkit"
```

That adds a `Signed-off-by:` line certifying the
[Developer Certificate of Origin](https://developercertificate.org/): that you
wrote the contribution, or have the right to submit it, and that it may be
distributed under the licences above. One line, no paperwork.

## Review and status

New boards are merged as `status: "community"`. A maintainer promotes a board
to `verified` once someone has run it on real hardware; `official` is reserved
for boards SolderPop makes. The IDE shows all three, labelled — so a community
board is usable immediately without implying a support promise we have not made.

Boards are never deleted or renamed, because projects reference them by `id`.
Use `"deprecated": true` instead.
