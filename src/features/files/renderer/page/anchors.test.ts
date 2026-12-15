import { describe, expect, it } from 'vitest'
import { anchorLabel, findLines, findLoosely, lineAnchor, sameAnchor } from './anchors'

const code = 'const a = 1\nconst b = 2\n\nreturn a + b\n'

describe('lineAnchor', () => {
  it('takes whole lines without a column, a part of them with one', () => {
    expect(lineAnchor(code, { from: 2, to: 2, column: 0, text: 'const b = 2' })).toEqual({ type: 'line', line: 2, text: 'const b = 2' })
    expect(lineAnchor(code, { from: 1, to: 2, column: 0, text: 'const a = 1\nconst b = 2' })).toEqual({ type: 'line', line: 1, end: 2, text: 'const a = 1\nconst b = 2' })
    expect(lineAnchor(code, { from: 2, to: 2, column: 6, text: 'b' })).toEqual({ type: 'line', line: 2, text: 'b', column: 6 })
    expect(lineAnchor('  x()\r\ny()\r\n', { from: 1, to: 1, column: 2, text: 'x()' })).toEqual({ type: 'line', line: 1, text: '  x()' })
  })
})

describe('findLines', () => {
  it('finds lines in place, then at the nearest place that says the same', () => {
    expect(findLines(code, { type: 'line', line: 2, text: 'const b = 2' })).toMatchObject({ from: 2, to: 2, column: 0 })
    expect(findLines('new\nnew\n' + code, { type: 'line', line: 2, text: 'const b = 2' })).toMatchObject({ from: 4, to: 4 })
    expect(findLines('x()\na\nb\nx()\nc\nx()\n', { type: 'line', line: 5, text: 'x()' })).toMatchObject({ from: 4 })
    expect(findLines(code, { type: 'line', line: 1, end: 2, text: 'const a = 1\nconst b = 2' })).toMatchObject({ from: 1, to: 2 })
  })

  it('tells a passage of a line from another like it, and a file with CRLF', () => {
    expect(findLines('a + a\n', { type: 'line', line: 1, text: 'a', column: 4 })).toMatchObject({ column: 4 })
    expect(findLines(' a + a\n', { type: 'line', line: 1, text: 'a', column: 4 })).toMatchObject({ column: 1 })
    expect(findLines('one\r\ntwo\r\n', { type: 'line', line: 1, end: 2, text: 'one\ntwo' })).toMatchObject({ from: 1, to: 2 })
  })

  it('is null when the text is gone; a blank line counts only in place', () => {
    expect(findLines(code, { type: 'line', line: 2, text: 'let c' })).toBeNull()
    expect(findLines(code, { type: 'line', line: 3, text: '' })).toMatchObject({ from: 3 })
    expect(findLines('a', { type: 'line', line: 3, text: '' })).toBeNull()
  })
})

describe('findLoosely', () => {
  const source = '# Promo codes\n\n## Rules\n\n- *Sale items* are [left out](https://x.test)\n\n## Rules\n'
  it('finds a passage whatever its markup, near where it was', () => {
    const at = findLoosely(source, 'Sale items are left out')!
    expect(source.slice(at.from, at.to)).toBe('Sale items* are [left out')
    expect(findLoosely(source, 'Rules', 0)!.from).toBe(source.indexOf('Rules'))
    expect(findLoosely(source, 'Rules', 1)!.from).toBe(source.lastIndexOf('Rules'))
    expect(findLoosely('Promo codes\nRules', '## Rules')).toEqual({ from: 12, to: 17 })
  })
  it('gives up on what is not there, and on a passage too short to tell', () => {
    expect(findLoosely(source, 'Refunds')).toBeNull()
    expect(findLoosely(source, '- a')).toBeNull()
  })
})

it('labels an anchor by its file and lines, or its passage', () => {
  expect(anchorLabel({ type: 'line', line: 14, text: '  const x = 1' }, 'a.ts')).toBe('a.ts:14 · const x = 1')
  expect(anchorLabel({ type: 'line', line: 14, end: 16, text: 'a\nb\nc' }, 'a.ts')).toBe('a.ts:14–16 · a')
  expect(anchorLabel({ type: 'text', quote: ' Sale\n items', prefix: '', suffix: '' })).toBe('Sale items')
})

it('sameAnchor: a missing end or column is the first line, the first character', () => {
  expect(sameAnchor({ type: 'line', line: 1, text: 'a' }, { type: 'line', line: 1, end: 1, text: 'a', column: 0 })).toBe(true)
  expect(sameAnchor({ type: 'line', line: 1, text: 'a' }, { type: 'line', line: 2, text: 'a' })).toBe(false)
  expect(sameAnchor({ type: 'file' }, { type: 'line', line: 2, text: 'a' })).toBe(false)
})
