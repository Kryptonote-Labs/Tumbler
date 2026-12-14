import { slideTextValue } from './editing.ts';
import type { SlideObject } from './model.ts';

const title = (role: string) => role === 'title' || role === 'ctrTitle';

/** Prefer occupied slots when reducing a layout. If content exceeds the available
 * slots, leave those boxes in place rather than widening one over its neighbours. */
export function layoutPlaceholders(existing: readonly SlideObject[], roles: readonly string[]) {
  const used = new Set<SlideObject>();
  const preserve = new Set<SlideObject>();
  const matches = roles.map((role) => {
    const sameKind = (candidate: string) => title(candidate) === title(role);
    const candidates = existing.filter(o => sameKind(o.placeholder!));
    const slots = roles.filter(sameKind).length;
    const occupied = candidates.filter(o => slideTextValue(o));
    if (occupied.length > slots) for (const o of occupied) preserve.add(o);
    const match = (candidates.length > slots && occupied.length <= slots
      ? [...occupied, ...candidates] : candidates).find(o => !used.has(o));
    if (match) used.add(match);
    return match;
  });
  const remove = new Set(existing.filter(o => !used.has(o) && !slideTextValue(o)));
  return { matches, preserve, remove };
}
