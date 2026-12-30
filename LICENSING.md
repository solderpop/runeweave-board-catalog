# Licensing

The catalog is licensed in two parts:

| | |
| --- | --- |
| **Code** (`src/`, `bin/`, `Dockerfile`) | Apache-2.0 — © SolderPop ApS |
| **Board data** (`boards/*.json`) | CC-BY-4.0 |
| **Website** (`site/`) | Apache-2.0 for its own code; see below |

It is a repository of its own, separate from the Runeweave compiler, so that
board contributors work in a small repository with simple terms, and so that
the catalog's licences stand on their own.

## Keeping the code permissive

The code was written from scratch. It runs only on Node's built-ins and `zod`
(MIT), and `test/licensing.test.ts` enforces that: any other import, or any
other dependency in `package.json`, fails the tests until someone reviews its
licence and adds it to the allow-list there.

## The website

`site/` is a separate, private package that builds the page at the domain. It
is not part of what apps install, so it is outside the allow-list above. It
uses SolderPop's in-house kit, `@solderpop/ui`, which is proprietary and is
installed from a private registry; the published site contains its compiled
CSS and JavaScript, not its source.

The SolderPop wordmark, the Runeweave mark and the ClickClack Connector Rune are SolderPop's
trademarks. They are not covered by Apache-2.0 or CC-BY-4.0.

## Why code and data are licensed differently

Board files are mostly **facts** — an FQBN, a pin number, a USB identifier.
Facts are thin copyright subjects, and a restrictive licence over them would
discourage exactly the contributions the catalog needs while protecting very
little. CC-BY-4.0 lets anyone use the data with attribution.

Note that in the EU (and so in Denmark) a compiled database can additionally
attract the *sui generis* database right, which protects substantial investment
in obtaining and verifying the contents independently of copyright. That right
in the catalog as a whole is SolderPop's, and is not given away by licensing
the individual entries permissively.

## Contributions

Contributors keep copyright in what they write. To make the inbound terms
unambiguous rather than implied:

- Contributions are offered under the same licences as the files they touch —
  Apache-2.0 for code, CC-BY-4.0 for board data ("inbound = outbound").
- Pull requests must carry a `Signed-off-by:` line certifying the
  [Developer Certificate of Origin](https://developercertificate.org/)
  (`git commit -s`). A DCO is deliberately chosen over a contributor licence
  agreement: it is one line rather than a signature ceremony, which matters
  when the contribution is a single JSON file.

**What this means for relicensing.** Inbound = outbound means SolderPop can
relicense *its own* code freely, but cannot unilaterally relicense contributed
board files to something more restrictive later. That is a deliberate
trade-off: the permissive data licence is what makes contribution easy, and
Apache-2.0 on the code already permits commercial use, including inside a
closed product. If a future business reason requires broader rights over
contributions, that is the moment to introduce a CLA — not now, and not
retroactively.
