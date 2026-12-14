import type { SlideAnimation } from './animation.ts';
import type { LosslessXmlElement } from '@tumblerjs/ooxml';
import { readAnimationCues } from './animation-reader.ts';
import { animationChild, animationChildren, animationAttribute } from './animation-xml.ts';
import { readSlideTransition } from './transition-reader.ts';
import { isSlideTransitionKind } from './transitions.ts';
export type { SlideAnimation } from './animation.ts';
export type { SlideTransition } from './transitions.ts';

/** Read behaviors and finite main-sequence timing without dropping unsupported durations. */
export function readSlideTiming(root: LosslessXmlElement) {
  const timing = animationChild(root, 'timing');
  const result = readAnimationCues(timing);
  const nodes: LosslessXmlElement[] = [];
  const visit = (node: LosslessXmlElement) => {
    nodes.push(node);
    animationChildren(node).forEach(visit);
  };
  if (timing) visit(timing);
  const main = nodes.some(
    (node) => node.localName === 'cTn' && animationAttribute(node, 'nodeType') === 'mainSeq',
  );
  const unsafe = nodes.some(
    (node) =>
      node.localName === 'tn' ||
      node.localName === 'excl' ||
      ['interactiveSeq', 'clickPar'].includes(animationAttribute(node, 'nodeType') ?? ''),
  );
  const containerRepeats = nodes.some(
    (node) =>
      node.localName === 'cTn' &&
      animationChild(node, 'childTnLst') &&
      ((animationAttribute(node, 'repeatCount') !== undefined &&
        animationAttribute(node, 'repeatCount') !== '1000') ||
        animationAttribute(node, 'repeatDur') !== undefined ||
        ['1', 'true'].includes(animationAttribute(node, 'autoRev') ?? '')),
  );
  // Effects without a unique timing identity cannot be safely addressed by the XML writer.
  const ids = new Set<string>();
  const duplicate = new Set<string>();
  for (const cue of result.animations) {
    if (!cue.id) continue;
    if (ids.has(cue.id)) duplicate.add(cue.id);
    ids.add(cue.id);
  }
  const missingIdentity = ids.size !== result.animations.length;
  const editingRestriction = containerRepeats
    ? 'This slide contains repeated animation containers that are preserved but cannot be edited yet.'
    : unsafe
      ? 'This slide contains interactive timing that is preserved but cannot be edited yet.'
      : missingIdentity
        ? 'Imported effects without unique timing IDs are preserved but cannot be edited.'
        : timing && result.animations.length && !main
          ? 'This imported timing layout is preserved but cannot be edited yet.'
          : undefined;
  const transition = readSlideTransition(root);
  const warnings = [...result.warnings];
  if (containerRepeats)
    warnings.push('Repeated animation containers are preserved but cannot be played yet.');
  if (transition && !isSlideTransitionKind(transition.kind))
    warnings.push(`Slide transition ${transition.kind} is preserved but cannot be played.`);
  return {
    ...result,
    animations: result.animations.map<SlideAnimation>((cue) => {
      if (cue.id && duplicate.has(cue.id)) {
        const { id: _, ...effect } = cue;
        return { ...effect, editable: false };
      }
      return containerRepeats ? { ...cue, editable: false } : cue;
    }),
    transition,
    warnings,
    editingRestriction,
  };
}
