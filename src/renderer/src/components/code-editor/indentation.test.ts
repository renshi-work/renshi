import { describe, expect, it } from 'vitest'
import { EditorState, Text, type StateCommand } from '@codemirror/state'
import { indentLess, insertNewlineAndIndent } from '@codemirror/commands'
import { detectIndent, indentation, insertIndent } from './indentation'

const detect = (text: string, language = 'typescript', path = 'a.ts') => detectIndent(Text.of(text.split('\n')), language, path)

/** Runs a command on a text whose caret or selection is at the `|`s. */
function run(command: StateCommand, marked: string, { language = 'typescript', like = marked } = {}) {
  const [a, b, c] = marked.split('|')
  const anchor = a.length
  let state = EditorState.create({
    doc: a + b + (c ?? ''),
    selection: { anchor, head: c === undefined ? anchor : anchor + b.length },
    extensions: indentation(Text.of(like.split('\n')), language, 'file')
  })
  command({ state, dispatch: (tr) => void (state = tr.state) })
  const { head } = state.selection.main
  const text = state.doc.toString()
  return `${text.slice(0, head)}|${text.slice(head)}`
}

describe('detectIndent', () => {
  it('takes the step most lines go in by', () => {
    expect(detect('a {\n  b {\n    c\n  }\n}')).toBe('  ')
    expect(detect('a {\n    b {\n        c\n    }\n}')).toBe('    ')
    expect(detect('a {\n\tb\n}')).toBe('\t')
  })
  it('is not misled by aligned comments', () => expect(detect('/**\n * one\n * two\n */\nf {\n    g\n}')).toBe('    '))
  it("falls back to the language's usual one", () => {
    expect(detect('a')).toBe('  ')
    expect(detect('a', 'python', 'a.py')).toBe('    ')
    expect(detect('a:', 'text', 'src/Makefile')).toBe('\t')
  })
})

describe('keys', () => {
  it('Tab goes to the next stop at the caret', () => {
    expect(run(insertIndent, 'a|b', { like: '{\n    x' })).toBe('a   |b')
    expect(run(insertIndent, 'a|b', { like: '{\n\tx' })).toBe('a\t|b')
  })
  it('Tab and Shift+Tab move the selected lines', () => {
    expect(run(insertIndent, '|a\nb|', { like: '{\n  x' })).toBe('  a\n  b|')
    expect(run(indentLess, '|  a\n  b|', { like: '{\n  x' })).toBe('a\nb|')
  })
  it('Enter keeps the level, and goes one in after an opening bracket', () => {
    expect(run(insertNewlineAndIndent, '  a|')).toBe('  a\n  |')
    expect(run(insertNewlineAndIndent, '  if (a) {|')).toBe('  if (a) {\n    |')
    expect(run(insertNewlineAndIndent, '  f({|})')).toBe('  f({\n    |\n  })')
    expect(run(insertNewlineAndIndent, 'a:|', { language: 'yaml' })).toBe('a:\n  |')
    expect(run(insertNewlineAndIndent, 'a:|')).toBe('a:\n|')
  })
})
