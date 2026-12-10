import { describe, expect, it } from 'vitest'
import { answeredEffect, defaultEffect, effectAllowed, relayedTypes, transferValues } from './drag-events'

describe('the drag relay', () => {
  it('hands on only the web types (never Renshi’s own drag types, nor files)', () => {
    expect(relayedTypes(['application/x-renshi-artifact', 'text/plain', 'Files', 'text/uri-list', 'text/html'])).toEqual(['text/plain', 'text/uri-list', 'text/html'])
  })

  it('shows the types without the data while the drag moves, the data at the drop', () => {
    expect(transferValues({ text: 'ACM-1', uri: 'https://x' }, true)).toEqual({ 'text/plain': '', 'text/uri-list': '' })
    expect(transferValues({ text: 'ACM-1', html: '<b>ACM-1</b>' })).toEqual({ 'text/plain': 'ACM-1', 'text/html': '<b>ACM-1</b>' })
  })

  it('starts each event with the effect the drag allows, as the browser does', () => {
    expect(defaultEffect('copyMove')).toBe('copy')
    expect(defaultEffect('uninitialized')).toBe('copy')
    expect(defaultEffect('move')).toBe('move')
    expect(defaultEffect('linkMove')).toBe('link')
    expect(defaultEffect('none')).toBe('none')
    expect(effectAllowed('copy', 'copyMove')).toBe(true)
    expect(effectAllowed('copy', 'move')).toBe(false)
    expect(effectAllowed('link', 'all')).toBe(true)
  })

  it("answers with a handler's effect, a field's default for text, else none", () => {
    const base = { prevented: false, dropEffect: 'copy', field: false, text: true, allowed: 'copy' } as const
    // The message box's zone took an app item.
    expect(answeredEffect({ ...base, prevented: true, text: false })).toBe('copy')
    // A handler that prevents but refuses (dropEffect none).
    expect(answeredEffect({ ...base, prevented: true, dropEffect: 'none' })).toBe('none')
    // A field takes text by default, not an item without text.
    expect(answeredEffect({ ...base, field: true })).toBe('copy')
    expect(answeredEffect({ ...base, field: true, text: false })).toBe('none')
    expect(answeredEffect(base)).toBe('none')
    // Odoo's board moves a card within the page: the message box's copy still fits copyMove; a move-only drag does not.
    expect(answeredEffect({ ...base, prevented: true, allowed: 'copyMove' })).toBe('copy')
    expect(answeredEffect({ ...base, prevented: true, allowed: 'move' })).toBe('none')
  })
})
