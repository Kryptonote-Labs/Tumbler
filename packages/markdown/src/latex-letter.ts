import type { Node } from 'prosemirror-model';
import { latexFieldDefault } from './latex-fields';
import { latexPreambleCommand } from './latex-metadata';
import { commandEnd, groupAt, whitespaceEnd } from './latex-syntax';

const settings = ['address', 'signature', 'name', 'date'] as const;
const printed = ['opening', 'closing', 'cc', 'encl'] as const;
type Setting = (typeof settings)[number];
type Printed = (typeof printed)[number];
const isOne = <Name extends string>(names: readonly Name[], name: string | undefined): name is Name =>
  names.some((item) => item === name);

export function latexLetterCommandAt(source: string, position: number) {
  const end = commandEnd(source, position);
  const command = source.slice(position + 1, end);
  if (!isOne(settings, command) && !isOne(printed, command)) return;
  const argument = groupAt(source, whitespaceEnd(source, end));
  if (argument) return { command, prints: isOne(printed, command), ...argument };
}

/** What a line of a letter is for. The lines of its body have no part of their own. */
export type LatexLetterPart = 'recipient' | Printed | 'address' | 'date' | 'signature';

export function latexLetterPart(node: Node): LatexLetterPart | undefined {
  if (node.type.name === 'latex_field') {
    const { command } = node.attrs;
    if (command === 'address' || command === 'date') return command;
    return command === 'signature' || command === 'name' ? 'signature' : undefined;
  }
  if (node.type.name !== 'paragraph' || node.attrs.close !== '}') return;
  const open = String(node.attrs.open ?? '');
  if (open === '{') return 'recipient';
  const command = /^\\([a-z]+)\s*\{$/.exec(open)?.[1];
  return isOne(printed, command) ? command : undefined;
}

export const isLatexLetter = (node: Node) =>
  node.type.name === 'latex_container' && /^\\begin\s*\{letter\}/.test(String(node.attrs.open ?? ''));

export type LatexLetterSettings = Map<Setting, string>;

/** Whether a letter says who it goes to. Documents saved before that was text keep it in `open`. */
export function latexLetterNamesRecipient(letter: Node) {
  const open = String(letter.attrs.open);
  return !!groupAt(open, whitespaceEnd(open, open.indexOf('}') + 1)) || letter.children.some((child) => latexLetterPart(child) === 'recipient');
}

/** What the preamble says about the letters below it. */
export function latexLetterPreamble(prefix: string): LatexLetterSettings {
  return new Map(settings.map((name) => [name, latexPreambleCommand(prefix, name)?.source ?? latexFieldDefault(name)]));
}

/** Read a setting written in the body, such as `\address{…}` straight above a letter. */
export function readLatexLetterSetting(node: Node, into?: LatexLetterSettings) {
  if (node.type.name !== 'latex_raw') return false;
  const source = String(node.attrs.source);
  const setting = latexLetterCommandAt(source, 0);
  if (!setting || setting.end !== source.length || !isOne(settings, setting.command)) return false;
  into?.set(setting.command, source.slice(setting.from, setting.to));
  return true;
}
