# Testing strategy

The objective is not ordinary library coverage. Tumbler must survive malformed
packages, decades of producer quirks, destructive round trips, enormous files,
random editing sequences, and visual comparison with mature Office consumers.

Testing is implemented with each capability rather than after it.

## Running the current suite

From the repository root:

```bash
bun run check
bun test
```

The LaTeX spacing test compares layout against a PDF from pdfLaTeX. It skips locally
without pdfLaTeX, Poppler's `pdftotext`, or the `enumitem`, `geometry`, and
`setspace` packages. Set `REQUIRE_LATEX_PDF=1` to require the compile, as CI does.

The Phase 1 suite currently covers bounded ZIP inventory and inflation, hostile
archive mutations, OPC part-name and content-type rules, UTF-8/UTF-16
infrastructure XML, relationship resolution, main-part discovery for DOCX/XLSX/
PPTX, byte-identical no-op saves, exact compressed-payload preservation for
untouched entries, atomic part and relationship transactions, deterministic
command histories, add/remove convergence, incoming-reference protection, and
failed-commit rollback guarantees. Property tests use framework-reported seeds
so a failure can be replayed and shrunk.

The shared OOXML suite additionally covers source-span preservation, UTF-8 and
both UTF-16 byte orders, lexical text/attribute/element patches, Strict and
Transitional namespace recognition, Markup Compatibility branch selection,
Core Properties edits across all three Office families, arbitrary-byte parsing,
exhaustive one-byte fixture mutation, generated Unicode edits, and deterministic
metadata command histories.

The first SpreadsheetML suite covers Strict and Transitional workbook graphs,
case-insensitive sheet-name and numeric identity constraints, A1 references and
ranges, plain/rich/phonetic shared strings, every standard cell data-type tag,
formula/cached-value separation, inferred sparse coordinates, dimensions,
merges, panes, row and column layout, isolated literal cell saves, and exact
compressed preservation of unrelated package entries. Generated tests include
5,000 A1 round trips, 200 randomized sparse edit histories, a 10,000-cell sheet
spanning the maximum Excel column, 2,000 navigation histories, and 3,000
virtualization geometries. The Svelte component is compiled during tests and
must produce no accessibility warnings.

The styled-grid suite additionally generates valid font/fill/border tables and
cell-format references, thousands of deterministic number/date formats, sparse
variable axes checked against materialized oracles, merged rectangles, frozen
translations, typed UI entry coercions, and artefact-session replacement flows.

Calculation tests model Strict and Transitional `calcPr` state, remove stale
calculation-chain parts and graph edges atomically, verify schema-safe child
ordering, retain formula source/cached values, and keep semantic no-ops byte
identical. Style qualification additionally covers cell/row/column precedence,
explicit `xf` apply flags, DrawingML theme fonts, measured maximum-digit width,
and DOM-independent CSS contracts for alignment and text rotation. The full
local suite currently contains more than 300 focused, generated, mutation, and
property tests.

Compatibility CI generates deterministic before/after XLSX fixtures, validates
both with Microsoft's Open XML SDK, round-trips them through LibreOffice Calc,
forces a full calculation through LibreOffice's documented `XCalculatable`
interface, then reparses the results and checks preservation plus formula
recalculation.
Real-producer corpora and Microsoft Excel automation remain separate next steps,
so synthetic packages are not presented as full interoperability evidence.

Conditional-formatting tests cover Strict and Transitional worksheet markup,
multi-range sparse projection, all eight numeric `cellIs` operators, expression
reference translation, calculated-value refresh after edits, differential
font/fill/border precedence, priority and `stopIfTrue`, unsupported semantic
diagnostics, malformed input, whole-grid ranges without materialization, no-op
package preservation, and the Svelte CSS projection contract.


## Document compatibility in pull requests

The Compatibility workflow checks the PR head. Its comment links each check to
the corresponding job. A passing row means the named checks ran successfully.
Skipped steps and missing results appear as unverified. The fixture sets cover
specific behaviours and do not predict fidelity for arbitrary files.

