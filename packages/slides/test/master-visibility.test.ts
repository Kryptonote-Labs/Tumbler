import { expect, test } from 'bun:test';
import { beginPackageTransaction } from '@tumblerjs/opc';
import { createPresentation, applyPresentationCommand, importNativePresentation, openPresentationArtifact } from '../src/index.ts';

test('master decoration can be hidden per slide and restored after reopening', () => {
  const deck = applyPresentationCommand(createPresentation(), { name: 'insert-slide', index: 1 });
  const pkg = deck.document.package;
  const master = pkg.getPart('/ppt/slideMasters/slideMaster1.xml')!;
  const logo = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Logo"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm>
    <a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom></p:spPr></p:sp>`;
  const tx = beginPackageTransaction(pkg);
  const xml = new TextDecoder().decode(pkg.readPart(master));
  tx.replacePart(master.name.value, new TextEncoder().encode(xml.replace('</p:spTree>', logo + '</p:spTree>')));
  const source = openPresentationArtifact(tx.commit());
  const slide = source.document.slides[1]!;
  const command = { name: 'set-master-objects-hidden', slideId: slide.id, hidden: true } as const;
  const hidden = importNativePresentation(source).nativeCommand(command);
  const reopened = openPresentationArtifact(hidden.bytes());
  expect(slide.objects.some(o => o.layer !== 'slide')).toBe(true);
  for (const doc of [hidden.document, reopened.document]) {
    const current = doc.slides[1]!;
    expect(current.objects.map(o => o.key)).toEqual(slide.objects.filter(o => o.layer === 'slide').map(o => o.key));
    expect(current.background).toBe(slide.background);
    expect(current.hidden).toBe(false);
    expect(doc.slides[0]!.objects.map(o => o.key)).toEqual(source.document.slides[0]!.objects.map(o => o.key));
  }
  const restored = importNativePresentation(reopened).nativeCommand({ ...command, hidden: false });
  for (const doc of [restored.document, openPresentationArtifact(restored.bytes()).document])
    expect(doc.slides[1]!.objects.map(o => o.key)).toEqual(slide.objects.map(o => o.key));
});
