import { describe, expect, it } from 'vitest'
import { focusLabel, focusOf, pageAddress, type PaletteFocus } from './focus'

describe('focusOf', () => {
  it('reads what the workspace shows, else the chat', () => {
    expect(focusOf(null)).toEqual({ area: 'chat' })
    expect(focusOf('browser:b1')).toEqual({ area: 'browser', id: 'b1' })
    expect(focusOf('terminal')).toEqual({ area: 'terminal' })
    expect(focusOf('tab:artifacts')).toEqual({ area: 'document', tab: 'artifacts' })
    expect(focusOf('app:v1')).toEqual({ area: 'workspace', view: 'app:v1' })
  })
})

describe('pageAddress', () => {
  it('is the host and path, or Browser for what is no web page', () => {
    expect(pageAddress('http://localhost:5173/orders?id=1#top')).toBe('localhost:5173/orders')
    expect(pageAddress('https://example.com/')).toBe('example.com')
    expect(pageAddress('about:blank')).toBe('Browser')
    expect(pageAddress(undefined)).toBe('Browser')
  })
})

describe('focusLabel', () => {
  it('names the last part of the context line', () => {
    const label = (focus: unknown, names = {}) => focusLabel(focus as PaletteFocus, { chat: 'Chat 42', ...names })
    expect(label({ area: 'chat' })).toBe('Chat 42')
    expect(label({ area: 'browser', id: 'b1' }, { url: 'http://localhost:5173/orders' })).toBe('localhost:5173/orders')
    expect(label({ area: 'terminal' })).toBe('Terminal')
    expect(label({ area: 'document', tab: 'artifacts' })).toBe('Artifacts')
    expect(label({ area: 'workspace', view: 'app:v1' }, { view: 'Sales dashboard' })).toBe('Sales dashboard')
    expect(label({ area: 'workspace', view: 'app:gone' })).toBe('Workspace')
  })
})
