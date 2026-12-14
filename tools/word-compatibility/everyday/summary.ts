import type { Status } from '../model.ts';
import { everydayTasks, type Category } from './catalog.ts';
import type { EverydayReport } from './evaluate.ts';
export interface EverydaySummary {
  readonly version: 1;
  readonly inventoryHash: string;
  readonly contractHash: string;
  readonly tasks: readonly { readonly id: string; readonly category: Category; readonly status: Status; readonly definitionHash: string }[];
}
export function everydaySummary(report: EverydayReport): EverydaySummary {
  return { version: 1, inventoryHash: report.inventoryHash, contractHash: report.contractHash,
    tasks: report.tasks.map(({ id, category, status, definitionHash }) => ({ id, category, status, definitionHash })) };
}
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const hash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export function parseEverydaySummary(value: unknown): EverydaySummary {
  if (!object(value) || value.version !== 1 || !hash(value.inventoryHash) || !hash(value.contractHash) || !Array.isArray(value.tasks) || value.tasks.length !== everydayTasks.length) throw new Error('Invalid everyday summary');
  const seen = new Set<string>();
  const tasks = value.tasks.map((task: unknown) => {
    if (!object(task) || typeof task.id !== 'string' || seen.has(task.id) || !hash(task.definitionHash)) throw new Error('Invalid everyday task');
    const definition = everydayTasks.find(item => item.id === task.id);
    if (!definition || definition.category !== task.category || !['verified', 'failed', 'blocked', 'untested'].includes(String(task.status))) throw new Error('Invalid everyday task status/category');
    seen.add(task.id);
    return { id: task.id, category: definition.category, status: task.status as Status, definitionHash: task.definitionHash };
  });
  return { version: 1, inventoryHash: value.inventoryHash, contractHash: value.contractHash, tasks };
}
