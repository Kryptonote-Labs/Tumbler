# Markdown notes

The `@tumblerjs/markdown` package provides a continuous Markdown document model, a WYSIWYG editor,
and a canvas preview painter.

The headless entry point owns the document schema, Markdown parsing and serialization. The `editor`
entry point adds ProseMirror input rules, editing commands, history and collaborative step handling.
The host application owns permissions, persistence, transport and file navigation.

Supported Markdown includes headings, emphasis, strikethrough, code, lists, tasks, quotes, tables,
links, images, Obsidian-style callouts and wikilinks. This is a subset of Obsidian syntax, without
plugin execution. Markdown export normalizes formatting, including list markers and whitespace.

Text colours use `=🟢text=` and highlights use `==🟢text==`. Red, orange, yellow, green, blue and purple
are supported. Code spans and escaped syntax stay literal. `==text==` uses yellow.

Markdown is the import and export format. The editor exposes ProseMirror collaborative steps so
host applications can persist structured documents, rebase pending edits and share the same model
between human and programmatic editing. The package does not provide a server or transport.

Code blocks disable browser spellcheck and use Lowlight tokens as ProseMirror decorations. Token
colours never become document marks or saved HTML. Common fence languages and aliases are supported;
unknown fences remain plain text. Immutable unchanged blocks reuse their cached tokens. Code commands
provide language selection, block selection, indentation, and leaving the block without losing code.

Code-block node views provide a non-editable language/copy header around the editable code. Headers
never enter Markdown or document content. `noteState` accepts an optional `codeLogo` resolver for
product-owned local assets. `NoteCopyFeedback` shares in-flight writes, extends one success timer,
and ignores late completions after the content changes or the view is destroyed.

## LaTeX documents

`@tumblerjs/markdown/latex` parses article-style LaTeX into the shared note schema and serializes it
back to source. Headings, paragraphs, emphasis, lists, quotes and inline and display equations are
structured. Original command spellings, separators, the preamble, comments and opaque source are
part of the document tree. `replaceLatexSource(document, source)` produces ProseMirror steps for
source editing, undo and collaboration. The browser host can supply equation and raw source views
through `NoteEditorOptions.latexNodeViews`. Parsing never executes TeX.

`@tumblerjs/markdown/typeset` sets a parsed document in lines without TeX or a browser.
`setDocument` breaks paragraphs, hyphenates and spaces blocks as LaTeX's standard classes do.
Pass a canvas text measure to `createFonts`. Computer Modern uses its own TFM widths. A sheet runs
until a page break, with its footnotes at the foot. `placeSheets` maps positions to points and
back, and `paintRows` draws a range of the page on a canvas at any scale. The host supplies the
size of equations, tables and figures, and draws them itself.

For a table cell or caption, pass its contents to `readLatexInlineField(document, source)`.
It returns an editable paragraph when text, marks and inline equations can round-trip
exactly. Preserve the original field if it returns undefined. After edits, pass
`writeLatexInlineField(paragraph)` to the cell or caption setter with the TeX flag enabled.

`parseLatexProject(entry, files)` expands literal `\input` and `\include` references.
The LaTeX editor mirrors changes across editable references to the same path in one
undoable edit. `serializeLatexProject(document)` writes the entry and each included
file once. Use `createLatexInclude(document, name, position)` to create a reference
in a project, or `detachLatexInclude(transform, position)` to turn an instance
into independent editable blocks.

`latexFlow(document)` resolves standard class and command behavior into
layout constraints at editor positions. `latexVerticalSpace(source)` reads literal
fixed skips, `\fill` and `\stretch{n}` while preserving their source ranges.
Supply fixed skips in measured heights and flexible skips in `PageLine.fills`.
Standalone unstarred skips also supply `PageBlock.discardableSpace` so
`paginateLatex` can discard them at page tops. The plan reports how much to add
to each flexible skip and which standalone skips to collapse.

`readLatexTableBlock(source)` exposes
the first, repeated, body, and final row groups and retains their source offsets.
Use `setLatexTableCell` to change a cell in the original source.

You can author a document without an editor view. Start with `parseLatex(source)` and a
ProseMirror `Transform`. Insert blocks at document offsets with `createLatexHeading`
and `createLatexComposedPage`. For a composed page, use `readLatexPageComposition`
and `editLatexPageComposition` to read or update its lines, then apply the result
with `updateLatexNodeSource`.

Use `enableLatexEmptyVersos(transform)` when authoring right-hand page starts.
It adds the standard `emptypage` package once for a two-sided layout, so LaTeX
keeps automatically inserted verso pages blank while counting them. Enabling
two-sided geometry and setting a right-hand front matter start apply this default.

Use `setLatexFrontMatter` to show or hide the abstract, contents, or lists of
figures and tables. Use `setLatexPageNumberSection` at a block boundary to restart
numbering, and `setLatexHeadingMode` for unnumbered headings with contents
entries. `addLatexBibliographyDatabase` references a bibliography database by its
name without the `.bib` extension. `setLatexBibliographyEntries` writes an embedded
database into the preamble.

For preamble settings, use `setLatexDocumentClass`, `setLatexBaseSize`,
`setLatexGeometry`, and `setLatexLineSpacing`. Apply their results with
`updateLatexBoundary`, then use `serializeLatex(transform.doc)` to export.

