import type { Node, NodeSpec, TagParseRule } from 'prosemirror-model';
import { isLatexProjectPath, validateLatexProject } from './latex-project';

export const latexStructureNodes = [
  'paragraph',
  'heading',
  'latex_heading',
  'bullet_list',
  'ordered_list',
  'list_item',
  'blockquote',
  'latex_landscape',
  'latex_container',
  'latex_contents_line',
  'latex_include',
] as const;

export const latexBlockAttrs = {
  before: { default: null, validate: 'string|null' },
  open: { default: null, validate: 'string|null' },
  close: { default: null, validate: 'string|null' },
};

export const latexDocumentAttrs = {
  format: {
    default: 'markdown',
    validate(value: unknown) {
      if (value !== 'markdown' && value !== 'latex') throw new RangeError('Invalid text format.');
    },
  },
  prefix: { default: '', validate: 'string' },
  suffix: { default: '', validate: 'string' },
  latexProject: { default: null, validate: validateLatexProject },
};

// Existing LaTeX snapshots and collaboration steps may contain Markdown headings.
export function isLatexHeading(node: Node | null | undefined) {
  return node?.type.name === 'latex_heading' || node?.type.name === 'heading';
}

// Store source separately from the visible label. Only the LaTeX clipboard parser
// recognizes these attributes; other applications receive ordinary text and HTML.
function atomDOM(node: Node, className: string) {
  const attrs: Record<string, string> = {
    class: className,
    'data-latex-node': node.type.name,
    spellcheck: 'false',
  };
  for (const key of ['source', 'label', 'before', 'open', 'close']) {
    if (typeof node.attrs[key] === 'string') attrs['data-latex-' + key] = node.attrs[key];
  }
  if (node.attrs.urlArgument) attrs['data-latex-url-argument'] = '';
  return [node.isInline ? 'span' : 'div', attrs, node.attrs.label ?? node.attrs.source] as const;
}

export const latexNodes = {
  latex_heading: {
    group: 'block',
    content: 'inline*',
    defining: true,
    attrs: {
      ...latexBlockAttrs,
      level: {
        default: 1,
        validate(value: unknown) {
          if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 6)
            throw new RangeError('Invalid LaTeX heading level.');
        },
      },
    },
    toDOM: (node) => ['h' + node.attrs.level, { 'data-latex-heading': '' }, 0],
  },
  // Text whose source is the argument of a preamble command. It is written there, not in the body.
  // Only a container holds one, so no list or quotation can form around it.
  latex_field: {
    content: 'inline*',
    defining: true,
    attrs: { command: { validate: 'string' } },
    // Copied elsewhere, it is an ordinary paragraph.
    toDOM: () => ['p', 0],
  },
  // A figure or table around its caption, and around a table whose cells are text. The page selects
  // it as one object, and what it holds is text.
  latex_float: {
    group: 'block',
    content: '(latex_caption latex_table?) | (latex_table latex_caption)',
    atom: true,
    isolating: true,
    attrs: { ...latexBlockAttrs, open: { validate: 'string' }, close: { validate: 'string' } },
    toDOM: ({ attrs }) => ['div', { 'data-latex-float': '', 'data-latex-before': attrs.before, 'data-latex-open': attrs.open, 'data-latex-close': attrs.close }, 0],
  },
  // `open` and `close` are the caption command around the text. A caption not written yet has none.
  latex_caption: {
    content: 'inline*',
    defining: true,
    attrs: { open: latexBlockAttrs.open, close: latexBlockAttrs.close },
    toDOM: ({ attrs }) => ['p', { 'data-latex-caption': '', 'data-latex-open': attrs.open, 'data-latex-close': attrs.close }, 0],
  },
  // `open` and `close` are the source around the rows, from the column specification to the last rule.
  latex_table: {
    group: 'block',
    content: 'latex_row+',
    isolating: true,
    attrs: { ...latexBlockAttrs, open: { validate: 'string' }, close: { validate: 'string' } },
    toDOM: ({ attrs }) => ['table', { 'data-latex-table': '', 'data-latex-before': attrs.before, 'data-latex-open': attrs.open, 'data-latex-close': attrs.close }, ['tbody', 0]],
  },
  // `open` holds the rules over a row, and `close` the line break that ends it.
  latex_row: {
    content: 'latex_cell+',
    selectable: false,
    attrs: { open: { default: '\n', validate: 'string' }, close: { default: '\\\\', validate: 'string' } },
    toDOM: ({ attrs }) => ['tr', { 'data-latex-row': '', 'data-latex-open': attrs.open, 'data-latex-close': attrs.close }, 0],
  },
  // `open` and `close` hold the spacing around the words, any span, and the `&` before the next cell.
  latex_cell: {
    content: '(text | latex_inline | latex_math)*',
    isolating: true,
    selectable: false,
    attrs: { open: latexBlockAttrs.open, close: { default: '', validate: 'string' } },
    toDOM: ({ attrs }) => ['td', { 'data-latex-cell': '', 'data-latex-open': attrs.open, 'data-latex-close': attrs.close }, 0],
  },
  latex_include: {
    group: 'block',
    content: 'block+',
    defining: true,
    isolating: true,
    attrs: {
      ...latexBlockAttrs,
      path: {
        validate(value: unknown) {
          if (typeof value !== 'string' || !isLatexProjectPath(value))
            throw new RangeError('Invalid LaTeX include path.');
        },
      },
    },
    toDOM: node => ['div', { 'data-latex-include': node.attrs.path }, 0],
  },
  latex_container: {
    group: 'block',
    content: '(block | latex_field)+',
    defining: true,
    // Without a default, no edit can invent a container to hold a field it has moved.
    attrs: { ...latexBlockAttrs, open: { validate: 'string|null' } },
    toDOM: (node) => ['div', {
      class: 'latex-container',
      'data-latex-container': /^\\begin\s*\{([^}]+)\}/.exec(node.attrs.open ?? '')?.[1] ?? '',
    }, 0],
    parseDOM: [{ tag: 'div[data-latex-container]', attrs: { open: null } }],
  },
  latex_contents_line: {
    group: 'block',
    content: 'paragraph paragraph',
    defining: true,
    isolating: true,
    attrs: latexBlockAttrs,
    toDOM: () => ['div', { 'data-latex-contents-line': '' }, 0],
    parseDOM: [{ tag: 'div[data-latex-contents-line]' }],
  },
  latex_landscape: {
    group: 'block',
    content: 'block+',
    defining: true,
    attrs: latexBlockAttrs,
    toDOM: () => ['div', { class: 'latex-landscape', 'data-latex-landscape': '' }, 0],
    parseDOM: [{ tag: 'div[data-latex-landscape]' }],
  },
  latex_inline: {
    inline: true,
    group: 'inline',
    atom: true,
    attrs: {
      source: { validate: 'string' },
      label: { default: null, validate: 'string|null' },
      urlArgument: { default: false, validate: 'boolean' },
    },
    toDOM: (node) => atomDOM(node, node.attrs.label === null ? 'latex-raw' : 'latex-literal'),
    leafText: (node) => node.attrs.label ?? node.attrs.source,
  },
  latex_raw: {
    group: 'block',
    atom: true,
    attrs: { ...latexBlockAttrs, source: { validate: 'string' } },
    toDOM: (node) => atomDOM(node, 'latex-raw'),
    leafText: (node) => node.attrs.source,
  },
  latex_math: mathNode(false),
  latex_display_math: mathNode(true),
} satisfies Record<string, NodeSpec>;

