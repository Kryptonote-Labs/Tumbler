import { everydayTasks } from './everyday/catalog.ts';
import { count } from './evaluate.ts';
import { commentMarker, type CommentData } from './summary.ts';

export interface Job {
  id: number;
  name: string;
  steps?: readonly { name: string; conclusion: string | null }[];
}

// Step names come from compatibility.yml. Only these labels and GitHub job IDs
// reach Markdown, even if a branch supplies arbitrary job names or log output.
const formats = [
  ['DOCX', [
    ['Writer, SDK and editing', 'qualify (head)', 'Collect evidence'],
  ]],
  ['XLSX', [
    ['Calc round trip', 'libreoffice', 'Round-trip with LibreOffice'],
    ['SDK', 'open-xml-sdk', 'Validate spreadsheets with Open XML SDK'],
  ]],
  ['PPTX', [
    ['Impress round trip', 'impress', 'Round-trip with Impress'],
    ['SDK', 'open-xml-sdk', 'Validate presentations with Open XML SDK'],
  ]],
  ['PDF', [
    ['PDFium rendering', 'pdf', 'Compare native rendering with PDFium'],
  ]],
  ['InkML', [
    ['W3C schema', 'inkml-schema', 'Validate source and edited InkML against the W3C schema'],
    ['DOCX embedding', 'open-xml-sdk', 'Validate native ink embedding with Open XML SDK'],
  ]],
] as const;

type Result = Pick<CommentData['targets'][number], 'id' | 'definitionHash' | 'status'>;

function changes(label: string, head: readonly Result[], base: readonly Result[]) {
  const old = new Map(base.map(item => [item.id, item]));
  let gained = 0, lost = 0, comparable = 0;
  for (const item of head) {
    const before = old.get(item.id);
    if (before?.definitionHash !== item.definitionHash) continue;
    comparable++;
    if (item.status === 'verified' && before.status !== 'verified') gained++;
    if (item.status !== 'verified' && before.status === 'verified') lost++;
  }
  const notes = [];
  if (lost) notes.push(`**${lost} lost verification**`);
  if (gained) notes.push(`${gained} newly verified`);
  if (comparable !== head.length || comparable !== base.length) notes.push('scope changed');
  return notes.length ? [`${label} · ${notes.join(', ')}`] : [];
}

export function formatPullRequest(
  jobs: readonly Job[], runUrl: string, sha: string, conclusion: string,
  head?: CommentData, base?: CommentData,
): string {
  const lines = [commentMarker, '**Document compatibility**', '',
    '| Format | Required checks | Result |', '| --- | --- | --- |'];
  for (const [format, checks] of formats) {
    const failures: string[] = [], missing: string[] = [], labels: string[] = [];
    for (const [label, name, step] of checks) {
      const job = jobs.find(job => job.name === name);
      const result = job?.steps?.find(item => item.name === step)?.conclusion;
      const link = job && Number.isSafeInteger(job.id) ? `[${label}](${runUrl}/job/${job.id})` : label;
      labels.push(link);
      if (result === 'failure') failures.push(label);
      else if (result !== 'success' || (format === 'DOCX' && !head)) missing.push(label);
    }
    const issues = [];
    if (failures.length) issues.push(`Failed · ${failures.join(', ')}`);
    if (missing.length) issues.push(`Unverified · ${missing.join(', ')}`);
    const status = issues.length ? `**${issues.join(' / ')}**` : 'Passed';
    lines.push(`| ${format} | ${labels.join(' · ')} | ${status} |`);
  }
  if (conclusion !== 'success')
    lines.splice(2, 0, '', conclusion === 'failure' ? '**Workflow failed.**' : '**Workflow incomplete.**');
  if (head && base) {
    const delta = changes('Word standards', head.targets, base.targets);
    if (head.everyday && base.everyday) {
      delta.push(...changes('Word tasks', head.everyday.tasks, base.everyday.tasks));
    } else if (head.everyday || base.everyday) delta.push('Word task comparison unavailable.');
    lines.push('', delta.length ? delta.join('  \n') : 'Word verification unchanged from base.');
  } else if (head) lines.push('', 'Word base comparison unavailable.');
  if (head?.everyday) {
    const tasks = head.everyday.tasks;
    const stats = count(tasks.map(task => task.status));
    const failed = everydayTasks.filter(task => tasks.some(t => t.id === task.id && t.status === 'failed'));
    const counts = [`${stats.verified}/${stats.total} verified`];
    if (stats.failed) counts.push(`${stats.failed} failed`);
    if (stats.blocked) counts.push(`${stats.blocked} blocked`);
    if (stats.untested) counts.push(`${stats.untested} untested`);
    lines.push('', `Word tasks (including optional) · ${counts.join(', ')}`);
    if (failed.length) lines.push('', `Failed tasks · ${failed.slice(0, 5).map(task => task.title).join(' · ')}${failed.length > 5 ? ' …' : ''}`);
  }
  lines.push('', `[Run and evidence](${runUrl}) · \`${sha.slice(0, 12)}\``, '', 'Written on behalf of Alex by GPT-6.3 Astra');
  return lines.join('\n');
}
