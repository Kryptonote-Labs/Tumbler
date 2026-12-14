export interface TextMatch {
  start: number;
  end: number;
}
export interface TextSearchOptions {
  readonly matchCase?: boolean;
  readonly wholeWord?: boolean;
  readonly locale?: string;
}
/** Literal, Unicode-aware search. Results never split graphemes or cross object placeholders. */
export function findTextMatches(
  value: string,
  query: string,
  options: TextSearchOptions = {},
): TextMatch[] {
  return createTextMatcher(query, options)(value);
}

/** Compile one literal search for use across many document fragments. */
export function createTextMatcher(query: string, options: TextSearchOptions = {}): (value: string) => TextMatch[] {
  if (!query || !query.isWellFormed() || /[\n\r\uFFFC]/u.test(query)) return () => [];
  query = query.normalize('NFC');
  const expression = new RegExp(
    query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    options.matchCase ? 'gu' : 'giu',
  );
  const wordSegmenter = options.wholeWord ? new Intl.Segmenter(options.locale ?? 'und', { granularity: 'word' }) : undefined;
  let graphemes: Intl.Segmenter | undefined;
  return value => {
    // Printable ASCII already uses one code unit per normalized grapheme.
    let normalized = value;
    let offsets: Map<number, number> | undefined;
    if (/[^ -~]/.test(value)) {
      graphemes ??= new Intl.Segmenter('und', { granularity: 'grapheme' });
      offsets = new Map();
      normalized = '';
      for (const segment of graphemes.segment(value)) {
        offsets.set(normalized.length, segment.index);
        normalized += segment.segment.normalize('NFC');
      }
      offsets.set(normalized.length, value.length);
    }
    const matches: TextMatch[] = [];
    let words: Set<number> | undefined;
    for (const match of normalized.matchAll(expression)) {
      const start = match.index, end = start + match[0].length;
      const originalStart = offsets ? offsets.get(start) : start;
      const originalEnd = offsets ? offsets.get(end) : end;
      if (originalStart === undefined || originalEnd === undefined) continue;
      if (wordSegmenter && !words) {
        words = new Set([normalized.length]);
        for (const segment of wordSegmenter.segment(normalized)) {
          words.add(segment.index);
          words.add(segment.index + segment.segment.length);
        }
      }
      if (!words || (words.has(start) && words.has(end))) matches.push({ start: originalStart, end: originalEnd });
    }
    return matches;
  };
}
