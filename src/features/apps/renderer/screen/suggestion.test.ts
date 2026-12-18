import { describe, expect, it } from 'vitest'
import type { PlaceScreen } from '../commands/store'
import { newChipMemory, screenKey, screenWords, suggestion } from './suggestion'

const search: PlaceScreen = { place: 'p1', installation: 'mail-1', sessionId: 's1', name: 'Mail', context: { kind: 'search', label: 'Search in Inbox', count: 23, query: 'from:acme invoice' } }

describe("the chat's suggestion of what is on screen", () => {
  it('words a search, a selection and one thing open as the chip and the pill say them', () => {
    expect(screenWords(search.context, 'Mail')).toEqual({ text: 'Mail · Search: from:acme invoice', count: '· 23' })
    expect(screenWords({ kind: 'search', label: 'Search in Inbox' })).toEqual({ text: 'Search in Inbox' })
    expect(screenWords({ kind: 'selection', label: '12 selected', count: 12, query: 'invoice' })).toEqual({ text: '12 selected', where: 'in “invoice”' })
    expect(screenWords({ kind: 'item', label: 'Re: Q3 invoice' }, 'Mail')).toEqual({ text: 'Mail · Re: Q3 invoice' })
  })

  it('is offered only while the chat shows and there is something on screen in its session', () => {
    const memory = newChipMemory()
    expect(suggestion({ screen: search, chatShown: true, memory, attached: [] })).toBe(search)
    expect(suggestion({ screen: search, chatShown: false, memory, attached: [] })).toBeUndefined()
    expect(suggestion({ screen: undefined, chatShown: true, memory, attached: [] })).toBeUndefined()
  })

  it('is gone while the item it became is in the draft, and back once it went out or was taken off', () => {
    const memory = newChipMemory()
    memory.taken.set(screenKey(search), 'a1')
    expect(suggestion({ screen: search, chatShown: true, memory, attached: ['a1'] })).toBeUndefined()
    expect(suggestion({ screen: search, chatShown: true, memory, attached: [] })).toBe(search)
    // Another search on screen is a new suggestion.
    const other = { ...search, context: { ...search.context, query: 'from:quay' } }
    expect(suggestion({ screen: other, chatShown: true, memory, attached: ['a1'] })).toBe(other)
  })

  it('stays gone once dismissed, for that context only, wherever it shows', () => {
    const memory = newChipMemory()
    memory.dismissed.add(screenKey(search))
    expect(suggestion({ screen: { ...search, place: 'p2' }, chatShown: true, memory, attached: [] })).toBeUndefined()
    const selection = { ...search, context: { kind: 'selection' as const, label: '3 selected', count: 3 } }
    expect(suggestion({ screen: selection, chatShown: true, memory, attached: [] })).toBe(selection)
  })
})
