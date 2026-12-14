/** Format an OOXML numeric value with its authored number format and workbook date system. */
export function formatOoxmlNumber(value: number, code: string, dateSystem: "1900" | "1904", locale: string): string {
  if (code.toLowerCase() === "general") return generalNumber(value);
  const sections = splitSections(code);
  const index = value > 0 ? 0 : value < 0 ? Math.min(1, sections.length - 1) : sections.length >= 3 ? 2 : 0;
  const section = sections[index] ?? sections[0] ?? "General";
  if (section === "") return "";
  const normalized = removeDecorators(section);
  if (looksLikeDate(normalized)) return formatSerialDate(value, normalized, dateSystem, locale);
  if (/[eE][+-][0#?]+/.test(normalized)) return formatScientific(value, normalized);
  if (/[0#?]+\s+[0#?]+\/[0#?]+/.test(normalized)) return formatFraction(value, normalized);
  return formatDecimal(value, normalized, locale, index > 0 && sections.length > 1);
}

// A viewport often repeats a handful of decimal formats across hundreds of cells.
// Bound the cache because both locale and precision can vary with each document.
const decimalFormatters = new Map<string, Intl.NumberFormat>();

function decimalFormatter(locale: string, useGrouping: boolean, minimumFractionDigits: number, maximumFractionDigits: number) {
  const key = `${locale}:${useGrouping}:${minimumFractionDigits}:${maximumFractionDigits}`;
  const cached = decimalFormatters.get(key);
  if (cached) return cached;
  const formatter = new Intl.NumberFormat(locale, { useGrouping, minimumFractionDigits, maximumFractionDigits });
  if (decimalFormatters.size >= 64) decimalFormatters.delete(decimalFormatters.keys().next().value!);
  decimalFormatters.set(key, formatter);
  return formatter;
}

function formatDecimal(value: number, section: string, locale: string, explicitNegativeSection: boolean): string {
  const percentCount = [...section].filter((character) => character === "%").length;
  const placeholderIndexes = [...section].flatMap((character, index) => /[0#?]/.test(character) ? [index] : []);
  if (placeholderIndexes.length === 0) return literalText(section).replaceAll("@", generalNumber(value));
  const first = placeholderIndexes[0]!;
  const last = placeholderIndexes.at(-1)!;
  const pattern = section.slice(first, last + 1);
  const decimal = pattern.indexOf(".");
  const decimals = decimal < 0 ? "" : pattern.slice(decimal + 1).replace(/[^0#?]/g, "");
  const minimumFractionDigits = [...decimals].filter((digit) => digit === "0").length;
  const maximumFractionDigits = decimals.length;
  const grouping = pattern.slice(0, decimal < 0 ? pattern.length : decimal).includes(",");
  const rawSuffix = section.slice(last + 1);
  const trailingCommas = /^,+/.exec(rawSuffix)?.[0].length ?? 0;
  const magnitude = Math.abs(value) * 100 ** percentCount / 1000 ** trailingCommas;
  const formatted = decimalFormatter(locale, grouping, minimumFractionDigits, maximumFractionDigits).format(magnitude);
  // Without a 0 placeholder, a zero integer part is omitted (#) or padded (?), as in Excel.
  const integerPattern = pattern.slice(0, decimal < 0 ? pattern.length : decimal);
  const number = integerPattern.includes("0") ? formatted : formatted.replace(/^0(?=\D|$)/, integerPattern.includes("?") ? " " : "");
  const prefix = literalText(section.slice(0, first));
  const suffix = literalText(rawSuffix.slice(trailingCommas));
  const sign = value < 0 && !explicitNegativeSection ? "-" : "";
  return `${prefix}${sign}${number}${suffix}`;
}

function formatScientific(value: number, section: string): string {
  const match = /([0#?]+)(?:\.([0#?]+))?[eE]([+-])([0#?]+)/.exec(section);
  if (match === null) return generalNumber(value);
  const decimals = match[2]?.length ?? 0;
  const exponentDigits = match[4]?.length ?? 1;
  const [mantissa = "0", rawExponent = "0"] = Math.abs(value).toExponential(decimals).split("e");
  const exponent = Number(rawExponent);
  const sign = exponent < 0 ? "-" : match[3] === "+" ? "+" : "";
  return `${value < 0 ? "-" : ""}${mantissa}E${sign}${Math.abs(exponent).toString().padStart(exponentDigits, "0")}`;
}

function formatFraction(value: number, section: string): string {
  const match = /([0#?]+)\s+([0#?]+)\/([0#?]+)/.exec(section);
  if (match === null) return generalNumber(value);
  const maximumDenominator = 10 ** (match[3]?.length ?? 1) - 1;
  const absolute = Math.abs(value);
  const whole = Math.floor(absolute);
  const fraction = approximateFraction(absolute - whole, maximumDenominator);
  if (fraction.numerator === 0) return `${value < 0 ? "-" : ""}${whole}`;
  return `${value < 0 ? "-" : ""}${whole === 0 && match[1]?.includes("#") ? "" : `${whole} `}${fraction.numerator}/${fraction.denominator}`;
}

function approximateFraction(value: number, maximumDenominator: number): { numerator: number; denominator: number } {
  // Continued fractions find the closest bounded rational without scanning every denominator.
  // Denominators beyond IEEE-754's exact integer range cannot improve the input's precision.
  const maximum = Math.min(Number.MAX_SAFE_INTEGER, maximumDenominator);
  let p0 = 0, q0 = 1, p1 = 1, q1 = 0, remaining = value;
  for (let iteration = 0; iteration < 128; iteration++) {
    const integer = Math.floor(remaining);
    const p2 = p0 + integer * p1, q2 = q0 + integer * q1;
    if (!Number.isSafeInteger(q2) || q2 > maximum) break;
    [p0, q0, p1, q1] = [p1, q1, p2, q2];
    const rest = remaining - integer;
    if (rest === 0) return { numerator: p1, denominator: q1 };
    remaining = 1 / rest;
  }
  const k = Math.floor((maximum - q0) / q1);
  const first = { numerator: p0 + k * p1, denominator: q0 + k * q1 };
  const second = { numerator: p1, denominator: q1 };
  const firstError = Math.abs(value - first.numerator / first.denominator), secondError = Math.abs(value - second.numerator / second.denominator);
  const best = firstError < secondError || firstError === secondError && first.denominator < second.denominator ? first : second;
  const divisor = gcd(best.numerator, best.denominator);
  return { numerator: best.numerator / divisor, denominator: best.denominator / divisor };
}

function formatSerialDate(serial: number, section: string, dateSystem: "1900" | "1904", locale: string): string {
  if (serial < 0) return "#".repeat(8);
  const fields = section.replace(/"[^"]*"|\\./g, "");
  const elapsed = /\[(?:h+|m+|s+)\]/i.test(fields);
  const precision = /(?:s|s\])\.(0+)/i.exec(fields)?.[1]?.length ?? 0;
  // Round once before splitting totals and clock components so carries agree.
  const quantum = elapsed && /s/i.test(fields) ? 10 ** Math.max(0, 3 - precision) : 1;
  const totalMs = Math.round(serial * 86_400_000 / quantum) * quantum;
  const wholeDays = Math.floor(totalMs / 86_400_000);
  const fakeLeapDay = dateSystem === "1900" && wholeDays === 60;
  const base = dateSystem === "1904" ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
  const adjustedDays = dateSystem === "1900" && wholeDays > 60 ? wholeDays - 1 : wholeDays;
  const date = new Date(base + adjustedDays * 86_400_000 + totalMs % 86_400_000);
  const parts = {
    year: fakeLeapDay ? 1900 : date.getUTCFullYear(),
    month: fakeLeapDay ? 2 : date.getUTCMonth() + 1,
    day: fakeLeapDay ? 29 : date.getUTCDate(),
    hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds(), millisecond: date.getUTCMilliseconds(),
  };
  const hasAmPm = /AM\/PM/i.test(section);
  let output = "";
  for (let index = 0; index < section.length;) {
    if (section[index] === '"') {
      const end = section.indexOf('"', index + 1);
      output += section.slice(index + 1, end < 0 ? section.length : end);
      index = end < 0 ? section.length : end + 1;
      continue;
    }
    if (section[index] === "\\" && section[index + 1] !== undefined) {
      output += section[index + 1];
      index += 2;
      continue;
    }
    const remaining = section.slice(index);
    const duration = /^\[(h+|m+|s+)\]/i.exec(remaining);
    if (duration) {
      const unit = duration[1]!.toLowerCase();
      const divisor = unit.startsWith("h") ? 3_600_000 : unit.startsWith("m") ? 60_000 : 1000;
      output += pad(Math.floor(totalMs / divisor), unit.length);
      index += duration[0].length;
      continue;
    }
    const ampm = /^AM\/PM/i.exec(remaining);
    if (ampm !== null) {
      output += parts.hour < 12 ? "AM" : "PM";
      index += ampm[0].length;
      continue;
    }
    const token = /^(y+|m+|d+|h+|s+)/i.exec(remaining)?.[0];
    if (token !== undefined) {
      const lower = token.toLowerCase();
      const symbol = lower[0]!;
      const minuteToken = symbol === "m" && isMinuteToken(section, index, token.length);
      output += symbol === "y" ? formatYear(parts.year, token.length)
        : symbol === "d" ? formatDay(parts.day, token.length, date, locale, fakeLeapDay)
        : symbol === "m" && !minuteToken ? formatMonth(parts.month, token.length, date, locale)
        : symbol === "m" ? pad(parts.minute, token.length)
        : symbol === "h" ? pad(hasAmPm ? (parts.hour % 12 || 12) : parts.hour, token.length)
        : pad(parts.second, token.length);
      index += token.length;
      continue;
    }
    if (section[index] === "." && /^\.0+/.test(remaining)) {
      const length = /^\.0+/.exec(remaining)![0].length - 1;
      output += `.${parts.millisecond.toString().padStart(3, "0").slice(0, length)}`;
      index += length + 1;
      continue;
    }
    output += section[index];
    index += 1;
  }
  return output;
}

function formatYear(year: number, length: number): string {
  return length <= 2 ? String(year % 100).padStart(2, "0") : String(year).padStart(length, "0");
}

function formatMonth(month: number, length: number, _date: Date, locale: string): string {
  if (length === 1) return String(month);
  if (length === 2) return pad(month, 2);
  const formatted = new Intl.DateTimeFormat(locale, { month: length === 3 ? "short" : "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, month - 1, 1)));
  return length === 5 ? formatted[0] ?? "" : formatted;
}

function formatDay(day: number, length: number, date: Date, locale: string, fake: boolean): string {
  if (length === 1) return String(day);
  if (length === 2) return pad(day, 2);
  if (fake) return length === 3 ? "Wed" : "Wednesday";
  return new Intl.DateTimeFormat(locale, { weekday: length === 3 ? "short" : "long", timeZone: "UTC" }).format(date);
}

function isMinuteToken(section: string, start: number, length: number): boolean {
  const before = section.slice(0, start).toLowerCase();
  const after = section.slice(start + length).toLowerCase();
  return /h[^a-z]*$/.test(before) || /^[^a-z]*s/.test(after);
}

function splitSections(code: string): string[] {
  const sections: string[] = [];
  let current = "";
  let quoted = false;
  let bracketDepth = 0;
  for (let index = 0; index < code.length; index += 1) {
    const character = code[index]!;
    if (character === '"') quoted = !quoted;
    if (!quoted && character === "[") bracketDepth += 1;
    if (!quoted && character === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    if (!quoted && bracketDepth === 0 && character === ";") {
      sections.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  sections.push(current);
  return sections.slice(0, 4);
}

function removeDecorators(section: string): string {
  return section.replace(/\[(?:Black|Blue|Cyan|Green|Magenta|Red|White|Yellow|Color\d+|[<>=].*?)\]/gi, "").replace(/_.|\*./g, "");
}

function looksLikeDate(section: string): boolean {
  const unquoted = section.replace(/"[^"]*"/g, "").replace(/\\./g, "");
  return /(?:y+|d+|h+|s+|AM\/PM|\[h+\]|\[m+\]|\[s+\])/i.test(unquoted);
}

function literalText(source: string): string {
  return source.replace(/"([^"]*)"/g, "$1").replace(/\\(.)/g, "$1").replace(/_.|\*./g, "").replace(/\[[^\]]+\]/g, "");
}

function generalNumber(value: number): string {
  return Object.is(value, -0) ? "0" : String(value);
}

function pad(value: number, length: number): string {
  return length <= 1 ? String(value) : String(value).padStart(length, "0");
}

function gcd(left: number, right: number): number {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b !== 0) [a, b] = [b, a % b];
  return a || 1;
}
