/** Resolve text at paint time, where the actual font and available width are known. */
export function fitSpreadsheetNumber(
  text: string,
  value: number,
  general: boolean,
  width: number,
  measure: (candidate: string) => number,
): string {
  if (width <= 0) return '';
  if (measure(text) <= width) return text;
  if (general) {
    // Reduce fractional precision without rounding a nonzero number down to zero.
    const fraction = /^-?\d+\.(\d+)$/.exec(text)?.[1];
    if (fraction) {
      for (let places = Math.min(14, fraction.length - 1); places >= 0; places--) {
        const candidate = value.toFixed(places);
        if (Number(candidate) === 0 && value !== 0) break;
        if (measure(candidate) <= width) return candidate;
      }
    }
    // Scientific notation has a fixed exponent field and one digit before the point.
    // Search for the highest fitting precision without measuring every candidate.
    let low = 0, high = 14, best = '';
    while (low <= high) {
      const places = Math.floor((low + high) / 2);
      const [mantissa, exponent = '0'] = value.toExponential(places).split('e');
      const power = Number(exponent);
      const candidate = `${mantissa}E${power < 0 ? '-' : '+'}${String(Math.abs(power)).padStart(2, '0')}`;
      if (measure(candidate) <= width) {
        best = candidate;
        low = places + 1;
      } else high = places - 1;
    }
    if (best) return best;
  }
  const hashWidth = measure('#');
  return hashWidth > 0 ? '#'.repeat(Math.max(1, Math.floor(width / hashWidth))) : '#';
}
