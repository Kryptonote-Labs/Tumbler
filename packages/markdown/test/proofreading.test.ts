import { expect, test } from 'bun:test';
import { parseNote } from '../src/index';
import { parseLatex } from '../src/latex';
import { noteProseSnapshot } from '../src/proofreading';

test('LaTeX proofreading reads contractions as whole words', () => {
  const snapshot = noteProseSnapshot(parseLatex("You're building."));
  expect(snapshot.text).toBe('You’re building.\n');
  expect(snapshot.range(0, 'You’re'.length)).toEqual({ from: 1, to: 7 });
});

test('proofreading reads whole formatted words and excludes inline and block code', () => {
  const document = parseNote('app**reci**atedd and `ignoreInline`\n\n```java\nignoreBlock();\n```');
  const snapshot = noteProseSnapshot(document);
  expect(snapshot.text).toStartWith('appreciatedd and');
  expect(snapshot.text).not.toContain('ignoreInline');
  expect(snapshot.text).not.toContain('ignoreBlock');
  const word = 'appreciatedd';
  const range = snapshot.range(0, word.length);
  expect(range).toEqual({ from: 1, to: word.length + 1 });
  expect(document.textBetween(range!.from, range!.to)).toBe(word);
  const codeStart = snapshot.text.indexOf('  ');
  expect(snapshot.range(codeStart, codeStart + 'ignoreInline'.length)).toBeUndefined();
});
