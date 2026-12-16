import { expect, it } from 'vitest'
import { anchorLabel } from './comments'

it('labels what a comment is on by its file and lines, or its passage', () => {
  const line = { anchor: { type: 'line' as const, line: 14, text: '  const x = 1' } }
  expect(anchorLabel(line, 'a.ts')).toBe('a.ts:14 · const x = 1')
  expect(anchorLabel(line)).toBe('L14 · const x = 1')
  expect(anchorLabel({ anchor: { type: 'line', line: 14, end: 16, text: 'a\nb\nc' }, file: 'src/b.ts' })).toBe('b.ts:14–16 · a b c')
  expect(anchorLabel({ anchor: { type: 'text', quote: ' Sale\n items', prefix: '', suffix: '' } })).toBe('Sale items')
  expect(anchorLabel({ anchor: { type: 'file' }, file: 'src/b.ts' })).toBe('Whole file · src/b.ts')
})
