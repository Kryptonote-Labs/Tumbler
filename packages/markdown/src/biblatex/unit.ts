/** Whether a full stop ends a sentence or an abbreviation. Only the second lets other marks follow it. */
type Ending = { mark: string; abbreviated: boolean };

/**
 * Builds an entry out of units. What stands between two of them prints only once the second does,
 * and a mark that would double another is dropped, as biblatex does both.
 */
export class Units {
  source = '';
  #between = '';
  /** A mark that later units may not replace. */
  #kept = false;
  #abbreviated = false;
  /** Whether the last field asked for was there to print. */
  #printed = false;

  /** `opening` tells whether the first word starts a sentence. */
  constructor(private american: boolean, private opening = true) {}

  get #ending(): Ending {
    const text = this.source.replace(/[}\s~]+$/, '').replace(/''$/, '').replace(/[}\s]+$/, '');
    return { mark: text.at(-1) ?? '', abbreviated: this.#abbreviated };
  }

  /** Whether the next word starts a sentence. */
  get capital() {
    const between = this.#between.trim();
    if (!this.source) return this.opening;
    if (between) return between === '.';
    const { mark, abbreviated } = this.#ending;
    return /[?!]/.test(mark) || (mark === '.' && !abbreviated);
  }

  /** Put marks and spaces after the last words. */
  add(between: string) {
    const mark = between.trim();
    const { mark: last, abbreviated } = this.#ending;
    if (mark === '.') {
      if (last === '.') this.#abbreviated = false;
      else if (last && !/[?!,;:]/.test(last)) this.#mark(mark);
    } else if (mark && last && !/[,;:]/.test(last) && (last !== '.' || abbreviated)) this.#mark(mark);
    if (/\s$/.test(between) && this.source) this.source = this.source.replace(/ $/, '') + ' ';
  }

  /** American English puts full stops and commas inside the quotation marks. */
  #mark(mark: string) {
    this.source = this.american && /[.,]/.test(mark) && /''$/.test(this.source) ? this.source.slice(0, -2) + mark + "''" : this.source + mark;
    this.#abbreviated = false;
  }

  /** What stands before the next unit. */
  unit(between = '. ') {
    if (!this.#kept) this.#between = between;
  }

  /** The same, but only when the last field printed. */
  unitAfter(between: string) {
    if (this.#printed) this.unit(between);
  }

  /** The same, and nothing replaces it. */
  keep(between: string) {
    this.#between = between;
    this.#kept = true;
  }

  /** Print words. `dot` tells that a full stop at their end belongs to an abbreviation. */
  print(text: string | undefined, dot = false) {
    this.#printed = !!text;
    if (!text) return;
    if (this.source && this.#between) this.add(this.#between);
    this.#between = '';
    this.#kept = false;
    this.source += text;
    this.#abbreviated = dot;
  }

  /** Print one of the package's own words, with a capital where a sentence starts. */
  word(text: string) {
    this.print(this.capital ? text[0]!.toUpperCase() + text.slice(1) : text, true);
  }

  /** Print what `write` does as one unit, in brackets, quotes or another face. */
  group(open: string, close: string, write: (inner: Units) => void) {
    const bracketed = /^[([]/.test(open);
    const inner = new Units(this.american, !bracketed && this.capital);
    write(inner);
    this.print(inner.source && open + inner.source.trimEnd() + close, inner.#abbreviated || bracketed);
  }

  end() {
    this.#between = '';
    this.add('.');
    return this.source;
  }
}
