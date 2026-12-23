import { expect, test } from 'bun:test';
import { EditorState } from 'prosemirror-state';
import type { Decoration, DecorationSet } from 'prosemirror-view';
import { parseLatex } from '../src/latex';
import { latexHeldReferences, latexNumberingPlugin } from '../src/latex-numbering-view';

test('a table TeX draws hears when a number a cell refers to changes', () => {
  const plugin = latexNumberingPlugin();
  const doc = parseLatex(String.raw`\documentclass{article}
\begin{document}
\section{One}
\section{Two}\label{two}
\begin{table}
\caption{Results}
\begin{tabular}{l}\multirow{2}{*}{From \ref{two}}\end{tabular}
\end{table}
\end{document}`);
  let state = EditorState.create({ doc, plugins: [plugin] });
  const held = () => {
    const found: Decoration[] = (plugin.getState(state) as DecorationSet).find();
    return latexHeldReferences(found);
  };
  expect(held()).toBe('2');
  state = state.apply(state.tr.delete(0, state.doc.child(0).nodeSize));
  expect(held()).toBe('1');
});
