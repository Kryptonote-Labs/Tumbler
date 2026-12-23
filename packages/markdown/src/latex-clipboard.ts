import {
  DOMParser,
  DOMSerializer,
  Fragment,
  Slice,
  type DOMOutputSpec,
  type Node,
  type Schema,
  type TagParseRule,
} from 'prosemirror-model';
import { NodeSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorProps, EditorView } from 'prosemirror-view';
import { isLatexFloat } from './latex-float';
import { pasteLatexQuotes, quotedLatexSlice } from './latex-paste-quotes';
import { pasteInLatexTable, pasteLatexTables } from './latex-table-paste';
import { latexLetterPart } from './latex-letter';
import { latexAtomPasteRules, latexStructureNodes } from './latex-spec';
import { isLatexProjectPath, readLatexInclude, resolveLatexProjectPath, type LatexProject } from './latex-project';

// HTML carries its ordinary heading/list/emphasis semantics to other editors.
// Preserve the original TeX spelling as well when both sides understand it.
function withDelimiters(spec: DOMOutputSpec, before: unknown, open: unknown, close: unknown) {
  const rendered = DOMSerializer.renderSpec(document, spec);
  rendered.dom.setAttribute('data-latex-delimiters', JSON.stringify([before, open, close]));
  return rendered;
}

function readDelimiters(element: HTMLElement) {
  try {
    const values: unknown = JSON.parse(element.getAttribute('data-latex-delimiters') ?? 'null');
    if (
      Array.isArray(values) &&
      values.length === 3 &&
      values.every((value) => value === null || typeof value === 'string')
    ) {
      const [before, open, close] = values;
      return { before, open, close };
    }
  } catch {
    /* Other applications can modify clipboard HTML. */
  }
  return null;
}

/** Preserve include boundaries in a project and keep copied content readable elsewhere. */
function pasteLatexIncludes(slice: Slice, view: EditorView) {
  let includes = false;
  slice.content.descendants(node => {
    if (node.type.name === 'latex_include') includes = true;
    return !node.isTextblock && !includes;
  });
  if (!includes) return slice;
  const { doc, selection } = view.state;
  const project: LatexProject | null = doc.attrs.latexProject;
  const used = new Set(Object.keys(project?.files ?? {}));
  if (project) used.add(project.entry);
  const existing = new Set(used);
  doc.descendants((node, position) => {
    if (node.type.name === 'latex_include') {
      existing.add(node.attrs.path);
      if (position < selection.from || position + node.nodeSize > selection.to) used.add(node.attrs.path);
    }
    return !node.isTextblock;
  });
  let from = project?.entry ?? '';
  for (let index = selection.$from.depth; index > 0; index--) {
    const parent = selection.$from.node(index);
    if (parent.type.name !== 'latex_include') continue;
    from = parent.attrs.path;
    break;
  }
  function copy(fragment: Fragment, from: string): Node[] {
    const result: Node[] = [];
    fragment.forEach(node => {
      if (node.isTextblock || node.isLeaf) {
        result.push(node);
        return;
      }
      const path: string | undefined = node.type.name === 'latex_include' ? node.attrs.path : undefined;
      const reference = path === undefined ? undefined : readLatexInclude(node.attrs.open ?? '', 0);
      const name = reference?.name.endsWith('.tex') ? reference.name : reference && reference.name + '.tex';
      const root = project && name ? resolveLatexProjectPath(project.entry, name) : undefined;
      const destination = root && (root === path || existing.has(root))
        ? root
        : name && resolveLatexProjectPath(from, name);
      const retain = path !== undefined && project && !used.has(path) && destination === path;
      if (retain) {
        used.add(path);
        existing.add(path);
      }
      const children = copy(node.content, retain ? path : from);
      if (path !== undefined && !retain) {
        const first = children[0];
        if (first) children[0] = first.type.create({
          ...first.attrs,
          before: (node.attrs.before ?? '') + (first.attrs.before ?? ''),
        }, first.content, first.marks);
        result.push(...children);
      } else result.push(node.copy(Fragment.fromArray(children)));
    });
    return result;
  }
  const content = Fragment.fromArray(copy(slice.content, from));
  const max = Slice.maxOpen(content);
  return new Slice(content, Math.min(slice.openStart, max.openStart), Math.min(slice.openEnd, max.openEnd));
}

/** Paste content that ends in a figure or table and select that, so typing goes on below it. */
function pasteEndingInFloat(state: EditorState, slice: Slice): Transaction | undefined {
  if (!isLatexFloat(slice.content.lastChild)) return;
  const tr = state.tr.replaceSelection(slice);
  let float: number | undefined;
  tr.mapping.maps.at(-1)?.forEach((_from, _to, start, end) => tr.doc.nodesBetween(start, end, (node, position) => {
    if (isLatexFloat(node) && position + node.nodeSize <= end) float = position;
    return !node.isTextblock;
  }));
  return float === undefined ? tr : tr.setSelection(NodeSelection.create(tr.doc, float));
}

