import { describe, expect, it } from 'vitest'
import { checkedQuote, quotePrompt } from './quotes'

const quote = { quote: 'First line\n\nSecond line', comment: '  Why this?  ' }

describe('quotePrompt', () => {
  it('names an answer of the agent', () => {
    expect(quotePrompt({ ...quote, source: 'agent' })).toBe(
      [
        '# Part of your earlier answer',
        'The user selected this passage of the conversation above and replies to it:',
        '',
        '> First line',
        '>',
        '> Second line',
        '',
        "The user's comment:",
        '',
        'Why this?'
      ].join('\n')
    )
  })

  it('names a message of the user', () => {
    expect(quotePrompt({ ...quote, source: 'user' })).toMatch(/^# Part of the user's earlier message\n/)
  })

  it('names the tool whose output it is', () => {
    expect(quotePrompt({ ...quote, source: 'tool', tool: 'Bash' })).toMatch(/^# Part of the output of the `Bash` call\n/)
  })

  it('says "the conversation" for a passage across items', () => {
    expect(quotePrompt({ ...quote, source: 'mixed' })).toMatch(/^# Part of the conversation\n/)
  })
})

describe('checkedQuote', () => {
  it('requires a comment and a passage', () => {
    expect(() => checkedQuote({ itemId: 'a', source: 'agent', quote: 'x', comment: '  ' })).toThrow('Write a comment.')
    expect(() => checkedQuote({ itemId: 'a', source: 'agent', quote: '\n\n', comment: 'ok' })).toThrow('Select a passage first.')
  })

  it('keeps the tool name only for a tool', () => {
    expect(checkedQuote({ itemId: 'a', source: 'agent', tool: 'Bash', quote: 'x', comment: 'ok' })).toEqual({ itemId: 'a', source: 'agent', quote: 'x', comment: 'ok' })
    expect(checkedQuote({ itemId: 'a', source: 'tool', tool: 'Bash', quote: 'x', comment: 'ok' }).tool).toBe('Bash')
  })
})
