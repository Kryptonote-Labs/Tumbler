/** The foreign letters BibTeX knows as commands, and how `width$` counts the wide ones. */
const foreign = new Map([['i', 0], ['j', 0], ['o', 0], ['O', 0], ['l', 0], ['L', 0], ['aa', 0], ['AA', 0], ['ss', 500], ['ae', 722], ['oe', 778], ['AE', 903], ['OE', 1014]]);

/** Widths of the printable ASCII characters in cmr10, from the space on. BibTeX measures labels with them. */
const widths = [
  278, 278, 500, 833, 500, 833, 778, 278, 389, 389, 500, 778, 278, 333, 278, 500,
  500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 278, 778, 472, 472,
  778, 750, 708, 722, 764, 681, 653, 785, 750, 361, 514, 778, 625, 917, 750, 778,
  681, 778, 736, 556, 722, 750, 750, 1028, 750, 750, 611, 278, 500, 278, 500, 278,
  278, 500, 556, 444, 556, 444, 306, 500, 556, 278, 306, 528, 278, 833, 556, 500,
  556, 528, 392, 394, 389, 556, 528, 722, 528, 528, 444, 500, 1000, 500, 500,
];

const letter = /[A-Za-z\u0080-\uffff]/;
const lower = (text: string) => text.replace(/[A-Z]+/g, (part) => part.toLowerCase());
const upper = (text: string) => text.replace(/[a-z]+/g, (part) => part.toUpperCase());

/** One unit of a BibTeX string. An accent such as `{\"o}` counts as a single character. */
type Unit = { kind: 'text' | 'open' | 'close' | 'special'; from: number; to: number; depth: number };

/** Walk a string by its characters, keeping each braced command at the outer level whole. */
export function* units(text: string): Generator<Unit> {
  let depth = 0;
  for (let at = 0; at < text.length;) {
    const from = at;
    if (text[at] === '{') {
      if (!depth && text[at + 1] === '\\') {
        let level = 1;
        for (at++; at < text.length && level; at++) level += text[at] === '{' ? 1 : text[at] === '}' ? -1 : 0;
        yield { kind: 'special', from, to: at, depth };
        continue;
      }
      depth++;
      yield { kind: 'open', from, to: ++at, depth };
    } else if (text[at] === '}') {
      if (depth) depth--;
      yield { kind: 'close', from, to: ++at, depth };
    } else yield { kind: 'text', from, to: ++at, depth };
  }
}

/** The commands in an accent, and the letters each is put on. */
function* commands(special: string) {
  for (const [, name, rest] of special.slice(1).matchAll(/\\([A-Za-z]*)([^\\]*)/g))
    yield { name: name!, rest: rest!, known: foreign.has(name!) };
}

export function textLength(text: string) {
  let length = 0;
  for (const { kind } of units(text)) if (kind === 'text' || kind === 'special') length++;
  return length;
}

export function textPrefix(text: string, length: number) {
  let end = 0;
  let open = 0;
  for (const { kind, to, depth } of units(text)) {
    if (length <= 0) break;
    if (kind === 'text' || kind === 'special') length--;
    end = to;
    open = depth;
  }
  return text.slice(0, end) + '}'.repeat(open);
}

export function textWidth(text: string) {
  const of = (part: string) => [...part].reduce((sum, character) => sum + (widths[character.charCodeAt(0) - 32] ?? 0), 0);
  let width = 0;
  for (const { kind, from, to } of units(text)) {
    if (kind !== 'special') width += of(text.slice(from, to));
    else
      for (const { name, rest, known } of commands(text.slice(from, to)))
        width += (known ? foreign.get(name) || of(name[0]!) : 0) + of((name ? rest.trimStart() : rest.slice(1)).replace(/[{}]/g, ''));
  }
  return width;
}

/** Leave only what sorts: letters, digits and spaces. */
export function purify(text: string) {
  let result = '';
  const keep = (part: string) => part.replace(/[^A-Za-z0-9\u0080-\uffff]/g, '');
  for (const { kind, from, to } of units(text)) {
    const part = text.slice(from, to);
    if (kind === 'special') {
      for (const { name, rest, known } of commands(part))
        result += (known ? (foreign.get(name) ? name : name[0]!) : '') + keep(rest);
    } else result += /[\s~-]/.test(part) ? ' ' : keep(part);
  }
  return result;
}

/** `t` lowers all but the start of a title and of what follows a colon, `l` lowers and `u` raises. */
export function changeCase(text: string, style: string) {
  const mode = style.toLowerCase();
  const change = mode === 'u' ? upper : lower;
  let result = '';
  let colon = false;
  for (const { kind, from, to, depth } of units(text)) {
    const part = text.slice(from, to);
    const kept = mode === 't' && (from === 0 || (colon && /\s/.test(text[from - 1]!)));
    if (kind === 'special') {
      if (kept) result += part;
      else {
        result += '{';
        for (const { name, rest, known } of commands(part)) {
          const spelt = mode === 'u' && /^(?:i|j|ss)$/.test(name);
          const command = !known ? '\\' + name
            : spelt ? upper(name)
              : /^(?:i|j|ss)$/.test(name) ? '\\' + name : '\\' + change(name);
          result += command + change(spelt ? rest.trimStart() : rest);
        }
      }
      colon = false;
    } else if (kind === 'text' && !depth) {
      result += kept ? part : change(part);
      if (part === ':') colon = true;
      else if (!/\s/.test(part)) colon = false;
    } else {
      result += part;
      if (kind !== 'text') colon = false;
    }
  }
  return result;
}

export function addPeriod(text: string) {
  const last = /([^}])\}*$/.exec(text)?.[1];
  return !last || /[.?!]/.test(last) ? text : text + '.';
}

/** The initial of a word, which can be an accent. */
export function initial(token: string) {
  for (const { kind, from, to } of units(token)) {
    const part = token.slice(from, to);
    if (kind === 'special' || (kind === 'text' && letter.test(part))) return part;
  }
  return '';
}

/** Whether the first letter that decides it makes a word part of a `von`. */
export function startsLower(token: string) {
  for (const { kind, from, to, depth } of units(token)) {
    const part = token.slice(from, to);
    if (kind === 'text' && !depth && /[A-Za-z]/.test(part)) return /[a-z]/.test(part);
    if (kind !== 'special') continue;
    for (const { name, rest, known } of commands(part)) {
      const deciding = known ? name[0] : /[A-Za-z]/.exec(rest)?.[0];
      if (deciding) return /[a-z]/.test(deciding);
    }
    return false;
  }
  return false;
}
