import { describe, expect, it } from 'vitest'
import { contextFooter, pendingTitle } from './context-text'

describe('pendingTitle', () => {
  it('says how many changes wait for the next message, nothing for none', () => {
    const change = { label: 'Branch', detail: 'fix/cart' }
    expect(pendingTitle({ pending: [] })).toBe('')
    expect(pendingTitle({ pending: [change] })).toBe('1 change goes with your next message')
    expect(pendingTitle({ pending: [change, { label: 'Project instructions' }] })).toBe('2 changes go with your next message')
  })
})

describe('contextFooter', () => {
  it('speaks of the start until the first message, then of what the agent knows', () => {
    expect(contextFooter({ started: false })).toBe('What the agent will start with.')
    expect(contextFooter({ started: true })).toBe('What the agent knows now. Changes reach it with your next message.')
  })
})