export function latexClipboard(schema: Schema, parseText: (text: string) => Fragment) {
  const literalPastes = new WeakSet<Node>();
  const base = DOMSerializer.fromSchema(schema);
  const nodes = { ...base.nodes };
  for (const name of latexStructureNodes) {
    nodes[name] = (node) => {
      const spec = base.nodes[name]!(node);
      const { before, open, close } = node.attrs;
      // The greeting of a letter is only that in its own place.
      return (before === null && open === null && close === null) || latexLetterPart(node)
        ? spec
        : withDelimiters(spec, before, open, close);
    };
  }
  const marks = { ...base.marks };
  for (const name of ['latex_style', 'latex_link']) {
    marks[name] = (mark, inline) => {
      const { open, close, order } = mark.attrs;
      const rendered = withDelimiters(base.marks[name]!(mark, inline), null, open, close);
      rendered.dom.setAttribute('data-latex-order', String(order));
      return rendered;
    };
  }
  // Clipboard headings from Markdown and other editors become LaTeX headings.
  const baseRules = DOMParser.fromSchema(schema).rules.map((rule) =>
    'node' in rule && rule.node === 'heading' ? { ...rule, node: 'latex_heading' } : rule,
  );
  const include: TagParseRule = {
    tag: 'div[data-latex-include][data-latex-delimiters]',
    node: 'latex_include',
    getAttrs(element) {
      const path = element.getAttribute('data-latex-include');
      const delimiters = readDelimiters(element);
      const open = delimiters?.open;
      if (!path || !isLatexProjectPath(path) || typeof open !== 'string') return false;
      const reference = readLatexInclude(open, 0);
      return reference?.end === open.length ? { ...delimiters, path } : false;
    },
  };
  const structureRules = baseRules.flatMap((rule): TagParseRule[] => {
    if (!rule.tag || !latexStructureNodes.some((name) => name === rule.node)) return [];
    return [
      {
        ...rule,
        tag: rule.tag + '[data-latex-delimiters]',
        getAttrs: (element) => {
          const delimiters = readDelimiters(element);
          const attrs = rule.getAttrs ? rule.getAttrs(element) : rule.attrs;
          return delimiters && attrs !== false ? { ...attrs, ...delimiters } : false;
        },
      },
    ];
  });
  const style: TagParseRule = {
    tag: '[data-latex-style]:not([data-latex-style=link])[data-latex-order]',
    mark: 'latex_style',
    getAttrs: (element) => {
      const delimiters = readDelimiters(element);
      const order = Number(element.getAttribute('data-latex-order'));
      if (
        typeof delimiters?.open !== 'string' ||
        typeof delimiters.close !== 'string' ||
        !Number.isSafeInteger(order)
      )
        return false;
      return {
        open: delimiters.open,
        close: delimiters.close,
        style: element.getAttribute('data-latex-style'),
        colour: element.getAttribute('data-latex-colour'),
        size: element.getAttribute('data-latex-size'),
        href: element.getAttribute('data-latex-href'),
        order,
      };
    },
  };
  return {
    clipboardTextParser: (text, _context, plain) => {
      if (!plain) return Slice.maxOpen(parseText(text));
      // Track text nodes because ProseMirror can wrap the slice before insertion.
      const paragraphs = text.split(/\r?\n/).map((line) => {
        if (!line) return schema.nodes.paragraph!.create();
        const literal = schema.text(line);
        literalPastes.add(literal);
        return schema.nodes.paragraph!.create(null, literal);
      });
      return Slice.maxOpen(Fragment.fromArray(paragraphs));
    },
    // Paste as plain text explicitly requests literal input.
    handlePaste: (view, event, slice) => {
      const text = event.clipboardData?.getData('text/plain') ?? '';
      const quoted = quotedLatexSlice(slice, literalPastes);
      const pasted = pasteInLatexTable(view.state, quoted, text) ?? pasteEndingInFloat(view.state, quoted);
      if (!pasted) return pasteLatexQuotes(view, slice, literalPastes);
      view.dispatch(pasted.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView());
      return true;
    },
    transformPasted: (slice, view) => pasteLatexTables(pasteLatexIncludes(slice, view), parseText),
    clipboardSerializer: new DOMSerializer(nodes, marks),
    clipboardParser: new DOMParser(schema, [
      ...latexAtomPasteRules,
      include,
      ...structureRules,
      { ...style, tag: '[data-latex-style=link][data-latex-order]', mark: 'latex_link' },
      style,
      ...baseRules,
    ]),
  } satisfies EditorProps;
}
