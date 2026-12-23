import { readLatexPackages, usesLatexPackage } from './latex-preamble';
import type { LatexPrintedText } from './latex-macros';
import { commandEnd, groupAt, latexCommands, splitOptions, whitespaceEnd } from './latex-syntax';

// The numbers and units of siunitx, printed as text.

const thin = '\u202f';
const prefixes: ReadonlyMap<string, string> = new Map(Object.entries({
  quecto: 'q', ronto: 'r', yocto: 'y', zepto: 'z', atto: 'a', femto: 'f', pico: 'p', nano: 'n', micro: 'µ', milli: 'm', centi: 'c', deci: 'd',
  deca: 'da', deka: 'da', hecto: 'h', kilo: 'k', mega: 'M', giga: 'G', tera: 'T', peta: 'P', exa: 'E', zetta: 'Z', yotta: 'Y', ronna: 'R', quetta: 'Q',
}));
const units: ReadonlyMap<string, string> = new Map(Object.entries({
  metre: 'm', meter: 'm', gram: 'g', second: 's', ampere: 'A', kelvin: 'K', mole: 'mol', candela: 'cd', kilogram: 'kg',
  becquerel: 'Bq', degreeCelsius: '°C', celsius: '°C', coulomb: 'C', farad: 'F', gray: 'Gy', hertz: 'Hz', henry: 'H', joule: 'J', katal: 'kat',
  lumen: 'lm', lux: 'lx', newton: 'N', ohm: 'Ω', pascal: 'Pa', radian: 'rad', siemens: 'S', sievert: 'Sv', steradian: 'sr', tesla: 'T',
  volt: 'V', watt: 'W', weber: 'Wb', astronomicalunit: 'au', bel: 'B', dalton: 'Da', day: 'd', decibel: 'dB', electronvolt: 'eV',
  hectare: 'ha', hour: 'h', litre: 'L', liter: 'L', minute: 'min', neper: 'Np', tonne: 't', percent: '%', degree: '°', arcminute: '′', arcsecond: '″',
  bar: 'bar', angstrom: 'Å', knot: 'kn', mmHg: 'mmHg', nauticalmile: 'M', barn: 'b', bit: 'bit', byte: 'B', atomicmassunit: 'u',
}));
/** The short names siunitx defines, by the unit each belongs to. */
const short: ReadonlyMap<string, string> = new Map([
  ...'fg pg ng ug mg g kg pm nm um mm cm dm m km as fs ps ns us ms s fmol pmol nmol umol mmol mol kmol pA nA uA mA A kA ul ml l hl uL mL L hL mHz Hz kHz MHz GHz THz mN N kN MN Pa kPa MPa GPa mohm kohm Mohm pV nV uV mV V kV W nW uW mW kW MW GW J uJ mJ kJ eV meV keV MeV GeV TeV kWh F fF pF nF uF mF H fH pH nH mH uH C nC mC uC K dB kB MB GB TB T mT uT'
    .split(' ').map((name): [string, string] => [name, name.replace(/^u(?=.)/, 'µ').replace('ohm', 'Ω')]),
]);
const powers: ReadonlyMap<string, string> = new Map([['squared', '2'], ['cubed', '3'], ['square', '2'], ['cubic', '3']]);

type Options = ReadonlyMap<string, string>;
const optionsIn = (source: string): Options => new Map(splitOptions(source).map((option) => {
  const [key = '', ...value] = option.split('=');
  return [key.trim(), value.join('=').trim().replace(/^\{([\s\S]*)\}$/, '$1') || 'true'];
}));
/** What an option prints, when it is a piece of text such as a separator. */
const mark = (value: string) => value.replace(/^\$([\s\S]*)\$$/, '$1').replace(/\\,/g, thin).replace(/\\(?:cdot|times)\b\s*/, (name) => (name.startsWith('\\c') ? '⋅' : '×')).replace(/~/g, '\u00a0').replace(/\\ /g, ' ');

function grouped(whole: string, decimals: string, options: Options) {
  const digits = options.get('group-digits');
  const least = Number(options.get('group-minimum-digits') ?? 5);
  const separator = mark(options.get('group-separator') ?? thin);
  const splits = (part: string, side: string) => part.length >= least && (!digits || digits === 'true' || digits === 'all' || digits === side);
  if (splits(whole, 'integer')) whole = whole.replace(/\B(?=(?:\d{3})+$)/g, separator);
  if (splits(decimals, 'decimal')) decimals = decimals.replace(/\d{3}(?=\d)/g, '$&' + separator);
  return whole + (decimals && mark(options.get('output-decimal-marker') ?? '.') + decimals);
}

