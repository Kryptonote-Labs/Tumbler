import { expect, test } from 'bun:test';
import { parseLosslessXml } from '@tumblerjs/ooxml';
import { readSlideTiming } from '../src/timing.ts';

test('unaddressable imports preserve filter names and timing without inventing editable IDs', () => {
  const effects = ['wheel(4)', 'strips(upLeft)', 'checkerboard']
    .map(
      (filter, i) =>
        `<p:par><p:cTn ${i ? 'id="2"' : ''} nodeType="clickEffect"><p:childTnLst>
      <p:animEffect filter="${filter}"><p:cBhvr><p:cTn id="${i + 3}" dur="300"/>
        <p:tgtEl><p:spTgt spid="2"/></p:tgtEl></p:cBhvr></p:animEffect>
    </p:childTnLst></p:cTn></p:par>`,
    )
    .join('');
  const source = parseLosslessXml(
    new TextEncoder().encode(
      `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
    <p:timing><p:tnLst><p:seq><p:cTn id="1" nodeType="mainSeq"><p:childTnLst>${effects}</p:childTnLst>
    </p:cTn></p:seq></p:tnLst></p:timing></p:sld>`,
    ),
  );
  const timing = readSlideTiming(source.root);
  expect(timing.animations).toHaveLength(3);
  expect(timing.animations.every((cue) => !cue.id && !cue.editable && cue.duration === 300)).toBe(
    true,
  );
  expect(timing.editingRestriction).toContain('unique timing IDs');
  expect(timing.animations[0]!.tracks![0]!.behavior).toMatchObject({
    description: 'animEffect: wheel(4)',
  });
});
