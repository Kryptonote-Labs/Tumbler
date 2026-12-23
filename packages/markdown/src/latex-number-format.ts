export const latexRomanNumber = (value: number) =>
  [
    ['M', 1000],
    ['CM', 900],
    ['D', 500],
    ['CD', 400],
    ['C', 100],
    ['XC', 90],
    ['L', 50],
    ['XL', 40],
    ['X', 10],
    ['IX', 9],
    ['V', 5],
    ['IV', 4],
    ['I', 1],
  ].reduce((result, [symbol, size]) => {
    while (value >= (size as number)) {
      result += symbol;
      value -= size as number;
    }
    return result;
  }, '');

const noteSymbols = ['∗', '†', '‡', '§', '¶', '∥'];
/** \fnsymbol, which marks the notes of a title. */
export const latexNoteSymbol = (value: number) => value > 6 ? noteSymbols[(value - 7) % 3]!.repeat(2) : noteSymbols[value - 1] ?? '?';
