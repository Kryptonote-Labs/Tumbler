import { expect, test } from 'bun:test';
import { AllSelection, TextSelection } from 'prosemirror-state';
import { parseLatexProject, serializeLatex, serializeLatexProject } from '../src/latex';

import type { EditorView } from '../src/editor';
import { withLatexEditor } from './latex-editor-fixture';

test('copy and paste preserves equations, delimiters and opaque LaTeX', async () => {
  const source = String.raw`\chapter{Introduction}

\section*[Short]{Long \textnormal{title} with $x^2$ and \%}

\textit{Italic with \textbf{nested bold}}. Energy $x^2$ and \alpha.

\[
  \sqrt{x}
\]

\begin{verbatim}
raw & <value>
\end{verbatim}`;
  await withLatexEditor(source, (view) => {
    view.state.doc.check();
    expect(view.dom.querySelector('[data-latex-heading] [data-latex-font="normal"]')?.textContent).toBe('title');
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
    const clipboard = view.serializeForClipboard(view.state.selection.content());
    expect(clipboard.text).toBe(source);
    expect(view.pasteHTML(clipboard.dom.innerHTML)).toBe(true);
    view.state.doc.check();
    expect(serializeLatex(view.state.doc)).toBe(source);
  });
});

function pasteFromClipboard(view: EditorView, text: string) {
  const clipboard = new window.DataTransfer();
  clipboard.setData('text/plain', text);
  view.dom.dispatchEvent(new window.ClipboardEvent('paste', {
    bubbles: true,
    cancelable: true,
    clipboardData: clipboard,
  }));
}

test('pasting prose repairs paired quotes and leaves ambiguous marks alone', async () => {
  await withLatexEditor('', (view) => {
    const clipboard = `”Software is solved by AI” and "plain quotes" with 'single quotes'. It says "Fits 5" screens". Size "5" by 7"". “Unfinished`;
    pasteFromClipboard(view, clipboard);
    expect(view.state.doc.textContent).toBe(
      '“Software is solved by AI” and “plain quotes” with ‘single quotes’. It says “Fits 5" screens”. Size “5" by 7"”. “Unfinished',
    );
    expect(serializeLatex(view.state.doc)).toBe(
      "``Software is solved by AI'' and ``plain quotes'' with `single quotes'. It says ``Fits 5\" screens''. Size ``5\" by 7\"''. “Unfinished",
    );
  });
});

test('pasting formatted prose repairs quotes across marks and leaves code alone', async () => {
  await withLatexEditor('', (view) => {
    expect(view.pasteHTML('<p>”<strong>Formatted</strong> text” and <code>"literal"</code>.</p>')).toBe(true);
    expect(view.state.doc.textContent).toBe('“Formatted text” and "literal".');
    expect(view.dom.querySelector('strong')?.textContent).toBe('Formatted');
    expect(view.dom.querySelector('code')?.textContent).toBe('"literal"');
  });
});

test('pasting LaTeX repairs prose around literal commands and formulas', async () => {
  await withLatexEditor('', (view) => {
    const literal = String.raw`\verb|"value"|, \texttt{"value"}, and $f'(x)$`;
    pasteFromClipboard(view, `Replace 'value' in ${literal}.`);
    expect(serializeLatex(view.state.doc)).toBe("Replace `value' in " + literal + '.');
  });
});

test('paste as plain text keeps quotes literal', async () => {
  await withLatexEditor('', (view) => {
    const literal = String.raw`See \verb|echo "hello"| and $f("x")$.`;
    expect(view.pasteText(literal)).toBe(true);
    expect(view.state.doc.textContent).toBe(literal);
  });
});

test('replacing a project selection with its clipboard keeps the included file separate', async () => {
  const source = new Map([
    ['main.tex', '\\begin{document}\nBefore.\n\n\\input{chapter}\n\nAfter.\n\\end{document}'],
    ['chapter.tex', 'Chapter text.\n'],
  ]);
  await withLatexEditor(parseLatexProject('main.tex', source), (view) => {
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
    const clipboard = view.serializeForClipboard(view.state.selection.content());
    expect(view.pasteHTML(clipboard.dom.innerHTML)).toBe(true);
    expect(serializeLatexProject(view.state.doc)?.files).toEqual(source);
  });
});

