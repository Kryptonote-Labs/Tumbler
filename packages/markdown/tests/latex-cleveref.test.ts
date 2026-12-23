import { expect, test } from 'bun:test';
import { latexNumbering, latexPrintedReference, parseLatex, readLatexReferenceNames } from '../src/latex';

const body = String.raw`\section{One}\label{one}

\subsection{Inner}\label{inner}

\begin{figure}\caption{A figure.}\label{fig}\end{figure}

\appendix

\section{Extra}\label{extra}`;

/** What a reference prints, with the ties it holds shown as `~`. */
function printed(reference: string, options: string, preamble = '') {
  const document = parseLatex(String.raw`\documentclass{article}
\usepackage[${options}]{cleveref}
${preamble}
\begin{document}
${body}
\end{document}`);
  const names = readLatexReferenceNames(document.attrs.prefix);
  return latexPrintedReference(reference, latexNumbering(document), names)?.text?.replaceAll('\u00a0', '~');
}

test('names follow the options of cleveref', () => {
  expect(printed(String.raw`\cref{fig}`, '')).toBe('fig.~1');
  expect(printed(String.raw`\cref{fig}`, 'capitalise')).toBe('Fig.~1');
  expect(printed(String.raw`\cref{fig}`, 'noabbrev')).toBe('figure~1');
  expect(printed(String.raw`\Cref{fig}`, '')).toBe('Figure~1');
});

test('sections of every level share a name, and a list joins as the package does', () => {
  expect(printed(String.raw`\cref{one,inner}`, '')).toBe('sections~1 and~1.1');
  expect(printed(String.raw`\cref{one,fig,extra}`, '')).toBe('section~1, fig.~1, and~appendix~A');
  expect(printed(String.raw`\cref{inner}`, '', String.raw`\crefname{subsection}{part}{parts}`)).toBe('part~1.1');
});

test('a label on a line of an algorithm gives the line', () => {
  const document = parseLatex(String.raw`\documentclass{article}
\begin{document}
\begin{algorithm}
\caption{Steps}\label{steps}
\begin{algorithmic}[1]
\REQUIRE Input
\STATE First
\FOR{each}\label{loop}
\STATE \label{inner} Second
\ENDFOR
\end{algorithmic}
\end{algorithm}
\end{document}`);
  expect(Object.fromEntries(latexNumbering(document)!.labels)).toEqual({ steps: '1', loop: '2', inner: '3' });
});
