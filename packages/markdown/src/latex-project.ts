import type { Node } from 'prosemirror-model';
import { commandEnd, documentBody, groupAt, latexCommands, whitespaceEnd } from './latex-syntax';

export type LatexProject = { entry: string; files: Record<string, string> };

export function isLatexProjectPath(path: string) {
  return !/[\\\u0000-\u001f\u007f]/.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..');
}

export function validateLatexProject(value: unknown) {
  if (value === null) return;
  if (!value || typeof value !== 'object' || !('entry' in value) ||
    typeof value.entry !== 'string' || !isLatexProjectPath(value.entry) ||
    !('files' in value) || !value.files || typeof value.files !== 'object' || Array.isArray(value.files) ||
    Object.entries(value.files).some(([path, text]) => !isLatexProjectPath(path) || typeof text !== 'string'))
    throw new RangeError('Invalid LaTeX project sources.');
}

export function latexProjectEntry(files: ReadonlyMap<string, string>, declared?: ReadonlySet<string>) {
  const roots = [...files].filter(([path, text]) => /\.tex$/i.test(path) && !!documentBody(text)).map(([path]) => path);
  if (roots.length === 1) return roots[0];
  const selected = roots.filter(path => declared?.has(path));
  if (selected.length === 1) return selected[0];
  const conventional = roots.filter(path => /(?:^|\/)main\.tex$/i.test(path));
  // A ZIP may wrap the project in a folder and contain nested backup copies.
  const depth = (path: string) => path.split('/').length;
  conventional.sort((a, b) => depth(a) - depth(b));
  const [first, second] = conventional;
  if (first && (!second || depth(first) < depth(second))) return first;
  if (second)
    throw new RangeError('This archive has multiple main.tex files at the same level. Upload just one project.');
  throw new RangeError(roots.length
    ? 'This archive has multiple main LaTeX files. Name the intended entry main.tex.'
    : 'This archive has no complete LaTeX document.');
}

export function resolveLatexProjectPath(from: string, path: string) {
  if (path.startsWith('/') || /[\\\u0000-\u001f\u007f]/.test(path)) return;
  const directory = from.slice(0, Math.max(0, from.lastIndexOf('/')));
  const parts = directory ? directory.split('/') : [];
  for (const part of path.split('/')) {
    if (part === '..') {
      if (!parts.length) return;
      parts.pop();
    } else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

export function latexProjectFile(
  files: ReadonlyMap<string, string>,
  entry: string,
  from: string,
  name: string,
  extension: string,
) {
  // Like \input, a name with another extension is tried as written too (`\input{lab.sty}`).
  const names = name.endsWith(extension)
    ? [name]
    : /\.\w+$/.test(name) ? [name + extension, name] : [name + extension];
  for (const candidate of names)
    for (const source of [entry, from]) {
      const path = resolveLatexProjectPath(source, candidate);
      if (path && files.has(path)) return path;
    }
}

export function readLatexInclude(source: string, start: number) {
  const end = commandEnd(source, start);
  const command = source.slice(start, end);
  if (command !== '\\input' && command !== '\\include') return;
  const at = whitespaceEnd(source, end);
  const group = groupAt(source, at);
  if (!group) {
    if (command !== '\\input') return;
    const name = /^[^\s{}\\%#"]+(?=\s|%|$)/.exec(source.slice(at))?.[0];
    if (name) return { name, end: at + name.length, command };
    return;
  }
  const name = source.slice(group.from, group.to).trim();
  if (name && !/[{}\\%#]/.test(name)) return { name, end: group.end, command };
}

/** Source kept as written, with the project files it inputs read into it. */
export function resolveLatexIncludes(document: Node, position: number, source: string) {
  const project: LatexProject | null = document.attrs.latexProject ?? null;
  if (!project || !/\\(?:input|include)\b/.test(source)) return source;
  const files = new Map(Object.entries(project.files));
  const $position = document.resolve(position);
  let from = project.entry;
  for (let depth = 1; depth <= $position.depth; depth++) {
    const node = $position.node(depth);
    if (node.type.name === 'latex_include') from = node.attrs.path;
  }
  const active = new Set<string>();
  function expand(source: string, from: string): string {
    let output = '';
    let cursor = 0;
    for (const { start } of latexCommands(source, { nested: true })) {
      if (start < cursor) continue;
      const include = readLatexInclude(source, start);
      const path = include && latexProjectFile(files, project!.entry, from, include.name, '.tex');
      if (!path || active.has(path)) continue;
      active.add(path);
      output += source.slice(cursor, start) + expand(files.get(path)!, path);
      active.delete(path);
      cursor = include.end;
    }
    return output + source.slice(cursor);
  }
  return expand(source, from);
}

/** Interpret literal definitions in local preamble files without evaluating arbitrary TeX. */
export function resolveLatexProjectPrefix(
  prefix: string,
  entry: string,
  files: ReadonlyMap<string, string>,
) {
  const active = new Set<string>([entry]);
  function expand(source: string, from: string, inheritedOptions?: string) {
    let output = '';
    let cursor = 0;
    for (const { name, start, end } of latexCommands(source)) {
      if (start < cursor) continue;
      const isClass = name === 'documentclass' || name === 'LoadClass' || name === 'LoadClassWithOptions';
      const isPackage = name === 'usepackage' || name === 'RequirePackage' || name === 'RequirePackageWithOptions';
      if (!isClass && !isPackage && name !== 'input' && name !== 'include' && name !== 'endinput') continue;
      if (name === 'endinput') return output + source.slice(cursor, start);
      const first = whitespaceEnd(source, end);
      const option = groupAt(source, first, '[', ']');
      const input = name === 'input' && readLatexInclude(source, start);
      const arg = input
        ? { from: first, to: input.end, end: input.end }
        : groupAt(source, whitespaceEnd(source, option?.end ?? first));
      if (!arg) continue;
      output += source.slice(cursor, start);
      const settings = option
        ? source.slice(option.from, option.to)
        : name.endsWith('WithOptions') ? inheritedOptions : undefined;
      const extension = isClass ? '.cls' : isPackage ? '.sty' : '.tex';
      const argument = input ? input.name : source.slice(arg.from, arg.to);
      for (const specifier of isPackage ? argument.split(',') : [argument]) {
        const filename = specifier.trim();
        // A braced input may name a style or an extensionless file explicitly.
        const path = latexProjectFile(files, entry, from, filename, extension) ??
          (name === 'input' ? latexProjectFile(files, entry, from, filename, '') : undefined);
        if (path && !active.has(path)) {
          active.add(path);
          output += '\n' + expand(files.get(path)!, path, name === 'input' || name === 'include' ? inheritedOptions : settings) + '\n';
          active.delete(path);
        } else if (!path) {
          const command = isClass ? 'documentclass' : isPackage ? 'usepackage' : name;
          output += '\\' + command + (settings === undefined ? '' : '[' + settings + ']') + '{' + specifier + '}\n';
        }
      }
      cursor = arg.end;
    }
    return output + source.slice(cursor);
  }
  return expand(prefix, entry);
}

const effective = new WeakMap<LatexProject, { authored: string; resolved: string }>();

export function latexEffectivePrefix(document: Node) {
  const prefix = String(document.attrs.prefix ?? '');
  const project: LatexProject | null = document.attrs.latexProject ?? null;
  if (!project) return prefix;
  const cached = effective.get(project);
  if (cached?.authored === prefix) return cached.resolved;
  const resolved = resolveLatexProjectPrefix(prefix, project.entry, new Map(Object.entries(project.files)));
  effective.set(project, { authored: prefix, resolved });
  return resolved;
}