test('copying from an included file gives other apps its text', async () => {
  const project = parseLatexProject('main.tex', new Map([
    ['main.tex', '\\begin{document}\nBefore.\n\n\\input{chapter}\n\nAfter.\n\\end{document}'],
    ['chapter.tex', 'Chapter \\textbf{text}.\n\nMore of it.\n'],
  ]));
  await withLatexEditor(project, (view) => {
    const paragraphs: number[] = [];
    view.state.doc.descendants((node, position) => {
      if (node.type.name === 'paragraph') paragraphs.push(position);
    });
    const copied = (from: number, to: number) => {
      const { doc, tr } = view.state;
      view.dispatch(tr.setSelection(TextSelection.create(doc, from, to)));
      return view.serializeForClipboard(view.state.selection.content()).text;
    };
    const [, chapter, more] = paragraphs;
    expect(copied(chapter! + 1, chapter! + 8)).toBe('Chapter');
    expect(copied(chapter! + 1, more! + 5)).toBe('Chapter \\textbf{text}.\n\nMore');
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
    const { text } = view.serializeForClipboard(view.state.selection.content());
    expect(text).toBe('Before.\n\nChapter \\textbf{text}.\n\nMore of it.\n\nAfter.');
  });
});

test('pasting an include into a new entry directory keeps its text readable', async () => {
  const source = parseLatexProject('paper/main.tex', new Map([
    ['paper/main.tex', String.raw`\begin{document}\input{../shared/intro}\end{document}`],
    ['shared/intro.tex', 'Shared introduction.\n'],
  ]));
  let clipboard = '';
  await withLatexEditor(source, (view) => {
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
    clipboard = view.serializeForClipboard(view.state.selection.content()).dom.innerHTML;
  });
  const target = parseLatexProject('main.tex', new Map([
    ['main.tex', String.raw`\begin{document}Target.\end{document}`],
  ]));
  await withLatexEditor(target, (view) => {
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
    expect(view.pasteHTML(clipboard)).toBe(true);
    const main = serializeLatexProject(view.state.doc)?.files.get('main.tex');
    expect(main).toContain('Shared introduction.');
    expect(main).not.toContain('\\input');
  });
});

test.each(['LF', 'CRLF'])(
  'editing rendered text preserves an existing %s source line break',
  async (ending) => {
    const source = ['The meeting begins shortly.', 'Bring a copy of the agenda.'].join(
      ending === 'LF' ? '\n' : '\r\n',
    );
    await withLatexEditor(source, async (view) => {
      const text = view.dom.querySelector('p')!.lastChild!;
      text.nodeValue += ' Please arrive early.';
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(serializeLatex(view.state.doc)).toBe(source + ' Please arrive early.');
    });
  },
);

test('Enter continues the current paragraph alignment', async () => {
  await withLatexEditor(String.raw`{\centering OneTwo\par}`, (view) => {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 4)));
    const event = new window.KeyboardEvent('keydown', { key: 'Enter' });
    expect(view.someProp('handleKeyDown', (handle) => handle(view, event))).toBe(true);
    expect(serializeLatex(view.state.doc)).toBe('{\\centering One\\par}\n\n{\\centering Two\\par}');
  });
});

test('joining split paragraphs preserves source newlines in the second half', async () => {
  const source = 'One two three.\nMore words.\nLast line.';
  await withLatexEditor(source, (view) => {
    const before = view.state.doc;
    const press = (key: string) => {
      const event = new window.KeyboardEvent('keydown', { key });
      expect(view.someProp('handleKeyDown', (handle) => handle(view, event))).toBe(true);
    };
    for (const key of ['Backspace', 'Delete']) {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 5)));
      press('Enter');
      expect(view.state.doc.childCount).toBe(2);
      if (key === 'Delete')
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 5)));
      press(key);
      expect(view.state.doc.eq(before)).toBe(true);
      expect(serializeLatex(view.state.doc)).toBe(source);
      expect(view.state.selection.head).toBe(5);
    }
  });
});

test('a table from another app becomes a LaTeX table, with its words and formatting', async () => {
  await withLatexEditor('Before.\n\n\\begin{table}\n\\begin{tabular}{l}\nNext \\\\\n\\end{tabular}\n\\end{table}', (view) => {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 8)));
    view.pasteHTML('<p>Then:</p><table><tr><td><p>Name</p></td><td>Cost &amp; <b>tax</b></td></tr><tr><td colspan="2">50%</td></tr></table>');
    view.state.doc.check();
    const source = serializeLatex(view.state.doc);
    expect(source).toStartWith('Before.Then:\n\n\\begin{table}');
    expect(source).toMatch(/\\begin\{tabular\}\{ll\}/);
    expect(source).toMatch(/Name\s*&\s*Cost \\& \\textbf\{tax\}\s*\\\\/);
    expect(source).toMatch(/50\\%\s*&\s*\\\\/);
    expect(view.state.selection.content().content.firstChild!.textContent).toBe('NameCost & tax50%');
  });
});
