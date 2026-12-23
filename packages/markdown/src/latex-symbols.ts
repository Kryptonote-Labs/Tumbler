import { whitespaceEnd } from './latex-syntax';

/** Characters that commands of LaTeX and its usual packages print. */
export const latexSymbols: ReadonlyMap<string, string> = new Map(Object.entries({
  $: '$', '%': '%', '#': '#', '&': '&', _: '_', '{': '{', '}': '}', ' ': ' ', '\n': ' ', ',': '\u202f', '-': '', '/': '', '@': '',
  textbackslash: '\\', textasciitilde: '~', textasciicircum: '^', textless: '<', textgreater: '>', textbar: '|', textunderscore: '_',
  textdollar: '$', textbraceleft: '{', textbraceright: '}', textquotesingle: "'", textquotedbl: '"', textasteriskcentered: '∗',
  quad: '\u2003', qquad: '\u2003\u2003', enspace: '\u2002', thinspace: '\u202f', nobreakspace: '\u00a0', space: ' ', newblock: ' ', relax: '',
  S: '§', P: '¶', textsection: '§', textparagraph: '¶', dag: '†', ddag: '‡', textdagger: '†', textdaggerdbl: '‡',
  copyright: '©', textcopyright: '©', textregistered: '®', texttrademark: '™', textdegree: '°', degree: '°', textperiodcentered: '·',
  pounds: '£', textsterling: '£', euro: '€', texteuro: '€', EUR: '€', textyen: '¥', textcent: '¢',
  ldots: '…', dots: '…', textellipsis: '…', textbullet: '•', textendash: '–', textemdash: '—',
  textquoteleft: '‘', textquoteright: '’', textquotedblleft: '“', textquotedblright: '”', guillemotleft: '«', guillemotright: '»', guillemetleft: '«', guillemetright: '»',
  lq: '‘', rq: '’', textexclamdown: '¡', textquestiondown: '¿',
  AA: 'Å', aa: 'å', AE: 'Æ', ae: 'æ', OE: 'Œ', oe: 'œ', O: 'Ø', o: 'ø', L: 'Ł', l: 'ł', ss: 'ß', SS: 'SS', i: 'ı', j: 'ȷ', DH: 'Ð', dh: 'ð', TH: 'Þ', th: 'þ',
  textonehalf: '½', textonequarter: '¼', textthreequarters: '¾', textpm: '±', texttimes: '×', textdiv: '÷', textmu: 'µ', textrightarrow: '→', textleftarrow: '←',
  checkmark: '✓', textvisiblespace: '␣', slash: '/', LaTeX: 'LaTeX', TeX: 'TeX', LaTeXe: 'LaTeX2ε', BibTeX: 'BibTeX',
}));

/** Text commands that only hold their argument. */
export const latexTextWrappers: ReadonlySet<string> = new Set(['mbox', 'hbox', 'text']);

const accents = new Map([
  ["\\'", '\u0301'], ['\\`', '\u0300'], ['\\"', '\u0308'], ['\\^', '\u0302'],
  ['\\~', '\u0303'], ['\\c', '\u0327'], ['\\v', '\u030c'], ['\\=', '\u0304'],
  ['\\u', '\u0306'], ['\\H', '\u030b'], ['\\.', '\u0307'], ['\\r', '\u030a'], ['\\k', '\u0328'],
]);

/** The one glyph an accent and its letter print, and where they end. An accent over `\i` takes the place of the dot. */
export function latexAccent(command: string, source: string, offset = 0) {
  const accent = accents.get(command);
  if (!accent) return;
  const start = /[a-zA-Z]/.test(command[1]!) ? whitespaceEnd(source, offset) : offset;
  const letter = /^(?:\{\s*(\\[ij]|[a-zA-Z])\s*\}|(\\[ij])(?![a-zA-Z@])\s*|([a-zA-Z]))/.exec(source.slice(start, start + 16));
  if (!letter) return;
  const base = (letter[1] ?? letter[2] ?? letter[3])!.replace('\\', '');
  return { label: (base + accent).normalize('NFC'), to: start + letter[0].length };
}
