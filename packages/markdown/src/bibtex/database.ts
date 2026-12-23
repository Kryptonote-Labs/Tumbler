/** An entry as BibTeX reads it, with its strings joined and its spaces closed up. */
export type Entry = { type: string; key: string; fields: Map<string, string> };

/** Read databases in order. The first entry of a key wins, whatever its case. */
export function readDatabases(databases: readonly string[], macros: Map<string, string>) {
  const entries = new Map<string, Entry>();
  let preamble = '';
  for (const text of databases) {
    let at = 0;
    const space = () => {
      while (/\s/.test(text[at] ?? '')) at++;
    };
    const identifier = () => {
      const found = /[^\s"#%'(),={}]*/y;
      found.lastIndex = at;
      const [name] = found.exec(text)!;
      at += name.length;
      return name.toLowerCase();
    };
    /** A value: strings, numbers and macros joined with `#`. */
    const value = () => {
      let joined = '';
      for (;;) {
        space();
        const open = text[at];
        if (open === '{' || open === '"') {
          const from = ++at;
          for (let depth = 0; at < text.length; at++) {
            if (!depth && text[at] === (open === '{' ? '}' : '"')) break;
            if (text[at] === '{') depth++;
            else if (text[at] === '}') depth--;
          }
          joined += text.slice(from, at++);
        } else {
          const name = identifier();
          if (!name) return;
          joined += /^\d+$/.test(name) ? name : (macros.get(name) ?? '');
        }
        space();
        if (text[at] !== '#') return joined.replace(/\s+/g, ' ');
        at++;
      }
    };
    while ((at = text.indexOf('@', at)) >= 0) {
      at++;
      space();
      const type = identifier();
      space();
      if (type === 'comment' || !type || !/[{(]/.test(text[at] ?? '')) continue;
      const close = text[at++] === '{' ? '}' : ')';
      space();
      if (type === 'preamble') {
        preamble += value() ?? '';
        continue;
      }
      if (type === 'string') {
        const name = identifier();
        space();
        if (text[at] !== '=') continue;
        at++;
        const set = value();
        if (set !== undefined) macros.set(name, set);
        continue;
      }
      const from = at;
      while (at < text.length && !/[\s,]/.test(text[at]!) && text[at] !== close) at++;
      const key = text.slice(from, at);
      const fields = new Map<string, string>();
      for (space(); text[at] === ','; space()) {
        at++;
        space();
        const name = identifier();
        if (!name) break;
        space();
        if (text[at] !== '=') break;
        at++;
        const set = value();
        if (set === undefined) break;
        if (!fields.has(name)) fields.set(name, set.trim());
      }
      if (key && !entries.has(key.toLowerCase())) entries.set(key.toLowerCase(), { type, key, fields });
    }
  }
  return { entries, preamble };
}

/** The entries a document cites, in order, with what they take from an entry they cross-reference. */
export function citedEntries(entries: ReadonlyMap<string, Entry>, citations: readonly string[]) {
  const keys = new Map<string, string>();
  for (const key of citations) {
    if (key === '*') for (const entry of entries.values()) keys.set(entry.key.toLowerCase(), keys.get(entry.key.toLowerCase()) ?? entry.key);
    else if (!keys.has(key.toLowerCase())) keys.set(key.toLowerCase(), key);
  }
  const children = new Map<string, number>();
  for (const key of keys.keys()) {
    const parent = entries.get(key)?.fields.get('crossref')?.toLowerCase();
    if (parent && entries.has(parent)) children.set(parent, (children.get(parent) ?? 0) + 1);
  }
  // A volume that two or more cited papers are in gets an entry of its own.
  for (const [parent, count] of children)
    if (count > 1 && !keys.has(parent)) keys.set(parent, entries.get(parent)!.key);
  return Array.from(keys).flatMap(([key, written]): Entry[] => {
    const entry = entries.get(key);
    if (!entry) return [];
    const crossref = entry.fields.get('crossref')?.toLowerCase();
    const parent = crossref === undefined ? undefined : entries.get(crossref);
    const fields = new Map([...(parent?.fields ?? []), ...entry.fields]);
    fields.delete('crossref');
    if (parent && keys.has(crossref!)) fields.set('crossref', keys.get(crossref!)!);
    return [{ type: entry.type, key: written, fields }];
  });
}
