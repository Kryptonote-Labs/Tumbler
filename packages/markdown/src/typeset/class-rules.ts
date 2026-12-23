import { latexBaseClass, latexBaseSize, readLatexClass, type LatexBaseSize } from '../latex-class';
import { latexEnvironmentName } from '../latex-environments';
import { latexLength } from '../latex-lengths';
import type { LatexPageLayout } from '../latex-layout';
import { latexListOptions } from '../latex-list';
import { readLatexPackages } from '../latex-preamble';
import { latexBaseFontMetrics, texPoint } from '../latex-size-table';
import { rigid, type Flex } from './vertical';

/** The gaps around and inside a list, from \@listi and its siblings. */
export type ListSpacing = {
  margin: number; top: number; partial: number; paragraph: number; item: number;
  /** How far the gaps above the list, inside it and between its items give on a full page. */
  flex: { top: Flex; paragraph: Flex; item: Flex };
};

/** What size10.clo and its siblings set for each depth: \topsep, \parsep and \itemsep, in points. */
const listSizes = { 8: [6, 4], 9: [6, 4], 10: [8, 4], 11: [9, 4.5], 12: [10, 5], 14: [12, 6], 17: [14, 7], 20: [16, 8] } as const;
/** The first depth inside \small, which the abstract uses. */
const smallLists: Partial<Record<LatexBaseSize, readonly [number, number]>> = { 10: [4, 2], 11: [6, 3], 12: [9, 4.5] };

const give = (stretch: number, shrink: number): Flex => [stretch * texPoint, shrink * texPoint];
/** The plus and minus parts of those lengths for the first two depths, \partopsep included. */
function listFlex(points: LatexBaseSize, depth: number, small: boolean): ListSpacing['flex'] {
  const step = points < 11 ? 0 : points < 12 ? 1 : 2;
  const inner = depth ? give(1, 1) : small && step === 0 ? give(1, 1) : give(step === 2 && !small ? 2.5 : 2, 1);
  if (depth > 1) return { top: give(1, 2), paragraph: rigid, item: give(1, 1) };
  const top = depth ? [step === 2 ? 2.5 : 2, 1] : small ? [step === 2 ? 3 : 2, step === 2 ? 5 : 2] : [[2, 4], [3, 5], [4, 6]][step]!;
  const partial = step === 2 ? 2 : 1;
  return { top: give(top[0]! + partial, top[1]! + partial), paragraph: inner, item: inner };
}

/** The spacing rules of the standard classes, read once from the preamble. */
export function classRules(prefix: string, layout: LatexPageLayout) {
  const points = latexBaseSize(prefix);
  const { name, options } = readLatexClass(prefix);
  const base = latexBaseClass(name);
  const chaptered = base === 'report' || base === 'book';
  const quad = layout.typography?.text.quad ?? layout.fontSize;
  const letter = base === 'letter';
  const spaced = layout.paragraphSpacing > 0 && readLatexPackages(prefix).some((item) => item.name === 'parskip');
  const narrow = layout.columns === 2;
  const margins = [narrow ? 2 : 2.5, 2.2, 1.87, 1.7, narrow ? 0.5 : 1, narrow ? 0.5 : 1];
  const partial = spaced || letter ? 0 : (points === 10 ? 2 : 3) * texPoint;

  return {
    points,
    base,
    chaptered,
    quad,
    narrow,
    letter,
    /** What the parskip package takes off the gaps around a heading. */
    headingTrim: spaced ? layout.paragraphSpacing : 0,
    /** Reports and any class asked for a title page put the title and abstract on their own page. */
    titlePage: options.findLast((option) => /^(?:no)?titlepage$/.test(option)) === 'titlepage' || (chaptered && !options.includes('notitlepage')),
    size: (command: Parameters<typeof latexBaseFontMetrics>[1]) => latexBaseFontMetrics(points, command),
    list(depth: number, open: string | undefined, paragraphGap: number, em: number, small = false): ListSpacing {
      const [top, paragraph] = (small && smallLists[points]) || listSizes[points];
      const spacing: ListSpacing = {
        margin: (margins[depth] ?? 1) * quad,
        partial,
        flex: spaced || letter ? { top: rigid, paragraph: [layout.paragraphStretch ?? 0, 0], item: rigid } : listFlex(points, depth, small),
        ...(spaced
          ? { top: 0, paragraph: paragraphGap, item: 0 }
          : letter
            ? { top: (depth < 2 ? 0.4 : 0.2) * em, paragraph: 0, item: (depth < 2 ? 0.4 : 0.2) * em }
          : depth === 0
            ? { top: top * texPoint, paragraph: paragraph * texPoint, item: paragraph * texPoint }
            : depth === 1
              ? { top: (points === 12 ? 5 : points === 11 ? 4.5 : 4) * texPoint, paragraph: 2 * texPoint, item: 2 * texPoint }
              : { top: 2 * texPoint, paragraph: 0, item: 2 * texPoint }),
      };
      const options = open && /^(?:itemize|enumerate|description)$/.test(latexEnvironmentName(open) ?? '') && latexListOptions(open, prefix);
      if (!options) return spacing;
      const length = (value: string | undefined) => latexLength(value, quad, 0.43 * quad);
      if (options.tight) {
        spacing.item = spacing.paragraph = 0;
        spacing.flex = { ...spacing.flex, item: rigid, paragraph: rigid };
      }
      if (options.tight === 'all') spacing.top = spacing.partial = 0;
      spacing.margin = length(options.leftMargin) ?? spacing.margin;
      spacing.item = length(options.itemSeparation) ?? spacing.item;
      spacing.top = length(options.topSeparation) ?? spacing.top;
      return spacing;
    },
  };
}
export type ClassRules = ReturnType<typeof classRules>;

/** \@startsection for each heading: size, gap above and below in ex, and whether text follows on the line. */
export const sections = {
  section: { size: 'Large', above: 3.5, below: 2.3 },
  subsection: { size: 'large', above: 3.25, below: 1.5 },
  subsubsection: { size: 'normalsize', above: 3.25, below: 1.5 },
  paragraph: { size: 'normalsize', above: 3.25, below: undefined },
  subparagraph: { size: 'normalsize', above: 3.25, below: undefined },
} as const;
