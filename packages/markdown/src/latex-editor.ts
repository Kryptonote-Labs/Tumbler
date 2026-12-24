import { defineLatexLetterParts } from './latex-class-change';
import { latexCellSelection } from './latex-cell-selection';
import { insideText, tabbedText } from './latex-table-copy';
import { tableEdge, tableEnter, tableEscape, tableTab } from './latex-table-keys';
import { isLatexCell } from './latex-table-text';
import { addLatexFormattingPackages, toggleLatexStyle } from './latex-format-commands';
import { setLatexAlignment } from './latex-alignment-commands';
import {
  baseKeymap,
  chainCommands,
  createParagraphNear,
  liftEmptyBlock,
  splitBlockAs,
} from 'prosemirror-commands';
import { refreshLatexHeadingContents } from './latex-contents';
import { reconcileBibliographyInsertions, retainSharedBibliography } from './latex-bibliography-merge';
import { Mapping, ReplaceStep } from 'prosemirror-transform';
import { collab } from 'prosemirror-collab';
import { history, isHistoryTransaction, redo, undo } from 'prosemirror-history';
import { InputRule, inputRules, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import {
  DOMParser,
  type Node,
  type ParseOptions,
} from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem } from 'prosemirror-schema-list';
import {
  EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Command,
  type Transaction,
} from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView, type NodeViewConstructor } from 'prosemirror-view';
import { environmentAt, verbatimEnd } from './latex-syntax';
import { noteSchema as schema } from './index';
import { isLatexHeading, latexHeadingDOMRules } from './latex-spec';
import { latexClipboard } from './latex-clipboard';
import { syncLatexIncludes } from './latex-includes';
import { latexIncludeEditing } from './latex-include-editing';
import { latexHeadingLevel, setLatexHeadingLevel } from './latex-headings';
import {
  parseLatex,
  refreshRebasedLatexFiles,
  retainDetachedLatexFiles,
  separateLatexParagraphs,
  flattenSelectedIncludes,
  serializeLatex,
} from './latex';
import { latexNumberingPlugin } from './latex-numbering-view';
import { isLatexField } from './latex-fields';
import { blankLine, holdsLatexLine, releasedLineClose } from './latex-held-line';
import { latexLetterPart } from './latex-letter';
import { letterEdge, letterEnter } from './latex-letter-keys';
import { keepLatexFields } from './latex-field-upkeep';
import { captionEdge, captionEnter } from './latex-caption-keys';
import { isLatexCaption } from './latex-float';
import { titleEdge, titleEnter } from './latex-title-keys';
import { pageEdge } from './latex-composed-keys';
import { latexObjectSelection } from './latex-selection';
export { latexHeldReferences, latexNumberSpec, type LatexNumberSpec } from './latex-numbering-view';
import { notePresencePlugin } from './presence';
import { noteProofreadingPlugin } from './proofreading';

export type LatexNodeViews = Record<string, NodeViewConstructor>;
type Style = 'strong' | 'em';

class LatexEditorDOMParser extends DOMParser {
  override parse(dom: Parameters<DOMParser['parse']>[0], options?: ParseOptions) {
    // Source line breaks collapse on the page but stay intact when the browser reports an edit.
    return super.parse(dom, { ...options, preserveWhitespace: 'full' });
  }
}

const latexEditorDOMParser = new LatexEditorDOMParser(schema, [
  ...latexHeadingDOMRules,
  ...DOMParser.fromSchema(schema).rules,
]);

// Typing into an existing style cannot introduce a package dependency.
// Avoid scanning the entire document on the first keystroke in a large file.
function inheritsFormatting(tr: Transaction) {
  const step = tr.steps[0];
  if (tr.steps.length !== 1 || !(step instanceof ReplaceStep) || tr.getMeta('rebased') ||
      step.slice.openStart || step.slice.openEnd) return false;
  const marks = tr.before.resolve(step.from).marks();
  return step.slice.content.content.every(node =>
    node.isText && node.marks.every(mark => mark.isInSet(marks)));
}

