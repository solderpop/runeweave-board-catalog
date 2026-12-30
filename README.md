# runeweave-board-catalog

The community-maintained list of boards Runeweave builds for, microcontrollers
and FPGAs, the ClickClack modules that stack on them, and the service that
serves it.

The Runeweave compiler knows no boards. This catalog is what it, and Runeweave
Studio, know about each one: for a microcontroller the arduino-cli FQBN, core
package, USB identifiers, pins and capabilities; for an FPGA the chip and its
open toolchain, the clock, the programmer, and where every pin is on the
chip. That is curation arduino-cli cannot provide, and it is how *plug in a
board* becomes *a configured build target* instead of a list of four hundred
FQBNs.

```
boards/, modules/ ─PR─►  CI validates  ──merge──►  published  ──►  service  ──►  Runeweave Studio
                        (schema + cross-file)                     /v1/boards     (cached, offline-safe)
                                                                       │
                                                                       └──►  popc build --board-catalog
```

## Adding a board

Adding a board is one JSON file and a pull request, with no code to write:

1. Copy an existing entry, such as `boards/arduino/arduino-uno.json` (a
   microcontroller) or `boards/gowin/tangnano9k.json` (an FPGA), to
   `boards/<maker>/<your-board-id>.json` and fill it in.
2. Check it. This needs Node 22 and pnpm, and no account or token:

   ```bash
   pnpm install
   pnpm build
   pnpm validate      # prints every problem at once
   pnpm codeowners    # lists you as the board's maintainer
   ```

3. Open a pull request with the board file and the updated
   `.github/CODEOWNERS`. CI runs the same checks.

[CONTRIBUTING.md](./CONTRIBUTING.md) explains every field and what being a
board's maintainer means.

Board files, new or corrected, are the contributions this repository takes.
SolderPop maintains the website, the API and the ClickClack modules, so please
do not send pull requests for those.

## How popc uses it

A project names its board by id in `runeweave.toml` (`[settings] board =
"tangnano9k"`). popc looks the id up in a copy of the catalog
(`--board-catalog <folder>` or `RUNEWEAVE_BOARD_CATALOG`), or takes a single
file with `--board-file`:

- **Microcontroller boards**: popc builds the sketch with arduino-cli for the
  board's `fqbn`.
- **FPGA boards**: popc generates the board's top module (clock, reset,
  synchronized inputs, pins) and its pin constraints from the entry, then runs
  the board's open toolchain (Yosys, nextpnr, the bitstream packer) and, on
  `popc upload`, its programmer. Adding an FPGA board is one JSON file, with no
  Verilog.

## The API

| Route | Purpose |
| --- | --- |
| `GET /health` | liveness, board count, current revision, last build error |
| `GET /v1/boards` | the whole catalog; filter with `?platform=mcu\|fpga`, `?q=`, `?maintainer=` or `?maintenance=fresh\|stale\|overdue\|orphaned` |
| `GET /v1/boards/:id` | a single board |
| `GET /v1/modules` | the ClickClack modules: bus, I²C address, connector pins, detection |
| `GET /v1/modules/:id` | a single module |

The document is immutable per revision, so responses carry an `ETag` and a
client that is already current gets a `304` and transfers nothing. It is
read-only and stateless: put it behind a CDN and it costs close to nothing to
run, and scales by adding replicas.

## Using it from the IDE

```js
import { createCatalogClient } from 'runeweave-board-catalog';

const catalog = createCatalogClient({ cacheFile: `${workspace}/.cache/boards.json`, bundled });
const { catalog: c, source } = await catalog.get();      // 'network' | 'cache' | 'bundled'
const board = await catalog.identify('0x303a', '0x1001'); // -> ClickClack Spark
```

In a browser app (Learn, Studio's web build), import the same client from
the `./client` entry point. It has no Node imports; pass a `cache` (for example
over `localStorage`) instead of `cacheFile`:

```js
import { createCatalogClient, CatalogSchema } from 'runeweave-board-catalog/client';

const catalog = createCatalogClient({ bundled });
const motion = await catalog.module('motionsense'); // -> LIS2DH12 at 0x18 on the sensor bus
```

The client degrades on purpose: network, then the last good copy on disk, then
the copy shipped inside the application. A stale board list is much better than
a broken board picker, so only a completely cold offline start throws.

## Licence

Apache-2.0 for the code, CC-BY-4.0 for the board data. A test keeps the code's
dependencies to a reviewed allow-list. See [LICENSING.md](./LICENSING.md).

## Ownership

Every entry names a maintainer, and that is enforced rather than advisory:

- The schema **requires** `maintainer`, `addedAt` and `lastVerified`.
- `.github/CODEOWNERS` is **generated** from the board files
  (`pnpm codeowners`), so a pull request touching a board requests its
  maintainer automatically. CI fails if the generated file is out of date.
- Freshness is **derived from the clock**, not stored: an entry becomes `stale`
  after a year without verification and `overdue` after eighteen months, with
  no edit required. `/health` counts the states, so it is visible in monitoring
  before it becomes a support ticket.
- A maintainer can hand over or set `"orphaned": true`; the board keeps
  working, is labelled, and falls to the project maintainers until adopted.

## Operating notes

- The service keeps serving the last good catalog if a board file is broken,
  and reports the problem on `/health` rather than failing requests.
- It re-reads `boards/` on a timer (`RUNEWEAVE_CATALOG_REFRESH_MS`), so mounting
  the directory as a volume updates the catalog without a rebuild.
- `RUNEWEAVE_CATALOG_PUBLIC_URL` rewrites board image paths to absolute URLs.