/** A number as siunitx prints it, and whether a unit after it needs brackets around it. */
function number(source: string, options: Options): { text: LatexPrintedText[]; loose: boolean } | undefined {
  const written = source.replace(/\\pm\b/g, '+-').replace(/±/g, '+-').replace(/−/g, '-').replace(/\\,|[\s~]/g, '');
  const found = /^(<=|>=|<|>|~)?([+-])?(\d*)(?:[.,](\d*))?(?:\((\d+)\)|\+-(\d*)(?:[.,](\d*))?)?(?:[eEdD]([+-]?\d+))?$/.exec(written);
  if (!found || !written) return;
  const [, relation = '', sign, whole = '', decimals = '', digits, wide, narrow = '', exponent] = found;
  const has = !!(whole || decimals);
  if (!has && exponent === undefined) return;
  let text = relation.replace('<=', '≤').replace('>=', '≥') + (sign === '-' ? '−' : '');
  let loose = false;
  if (has) {
    // An uncertainty counts in the last digits of the number, however it was written.
    const places = Math.max(decimals.length, narrow.length);
    const last = digits ?? (wide === undefined ? undefined : (wide + narrow.padEnd(places, '0')).replace(/^0+(?=\d)/, ''));
    text += grouped(whole || '0', decimals.padEnd(wide === undefined ? 0 : places, '0'), options);
    if (last !== undefined && (options.get('separate-uncertainty') === 'true' || options.get('uncertainty-mode') === 'separate')) {
      const full = last.padStart(places + 1, '0');
      text += thin + '±' + thin + grouped(full.slice(0, full.length - places), full.slice(full.length - places), options);
      loose = true;
    } else if (last !== undefined) text += '(' + last + ')';
  }
  if (exponent === undefined) return { text: [text], loose };
  if (has) text = (loose ? '(' + text + ')' : text) + thin + mark(options.get('exponent-product') ?? '×') + thin;
  return { text: [text + '10', { style: 'superscript', content: [String(Number(exponent)).replace('-', '−')] }], loose: false };
}

type Unit = { print: LatexPrintedText[]; power: string; per: boolean };
/** Joins neighbouring text, so a unit is one run of letters. */
function joined(parts: readonly LatexPrintedText[]) {
  const result: LatexPrintedText[] = [];
  for (const part of parts) {
    const last = result.at(-1);
    if (typeof part === 'string' && typeof last === 'string') result[result.length - 1] = last + part;
    else if (part) result.push(part);
  }
  return result;
}

/** A unit as siunitx prints it, written with its commands or with letters such as `m/s^2`. */
function unit(source: string, options: Options, own: ReadonlyMap<string, string>, depth = 0): LatexPrintedText[] | undefined {
  const found: Unit[] = [];
  /** What the commands read so far ask of the next unit. */
  let next = { prefix: '', power: '', per: false };
  const waiting = () => next.prefix || next.power || next.per;
  const add = (symbol: string) => {
    found.push({ print: [next.prefix + symbol], power: next.power, per: next.per });
    next = { prefix: '', power: '', per: false };
  };
  for (let at = 0; at < source.length; ) {
    if (source[at] !== '\\') {
      const [token] = /^(?:\^(?:\{[^{}]*\}|-?\d)|[^\s\\~.^_{}/]+|[\s~./{}])/.exec(source.slice(at)) ?? [];
      if (!token) return;
      if (token.startsWith('^')) {
        if (!found.length) return;
        found.at(-1)!.power = token.replace(/[\^{}\s]/g, '');
      } else if (token === '/') next.per = true;
      else if (!/^[\s~.{}]/.test(token)) add(token);
      at += token.length;
      continue;
    }
    const end = commandEnd(source, at);
    const name = source.slice(at + 1, end);
    at = whitespaceEnd(source, end);
    const symbol = own.get(name) ?? units.get(name) ?? short.get(name);
    if (name === ',' || name === 'cdot') continue;
    if (name === 'per') next.per = true;
    else if (symbol?.includes('\\')) {
      // A unit the writer made of others.
      const print = depth < 4 && !waiting() ? unit(symbol, options, own, depth + 1) : undefined;
      if (!print) return;
      found.push({ print, power: '', per: false });
    } else if (symbol !== undefined) add(symbol);
    else if (prefixes.has(name)) next.prefix = prefixes.get(name)!;
    else if (name === 'square' || name === 'cubic') next.power = powers.get(name)!;
    else if (powers.has(name) && found.length) found.at(-1)!.power = powers.get(name)!;
    else {
      const group = groupAt(source, at);
      if (!group || !['tothe', 'raiseto', 'of'].includes(name)) return;
      const value = source.slice(group.from, group.to).trim();
      at = group.end;
      if (name === 'raiseto') next.power = value;
      else if (!found.length) return;
      else if (name === 'tothe') found.at(-1)!.power = value;
      else found.at(-1)!.print.push({ style: 'subscript', content: [value] });
    }
  }
  if (waiting()) return;
  const raised = ({ print, power }: Unit, under: boolean): LatexPrintedText[] => {
    const value = under ? (power.startsWith('-') ? power.slice(1) : '-' + (power || '1')) : power;
    return value && value !== '1' ? [...print, { style: 'superscript', content: [value.replace('-', '−')] }] : print;
  };
  const product = mark(options.get('inter-unit-product') ?? thin);
  const list = (items: LatexPrintedText[][]) => items.flatMap((item, index) => (index ? [product, ...item] : item));
  if (!/^(?:symbol|repeated-symbol|fraction|symbol-or-fraction|single-symbol)$/.test(options.get('per-mode') ?? ''))
    return joined(list(found.map((item) => raised(item, item.per))));
  const above = list(found.filter(({ per }) => !per).map((item) => raised(item, false)));
  const below = found.filter(({ per }) => per).map((item) => raised(item, false));
  return joined([...(above.length ? above : ['1']), ...(below.length > 1 ? ['/(', ...list(below), ')'] : below.length ? ['/', ...below[0]!] : [])]);
}

