import type { Transaction } from 'prosemirror-state';
import { serializeLatex } from './latex';
import { LatexBoundaryStep, updateLatexNodeSource } from './latex-boundary-step';
import { ReplaceStep, type Transform } from 'prosemirror-transform';
import {
  addLatexBibliographyDatabase,
  isEmptyLatexBibliography,
  isLatexBibliographyBlock,
  latexBibliographyDatabases,
  latexBibliographyFallbackEnd,
  latexBibliographyFiles,
  latexCitationArguments,
  setLatexBibliographyEntries,
  type BibEntry,
} from './latex-bibliography';
import { groupAt, latexCommands, whitespaceEnd } from './latex-syntax';

/** Preserve fields edited by just one author, including fields removed in the form. */
export function mergeBibEntry(base: BibEntry, local: BibEntry, current: BibEntry): BibEntry | undefined {
  const choose = (before: string | undefined, next: string | undefined, remote: string | undefined) =>
    before === remote ? next : before === next || next === remote ? remote : null;
  const type = choose(base.type, local.type, current.type);
  const key = choose(base.key, local.key, current.key);
  if (!type || !key) return;
  const fields: Record<string, string> = {};
  for (const name of new Set([...Object.keys(current.fields), ...Object.keys(local.fields)])) {
    const value = choose(base.fields[name], local.fields[name], current.fields[name]);
    if (value === null) return;
    if (value !== undefined) fields[name] = value;
  }
  return { type, key, fields };
}

function removedDatabase(base: string, value: string) {
  if (value.length >= base.length || !/^[ \t]*\\begin\s*\{document\}/m.test(value)) return;
  const kept = latexBibliographyDatabases(value);
  return latexBibliographyDatabases(base).find(db =>
    !kept.some(item => item.name === db.name) && setLatexBibliographyEntries(value, db.name, db.entries) === base);
}

/** Undo of a first insertion also undoes the list. Other authors may now depend on it. */
export function retainSharedBibliography(tr: Transaction, history: Transaction) {
  for (const step of history.steps) {
    if (!(step instanceof LatexBoundaryStep) || step.boundary !== 'prefix') continue;
    if (!removedDatabase(step.base, step.value)) continue;
    const previous = latexBibliographyFiles(serializeLatex(history.before)).files;
    const databases = latexBibliographyDatabases(tr.doc.attrs.prefix);
    for (const file of previous)
      if (databases.some(db => db.name === file && db.entries.length))
        addLatexBibliographyDatabase(tr, file.slice(0, -4));
    return;
  }
}

// Only replay edits produced by the database writer. Hand-written changes to comments,
// macros or surrounding LaTeX must still go through the ordinary source merge.
export function mergeBibliographyEntries(base: string, value: string, current: string) {
  // Two first additions can also register the same BibLaTeX resource.
  if (value.includes('\\addbibresource') && current.includes('\\addbibresource')) {
    const begin = /\\begin\s*\{document\}\s*$/.exec(base);
    if (begin && latexBibliographyFiles(current).files.some(file =>
      value === base.slice(0, begin.index) + '\\addbibresource{' + file + '}\n' + base.slice(begin.index))) return current;
  }
  const removed = removedDatabase(base, value);
  if (removed) {
    const target = latexBibliographyDatabases(current).find(item => item.name === removed.name);
    if (!target) return current;
    const entries = target.entries.filter(entry => !removed.entries.some(old =>
      old.key === entry.key && JSON.stringify(old) === JSON.stringify(entry)));
    if (entries.length || current.slice(target.span.from, target.span.to) !== base.slice(removed.span.from, removed.span.to))
      return setLatexBibliographyEntries(current, target.name, entries);
    return current.slice(0, target.span.from) + current.slice(target.span.to).replace(/^\n/, '');
  }
  const before = latexBibliographyDatabases(base);
  for (const db of latexBibliographyDatabases(value)) {
    const prior = before.find(item => item.name === db.name);
    const previous = new Map(prior?.entries.map(entry => [entry.key, entry]));
    const next = new Map(db.entries.map(entry => [entry.key, entry]));
    const changed = [...new Set([...previous.keys(), ...next.keys()])].filter(
      key => JSON.stringify(previous.get(key)) !== JSON.stringify(next.get(key)),
    );
    if (!changed.length || previous.size !== (prior?.entries.length ?? 0) || next.size !== db.entries.length) continue;
    if (!prior && !/^[ \t]*\\begin\s*\{document\}/m.test(base)) continue;
    if (setLatexBibliographyEntries(base, db.name, db.entries) !== value) continue;
    const databases = latexBibliographyDatabases(current);
    const target = databases.find(item => item.name === db.name);
    if (!target && (prior || !/^[ \t]*\\begin\s*\{document\}/m.test(current))) return null;
    const entries = new Map(target?.entries.map(entry => [entry.key, entry]));
    if (entries.size !== (target?.entries.length ?? 0)) return null;
    for (const key of changed) {
      const old = previous.get(key);
      const local = next.get(key);
      const remote = entries.get(key);
      if (JSON.stringify(remote) === JSON.stringify(local)) continue;
      if (!old && databases.some(item => item.entries.some(entry => entry.key === key))) return null;
      if (old && local && remote) {
        const merged = mergeBibEntry(old, local, remote);
        if (!merged) return null;
        entries.set(key, merged);
      } else if (JSON.stringify(old) !== JSON.stringify(remote)) return null;
      else if (local) entries.set(key, local);
      else entries.delete(key);
    }
    return setLatexBibliographyEntries(current, db.name, [...entries.values()]);
  }
}

