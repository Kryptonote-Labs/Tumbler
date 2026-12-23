export type Group = { from: number; to: number; end: number };

export function commandEnd(source: string, position: number) {
  if (source[position] !== '\\') return position;
  let end = position + 1;
  while (/[A-Za-z@]/.test(source[end] ?? '')) end++;
  return end === position + 1 ? Math.min(source.length, end + 1) : end;
}

export function lineEnd(source: string, position: number) {
  const end = source.indexOf('\n', position);
  return end < 0 ? source.length : end;
}

/** A URL argument can contain percent signs without starting a TeX comment. */
export function latexUrlArgument(source: string, afterCommand: number): Group | undefined {
  const at = whitespaceEnd(source, afterCommand);
  const target = /^\{((?:\\.|[^{}\\])*)\}/.exec(source.slice(at));
  if (!target) return;
  const from = at + 1;
  const to = from + target[1]!.length;
  return { from, to, end: to + 1 };
}

function commandWithUrlEnd(source: string, start: number) {
  const end = commandEnd(source, start);
  const name = source.slice(start, end);
  return (name === '\\url' || name === '\\href') ? latexUrlArgument(source, end)?.end ?? end : end;
}

/** Groups can nest and contain escaped braces and comments. */
export function groupAt(
  source: string,
  position: number,
  open = '{',
  close = '}',
): Group | undefined {
  if (source[position] !== open) return;
  let depth = 1;
  for (let next = position + 1; next < source.length; next++) {
    const character = source[next];
    if (character === '\\') next = commandWithUrlEnd(source, next) - 1;
    else if (character === '%') next = lineEnd(source, next);
    else if (open !== '{' && character === '{') {
      const group = groupAt(source, next);
      if (!group) return;
      next = group.end - 1;
    } else if (character === open) depth++;
    else if (character === close && --depth === 0)
      return { from: position + 1, to: next, end: next + 1 };
  }
}

export function whitespaceEnd(source: string, position: number) {
  while (/\s/.test(source[position] ?? '')) position++;
  return position;
}

/** The trimmed braced argument after `after`, and where it ends. */
export function argument(source: string, after: number) {
  const group = groupAt(source, whitespaceEnd(source, after));
  return group && { value: source.slice(group.from, group.to).trim(), end: group.end };
}

export function argumentAt(source: string, position: number) {
  let start = whitespaceEnd(source, position);
  if (source[start] === '[') {
    const optional = groupAt(source, start, '[', ']');
    if (!optional) return;
    start = whitespaceEnd(source, optional.end);
  }
  return groupAt(source, start);
}

export function mathEnd(source: string, start: number, close: string) {
  for (let next = start; next < source.length; next++) {
    if (source.startsWith(close, next)) return next;
    if (source[next] === '\\') next = commandEnd(source, next) - 1;
    else if (source[next] === '%') next = lineEnd(source, next);
  }
  return -1;
}

export function verbatimEnd(source: string, position: number) {
  const start = position + Number(source[position] === '*');
  const delimiter = source[start];
  if (!delimiter || /\s/.test(delimiter)) return position;
  const end = source.indexOf(delimiter, start + 1);
  return end < 0 || end >= lineEnd(source, start) ? lineEnd(source, start) : end + 1;
}

function environmentTag(source: string, position: number) {
  const end = commandEnd(source, position);
  const command = source.slice(position, end);
  if (command !== '\\begin' && command !== '\\end') return;
  const group = groupAt(source, whitespaceEnd(source, end));
  if (!group) return;
  return {
    kind: command === '\\begin' ? 'begin' : 'end',
    name: source.slice(group.from, group.to),
    end: group.end,
  };
}

const verbatimEnvironments = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted', 'Verbatim', 'filecontents', 'filecontents*']);

export function environmentAt(source: string, position: number) {
  const first = environmentTag(source, position);
  if (first?.kind !== 'begin') return;
  const stack = [first.name];
  for (let next = first.end; next < source.length; next++) {
    const name = stack.at(-1)!;
    if (verbatimEnvironments.has(name)) {
      const close = source.indexOf('\\end{' + name + '}', next);
      if (close < 0) return;
      next = close;
    } else {
      if (source[next] === '%') next = lineEnd(source, next);
      if (source[next] !== '\\') continue;
      const end = commandEnd(source, next);
      if (source.slice(next, end) === '\\verb') {
        next = verbatimEnd(source, end) - 1;
        continue;
      }
    }
    const tag = environmentTag(source, next);
    if (!tag) {
      next = commandWithUrlEnd(source, next) - 1;
      continue;
    }
    if (tag.kind === 'begin') stack.push(tag.name);
    else if (tag.name === name) {
      stack.pop();
      if (!stack.length) return { name, from: first.end, to: next, end: tag.end };
    }
    next = tag.end - 1;
  }
}

/** The body up to the first `\end{document}`, when an environment inside never closes. */
function unbalancedBody(source: string, from: number) {
  for (let next = from; next < source.length; next++) {
    if (source[next] === '%') next = lineEnd(source, next);
    if (source[next] !== '\\') continue;
    const tag = environmentTag(source, next);
    if (tag?.kind === 'end' && tag.name === 'document')
      return { name: tag.name, from, to: next, end: tag.end };
    next = commandEnd(source, next) - 1;
  }
}

