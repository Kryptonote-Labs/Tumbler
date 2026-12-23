import { latexLength } from '../latex-lengths';

export type Rule =
  | { kind: 'line' | 'top' | 'middle' | 'bottom' }
  | { kind: 'part' | 'thin'; from: number; to: number; trim: [number, number] }
  | { kind: 'space'; length: number };

const ruleCommand = /\\(hline|toprule|midrule|bottomrule|addlinespace|cline|cmidrule)(?![A-Za-z@])\s*(?:\(([^)]*)\))?\s*(?:\[([^\]]*)\])?\s*(?:\{\s*(\d+)\s*-\s*(\d+)\s*\})?/g;
const fullRules = { hline: 'line', toprule: 'top', midrule: 'middle', bottomrule: 'bottom' } as const;

/** The rules some source draws, in order. */
export function rulesOf(source: string, em: number): Rule[] {
  return [...source.replace(/((?:^|[^\\])(?:\\\\)*)%[^\n]*(?:\n|$)/g, '$1').matchAll(ruleCommand)].map(([, name, trims = '', option, from, to]): Rule => {
    if (name === 'addlinespace') return { kind: 'space', length: latexLength(option, em) ?? 0.5 * em };
    if (name !== 'cline' && name !== 'cmidrule') return { kind: fullRules[name as keyof typeof fullRules] };
    const trim = (side: string) => {
      const found = new RegExp(side + '(?:\\{([^}]*)\\})?').exec(trims);
      return found ? (latexLength(found[1], em) ?? 0.5 * em) : 0;
    };
    return { kind: name === 'cline' ? 'part' : 'thin', from: Number(from) - 1, to: Number(to), trim: [trim('l'), trim('r')] };
  });
}
