import { expect, it } from 'vitest'
import { passageText } from './add-to-chat'

it('quotes a passage with where it is', () => {
  expect(passageText('src/a.ts', { text: 'const a = 1', lines: { from: 3, to: 3 } })).toBe('> const a = 1\n(src/a.ts:3)\n')
  expect(passageText('src/a.ts', { text: '\na\r\n\r\nb\n', lines: { from: 3, to: 5 } })).toBe('> a\n>\n> b\n(src/a.ts:3-5)\n')
  expect(passageText('docs/spec.md', { text: 'Sale items' })).toBe('> Sale items\n(docs/spec.md)\n')
})
