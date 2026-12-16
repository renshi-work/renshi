import { describe, expect, it } from 'vitest'
import { anchorLabel, type CommentAnchor } from '../shared'
import { anchorBrief, commentsSection } from './comments-text'

const at = (anchor: CommentAnchor) => commentsSection([{ id: 'c-1', anchor, body: 'Why?', replies: [] }], true).join('\n')
const line = (text: string, more: object = {}): CommentAnchor => ({ type: 'line', line: 4, text, ...more })

describe('where a comment points, for the agent', () => {
  it('gives a passage, a line, a part of one, or the whole file in one line', () => {
    expect(at({ type: 'text', quote: 'pay  the\nrest', prefix: '', suffix: '' })).toContain('- On "pay the rest"\n')
    expect(at(line('  pay(order)  '))).toContain('- On line 4: `pay(order)`\n')
    expect(at(line('order', { column: 6 }))).toContain('- On a part of line 4: `order`\n')
    expect(at({ type: 'file' })).toContain('- On the whole file\n')
  })

  it('gives several lines as a block, indentation kept, which the code in it cannot end', () => {
    expect(at(line('  if (a) {\n    pay()\n  }\n', { end: 6 }))).toContain('- On lines 4-6:\n```\n  if (a) {\n    pay()\n  }\n```\n\n> Why?')
    expect(at(line('```ts\nx\n```', { end: 6 }))).toContain('lines 4-6:\n````\n```ts\nx\n```\n````\n')
  })

  it('cuts a very long passage: the agent has the file', () => {
    const text = at(line(Array.from({ length: 50 }, (_, i) => `l${i + 1}`).join('\n'), { end: 53 }))
    expect(text).toContain('\nl30\n… (20 more lines)\n```')
    expect(text).not.toContain('l31')
  })

  it('names it in one line in the list the agent asks for, and in the app', () => {
    expect(anchorBrief(line('if (a) {\n  pay()', { end: 5 }))).toBe('lines 4-5 (`if (a) { …`)')
    expect(anchorBrief(line('pay()'))).toBe('line 4 (`pay()`)')
    expect(anchorBrief(line(''))).toBe('line 4')
    expect(anchorLabel({ anchor: line('if (a) {\n  pay()', { end: 5 }) })).toBe('L4–5 · if (a) { pay()')
    expect(anchorLabel({ anchor: line('pay()', { end: 4 }) })).toBe('L4 · pay()')
  })
})
