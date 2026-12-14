import { expect, test } from 'bun:test';
import { everydayTasks } from '../everyday/catalog.ts';
import { formatPullRequest, type Job } from '../pr-summary.ts';
import { parseCommentData, type CommentData } from '../summary.ts';
import { dimensions } from '../model.ts';
import { matchesHead, newerComment } from '../comment.ts';

const sha = 'a'.repeat(40);
const hash = 'b'.repeat(64);
const data: CommentData = { schemaVersion: 3, commit: sha, contractHash: hash,
  inventory: { total: 1, mapped: 1, withoutRequirements: 0 },
  targets: dimensions.map(dimension => ({ id: `ecma-1:17.3/${dimension}`, dimension, status: 'verified', definitionHash: hash })) };
test('validates untrusted artifacts and rejects injected content and duplicate results', () => {
  expect(parseCommentData(data)).toEqual(data);
  expect(() => parseCommentData({ ...data, targets: [...data.targets, ...data.targets] })).toThrow();
  expect(() => parseCommentData({ ...data, targets: [{ ...data.targets[0], id: '<script>' }] })).toThrow();
  expect(() => parseCommentData({ ...data, inventory: { total: 1, mapped: 2, withoutRequirements: 0 } })).toThrow();
  expect(() => parseCommentData({ ...data, schemaVersion: 1 })).toThrow();
});
const runUrl = 'https://github.com/Kryptonote-Labs/Tumbler/actions/runs/1';
const workflow = Bun.YAML.parse(await Bun.file(new URL('../../../.github/workflows/compatibility.yml', import.meta.url)).text()) as {
  jobs: Record<string, { name?: string; steps: { name?: string }[] }>;
};
const jobs: Job[] = Object.entries(workflow.jobs).map(([id, job], index) => ({
  name: job.name?.replace('${{ matrix.revision }}', 'head') ?? id, id: index + 1, conclusion: 'success',
  steps: job.steps.map(step => ({ name: step.name ?? '', conclusion: 'success' })),
}));

test('shows a compact result for each format and links only trusted job labels', () => {
  const body = formatPullRequest(jobs, runUrl, sha, 'success', data);
  expect(body.match(/Passed/g)).toHaveLength(5);
  expect(body).toContain('Word base comparison unavailable');
  expect(body).not.toContain('%');
  expect(body).toContain(runUrl + '/job/');
  expect(body).toContain('Written on behalf of Alex');
});

test('missing, skipped and failed steps never count as passes', () => {
  const partial = jobs.filter(job => job.name !== 'pdf').map(job => ({
    ...job, steps: job.steps?.map(step => ({
      ...step, conclusion: job.name === 'impress' ? 'failure' : job.name === 'libreoffice' ? 'skipped' : 'success',
    })) ?? [],
  }));
  const body = formatPullRequest(partial, runUrl, sha, 'failure');
  expect(body).toContain('Failed · Impress');
  expect(body).toContain('Unverified · Calc');
  expect(body).toContain('Unverified · PDFium');
  expect(body).toContain('Unverified · Writer');
  expect(body.match(/Passed/g)).toHaveLength(1);
});

test('compares only unchanged definitions and reports lost verification', () => {
  const head: CommentData = { ...data, targets: data.targets.map(item => ({ ...item, status: 'untested' })) };
  expect(formatPullRequest(jobs, runUrl, sha, 'success', head, data)).toContain('6 lost verification');
  const changed = { ...head, targets: head.targets.map(item => ({ ...item, definitionHash: 'c'.repeat(64) })) };
  const body = formatPullRequest(jobs, runUrl, sha, 'success', changed, data);
  expect(body).toContain('scope changed');
  expect(body).not.toContain('lost verification');
  expect(() => parseCommentData({ ...data, targets: data.targets.slice(1) })).toThrow();
});
test('a required pass keeps failed and blocked benchmark tasks visible', () => {
  const head: CommentData = { ...data, everyday: {
    version: 1, inventoryHash: hash, contractHash: hash,
    tasks: everydayTasks.map(({ id, category }, i) => ({ id, category, definitionHash: hash,
      status: i === 0 ? 'failed' : i === 1 ? 'blocked' : 'verified' })),
  } };
  const body = formatPullRequest(jobs, runUrl, sha, 'success', head, data);
  expect(body).toContain('1 failed, 1 blocked');
  expect(body).toContain(everydayTasks[0]!.title);
  expect(body).toContain('Word task comparison unavailable');
});

test('does not post a stale commit, closed PR, or results from a different fork', () => {
  const run = { id: 1, run_attempt: 1, head_sha: sha, head_repository: { id: 42 }, event: 'pull_request' };
  const pr = { number: 50, state: 'open', head: { sha, repo: { id: 42 } }, base: { sha, repo: { full_name: 'Kryptonote-Labs/Tumbler' } } };
  expect(matchesHead(pr, run, 'Kryptonote-Labs/Tumbler')).toBe(true);
  expect(matchesHead({ ...pr, state: 'closed' }, run, 'Kryptonote-Labs/Tumbler')).toBe(false);
  expect(matchesHead(pr, { ...run, head_sha: 'd'.repeat(40) }, 'Kryptonote-Labs/Tumbler')).toBe(false);
  expect(matchesHead(pr, { ...run, head_repository: { id: 43 } }, 'Kryptonote-Labs/Tumbler')).toBe(false);
  expect(newerComment('<!-- word-run:2:1 -->', run)).toBe(true);
  expect(newerComment('<!-- word-run:1:2 -->', run)).toBe(true);
  expect(newerComment('<!-- word-run:1:1 -->', run)).toBe(false);
});