export function latexHeading(level: number, command?: 'part' | 'chapter'): Command {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    const tr = state.tr;
    state.doc.nodesBetween(from, to, (node, position) => {
      if (!node.isTextblock) return;
      if (latexLetterPart(node) || isLatexField(node) || isLatexCaption(node) || isLatexCell(node)) return false;
      setLatexHeadingLevel(tr, position, level, command);
      return false;
    });
    if (!tr.docChanged) return false;
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}

export function insertLatexMath(display: boolean): Command {
  return (state, dispatch) => {
    // A cell or caption holds only what stands in a line.
    const { parent } = state.selection.$from;
    const type = schema.nodes[display && !isLatexCell(parent) && !isLatexCaption(parent) ? 'latex_display_math' : 'latex_math']!;
    const source = state.doc.textBetween(state.selection.from, state.selection.to, ' ');
    dispatch?.(state.tr.replaceSelectionWith(type.create({ source }), false).scrollIntoView());
    return true;
  };
}

// Require a delimiter so a shorter command cannot capture the start of a longer one.
const mathSymbol =
  /(?<![\w\\$])(\\(?:infty|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|pi|rho|sigma|phi|omega|Gamma|Delta|Theta|Lambda|Pi|Sigma|Phi|Omega|times|cdot|pm|leq|geq|neq|approx|to|rightarrow|leftarrow|sum|prod|int|partial|nabla)) $/;

// Like Pandoc, `$` opens math only before a non-space and closes it after non-space content,
// so "costs $5 and $10" stays text. Typing allows padding before the closing delimiter.
// A digit-led span with no letters or operators is currency.
const inlineDollars = /(?<![\\$\w])\$(?=[^\s$])([^$\n]*[^\s$\\][ \t]*)\$$/;
const currency = /^\d[\d.,]*(?:\s|[-–/]|$)(?![\s\S]*[A-Za-z\\^_=+*<>])/;
const paddedAmount = /^\d[^\\^_=+*<>]*[ \t]$/;
const unfinishedDollar = /(?<![\\$])\$(?=[^\s$\d])[^$]*$/;

/**
 * Escape the dollars in pasted prose that typing would also keep as text. A pair is math only
 * when it opens before a non-space, closes after one, is not followed by a digit and does not
 * read as an amount. A whole document pastes as written.
 */
export function pastedLatexText(text: string) {
  if (/\\(?:documentclass|begin\s*\{document\})/.test(text)) return text;
  const literal: { from: number; to: number }[] = [];
  for (const match of text.matchAll(/(?<!\\)\\(?:begin\s*\{(?:verbatim\*?|Verbatim|lstlisting|minted)\}|verb\*?(?![A-Za-z]))/g)) {
    const from = match.index;
    if (from < (literal.at(-1)?.to ?? 0)) continue;
    const to = match[0].startsWith('\\begin')
      ? environmentAt(text, from)?.end ?? text.length
      : verbatimEnd(text, from + match[0].length);
    literal.push({ from, to });
  }
  let result = '';
  let position = 0;
  while (position < text.length) {
    const open = text.indexOf('$', position);
    if (open < 0) break;
    const protectedText = literal.find(({ from, to }) => from <= open && open < to);
    if (protectedText) {
      result += text.slice(position, protectedText.to);
      position = protectedText.to;
      continue;
    }
    if (text[open - 1] === '\\' || text[open + 1] === '$') {
      const skip = text[open + 1] === '$' ? text.indexOf('$$', open + 2) : open;
      const end = skip < 0 ? text.length : skip + (text[open + 1] === '$' ? 2 : 1);
      result += text.slice(position, end);
      position = end;
      continue;
    }
    let close = -1;
    for (let next = text.indexOf('$', open + 1); next >= 0; next = text.indexOf('$', next + 1)) {
      if (text[next - 1] === '\\') continue;
      if (literal.some(({ from }) => from > open && from < next) ||
          /\s/.test(text[next - 1]!) || /\d/.test(text[next + 1] ?? '')) break;
      close = next;
      break;
    }
    const content = close < 0 ? '' : text.slice(open + 1, close);
    const math = close > open + 1 && !/^\s/.test(content) && !content.includes('\n') && (!currency.test(content) || /^\d+(?:[.,]\d+)?$/.test(content));
    if (math) {
      result += text.slice(position, close + 1);
      position = close + 1;
    } else {
      result += text.slice(position, open) + '\\$';
      position = open + 1;
    }
  }
  return result + text.slice(position);
}