- DOCX uses Word qualification, including the Open XML SDK and LibreOffice Writer.
- XLSX uses the SDK and LibreOffice Calc. The seven workbooks cover edits,
  recalculation, cross-sheet references, tables and chart data.
- PPTX uses the SDK and LibreOffice Impress. Four original decks and four edited
  copies must reopen with the expected slide order, titles, title geometry,
  notes, table contents, embedded picture and chart data. These checks cover
  document structure and content. They do not compare rendered slides.
- PDF compares native rendering with PDFium and checks rejection of malformed files.
- InkML uses the W3C schemas and checks native DOCX embedding with the SDK.

To reproduce the Impress and PDF checks with LibreOffice and Python available,
run these commands from the repository root.

```sh
work=$(mktemp -d)
bun run compatibility:presentations -- "$work/input" --with-edits
mkdir "$work/output"
libreoffice "-env:UserInstallation=file://$work/profile" --headless --convert-to pptx --outdir "$work/output" "$work/input"/*.pptx
bun scripts/check-presentation-roundtrip.ts "$work/input" "$work/output"
python3 -m venv "$work/venv"
"$work/venv/bin/pip" install pypdfium2==5.15.2
PDF_PYTHON="$work/venv/bin/python" bun run compatibility:pdf -- packages/pdf/test/fixtures "$work/pdf"
```

## Executable Word compatibility

`bun run compatibility:word -- --require-openxml --require-libreoffice` produces
JSON, Markdown and searchable HTML covering 4,482 standards topics in six
dimensions. The overall denominator is 26,892 topic/dimension targets. Missing
checks and unresolved topic decomposition remain untested. Narrow requirements
and evidence are reported separately and cannot qualify an entire topic alone.

PR CI checks Strict and Transitional DOCX scenarios, untouched package payloads,
Open XML SDK validity, and semantic assertions after LibreOffice Writer round
trips. LibreOffice satisfies the current interoperability reference. Selected layout checks use pinned reference PDFs. A separate trusted workflow updates a compact PR table
with base deltas, and reports contract changes separately from behaviour changes.

See the [Word compatibility contract](../tools/word-compatibility/README.md) for
scoring, provenance, scope rules and the remaining work.

## Testkit structure

The planned shape of `@tumblerjs/testkit` is:

```text
packages/testkit/
├── src/
│   ├── canonicalizers/
│   ├── corpus/
│   ├── generators/
│   ├── oracles/
│   ├── preservation/
│   ├── requirements/
│   ├── validators/
│   └── visual/
├── standards/
└── upstream-manifests/

fixtures/
├── generated/
├── regressions/
├── fuzz-seeds/
└── private/          # ignored by Git
```

Fixtures need metadata recording producer, producer version, source, format,
features, expected behavior, license, privacy class, and associated issues.

## 1. Unit and focused behavior tests

Use small tests for algorithms and observable behavior:

- relationship resolution;
- content-type matching;
- unit and color conversion;
- style inheritance;
- command application;
- selection movement;
- formula reference transformation;
- shape geometry;
- layout decisions.

Tests should target contracts rather than implementation trivia. Deleting a
feature should make its behavior tests obsolete rather than leave a museum of
meaningless assertions.

## 2. Package and structural validation

Every emitted package is checked for:

- valid ZIP structure;
- legal and normalized part names;
- duplicate paths;
- valid `[Content_Types].xml` entries;
- valid relationship documents;
- resolution of internal targets;
- correct treatment of external targets;
- required parts for the declared document type;
- referenced resources that exist;
- IDs that are unique in the scopes where the format requires it;
- Strict, Transitional, and markup-compatibility behavior;
- XML well-formedness and schema-derived constraints;
- configured archive and XML resource limits.

A pinned .NET test utility runs Microsoft's
[`OpenXmlValidator`](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.validation.openxmlvalidator.validate)
against every generated or edited file. This is a test oracle, not a runtime
dependency.

