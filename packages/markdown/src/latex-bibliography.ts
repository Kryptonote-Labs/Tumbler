import type { Node } from 'prosemirror-model';
import type { Transform } from 'prosemirror-transform';
import { serializeLatex } from './latex';
import { updateLatexBoundary, updateLatexNodeSource } from './latex-boundary-step';
import { readLatexBibliographyContents, setLatexBibliographyContents } from './latex-contents';
import { readLatexPackages } from './latex-preamble';
import { latexEffectivePrefix } from './latex-project';
import { environmentAt, groupAt, latexCommands, latexUrlArgument, whitespaceEnd } from './latex-syntax';

/** One BibTeX entry. Field values are kept as written, without their outer braces. */
export type BibEntry = { type: string; key: string; fields: Record<string, string> };

/** A bibliography database written into the preamble with `filecontents*`. */
export type LatexBibliographyDatabase = {
  /** The file name the environment writes, such as `references.bib`. */
  name: string;
  /** The whole environment, and the database text inside it. */
  span: { from: number; to: number };
  content: { from: number; to: number };
  entries: BibEntry[];
};

/** Read BibTeX entries. Comments, `@string` and `@preamble` blocks are skipped. */
export function parseBibtex(text: string): BibEntry[] {
  return bibtexSpans(text).map(({ entry }) => entry);
}

/** An entry delimiter is active only outside braced and quoted field values. */
function bibEntryGroup(text: string, open: number) {
  const close = text[open] === '(' ? ')' : '}';
  let depth = 0;
  let quoted = false;
  for (let at = open + 1; at < text.length; at++) {
    const token = text[at];
    if (token === '\\') at++;
    else if (token === '{') depth++;
    else if (token === '}' && depth) depth--;
    else if (!depth && token === '"') quoted = !quoted;
    else if (!depth && !quoted && token === close) return { from: open + 1, to: at, end: at + 1 };
  }
}

