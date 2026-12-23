import type { Node } from 'prosemirror-model';
import { latexLetterPart, readLatexLetterSetting, type LatexLetterPart, type LatexLetterSettings } from '../latex-letter';
import { texPoint } from '../latex-size-table';
import { never, type Column } from './vertical';
import type { Mark, SetBlock } from './document';
import type { Line, Look } from './inline';

/** Lines of a letter, and the block they came from. */
type Part = { node: Node; position: number; start: number; lines: Line[] };

export type LetterTools = {
  column(): Column;
  /** Set a block in lines, from the left edge of the text. */
  lines(node: Node, start: number, width: number): Line[];
  /** Words that stand nowhere in the document, set as a paragraph. */
  printed(source: string): Node;
  /** Add lines that already have their places. */
  add(block: Omit<SetBlock, 'x' | 'width' | 'opening'>): void;
  /** Go through the blocks of the letter. Those not taken are set as ordinary text. */
  visit(take: (node: Node, position: number) => boolean): void;
  notes(node: Node, start: number): void;
  /** Whether the caret is in a block with nothing in it. */
  writing(node: Node, position: number): boolean;
  look: Look;
  measure: number;
  leading: number;
  paragraphGap: number;
};

const moved = (lines: readonly Line[], by: number) => by === 0 ? [...lines] : lines.map((line): Line => ({
  ...line, x: line.x + by, cells: line.cells.map((cell) => ({ ...cell, x: cell.x + by })),
}));
/** Where the words of a line end. Its own width runs on to the edge of the text. */
const end = ({ x, cells }: Line) => Math.max(x, ...cells.map((cell) => cell.x + cell.width));
const widest = (parts: readonly Part[]) => Math.max(0, ...parts.flatMap(({ lines }) => lines.map(end)));

/** Set one letter, following letter.cls: who it is from, the date, who it is to, and how it ends. */
export function setLetter(letter: Node, position: number, { preamble, above }: { preamble: LatexLetterSettings; above: LatexLetterSettings }, tools: LetterTools) {
  const { leading, measure, paragraphGap, look } = tools;
  const column = tools.column();
  const strut = { height: 0.7 * leading, depth: 0.3 * leading };
  /** An empty line is as tall as one with words. */
  const letterHeight = look.font.measure('x').height;
  const settings = new Map(above);
  const found = new Map<LatexLetterPart, { node: Node; position: number }>();
  letter.forEach((node, offset) => {
    readLatexLetterSetting(node, settings);
    const part = latexLetterPart(node);
    if (part && !found.has(part)) found.set(part, { node, position: position + 1 + offset });
  });

  /** The lines of one part: the ones in the document, or those its settings print. */
  function part(name: 'address' | 'date' | 'signature' | 'recipient', width = measure): Part | undefined {
    const block = found.get(name);
    const changed = name === 'signature' ? settings.get('signature') !== preamble.get('signature') || settings.get('name') !== preamble.get('name')
      : name !== 'recipient' && settings.get(name) !== preamble.get(name);
    if (block && !changed) {
      const { node, position } = block;
      if (!node.childCount && name !== 'signature' && name !== 'recipient' && !tools.writing(node, position)) return;
      return { node, position, start: position + 1, lines: tools.lines(node, position + 1, width) };
    }
    const source = name === 'recipient' ? '' : name === 'signature' ? settings.get('signature') || settings.get('name') : settings.get(name);
    return source ? { node: letter, position, start: position, lines: tools.lines(tools.printed(source), position, width) } : undefined;
  }

  /** Put lines in one box, which text around it meets at its middle or at its first line. */
  function box(parts: readonly (Part & { above: number; mark?: Omit<Mark, 'baseline'> })[], first: number, at: 'middle' | 'top') {
    let y = 0;
    let depth = 0;
    const rows = parts.map((part, index) => ({
      part,
      baselines: part.lines.map((line, row) => {
        y += index || row ? Math.max(leading, depth + line.height + texPoint) + (row ? 0 : part.above) : first;
        depth = line.depth;
        const baseline = y;
        y += line.after ?? 0;
        return baseline;
      }),
    }));
    const height = y + Math.max(depth, strut.depth);
    const rise = at === 'top' ? first : height / 2;
    const top = column.line(rise, height - rise, leading) - rise;
    for (const { part: { above, mark, ...part }, baselines } of rows) {
      const placed = baselines.map((baseline) => top + baseline);
      tools.add({ ...part, baselines: placed, marks: mark ? [{ ...mark, baseline: placed[0]! }] : [], top: placed[0]! - strut.height, bottom: placed.at(-1)! + strut.depth });
      if (part.node !== letter) tools.notes(part.node, part.start);
    }
  }

  /** Place lines one below the other in the running text. */
  function run({ node, position, start, lines }: Part) {
    const baselines = lines.map((line) => {
      const baseline = column.line(line.height || letterHeight, line.depth, leading);
      if (line.after) column.skip(line.after);
      return baseline;
    });
    tools.add({ node, position, start, lines, baselines, marks: [], top: baselines[0]! - (lines[0]!.height || letterHeight), bottom: column.bottom });
    if (node !== letter) tools.notes(node, start);
  }

  const address = part('address');
  let headed = false;
  function head() {
    if (headed) return;
    headed = true;
    const date = part('date');
    if (address) {
      const parts = [{ ...address, above: 0 }, ...(date ? [{ ...date, above: 2 * paragraphGap }] : [])];
      const left = measure - widest(parts);
      box(parts.map((part) => ({ ...part, lines: moved(part.lines, left) })), strut.height, 'middle');
    } else if (date) {
      column.skip(paragraphGap);
      run({ ...date, lines: date.lines.flatMap((line) => moved([line], measure - end(line))) });
    }
    column.skip(3 * paragraphGap);
    const recipient = part('recipient');
    if (recipient) {
      run(recipient);
      // The class ends the name's line itself, and pulls back when no address follows.
      if (recipient.lines.length < 2) column.skip(-paragraphGap);
    }
  }

  tools.visit((node, at) => {
    const kind = latexLetterPart(node);
    if (kind === 'address' || kind === 'date' || kind === 'recipient' || kind === 'signature' || readLatexLetterSetting(node)) return true;
    head();
    if (!kind) return false;
    const start = at + 1;
    if (kind === 'opening') {
      column.skip(3 * paragraphGap);
      run({ node, position: at, start, lines: tools.lines(node, start, measure) });
      column.penalty(never);
      return true;
    }
    if (kind === 'closing') {
      const indent = address ? measure / 2 : 0;
      const signature = part('signature', measure - measure / 2);
      const parts = [
        { node, position: at, start, lines: tools.lines(node, start, measure - measure / 2), above: 0 },
        ...(signature ? [{ ...signature, above: 6 * paragraphGap }] : []),
      ];
      column.penalty(never);
      column.skip(2 * paragraphGap);
      box(parts.map((part) => ({ ...part, lines: moved(part.lines, indent) })), parts[0]!.lines[0]!.height || letterHeight, 'middle');
      return true;
    }
    const text = kind + ': ';
    const hang = look.font.measure(text).width;
    const lines = moved(tools.lines(node, start, measure - hang), hang);
    column.skip(paragraphGap);
    box([{ node, position: at, start, lines, above: 0, mark: { text, look, x: 0 } }], lines.length > 1 ? Math.max(lines[0]!.height, look.font.measure(text).height) : strut.height, 'top');
    return true;
  });
  head();
}
