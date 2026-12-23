import { expect, test } from 'bun:test';
import { latexConditionalText, latexNumbering, parseLatex, serializeLatex } from '../src/latex';

const paper = (body: string) => String.raw`\documentclass{article}
\usepackage{etoolbox,enumitem,cleveref}
\newtoggle{short}
\togglefalse{short}
\begin{document}
${body}
\end{document}`;

function parsed(body: string) {
  const document = parseLatex(paper(body));
  expect(serializeLatex(document)).toBe(paper(body));
  return document;
}

test('the branch of a conditional that prints is content, and the source survives', () => {
  const document = parsed(String.raw`Before.
\iftoggle{short}{\section{Brief}}{
\section{Full}\label{sec:full}

A whole \emph{paragraph}.
}

After.`);
  expect(document.child(1).firstChild!.textContent).toBe('Full');
  expect(latexNumbering(document)!.labels.get('sec:full')).toBe('1');
  // Within a sentence it stays part of the sentence.
  expect(parsed(String.raw`One \iftoggle{short}{a}{b} two.`).childCount).toBe(1);
});

test('an environment opened and closed by conditionals stays in one piece', () => {
  const document = parsed(String.raw`\iftoggle{short}{\begin{figure*}}{\begin{figure}}
\centering
\begin{tabular}{c}x\end{tabular}
\caption{A figure.}
\iftoggle{short}{\end{figure*}}{\end{figure}}

After.`);
  expect(document.childCount).toBe(2);
  expect(document.child(0).type.name).toBe('latex_raw');
});

test('lists keep their items editable whatever their spacing options', () => {
  const list = (options: string) =>
    parsed(`\\begin{enumerate}[${options}]\n\\item One\n\\end{enumerate}`).child(0).type.name;
  expect(list('itemsep=0.1pt,topsep=0pt,leftmargin=*')).toBe('ordered_list');
  expect(list('wide, labelindent=0pt')).toBe('ordered_list');
  // The numbers it prints cannot be worked out from the list alone.
  expect(list('resume')).toBe('latex_raw');
  expect(list('label=\\protect\\circled{\\arabic*}')).toBe('latex_raw');
});

test('an accented letter in braces is one letter', () => {
  expect(parsed(String.raw`G{\"o}del`).child(0).child(1).attrs.label).toBe('ö');
});

test('an environment that never closes does not swallow the document around it', () => {
  const document = parsed('Text.\n\n\\begin{center}\nOpen.');
  expect(String(document.attrs.prefix)).toEndWith('\\begin{document}');
  expect(document.child(0).textContent).toBe('Text.');
});

test('a conditional within a sentence reports the branch that prints', () => {
  const { prefix } = parseLatex(paper('')).attrs;
  expect(latexConditionalText(String.raw`\iftoggle{short}{brief}{}`, prefix)).toBe('');
  expect(latexConditionalText(String.raw`\iftoggle{short}{}{in full}`, prefix)).toBe('in full');
  expect(latexConditionalText(String.raw`\iftoggle{unknown}{a}{b}`, prefix)).toBeUndefined();
});

test('numbering counts only what a conditional prints', () => {
  const document = parsed(String.raw`\section{One}\label{one}

Text \iftoggle{short}{\subsection{Hidden}\label{hidden}}{} runs on.

\iftoggle{short}{\begin{figure*}}{\begin{figure}}
\centering x
\caption{A figure.}\label{fig}
\iftoggle{short}{\end{figure*}}{\end{figure}}

\iftoggle{short}{\begin{algorithm}[H]}{\begin{algorithm}[h]}
\caption{Steps}\label{steps}
\end{algorithm}

\section{Two}\label{two}`);
  expect(Object.fromEntries(latexNumbering(document)!.labels)).toEqual({ one: '1', fig: '1', steps: '1', two: '2' });
});
