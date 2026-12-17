/** Only align and gather give each row its own counter and label. */
export function latexEquationEnvironment(open: string) {
  const match = /^\\begin\s*\{([a-z]+)(\*?)\}$/.exec(open);
  if (!match) return;
  const name = match[1];
  if (name !== 'equation' && name !== 'align' && name !== 'gather' && name !== 'multline') return;
  return { name, numbered: !match[2], perRow: name === 'align' || name === 'gather' } as const;
}
