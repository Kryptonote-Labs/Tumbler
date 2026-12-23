/** Characters that commands of LaTeX and its usual packages print. */
export const latexSymbols: ReadonlyMap<string, string> = new Map(Object.entries({
  $: '$', '%': '%', '#': '#', '&': '&', _: '_', '{': '{', '}': '}', ' ': ' ', '\n': ' ', ',': '\u202f', '-': '', '/': '', '@': '',
  textbackslash: '\\', textasciitilde: '~', textasciicircum: '^', textless: '<', textgreater: '>', textbar: '|', textunderscore: '_',
  textdollar: '$', textbraceleft: '{', textbraceright: '}', textquotesingle: "'", textquotedbl: '"', textasteriskcentered: '∗',
  quad: '\u2003', qquad: '\u2003\u2003', enspace: '\u2002', thinspace: '\u202f', nobreakspace: '\u00a0', space: ' ', newblock: ' ',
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