function mathNode(display: boolean): NodeSpec {
  return {
    inline: !display,
    group: display ? 'block' : 'inline',
    atom: true,
    attrs: { ...latexBlockAttrs, source: { default: '', validate: 'string' } },
    toDOM: (node) => atomDOM(node, 'latex-equation'),
    leafText: (node) => node.attrs.source,
  };
}

export const latexHeadingDOMRules: TagParseRule[] = Array.from({ length: 6 }, (_, index) => ({
  tag: 'h' + (index + 1) + '[data-latex-heading]',
  node: 'latex_heading',
  attrs: { level: index + 1 },
}));

export const latexAtomPasteRules: TagParseRule[] = [...['latex_inline', 'latex_raw', 'latex_math', 'latex_display_math'].map((node) => ({
  node,
  tag: `[data-latex-node="${node}"][data-latex-source]`,
  getAttrs: (dom: HTMLElement) => ({
    source: dom.getAttribute('data-latex-source'),
    label: dom.getAttribute('data-latex-label'),
    urlArgument: dom.hasAttribute('data-latex-url-argument'),
    before: dom.getAttribute('data-latex-before'),
    open: dom.getAttribute('data-latex-open'),
    close: dom.getAttribute('data-latex-close'),
  }),
})),
...['float', 'caption', 'table', 'row', 'cell'].map((name) => ({
  node: 'latex_' + name,
  tag: `[data-latex-${name}]`,
  // A caption copied without its figure is a paragraph.
  ...(name === 'caption' && { context: 'latex_float/' }),
  ...((name === 'row' || name === 'cell') && { context: name === 'row' ? 'latex_table/' : 'latex_row/' }),
  getAttrs: (dom: HTMLElement) => ({
    ...((name === 'float' || name === 'table') && { before: dom.getAttribute('data-latex-before') }),
    open: dom.getAttribute('data-latex-open'),
    close: dom.getAttribute('data-latex-close'),
  }),
}))];
