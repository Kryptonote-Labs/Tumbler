import { everydaySummary, parseEverydaySummary, type EverydaySummary } from './everyday/summary.ts';
import { dimensions, type CompatibilityReport, type Dimension, type Status } from './model.ts';

export interface CommentData {
  readonly everyday?: EverydaySummary;
  readonly schemaVersion: 3;
  readonly commit: string;
  readonly contractHash: string;
  readonly inventory: CompatibilityReport['inventory'];
  readonly targets: readonly { readonly id: string; readonly dimension: Dimension; readonly status: Status; readonly definitionHash: string }[];
}
export function commentData(report: CompatibilityReport): CommentData {
  return { ...(report.everyday ? { everyday: everydaySummary(report.everyday) } : {}), schemaVersion: 3, commit: report.provenance.commit, contractHash: report.contractHash, inventory: report.inventory,
    targets: report.coverageTargets.map(({ id, dimension, status, definitionHash }) => ({ id, dimension, status, definitionHash })) };
}

/** The privileged commenter reads only bounded, validated data, never PR-provided Markdown or code. */
export function parseCommentData(input: unknown): CommentData {
  if (!object(input) || input.schemaVersion !== 3 || !hex(input.commit, 40) || !hex(input.contractHash, 64) || !object(input.inventory) || !Array.isArray(input.targets) || input.targets.length > 100_000) throw new Error('Invalid compatibility summary');
  const { total, mapped, withoutRequirements } = input.inventory;
  if (!integer(total) || !integer(mapped) || !integer(withoutRequirements) || mapped + withoutRequirements !== total) throw new Error('Invalid inventory counts');
  const seen = new Set<string>();
  const topicDimensions = new Map<string, Set<string>>();
  const targets = input.targets.map((item: unknown) => {
    if (!object(item) || typeof item.id !== 'string' || !/^[a-z0-9.:/\-]{1,160}$/.test(item.id) || !dimension(item.dimension) || !status(item.status) || !hex(item.definitionHash, 64) || seen.has(item.id)) throw new Error('Invalid or duplicate requirement result');
    seen.add(item.id);
    const suffix = `/${item.dimension}`;
    if (!item.id.endsWith(suffix)) throw new Error('Target dimension mismatch');
    const topic = item.id.slice(0, -suffix.length);
    const covered = topicDimensions.get(topic) ?? new Set<string>();
    covered.add(item.dimension);
    topicDimensions.set(topic, covered);
    return { id: item.id, dimension: item.dimension, status: item.status, definitionHash: item.definitionHash };
  });
  if (topicDimensions.size !== total || [...topicDimensions.values()].some(items => items.size !== dimensions.length) || targets.length !== total * dimensions.length || dimensions.some(d => targets.filter(item => item.dimension === d).length !== total)) throw new Error('Incomplete standards matrix');
  return { ...(input.everyday === undefined ? {} : { everyday: parseEverydaySummary(input.everyday) }), schemaVersion: 3, commit: input.commit, contractHash: input.contractHash, inventory: { total, mapped, withoutRequirements }, targets };
}

export const commentMarker = '<!-- tumbler-word-compatibility -->';
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function hex(value: unknown, length: number): value is string { return typeof value === 'string' && new RegExp(`^[a-f0-9]{${length}}$`).test(value); }
function integer(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000; }
function dimension(value: unknown): value is Dimension { return typeof value === 'string' && dimensions.some(item => item === value); }
function status(value: unknown): value is Status { return value === 'verified' || value === 'failed' || value === 'blocked' || value === 'untested'; }