const pendingInlineMath = /(?<![\\$\w])\$(?=[^\s$])([^$\n]*)$/;

const smartQuote = new InputRule(/['"]$/, (state, [quote], start, end) => {
  const position = state.doc.resolve(start);
  const before = position.parent.textBetween(0, position.parentOffset, '', (node) =>
    node.type === schema.nodes.latex_inline && typeof node.attrs.label === 'string'
      ? node.attrs.label
      : '\ufffc',
  );
  const formula = pendingInlineMath.exec(before)?.[1];
  // Keep TeX commands and primes in unfinished math available to the existing math rules.
  if (
    /(?<!\\)(?:\\\\)*\\$/.test(before) ||
    (formula && !currency.test(formula)) ||
    /^\$\$[^$\n]*$/.test(before) ||
    before.lastIndexOf('\\(') > before.lastIndexOf('\\)') ||
    before.lastIndexOf('\\[') > before.lastIndexOf('\\]')
  )
    return null;

  const previous = before.at(-1) ?? '';
  const double = quote === '"';
  const opening =
    previous === '' || /[\s([{–—]/u.test(previous) || previous === (double ? '‘' : '“');
  const label = double ? (opening ? '“' : '”') : opening ? '‘' : '’';
  let source = opening ? (double ? '``' : '`') : double ? "''" : "'";
  // Three consecutive TeX quote characters render the double quote first.
  if (double && previous === (opening ? '‘' : '’')) {
    source = opening ? '\\textquotedblleft{}' : '\\textquotedblright{}';
  }
  const marks =
    state.storedMarks ??
    (start === end ? position.marks() : position.marksAcross(state.doc.resolve(end)) ?? []);
  return state.tr.replaceWith(
    start,
    end,
    schema.nodes.latex_inline!.create({ source, label }, null, marks),
  );
});

function latexInputRules() {
  const formatting = (pattern: RegExp, style: Style) =>
    new InputRule(pattern, (state, match, start, end) => {
      const text = match[1];
      return text
        ? state.tr
            .replaceWith(start, end, schema.text(text, [schema.marks[style]!.create()]))
            .removeStoredMark(schema.marks[style]!)
        : null;
    });
  const math = (pattern: RegExp, display: boolean, open: string, close: string) =>
    new InputRule(pattern, (state, match, start, end) =>
      state.tr.replaceWith(
        start,
        end,
        schema.nodes[display ? 'latex_display_math' : 'latex_math']!.create({
          source: match[1],
          open,
          close,
        }),
      ),
    );
  return inputRules({
    rules: [
      new InputRule(
        /^\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\{([^{}]*)\}$/,
        (state, match, start, end) => {
          const block = state.doc.resolve(start);
          if (end !== block.end() || !block.parent.isTextblock) return null;
          const node = schema.nodes.latex_heading!.create(
            {
              level: Math.max(1, latexHeadingLevel(match[1]!)),
              before: block.parent.attrs.before,
              open: '\\' + match[1] + '{',
            },
            match[2] ? schema.text(match[2]) : undefined,
          );
          return state.tr.replaceWith(block.before(), block.after(), node);
        },
      ),
      new InputRule(/^(#{1,5}) $/, (state, match, start, end) =>
        state.tr
          .delete(start, end)
          .setNodeMarkup(state.doc.resolve(start).before(), schema.nodes.latex_heading!, {
            level: match[1]!.length,
            before: state.selection.$from.parent.attrs.before,
          }),
      ),
      formatting(/\\textbf\{([^{}]+)\}$/, 'strong'),
      formatting(/\\(?:emph|textit)\{([^{}]+)\}$/, 'em'),
      formatting(/\*\*([^*]+)\*\*$/, 'strong'),
      formatting(/\*([^*]+)\*$/, 'em'),
      new InputRule(mathSymbol, (state, match, start, end) => {
        const position = state.doc.resolve(start);
        const before = position.parent.textBetween(0, position.parentOffset);
        // Leave unfinished explicit math alone until its closing delimiter arrives. A dollar
        // followed by a space or digit is currency, not an opening delimiter.
        if (unfinishedDollar.test(before) || before.lastIndexOf('\\(') > before.lastIndexOf('\\)'))
          return null;
        return spaceAfter(
          state.tr.replaceWith(start, end, schema.nodes.latex_math!.create({ source: match[1] })),
          start + 1,
        );
      }),
      math(/^\$\$([^$]+)\$\$$/, true, '$$', '$$'),
      math(/^\\\[([^\n]+)\\\]$/, true, '\\[', '\\]'),
      math(/\\\(([^\n]+)\\\)$/, false, '\\(', '\\)'),
      new InputRule(inlineDollars, (state, match, start, end) =>
        (currency.test(match[1]!) || paddedAmount.test(match[1]!))
          ? null
          : state.tr.replaceWith(
              start,
              end,
              schema.nodes.latex_math!.create({
                source: match[1],
                open: '$',
                close: '$',
              }),
            ),
      ),
      smartQuote,
      wrappingInputRule(/^[-*] $/, schema.nodes.bullet_list!),
      wrappingInputRule(/^1\. $/, schema.nodes.ordered_list!),
    ],
  });
}

// A trailing space needs to be visible to the caret, but must stay an ordinary space in TeX.
const typedSpaceKey = new PluginKey<number | null>('latex-typed-space');

function typedSpaces() {
  let normalizing = false;
  return new Plugin<number | null>({
    key: typedSpaceKey,
    state: {
      init: () => null,
      apply(tr, position) {
        const typed = tr.getMeta(typedSpaceKey) as number | undefined;
        if (typed !== undefined) return typed;
        if (position === null) return null;
        const mapped = tr.mapping.mapResult(position, 1);
        return mapped.deleted || !tr.selection.empty || tr.selection.head !== mapped.pos + 1
          ? null : mapped.pos;
      },
    },
    props: {
      decorations(state) {
        const position = typedSpaceKey.getState(state);
        if (position === null || position === undefined) return;
        return DecorationSet.create(state.doc, [
          Decoration.inline(position, position + 1, { class: 'latex-typed-space' }),
        ]);
      },
      handleTextInput(view, from, to, text) {
        if (normalizing || !text.endsWith('\u00a0')) return false;
        const plain = text.slice(0, -1) + ' ';
        normalizing = true;
        try {
          const handled = view.someProp('handleTextInput', (handle) =>
            handle(view, from, to, plain, () => view.state.tr.insertText(plain, from, to)),
          );
          if (handled) return true;
        } finally {
          normalizing = false;
        }
        const tr = view.state.tr.insertText(plain, from, to);
        view.dispatch(tr.setMeta(typedSpaceKey, from + text.length - 1));
        return true;
      },
    },
  });
}

function spaceAfter(tr: Transaction, position: number) {
  return tr.insertText(' ', position).setMeta(typedSpaceKey, position);
}

function continueAfterLatexBlock(view: EditorView, event: MouseEvent) {
  const { state } = view;
  const last = state.doc.lastChild;
  if (
    !view.editable ||
    event.target !== view.dom ||
    event.button !== 0 ||
    event.shiftKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    !last?.isAtom ||
    !last.isBlock
  )
    return false;
  const end = state.doc.content.size;
  const block = view.nodeDOM(end - last.nodeSize);
  if (!(block instanceof HTMLElement) || event.clientY < block.getBoundingClientRect().bottom)
    return false;
  const tr = state.tr.insert(end, schema.nodes.paragraph!.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView());
  view.focus();
  event.preventDefault();
  return true;
}

// ProseMirror's generic join normalizes newlines in the second paragraph
// to spaces. In TeX that can extend a comment over the following source line.
// Remove only the block boundary, preserving the original inline content.
function joinSourceParagraphs(backward: boolean): Command {
  return (state, dispatch) => {
    const { empty, $from } = state.selection;
    if (!empty || $from.parent.type !== schema.nodes.paragraph ||
        $from.parentOffset !== (backward ? 0 : $from.parent.content.size)) return false;
    const boundary = backward ? $from.before() : $from.after();
    const { nodeBefore, nodeAfter } = state.doc.resolve(boundary);
    if (!nodeBefore || !nodeAfter || nodeBefore.type !== schema.nodes.paragraph ||
        nodeAfter.type !== schema.nodes.paragraph || !/[\r\n]/.test(nodeAfter.textContent)) return false;
    if (dispatch) {
      const tr = state.tr.delete(boundary - 1, boundary + 1);
      dispatch(tr.setSelection(TextSelection.create(tr.doc, boundary - 1)).scrollIntoView());
    }
    return true;
  };
}

export function latexState(
  document: Node,
  version: number,
  clientID: string | undefined,
  nodeViews?: LatexNodeViews,
) {
  const split = splitBlockAs((node, atEnd) => ({
    type: isLatexHeading(node) && atEnd ? schema.nodes.paragraph! : node.type,
  }));
  // At a block's end, insert a sibling without replacing the closing token.
  // This preserves the original block's layout, decorations and identity.
  const appendParagraph: Command = (state, dispatch) => {
    const { empty, $from } = state.selection;
    const block = $from.parent;
    if (!empty || $from.parentOffset !== block.content.size ||
        !(isLatexHeading(block) || block.type === schema.nodes.paragraph)) return false;
    const index = $from.indexAfter(-1);
    if (!$from.node(-1).canReplaceWith(index, index, schema.nodes.paragraph!)) return false;
    if (dispatch) {
      const end = $from.after();
      const tr = state.tr.insert(end, schema.nodes.paragraph!.create());
      dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView());
    }
    return true;
  };
  // An empty last line ends the list, quote or environment it is in. An included file keeps its lines.
  const leaveBlock: Command = (state, dispatch) => {
    const { $from } = state.selection;
    if ($from.depth < 2) return false;
    const around = $from.node(-1);
    const item = around.type === schema.nodes.list_item;
    const leaves = item || (around.childCount > 1 &&
      (around.type === schema.nodes.blockquote || around.type === schema.nodes.latex_container));
    return leaves && $from.indexAfter(-1) === around.childCount && liftEmptyBlock(state, dispatch);
  };
  const enter = chainCommands(splitListItem(schema.nodes.list_item!), createParagraphNear, leaveBlock, appendParagraph, split);
  const continueParagraph: Command = (state, dispatch, view) => enter(state, dispatch && (tr => {
    const from = state.selection.$from.parent;
    const { latexAlignment, open } = from.attrs;
    const next = tr.selection.$from;
    if (latexAlignment && next.parent.type === schema.nodes.paragraph && !next.parent.attrs.latexAlignment)
      tr.setNodeMarkup(next.before(), undefined, { ...next.parent.attrs, latexAlignment, open, close: releasedLineClose(from) });
    // TeX closes up an empty line, so one left behind has to be held open.
    const { nodeBefore: left, parent } = tr.doc.resolve(next.before());
    if (left && left.type === schema.nodes.paragraph && !left.childCount && !holdsLatexLine(left) &&
        !latexLetterPart(left) && parent.type !== schema.nodes.latex_contents_line)
      tr.setNodeAttribute(next.before() - left.nodeSize, 'close', blankLine + (left.attrs.close ?? ''));
    dispatch(tr);
  }), view);
  return EditorState.create({
    schema,
    doc: document,
    plugins: [
      typedSpaces(),
      latexInputRules(),
      latexNumberingPlugin(),
      latexObjectSelection(),
      latexCellSelection(),
      latexIncludeEditing(),
      notePresencePlugin(),
      noteProofreadingPlugin(),
      keymap({
        'Mod-z': undo,
        'Mod-y': redo,
        'Shift-Mod-z': redo,
        'Mod-b': toggleLatexStyle('strong'),
        'Mod-i': toggleLatexStyle('em'),
        'Mod-u': toggleLatexStyle('underline'),
        'Mod-Shift-x': toggleLatexStyle('strike'),
        'Mod-Shift-k': toggleLatexStyle('smallCaps'),
        'Mod-=': toggleLatexStyle('subscript'),
        'Mod-+': toggleLatexStyle('superscript'),
        'Mod-Shift-l': setLatexAlignment('left'),
        'Mod-Shift-e': setLatexAlignment('center'),
        'Mod-Shift-r': setLatexAlignment('right'),
        'Mod-Shift-j': setLatexAlignment('justify'),
        'Mod-m': insertLatexMath(false),
        'Shift-Mod-m': insertLatexMath(true),
        Backspace: chainCommands(undoInputRule, tableEdge(true), captionEdge(true), titleEdge(true), letterEdge(true), pageEdge(true), joinSourceParagraphs(true)),
        Delete: chainCommands(tableEdge(false), captionEdge(false), titleEdge(false), letterEdge(false), pageEdge(false), joinSourceParagraphs(false)),
        Enter: chainCommands(tableEnter(1), captionEnter, titleEnter, letterEnter, continueParagraph),
        'Shift-Enter': chainCommands(tableEnter(-1), captionEnter),
        Escape: tableEscape,
        Tab: chainCommands(tableTab(1), sinkListItem(schema.nodes.list_item!)),
        'Shift-Tab': chainCommands(tableTab(-1), liftListItem(schema.nodes.list_item!)),
        ...Object.fromEntries(
          [0, 1, 2, 3, 4, 5].map((level) => ['Mod-Alt-' + level, latexHeading(level)]),
        ),
      }),
      keymap(baseKeymap),
      history(),
      collab(clientID === undefined ? { version } : { version, clientID }),
      new Plugin({
        appendTransaction(transactions, previous, current) {
          const transaction = current.tr;
          if (transactions.some(item => item.docChanged && !inheritsFormatting(item))) {
            defineLatexLetterParts(transaction);
            addLatexFormattingPackages(transaction, previous.doc, {
              rebased: transactions.some(item => item.getMeta('rebased')),
              pasted: transactions.some(item => item.getMeta('uiEvent') === 'paste'),
            });
          }
          const { $from } = previous.selection;
          if ($from.depth && isLatexHeading($from.parent) &&
              !transactions.some(item => item.getMeta('rebased') || item.getMeta('latexSourceEdit'))) {
            const mapping = new Mapping();
            for (const item of transactions) mapping.appendMapping(item.mapping);
            const position = $from.before();
            refreshLatexHeadingContents(transaction, previous.doc, position,
              mapping.map(position, -1), mapping.map($from.after(), 1));
          }
          // Remote steps arrive already separated, source edits keep the spacing typed there, and
          // undo and redo bring back spacing exactly as it was.
          if (transactions.some(item => item.docChanged) &&
              !transactions.some(item => item.getMeta('rebased') !== undefined ||
                item.getMeta('latexSourceEdit') || isHistoryTransaction(item)))
          {
            const mapping = new Mapping();
            for (const item of transactions) mapping.appendMapping(item.mapping);
            mapping.appendMapping(transaction.mapping);
            separateLatexParagraphs(transaction, previous.doc, mapping);
            keepLatexFields(transaction, previous.doc);
          }
          syncLatexIncludes(transaction, previous.doc);
          retainDetachedLatexFiles(transaction, previous.doc);
          for (const received of transactions)
            if (isHistoryTransaction(received)) retainSharedBibliography(transaction, received);
            else if (received.getMeta('rebased')) {
              reconcileBibliographyInsertions(transaction, received);
              refreshRebasedLatexFiles(transaction, received);
            }
          return transaction.docChanged ? transaction : null;
        },
        props: {
          ...(nodeViews ? { nodeViews } : {}),
          handleDOMEvents: { mousedown: continueAfterLatexBlock },
          domParser: latexEditorDOMParser,
          ...latexClipboard(schema, (text) => parseLatex(pastedLatexText(text)).content),
          // Words from inside a table or caption leave the figure around them behind.
          transformCopied: insideText,
          clipboardTextSerializer: ({ content, openStart }) => (openStart === 1 && tabbedText(content)) ||
            serializeLatex(
              schema.topNodeType.create(
                null,
                content.firstChild?.isInline
                  ? schema.nodes.paragraph!.create(null, content)
                  // Other apps cannot follow \input, so give them the words it stands for.
                  : flattenSelectedIncludes(content),
              ),
            // The first block's separator belongs to the text above the selection.
            ).replace(/^(?:[ \t]*\r?\n)+/, ''),
        },
      }),
    ],
  });
}
