import { latexLength } from './latex-lengths';
import { commandEnd, groupAt, latexCommands, whitespaceEnd } from "./latex-syntax";

const counterNames = ["arabic", "alph", "Alph", "roman", "Roman"] as const;
const counters = new Set<string>(counterNames);
type Counter = (typeof counterNames)[number];
type Label = { before: string; counter: Counter; after: string; bold?: true };

/** An enumitem label expressible as ordinary text around the current item's counter. */
function listLabel(value: string): Label | undefined {
  const bold = /^\\textbf\s*/.exec(value);
  const outer = groupAt(value, bold?.[0].length ?? 0);
  if (bold && outer?.end !== value.length) return;
  if (outer?.end === value.length) value = value.slice(outer.from, outer.to);
  const slash = value.indexOf("\\");
  if (slash < 0) return;
  const end = commandEnd(value, slash);
  const counter = value.slice(slash + 1, end) as Counter;
  if (!counters.has(counter) || value[end] !== "*") return;
  const before = value.slice(0, slash);
  const after = value.slice(end + 1);
  if (/[\\{}%$#&_^~\u0000-\u001f]/.test(before + after)) return;
  return { before, counter, after, ...(bold && { bold: true }) };
}

/**
 * Parse the enumitem options an editable list can show. Options that only fine-tune spacing are
 * skipped, and stay in the source. Undefined means the list's labels would print differently.
 */
export function readLatexEnumitem(source: string) {
  let start: number | undefined;
  let label: Label | undefined;
  let leftMargin: string | undefined;
  let itemSeparation: string | undefined;
  let topSeparation: string | undefined;
  let tight: "all" | "items" | undefined;
  for (let i = 0; i <= source.length;) {
    let end = i;
    while (end < source.length && source[end] !== ",") {
      const group = groupAt(source, end);
      end = group?.end ?? end + 1;
    }
    const option = source.slice(i, end).trim();
    if (option === "nosep") tight = "all";
    else if (option === "noitemsep") tight ??= "items";
    else if (option) {
      const equals = option.indexOf("=");
      // Continuing another list's count depends on source outside this list.
      if (/^(?:resume|series)\b/.test(option)) return;
      if (equals < 0) {
        i = end + 1;
        continue;
      }
      const name = option.slice(0, equals).trim();
      const value = option.slice(equals + 1).trim();
      if (name === "label" || name === "label*") {
        label = name === "label" ? listLabel(value) : undefined;
        if (!label) return;
      } else if (name === "start") {
        if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) return;
        start = Number(value);
      } else if (name === 'leftmargin' && (value === '*' || latexLength(value, 1, 1) !== undefined)) {
        leftMargin = value;
      } else if (name === 'itemsep' && latexLength(value, 1, 1) !== undefined) {
        itemSeparation = value;
      } else if (name === 'topsep' && latexLength(value, 1, 1) !== undefined) {
        topSeparation = value;
      }
    }
    i = end + 1;
  }
  return {
    start, label, tight,
    ...(leftMargin !== undefined && { leftMargin }),
    ...(itemSeparation !== undefined && { itemSeparation }),
    ...(topSeparation !== undefined && { topSeparation }),
  };
}

/** Resolve literal enumitem defaults for this environment, then apply its local options. */
export function latexListOptions(open: string, prefix = '') {
  const end = commandEnd(open, 0);
  const environment = groupAt(open, whitespaceEnd(open, end));
  const options = environment && groupAt(open, whitespaceEnd(open, environment.end), "[", "]");
  if (!environment) return;
  const kind = open.slice(environment.from, environment.to);
  type ItemOptions = NonNullable<ReturnType<typeof readLatexEnumitem>>;
  let settings: ItemOptions | undefined;
  const apply = (source: string) => {
    const next = readLatexEnumitem(source);
    if (!next) return;
    settings = {
      ...settings, ...next,
      start: next.start ?? settings?.start,
      label: next.label ?? settings?.label,
      tight: next.tight ?? settings?.tight,
    };
  };
  for (const command of latexCommands(prefix)) {
    if (command.name !== 'setlist') continue;
    const at = whitespaceEnd(prefix, command.end);
    const scope = groupAt(prefix, at, '[', ']');
    if (scope && prefix.slice(scope.from, scope.to).trim() !== kind) continue;
    const body = groupAt(prefix, whitespaceEnd(prefix, scope?.end ?? at));
    if (body) apply(prefix.slice(body.from, body.to));
  }
  if (options) apply(open.slice(options.from, options.to));
  return settings;
}

export function latexItemLabel(open: string) {
  const end = commandEnd(open, 0);
  if (open.slice(0, end) !== '\\item') return;
  const label = groupAt(open, whitespaceEnd(open, end), '[', ']');
  if (label) return open.slice(label.from, label.to);
}

/** Labels that can be edited as ordinary text without changing their TeX meaning. */
export function plainLatexItemLabel(label: string) {
  return !/[\\{}\[\]%$#&_^~\u0000-\u001f]/.test(label);
}

/** Replace a plain list label while retaining the original command and spacing. */
export function withLatexItemLabel(open: string, label: string) {
  if (!plainLatexItemLabel(label)) return;
  const end = commandEnd(open, 0);
  if (open.slice(0, end) !== '\\item') return;
  const group = groupAt(open, whitespaceEnd(open, end), '[', ']');
  if (group) return open.slice(0, group.from) + label + open.slice(group.to);
  return open.slice(0, end) + '[' + label + ']' + open.slice(end);
}