/** Ignore commented commands, escaped control sequences and verbatim while finding the body. */
export function documentBody(source: string) {
  for (let next = 0; next < source.length; next++) {
    if (source[next] === '%') next = lineEnd(source, next);
    else if (source[next] === '\\') {
      const tag = environmentTag(source, next);
      if (tag?.kind === 'begin' && tag.name === 'document') return environmentAt(source, next) ?? unbalancedBody(source, tag.end);
      const end = commandEnd(source, next);
      next = source.slice(next, end) === '\\verb' ? verbatimEnd(source, end) - 1 : end - 1;
    } else if (source[next] === '{') next = (groupAt(source, next)?.end ?? source.length) - 1;
  }
}


export type LatexCommandScope = Readonly<{ kind: string; parent?: LatexCommandScope }>;
type SourceCommand = { name: string; start: number; end: number; scope?: LatexCommandScope };

function letAssignmentEnd(source: string, after: number) {
  const next = (start: number) => {
    let newLine = false;
    while (start < source.length) {
      const character = source[start];
      if (character === '%') {
        start = lineEnd(source, start) + 1;
        newLine = true;
        continue;
      }
      if (character === '\n') {
        // A blank source line is itself a paragraph token, including in assignments.
        if (newLine) return { start, end: start + 1 };
        newLine = true;
      } else if (character !== ' ' && character !== '\t' && character !== '\r') {
        return { start, end: Math.max(commandEnd(source, start), start + 1) };
      }
      start++;
    }
    return { start, end: start };
  };
  const target = next(after);
  const value = next(target.end);
  return source[value.start] === '=' ? next(value.end).end : value.end;
}

/** Visit literal commands, skipping comments and verbatim regions. Nested scans retain TeX group scopes. */
export function* latexCommands(source: string, { nested = false, skip }: {
  nested?: boolean;
  skip?: (command: SourceCommand) => number | undefined;
} = {}): Generator<SourceCommand> {
  let scope: LatexCommandScope | undefined;
  const enter = (kind: string) => { scope = { kind, ...(scope && { parent: scope }) }; };
  const leave = (kind: string) => { if (scope?.kind === kind) scope = scope.parent; };
  for (let start = 0; start < source.length;) {
    const character = source[start];
    if (character === '%') {
      start = lineEnd(source, start) + 1;
    } else if (character === '{') {
      if (nested) {
        enter('brace');
        start++;
      } else start = groupAt(source, start)?.end ?? source.length;
    } else if (character === '}' && nested) {
      leave('brace');
      start++;
    } else if (character === '\\') {
      const end = commandEnd(source, start);
      const name = source.slice(start + 1, end);
      if (name === 'verb') {
        start = verbatimEnd(source, end);
        continue;
      }
      const after = skip?.({ name, start, end });
      if (after !== undefined && after >= end) {
        start = after;
        continue;
      }
      const tag = name === 'begin' || (nested && name === 'end') ? environmentTag(source, start) : undefined;
      if (nested) {
        if (tag?.kind === 'end') leave('environment:' + tag.name);
        else if (name === 'endgroup') leave('group');
        else if (name === 'egroup') leave('brace');
      }
      yield { name, start, end, ...(scope && { scope }) };
      if (nested && name === 'let') {
        // The assigned token is read without executing it, even if it opens a group.
        start = letAssignmentEnd(source, end);
        continue;
      }
      if (tag?.kind === 'begin' && verbatimEnvironments.has(tag.name)) {
        start = environmentAt(source, start)?.end ?? source.length;
        continue;
      }
      if (nested) {
        if (tag?.kind === 'begin') enter('environment:' + tag.name);
        else if (name === 'begingroup') enter('group');
        else if (name === 'bgroup') enter('brace');
      }
      start = end;
    } else {
      start++;
    }
  }
}

/** Read preamble commands followed by the commands registered for document startup. */
export function* latexDocumentStartCommands(source: string) {
  const before: Group[] = [];
  const start: Group[] = [];
  const end: Group[] = [];
  for (const command of latexCommands(source)) {
    yield command;
    if (command.name === 'AtBeginDocument') {
      const body = groupAt(source, whitespaceEnd(source, command.end));
      if (body) start.push(body);
    } else if (command.name === 'AddToHook') {
      const hook = groupAt(source, whitespaceEnd(source, command.end));
      if (!hook) continue;
      const name = source.slice(hook.from, hook.to).trim();
      const phase = name === 'begindocument/before' ? before
        : name === 'begindocument' ? start
        : name === 'begindocument/end' ? end
        : undefined;
      if (!phase) continue;
      const next = whitespaceEnd(source, hook.end);
      const label = groupAt(source, next, '[', ']');
      const body = groupAt(source, whitespaceEnd(source, label?.end ?? next));
      if (body) phase.push(body);
    }
  }
  for (const body of [...before, ...start, ...end]) {
    for (const command of latexCommands(source.slice(body.from, body.to)))
      yield { name: command.name, start: body.from + command.start, end: body.from + command.end };
  }
}

export function splitOptions(source: string) {
  const options: string[] = [];
  let start = 0;
  let option = '';
  for (let at = 0; at <= source.length; at++) {
    const token = source[at];
    if (token === '\\') at = commandEnd(source, at) - 1;
    else if (token === '{') at = (groupAt(source, at)?.end ?? source.length) - 1;
    else if (token === '%') {
      option += source.slice(start, at);
      at = lineEnd(source, at);
      start = at + 1;
      if (at === source.length) at--;
    } else if (token === ',' || token === undefined) {
      const value = (option + source.slice(start, at)).trim();
      if (value) options.push(value);
      option = '';
      start = at + 1;
    }
  }
  return options;
}
