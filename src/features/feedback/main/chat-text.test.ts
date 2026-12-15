import { describe, expect, it } from 'vitest'
import { userLines } from './chat-text'

describe('userLines', () => {
  it('quotes each user message by its first line with words, oldest first', () => {
    const items = [
      { kind: 'user', text: '\n  Fix the login\nthen run the tests' },
      { kind: 'assistant', text: 'Done' },
      { kind: 'user', text: 'Thanks' }
    ]
    expect(userLines(items)).toEqual(['Fix the login', 'Thanks'])
  })

  it('cuts a long line, and marks a message with no words', () => {
    const [long, empty] = userLines([
      { kind: 'user', text: 'a'.repeat(300) },
      { kind: 'user', text: '' }
    ])
    expect(long).toHaveLength(140)
    expect(long.endsWith('…')).toBe(true)
    expect(empty).toBe('—')
  })
})