function bibliographyGroup(source: string) {
  const command = Array.from(latexCommands(source)).find(item => item.name === 'bibliography');
  return command && groupAt(source, whitespaceEnd(source, command.end));
}

/** Two authors can both fill the empty heading or append a database to the same list. */
export function mergeBibliographyFiles(base: string, value: string, current: string) {
  const from = bibliographyGroup(base);
  const to = bibliographyGroup(value);
  const target = bibliographyGroup(current);
  // Undo a generated heading after a collaborator has extended its file list.
  if (from && target && !to && isEmptyLatexBibliography(value) &&
      latexBibliographyFallbackEnd(base, from.end) === base.length) {
    const original = base.slice(from.from, from.to);
    const list = current.slice(target.from, target.to);
    if (list.startsWith(original + ','))
      return current.slice(0, target.from) + list.slice(original.length + 1) + current.slice(target.to);
  }
  if (!to || !target) return;
  const list = value.slice(to.from, to.to);
  let name = list;
  if (from) {
    const previous = base.slice(from.from, from.to);
    if (!list.startsWith(previous + ',') || value !== base.slice(0, from.from) + list + base.slice(from.to)) return;
    name = list.slice(previous.length + 1);
  } else {
    if (!isEmptyLatexBibliography(base) || latexBibliographyFallbackEnd(value, to.end) !== value.length) return;
    const prefix = value.slice(0, to.from);
    if (prefix !== '\\bibliography{' && prefix !== '\\bibliographystyle{unsrt}\n\\bibliography{') return;
  }
  if (!name || name.includes(',')) return;
  const files = current.slice(target.from, target.to).split(',').map(item => item.trim());
  if (files.includes(name)) return current;
  return current.slice(0, target.to) + ',' + name + current.slice(target.to);
}

// Only union additions. A change to the original keys or notes needs the normal merge.
export function mergeCitationAdditions(base: string, value: string, current: string) {
  const group = latexCitationArguments(base).next().value;
  if (!group || group.start !== 0 || group.end !== base.length) return;
  const prefix = base.slice(0, group.to) + ',';
  if (!value.startsWith(prefix) || !current.startsWith(prefix)) return;
  const additions = (source: string) => source.slice(prefix.length, -1).split(',');
  const keys = [...new Set([...additions(current), ...additions(value)])];
  if (!value.endsWith('}') || !current.endsWith('}') || keys.some(key => !/^[\w:.+/-]+$/.test(key))) return;
  return prefix + keys.join(',') + '}';
}

/** Concurrent first sources each insert a list. Keep the committed one in place and
 * direct the replayed insertion's database there, so undo only removes our edits. */
export function reconcileBibliographyInsertions(tr: Transform, received: Transaction) {
  for (let i = 0; i < received.steps.length; i++) {
    const step = received.steps[i]!;
    if (!(step instanceof ReplaceStep) || step.from !== step.to || step.slice.content.childCount !== 1) continue;
    const node = step.slice.content.firstChild!;
    if (node.type.name !== 'latex_raw') continue;
    const mirror = received.mapping.getMirror(i);
    if (mirror === undefined || mirror >= i) continue;
    const source = String(node.attrs.source);
    const database = /^(?:\\bibliographystyle\{unsrt\}\n)?\\bibliography\{([^,{}]+)\}$/.exec(source)?.[1];
    if (!database && !isEmptyLatexBibliography(source) && source !== '\\printbibliography') continue;
    const hasList = (doc: Transform['doc']) => doc.children.some(other =>
      other.type.name === 'latex_raw' && isLatexBibliographyBlock(String(other.attrs.source)));
    if (hasList(received.docs[mirror + 1]!) || !hasList(received.docs[i]!)) continue;
    const mapped = received.mapping.slice(i + 1).mapResult(step.from);
    if (mapped.deletedAfter) continue;
    const at = tr.mapping.map(mapped.pos);
    if (!tr.doc.nodeAt(at)?.eq(node)) continue;
    tr.delete(at, at + node.nodeSize);
    if (database) addLatexBibliographyDatabase(tr, database);
  }

  // A style selected before the first source lives in the preamble. If the first
  // source arrived concurrently its generated numeric default must yield to that style.
  const undone: number = received.getMeta('rebased');
  const base = received.docs[undone]!;
  const prefix = String(tr.doc.attrs.prefix);
  if (!prefix.includes('\\bibliographystyle') || prefix === base.attrs.prefix ||
      latexBibliographyFiles(base.attrs.prefix).style || !latexBibliographyFiles(prefix).style) return;
  const automatic = '\\bibliographystyle{unsrt}\n';
  const generated = (source: unknown) => {
    if (typeof source !== 'string' || !source.startsWith(automatic + '\\bibliography{')) return false;
    const group = bibliographyGroup(source);
    return group && latexBibliographyFallbackEnd(source, group.end) === source.length;
  };
  if (base.children.some(node => generated(node.attrs.source))) return;
  tr.doc.forEach((node, at) => {
    if (node.type.name === 'latex_raw' && generated(node.attrs.source))
      updateLatexNodeSource(tr, at, node.attrs.source.slice(automatic.length));
  });
}