/** A command that prints from its arguments, the first of which holds its options. */
export type LatexPrintCommand = { count: number; print(args: readonly string[]): LatexPrintedText[] | undefined };

/** The commands of siunitx, with the settings and units a preamble gives them. */
export function latexUnitCommands(prefix: string): ReadonlyMap<string, LatexPrintCommand> {
  if (!usesLatexPackage(prefix, 'siunitx')) return new Map();
  const settings = new Map(optionsIn(readLatexPackages(prefix).find(({ name }) => name === 'siunitx')!.options.join()));
  const own = new Map<string, string>();
  for (const { name, end } of latexCommands(prefix)) {
    let at = whitespaceEnd(prefix, end);
    if (name === 'sisetup') {
      const group = groupAt(prefix, at);
      if (group) for (const [key, value] of optionsIn(prefix.slice(group.from, group.to))) settings.set(key, value);
    } else if (name === 'DeclareSIUnit') {
      at = whitespaceEnd(prefix, groupAt(prefix, at, '[', ']')?.end ?? at);
      const key = groupAt(prefix, at);
      const from = key?.from ?? at;
      const to = commandEnd(prefix, from);
      const symbol = groupAt(prefix, whitespaceEnd(prefix, key?.end ?? to));
      if (symbol) own.set(prefix.slice(from + 1, to), prefix.slice(symbol.from, symbol.to).replace(/\\(?:text|mathrm|textrm)\s*\{([^{}]*)\}/g, '$1'));
    }
  }
  const using = (source = ''): Options => (source ? new Map([...settings, ...optionsIn(source)]) : settings);
  function quantity(value: string, of: string, options: Options): LatexPrintedText[] | undefined {
    const amount = value.trim() ? number(value, options) : { text: [], loose: false };
    const symbol = unit(of, options, own);
    if (!amount || !symbol) return;
    if (!amount.text.length) return symbol;
    // Degrees, minutes and seconds follow their number at once.
    const gap = /^[°′″]$/.test(String(symbol[0])) ? '' : mark(options.get('quantity-product') ?? options.get('number-unit-product') ?? thin);
    return joined([...(amount.loose ? ['(', ...amount.text, ')'] : amount.text), gap, ...symbol]);
  }
  const several = (parts: readonly (LatexPrintedText[] | undefined)[], between: (index: number) => string) =>
    parts.every((part) => part !== undefined) ? joined(parts.flatMap((part, index) => (index ? [between(index), ...part!] : part!))) : undefined;
  const list = (source: string, print: (value: string) => LatexPrintedText[] | undefined) => {
    const values = source.split(';');
    return several(values.map(print), (index) => (index < values.length - 1 ? ', ' : ' and '));
  };
  const to = (options: Options) => () => options.has('range-phrase') ? mark(options.get('range-phrase')!) : ' to ';
  const num = (value = '', options: Options) => number(value, options)?.text;
  const amount: LatexPrintCommand = { count: 3, print: ([set, value = '', of = '']) => quantity(value, of, using(set)) };
  const only: LatexPrintCommand = { count: 2, print: ([set, of = '']) => unit(of, using(set), own) };
  const range: LatexPrintCommand = {
    count: 4,
    print: ([set, first = '', last = '', of = '']) => {
      const options = using(set);
      return several([quantity(first, of, options), quantity(last, of, options)], to(options));
    },
  };
  const lists: LatexPrintCommand = { count: 3, print: ([set, values = '', of = '']) => list(values, (value) => quantity(value, of, using(set))) };
  return new Map(Object.entries({
    qty: amount, SI: amount, unit: only, si: only, qtyrange: range, SIrange: range, qtylist: lists, SIlist: lists,
    num: { count: 2, print: ([set, value]) => num(value, using(set)) },
    numrange: { count: 3, print: ([set, first, last]) => several([num(first, using(set)), num(last, using(set))], to(using(set))) },
    numlist: { count: 2, print: ([set, values = '']) => list(values, (value) => num(value, using(set))) },
    ang: {
      count: 2,
      print: ([set, angle = '']) => several(angle.split(';').map((part, index) => (part.trim() ? num(part, using(set))?.concat('°′″'[index] ?? '') : [])), () => ''),
    },
  } satisfies Record<string, LatexPrintCommand>));
}