The browser supplies measured blocks and internal fragment anchors to
`paginateLatex`. A continuation can reserve room for a footer on one sheet
and repeat a header on the next. The paginator returns placements without
adding page breaks or repeated rows to the document. This keeps layout and
source edits on the same model for both native objects and source-backed
environments. The same constraints can accept measurements from a different
layout host.
Pass the paginator's `rectoBlanks` to `latexPageNumbers` as its fourth argument
when `latexEmptyVersos` is enabled in the preamble to suppress those sheets' folios
and running heads in the preview.

`latexPageLayout(prefix)` resolves standard type sizes, leading, interword glue, and title
spacing. `latexParagraphText(node)` projects supported text and inline formulas with editor
offsets. Pass font and inline box measurements to `composeLatexParagraph` to get justified line
breaks and discretionary hyphens at those offsets. The host can use `measureLatexRoman` for
standard Computer Modern Roman text and `hyphenateLatexEnglish` for US English. The browser
can paint the returned breaks without changing the editable document or running TeX.

`latexMarginSettings(prefix)` reads the effective margins and binding offset. Left and right
are the odd-page margins in a two-sided document. Use `setLatexGeometry(prefix, { margins,
twoSided, bindingOffset })` to edit those settings. `latexPageLayout` includes the gutter and
the space reserved for headers and footers in its text-block geometry. Margin, gutter, and
page-side edits throw if the resolved text area has no width or height. Imported geometry with
no text area gets an editable fallback without changing the source. Pass the page number minus
one to `latexSheetLayout` to resolve the horizontal margins for that page.

`paginateLatexRegions` applies the regular page planner to sections with different physical
sheet dimensions. Landscape environments keep their source delimiters and contain normal
editable blocks. `readLatexBeamerFrame` projects numeric overlays from one authored frame, and
`readLatexTikzStateDiagram` exposes the states and edges of a supported TikZ automaton.

Formatting aliases declared with `\newcommand` can keep their argument as editable text.
`readLatexTextMacros` and `interpretLatexText` also project common inline expansions into text
and formatting for hosts that display source-backed commands. Import `@tumblerjs/markdown/latex-fonts.css`
for the editable Computer Modern webfonts. Their outlines come from AMS Fonts under the
included SIL Open Font License.

`latexListOptions` reads local `enumitem` counter labels, starting values, and compact spacing
for supported lists. The list items remain normal editable document nodes.

`latexSourceMap(doc).shipoutSources(entry)` maps editable blocks to their serialized
file and line ranges. Pass those ranges and the matching uncompressed SyncTeX
trace to `readLatexShipout` for zero-based pages and box coordinates in CSS pixels.
For each editable paragraph (including nested paragraphs) and heading, collect
`latexShipoutText(node)` by document position. `bindLatexShipout` combines
these values, the source ranges, the parsed trace and glyphs from the same PDF.
It returns box ownership, printed folio positions, footnote positions and line plans.
Header and footer labels keep their printed coordinates. Running headers preserve
individual glyphs and script baselines. `titleLines` groups the matching glyphs
by title row. For recognised underlines, `underlines` gives the span,
thickness and baseline offset of each rule, including nested rules. A matched
line plan carries PDF font runs in `faces` and the printed widths of inline
formulas in `formulas`. Both use UTF-16 offsets. Formulas split across lines
use `continuations` for break prefixes and `fragments` for measured left edges and
widths on each line, sharing one source offset. Heading text excludes the generated section number. A
first-line indent can contain an empty list label, as in an article abstract.
For a float, pass the caption's inline field to `latexShipoutText` at the
float position. Matched multiline captions appear in `captions` with offsets
relative to the field, excluding the generated label. Tabular geometry includes
the caption baseline and the whole line enclosing a notes box, including
alignment glue.
When cell boundaries agree across rows, `table.columns` gives the printed
column widths in CSS pixels, including intercolumn padding. Each entry in
`table.rows` gives the top, baseline and bottom relative to the top of the
tabular. The table height includes the outer rules.
Matching delimiter boxes appear in `fences` on their line and on the
corresponding complete inline formula. Their extent is the sum of height
and depth. Check the pairs against the source before using these measurements.
A list item starting with a display can have an empty first
paragraph. Its printed marker anchors the item even across a column break.
For nested displays, explicit math transitions or an unambiguous
source line with a single printed baseline can establish an anchor.
For alignments, the renderer can check the number of printed rows before
using the first baseline. Where available, `mathLeft` gives the first cell's
math origin and `radicals` gives the printed bounds of extensible square root
signs. Split alignments keep their existing flow.
To inspect font substitution, supply PDF font names on the glyphs and pass
the set of block positions to inspect as the last argument. The returned
font names omit PDF subset prefixes. An empty name means the font is unknown.
`latexShipoutLines` resolves the UTF-16 offsets and word positions for one
paragraph. An inline formula can span lines without splitting its document
node. The host must verify each continuation against its rendered math.
Ambiguous matches have no line plan.
The host must check that the source, assets, PDF and trace share one revision.

`latexProseParagraphs` groups editable prose across displays and floats, respecting blank
lines, explicit paragraph ends and container boundaries. `latexProseCoverage` counts a group
only when the host verifies all its parts. Unsupported prose stays in the denominator.
