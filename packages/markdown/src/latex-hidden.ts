import { commandEnd, groupAt, whitespaceEnd } from './latex-syntax';

/** Commands that note a place in the text. TeX also drops one of the spaces around them. */
const places = { label: 'm', index: 'm', glossary: 'm', nocite: 'm' } as const;
/** Commands that change a setting. Each letter is an argument: `m` in braces, `o` an option. */
const settings = {
  relax: '', protect: '', leavevmode: '', ignorespaces: '', sloppy: '', fussy: '', phantomsection: '', begingroup: '', endgroup: '',
  raggedbottom: '', flushbottom: '', frenchspacing: '', nonfrenchspacing: '', FloatBarrier: '', balance: '', normalem: '',
  nopagebreak: 'o', allowdisplaybreaks: 'o', setlength: 'mm', addtolength: 'mm', settowidth: 'mm', setcounter: 'mm', addtocounter: 'mm',
  stepcounter: 'm', refstepcounter: 'm', counterwithin: 'mm', counterwithout: 'mm', numberwithin: 'mm', hypersetup: 'm', hyphenation: 'm', selectlanguage: 'm', graphicspath: 'm',
  captionsetup: 'om', addcontentsline: 'mmm', addtocontents: 'mm', markboth: 'mm', markright: 'm', pagestyle: 'm', thispagestyle: 'm',
  pagenumbering: 'm', newcommand: 'moom', renewcommand: 'moom', providecommand: 'moom', newlength: 'm', newcounter: 'mo', definecolor: 'mmm',
  theoremstyle: 'm', lstset: 'm', sisetup: 'm', urlstyle: 'm', urldef: 'mm', DeclareMathOperator: 'mm', enlargethispage: 'm', vphantom: 'm',
} as const;
const signatures = new Map<string, string>(Object.entries({ ...places, ...settings }));

/** Where a command that prints nothing ends, without taking the text after it. */
export function latexHiddenEnd(source: string, position: number) {
  let end = commandEnd(source, position);
  const name = source.slice(position + 1, end);
  if (name === 'looseness') return /^\\looseness\s*=?\s*[-+]?\d+/.exec(source.slice(position))?.[0].length;
  if (name === 'parindent' || name === 'parskip')
    return /^\\[a-z]+\s*=?\s*[-+]?(?:\d+\.?\d*|\.\d+)\s*(?:pt|mm|cm|in|em|ex|bp|pc|sp|dd|cc)(?![A-Za-z])/.exec(source.slice(position))?.[0].length;
  const signature = source[position] === '\\' ? signatures.get(name) : undefined;
  if (signature === undefined) return;
  if (source[end] === '*' && signature) end++;
  for (const kind of signature) {
    const at = whitespaceEnd(source, end);
    const group = kind === 'o' ? groupAt(source, at, '[', ']') : groupAt(source, at);
    if (group) end = group.end;
    // The name of a length or a command can stand without braces.
    else if (kind === 'm' && /^\\[A-Za-z@]/.test(source.slice(at, at + 2))) end = commandEnd(source, at);
    else if (kind === 'm') return;
  }
  return (signature === '' && source.startsWith('{}', end) ? end + 2 : end) - position;
}

/**
 * Whether some source prints nothing where it stands: a note to the writer, a mark on a place, or a
 * change of setting. The writer sees it only when asking for what is hidden.
 */
export function latexHiddenCommand(source: string): 'place' | 'setting' | undefined {
  const text = source.trim();
  if (/^%[^\n]*$/.test(text)) return 'setting';
  if (!text.startsWith('\\') || latexHiddenEnd(text, 0) !== text.length) return;
  return text.slice(1, commandEnd(text, 0)) in places ? 'place' : 'setting';
}

/** A new indent or paragraph gap, which holds until the group around it ends. */
export function latexParagraphSetting(source: string) {
  const match = /^\\(?:(set|addto)length\s*\{?\s*)?\\?(parindent|parskip)\s*\}?\s*(?:=\s*)?\{?([^{}]+)\}?$/.exec(source.trim());
  // The room a gap can stretch into only matters to a page TeX fills.
  const value = match?.[3]!.replace(/\s+(?:plus|minus)\b[\s\S]*$/, '').trim();
  if (match && value) return { name: match[2] as 'parindent' | 'parskip', adds: match[1] === 'addto', value };
}