## 3. Preservation tests

### No-op round trip

```text
input bytes → open → save without edits → output bytes
```

The preferred result is byte identity. At minimum:

- untouched ZIP entries remain byte-identical;
- part order and metadata differences are understood and bounded;
- unknown parts remain present;
- unknown XML remains in the correct location;
- relationships and content types remain complete;
- macros and embedded content remain inert and preserved;
- signatures are detected and their status reported.

### Focused mutation

For a single edit, the harness calculates an allowed change set. For example,
editing one spreadsheet cell may permit changes to its worksheet, shared strings,
and calculation metadata. An unrelated drawing, theme, custom property, or other
worksheet must not change.

Changed XML is compared at byte, token, subtree, and semantic levels so harmless
namespace or attribute-order differences can be distinguished from data loss.

## 4. Semantic round trips

For every supported feature:

```text
bytes → model A → bytes → model B
```

After defined normalization, `A` and `B` must be semantically equal.

Command tests add stronger invariants:

- one command produces exactly its expected semantic diff;
- edit followed by undo restores the base state;
- redo restores the edited state;
- serialization followed by parsing retains command results;
- saving twice is semantically idempotent;
- unrelated commands commute where the domain says they should;
- failed transactions leave no partial state.

## 5. Property-based testing

`fast-check` is the leading TypeScript candidate. Generators should produce both
models and command sequences:

- valid OPC package graphs;
- relationships and content types;
- text runs, paragraphs, styles, and tables;
- workbook, worksheet, cell, merge, and formula structures;
- slides, layouts, shapes, groups, and text;
- unknown extension elements and attributes;
- selections, transactions, and undo/redo histories.

Important properties include:

- `parse(serialize(model))` is equivalent to `model`;
- IDs remain unique;
- internal relationships resolve;
- referenced assets exist;
- commands preserve model invariants;
- undo leaves no residual mutation;
- unknown content remains anchored to the same owner;
- serialization is deterministic for the same input and command history.

Every randomized run records its seed. Failing cases are shrunk to the smallest
reproduction and stored permanently.

## 6. Fuzzing and hostile input

Mutation and generation fuzzers should attack:

- truncated ZIP structures and XML parts;
- duplicate paths and IDs;
- path traversal and odd URI encodings;
- ZIP bombs and extreme compression ratios;
- excessive entry counts and deeply nested XML;
- missing, circular, or surprising relationship graphs;
- namespace substitution and unusual compatibility markup;
- invalid shared-string, style, and sheet indexes;
- extreme cell ranges and drawing coordinates;
- malformed formulas and references;
- invalid encodings and characters;
- huge media, dimensions, style tables, and shared-string tables;
- random edits against partially supported documents.

The required behavior is bounded: return a typed diagnostic or valid document
within time and memory limits. The parser must not crash, hang, traverse outside
the package, execute active content, or emit a silently corrupted save.

Start with deterministic property and mutation fuzzing in Bun. Add
coverage-guided fuzzing when useful targets and stable corpora exist rather than
adding infrastructure for its own sake.

## 7. Differential consumers

Generated and edited files should travel through independent implementations:

```text
Tumbler output
├── Open XML SDK validation and parse
├── Apache POI parse and optional save
├── LibreOffice open and save
└── Microsoft Office open and save on a dedicated Windows runner
```

Tumbler reparses consumer-saved output and compares the supported semantic
projection. A consumer pass requires:

- no crash or repair dialog;
- the intended edit remains;
- supported semantics remain;
- unrelated content is not unexpectedly lost;
- no newly invalid package structure appears.

Microsoft Office automation should run only on trusted or generated fixtures in
a controlled, licensed environment. Untrusted uploads never reach that runner.

## 8. Existing suites and corpora

The initial federation is:

| Source | Formats | Use |
| --- | --- | --- |
| Open XML SDK | DOCX, XLSX, PPTX | Schema/semantic validator and curated fixtures |
| Apache POI | DOCX, XLSX, PPTX | Regression corpus and independent parser/writer |
| LibreOffice | DOCX, XLSX, PPTX | Large importer/exporter corpus and round trips |
| docx | DOCX | Programmatically generated feature cases |
| ExcelJS | XLSX | Spreadsheet feature cases and comparisons |
| PptxGenJS | PPTX | Broad generated slide cases |

Upstream fixtures are pinned by commit. They are vendored only after license and
provenance review; otherwise CI fetches them or we create clean-room equivalents.

Tumbler also needs its own standards-derived corpus because no existing project
tests our preservation contract or UI behavior.

## 9. Visual and interaction regression

Visual tests exercise the actual Svelte head at fixed browser, font set, device
scale, locale, and viewport.

Use several signals together:

- screenshots;
- DOM or SVG semantic snapshots;
- extracted text, bounding boxes, baselines, and geometry;
- hit-testing results;
- keyboard navigation and selection state;
- caret and overlay placement;
- edit followed by incremental rerender;
- scrolling, zooming, resizing, and virtualization boundaries.

Pixel tolerances and masks must be narrow and explained. Structural and geometry
assertions prevent antialiasing noise from hiding real layout regressions.

Reference visuals can be captured from Microsoft Office and LibreOffice for
carefully controlled fixtures. These are compatibility evidence, not a runtime
conversion technique.

## 10. Metamorphic tests

Metamorphic tests validate consequences without prescribing exact serialized
bytes:

- inserting a spreadsheet row shifts formulas, merges, validations, tables, and
  named ranges correctly;
- renaming a sheet updates references that should follow it;
- moving a slide shape changes its transform without rewriting unrelated shapes;
- duplicating a slide creates distinct IDs and relationships;
- editing a Word paragraph preserves numbering and style inheritance;
- deleting an image removes media only when no remaining relationship uses it;
- changing a theme color affects theme-derived values but not explicit colors;
- save/open/save converges rather than accumulating changes.

## 11. Performance and resource tests

Maintain representative stress documents:

- large sparse worksheets and dense worksheets;
- very long documents with tables and images;
- presentations with hundreds of slides and media-heavy scenes;
- excessive styles, shared strings, relationships, and drawing objects.

Measure:

- time to package inventory;
- time to first useful render;
- total parse and layout time;
- viewport scroll latency;
- command latency;
- save latency;
- peak and retained memory;
- repeated open/close leaks;
- worker cancellation and stale-result handling.

Budgets should be recorded per corpus class and tightened from real measurements.

## CI tiers

### Every commit

Target a few minutes:

- focused behavior tests;
- structural validation;
- small curated corpus;
- deterministic property seeds;
- preservation checks;
- TypeScript checks.

### Every pull request

- full curated corpus;
- Open XML SDK and Apache POI validation;
- LibreOffice round trips;
- visual and interaction regressions;
- time-boxed fuzzing;
- performance smoke budgets.

### Nightly

- thousands of randomized documents and command histories;
- complete pinned upstream manifests;
- longer fuzzing;
- consumer and browser matrices;
- memory, cancellation, and leak tests;
- retained failing artifacts and seeds.

### Release qualification

- extended fuzzing;
- Strict and Transitional coverage;
- declared Office version matrix;
- Microsoft Office runner;
- no unexplained repair dialogs;
- no unexpected part loss;
- published capability and conformance report.

Known failures may be allowlisted only with an issue, reason, owner, and expiry.
They must remain visible in reports.

## Defect workflow

Every compatibility or corruption defect produces:

1. a minimized, sanitized fixture or random seed;
2. a statement of expected behavior;
3. a permanent regression test at the lowest appropriate layer;
4. the responsible requirement or compatibility record;
5. captured validator and consumer diagnostics.

Original customer files stay private and should be minimized before becoming
shared fixtures.