function bibtexSpans(text: string) {
  const entries: { entry: BibEntry; from: number; to: number; values: Record<string, string> }[] = [];
  const start = /@([A-Za-z]+)\s*([{(])/g;
  for (let match = start.exec(text); match; match = start.exec(text)) {
    const type = match[1]!.toLowerCase();
    const open = match.index + match[0].length - 1;
    const group = bibEntryGroup(text, open);
    if (!group) break;
    start.lastIndex = group.end;
    if (type === 'comment' || type === 'string' || type === 'preamble') continue;
    const body = text.slice(group.from, group.to);
    const comma = body.indexOf(',');
    const key = (comma < 0 ? body : body.slice(0, comma)).trim();
    if (!key) continue;
    const values: Record<string, string> = {};
    entries.push({
      entry: { type, key, fields: comma < 0 ? {} : bibFields(body.slice(comma + 1), values) },
      values,
      from: match.index,
      to: group.end,
    });
  }
  return entries;
}

function bibFields(body: string, values: Record<string, string>) {
  const fields: Record<string, string> = {};
  let position = 0;
  while (position < body.length) {
    const name = /\s*,?\s*([A-Za-z][\w-]*)\s*=\s*/y;
    name.lastIndex = position;
    const match = name.exec(body);
    if (!match) break;
    position = name.lastIndex;
    const valueStart = position;
    let value = '';
    // A value is a braced group, a quoted string, or a bare number or macro, joined with #.
    for (;;) {
      position = whitespaceEnd(body, position);
      const character = body[position];
      if (character === '{') {
        const group = groupAt(body, position);
        if (!group) return fields;
        value += body.slice(group.from, group.to);
        position = group.end;
      } else if (character === '"') {
        let end = position + 1;
        let depth = 0;
        for (; end < body.length; end++) {
          if (body[end] === '\\') end++;
          else if (body[end] === '{') depth++;
          else if (body[end] === '}') depth--;
          else if (body[end] === '"' && depth === 0) break;
        }
        value += body.slice(position + 1, end);
        position = end + 1;
      } else {
        const bare = /[^\s,#}]+/y;
        bare.lastIndex = position;
        const word = bare.exec(body);
        if (!word) break;
        value += word[0];
        position = bare.lastIndex;
      }
      position = whitespaceEnd(body, position);
      if (body[position] !== '#') break;
      position++;
    }
    const field = match[1]!.toLowerCase();
    fields[field] = value.replace(/\s+/g, ' ').trim();
    values[field] = body.slice(valueStart, position).trim();
  }
  return fields;
}

/** Write an entry as BibTeX, one field per line. */
export function writeBibEntry(entry: BibEntry) {
  return formatBibEntry(entry);
}

function formatBibEntry(entry: BibEntry, original?: { entry: BibEntry; values: Record<string, string> }) {
  const fields = Object.entries(entry.fields).filter(([, value]) => value.trim());
  const lines = fields.map(([name, value]) => {
    const existing = original?.entry.fields[name] === value ? original.values[name] : undefined;
    return '  ' + name + ' = ' + (existing ?? '{' + value.trim() + '}');
  });
  return '@' + entry.type + '{' + entry.key +
    (lines.length ? ',\n' + lines.join(',\n') + '\n' : '\n') + '}';
}

const databaseStart = /\\begin\s*\{filecontents\*?\}/g;

/** The `filecontents` BibTeX databases in a preamble, in order. */
export function latexBibliographyDatabases(prefix: string): LatexBibliographyDatabase[] {
  const found: LatexBibliographyDatabase[] = [];
  databaseStart.lastIndex = 0;
  for (let match = databaseStart.exec(prefix); match; match = databaseStart.exec(prefix)) {
    if (/(?:^|[^\\])%[^\n]*$/.test(prefix.slice(prefix.lastIndexOf('\n', match.index) + 1, match.index))) continue;
    const environment = environmentAt(prefix, match.index);
    if (!environment) continue;
    let position = whitespaceEnd(prefix, environment.from);
    position = groupAt(prefix, position, '[', ']')?.end ?? environment.from;
    const nameGroup = groupAt(prefix, whitespaceEnd(prefix, position));
    if (!nameGroup) continue;
    const name = prefix.slice(nameGroup.from, nameGroup.to).trim();
    if (!/\.bib$/i.test(name)) continue;
    const from = nameGroup.end + Number(prefix[nameGroup.end] === '\n');
    found.push({
      name,
      span: { from: match.index, to: environment.end },
      content: { from, to: environment.to },
      entries: parseBibtex(prefix.slice(from, environment.to)),
    });
    databaseStart.lastIndex = environment.end;
  }
  return found;
}

/**
 * Replace the entries of the named database, or add one before `\begin{document}`. The
 * environment overwrites the file on every run, so the source stays the only copy.
 */
export function setLatexBibliographyEntries(
  prefix: string,
  name: string,
  entries: BibEntry[],
  rename?: { from: string; to: string },
) {
  const text = entries.map(writeBibEntry).join('\n\n') + '\n';
  const database = latexBibliographyDatabases(prefix).find((entry) => entry.name === name);
  if (database) {
    const original = prefix.slice(database.content.from, database.content.to);
    const pending = new Map(entries.map((entry) => [entry.key, entry]));
    let changed = original;
    for (const current of bibtexSpans(original).reverse()) {
      const { entry, from, to } = current;
      const key = rename?.from === entry.key ? rename.to : entry.key;
      const next = pending.get(key);
      pending.delete(key);
      if (!next) changed = changed.slice(0, from) + changed.slice(to);
      else if (JSON.stringify(entry) !== JSON.stringify(next)) {
        changed = changed.slice(0, from) + formatBibEntry(next, current) + changed.slice(to);
      }
    }
    if (pending.size) changed += '\n' + Array.from(pending.values(), writeBibEntry).join('\n\n') + '\n';
    return prefix.slice(0, database.content.from) + changed + prefix.slice(database.content.to);
  }
  const block = '\\begin{filecontents*}[overwrite]{' + name + '}\n' + text + '\\end{filecontents*}\n';
  const begin = /^[ \t]*\\begin\s*\{document\}/m.exec(prefix);
  if (!begin) throw new RangeError('This file has no preamble.');
  return prefix.slice(0, begin.index) + block + prefix.slice(begin.index);
}

/** The `\bibliography` files and `\bibliographystyle` of a body, as `.bib` names. */
export function latexBibliographyFiles(source: string) {
  const files: string[] = [];
  let style: string | undefined;
  for (const { name, end } of latexCommands(source, { nested: true })) {
    if (name !== 'bibliography' && name !== 'bibliographystyle' && name !== 'addbibresource') continue;
    const at = whitespaceEnd(source, end);
    const option = name === 'addbibresource' ? groupAt(source, at, '[', ']') : undefined;
    const group = groupAt(source, whitespaceEnd(source, option?.end ?? at));
    if (!group) continue;
    const value = source.slice(group.from, group.to);
    if (name === 'bibliographystyle') style = value.trim();
    else
      for (const part of value.split(','))
        if (part.trim()) files.push(part.trim().replace(/(?:\.bib)?$/i, '.bib'));
  }
  return { files, style };
}

export type LatexBibliographyItem = { key: string; label: string; source: string };

/** Read the top-level authored entries in a standard thebibliography environment. */
export function readLatexBibliography(source: string) {
  const start = whitespaceEnd(source, 0);
  if (!/^\\begin\s*\{thebibliography\}/.test(source.slice(start))) return;
  const environment = environmentAt(source, start);
  if (!environment || source.slice(environment.end).trim()) return;
  const widest = groupAt(source, whitespaceEnd(source, environment.from));
  if (!widest || widest.end > environment.to) return;
  const body = source.slice(widest.end, environment.to);
  const entries: LatexBibliographyItem[] = [];
  let previous: { item: LatexBibliographyItem; start: number } | undefined;
  for (const command of latexCommands(body)) {
    if (command.name !== 'bibitem') continue;
    if (previous) previous.item.source = body.slice(previous.start, command.start).trim();
    const argument = whitespaceEnd(body, command.end);
    const label = groupAt(body, argument, '[', ']');
    const key = groupAt(body, whitespaceEnd(body, label?.end ?? argument));
    if (!key) return;
    const item = {
      key: body.slice(key.from, key.to).trim(),
      label: label ? body.slice(label.from, label.to) : String(entries.length + 1),
      source: '',
    };
    entries.push(item);
    previous = { item, start: key.end };
  }
  if (!previous) return;
  previous.item.source = body.slice(previous.start).trim();
  return { widestLabel: source.slice(widest.from, widest.to), entries };
}

const citationCommand = /^(?:nocite|[cC]ite[a-zA-Z]*|(?:[pP]aren|[tT]ext|[aA]uto|[fF]oot|[sS]mart|[sS]uper)cites?|footcitetexts?|(?:foot)?fullcite)$/;
/** Commands of biblatex that take a list of sources, each with notes of its own. */
const severalSources = /^(?:[cC]ites|(?:[pP]aren|[tT]ext|[aA]uto|[fF]oot|[sS]mart|[sS]uper)cites|footcitetexts)$/;

/** Key spans leave citation style, stars and both optional notes intact during edits. */
export function* latexCitationArguments(source: string) {
  for (const command of latexCommands(source, {
    nested: true,
    skip: ({ name, end }) =>
      name === 'url' || name === 'href' ? latexUrlArgument(source, end)?.end : undefined,
  })) {
    if (!citationCommand.test(command.name)) continue;
    const several = severalSources.test(command.name);
    let at = whitespaceEnd(source, command.end + Number(source[command.end] === '*'));
    const skip = (open: string, close: string) => {
      for (let index = 0; index < 2; index++) {
        const note = groupAt(source, at, open, close);
        if (!note) break;
        at = whitespaceEnd(source, note.end);
      }
    };
    if (several) skip('(', ')');
    do {
      skip('[', ']');
      const group = groupAt(source, at);
      if (!group || /[{}]/.test(source.slice(group.from, group.to))) break;
      yield { ...group, start: command.start };
      at = whitespaceEnd(source, group.end);
    } while (several && (source[at] === '[' || source[at] === '{'));
  }
}

export function latexCitationKeys(source: string) {
  const keys: string[] = [];
  for (const group of latexCitationArguments(source))
    for (const part of source.slice(group.from, group.to).split(',')) if (part.trim()) keys.push(part.trim());
  return keys;
}

/**
 * Citation numbers in the order of first citation, as `unsrt` and `ieeetr` print them. Other
 * styles sort their lists, so they get no numbers rather than guessed ones.
 */
export function latexCitationNumbers(document: Node, style: string | undefined, known?: ReadonlyMap<string, unknown>) {
  if (style !== 'unsrt' && style !== 'ieeetr' && style !== 'unsrtnat') return;
  if (style === 'unsrtnat') {
    const natbib = readLatexPackages(latexEffectivePrefix(document)).find(item => item.name === 'natbib');
    const mode = natbib?.options.findLast(option => ['authoryear', 'numbers', 'super'].includes(option));
    if (natbib && (!mode || mode === 'authoryear')) return;
  }
  const numbers = new Map<string, number>();
  document.descendants((node) => {
    if (node.type.name !== 'latex_inline') return true;
    for (const key of latexCitationKeys(String(node.attrs.source)))
      if ((!known || known.has(key)) && !numbers.has(key)) numbers.set(key, numbers.size + 1);
    return false;
  });
  return numbers;
}

/** A short "Author Year" name for an entry, for lists and unnumbered citations. */
export function bibEntryName(entry: BibEntry) {
  const source = entry.fields.author ?? entry.fields.editor ?? '';
  const authors: string[] = [];
  let from = 0;
  const separator = /\s+and\s+/iy;
  for (let at = 0; at <= source.length; at++) {
    if (source[at] === '{') {
      at = (groupAt(source, at)?.end ?? source.length) - 1;
      continue;
    }
    separator.lastIndex = at;
    if (at < source.length && !separator.test(source)) continue;
    const name = source.slice(from, at).trim();
    const value = name.replace(/[{}]/g, '').trim();
    const family = groupAt(name, 0)?.end === name.length
      ? value : value.includes(',') ? value.split(',')[0]!.trim() : value.split(/\s+/).at(-1);
    if (family) authors.push(family);
    if (at === source.length) break;
    from = separator.lastIndex;
    at = from - 1;
  }
  const people =
    authors.length > 2 ? authors[0] + ' et al.' : authors.join(' and ');
  const year = entry.fields.year ?? '';
  return [people, year].filter(Boolean).join(' ') || entry.key;
}


/** A body block that prints a bibliography heading and its entries. */
export function isLatexBibliographyBlock(source: string) {
  return /^\s*(?:\\bibliographystyle\s*\{[^{}]*\}\s*)?(?:\\bibliography\s*\{|\\printbibliography\b|\\begin\s*\{thebibliography\})/.test(source);
}

/**
 * Name a database in the document's `\bibliography`, adding the bibliography at the end of the
 * body when there is none.
 */
export function addLatexBibliographyDatabase(tr: Transform, name: string) {
  const raw = tr.doc.type.schema.nodes.latex_raw!;
  const source = serializeLatex(tr.doc);
  const { files, style } = latexBibliographyFiles(source);
  const file = name + '.bib';
  const empty = emptyLatexBibliographyPosition(tr.doc);
  const prefix = String(tr.doc.attrs.prefix);
  if (/\\addbibresource\b|\\usepackage\s*(?:\[[^\]]*\]\s*)?\{biblatex\}/.test(prefix)) {
    if (!files.includes(file)) {
      const begin = /\\begin\s*\{document\}\s*$/.exec(prefix);
      if (!begin) throw new Error('Add a document preamble before adding a bibliography.');
      updateLatexBoundary(
        tr,
        'prefix',
        prefix.slice(0, begin.index) + '\\addbibresource{' + file + '}\n' + prefix.slice(begin.index),
      );
    }
    if (empty !== undefined) {
      const { included } = readLatexBibliographyContents(tr.doc);
      if (included) setLatexBibliographyContents(tr, false);
      updateLatexNodeSource(tr, empty, included ? '\\printbibliography[heading=bibintoc]' : '\\printbibliography');
    } else if (!/\\printbibliography\b/.test(source))
      tr.insert(
        tr.doc.content.size,
        raw.create({ before: '\n\n', source: '\\printbibliography' }),
      );
    return;
  }
  if (files.includes(file)) return;
  let added = false;
  if (files.length) {
    tr.doc.descendants((node, position) => {
      const source = node.attrs.source;
      if (added || typeof source !== 'string') return true;
      const command = Array.from(latexCommands(source)).find(item => item.name === 'bibliography');
      const group = command && groupAt(source, whitespaceEnd(source, command.end));
      if (!group) return true;
      const updated = source.slice(0, group.to) + ',' + name + source.slice(group.to);
      updateLatexNodeSource(tr, position, updated);
      added = updated !== source;
      return false;
    });
  }
  if (added) return;
  const command = (style ? '' : '\\bibliographystyle{unsrt}\n') + '\\bibliography{' + name + '}';
  if (empty !== undefined) {
    updateLatexNodeSource(tr, empty, command + '\n' + bibliographyFallback);
    return;
  }
  tr.insert(
    tr.doc.content.size,
    raw.create({
      before: '\n\n',
      source: command,
    }),
  );
}

const emptyBibliography = '\\begin{thebibliography}{9}\n\\end{thebibliography}';
const bibliographyFallback = '\\IfFileExists{\\jobname.bbl}{}{\\begin{thebibliography}{9}\\end{thebibliography}}';

/** Keep the empty-heading fallback with the BibTeX command it accompanies. */
export function latexBibliographyFallbackEnd(source: string, from: number) {
  const start = whitespaceEnd(source, from);
  if (source.startsWith(bibliographyFallback, start)) return start + bibliographyFallback.length;
  return from;
}

export function isEmptyLatexBibliography(source: string) {
  return /^\s*\\begin\{thebibliography\}\{9\}\s*\\end\{thebibliography\}\s*$/.test(source);
}

/** Find a standalone bibliography with no items or other authored content. */
function emptyLatexBibliographyPosition(document: Node) {
  let found: number | undefined;
  document.forEach((node, position) => {
    if (found === undefined && node.type.name === 'latex_raw' && isEmptyLatexBibliography(String(node.attrs.source)))
      found = position;
  });
  return found;
}

/** Reserve a bibliography heading before a database or references are available. */
export function insertEmptyLatexBibliography(tr: Transform) {
  let present = false;
  tr.doc.descendants(node => {
    if (node.type.name === 'latex_raw' && isLatexBibliographyBlock(String(node.attrs.source))) present = true;
    return !present && !node.isTextblock;
  });
  if (present) return;
  tr.insert(tr.doc.content.size, tr.doc.type.schema.nodes.latex_raw!.create({
    before: '\n\n', source: emptyBibliography,
  }));
}
