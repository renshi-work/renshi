import { describe, expect, it, vi } from 'vitest'
import { notesHandlers } from './handlers'

describe('notes handlers', () => {
  it('loads a session\'s notes and saves them where the session is now; a deleted session gets nothing', async () => {
    const store = { load: vi.fn(() => null), save: vi.fn() }
    const handlers = notesHandlers({ store, target: (id) => ({ blank: 'remade', s1: 's1' })[id] ?? null })
    expect(await handlers.get('s1')).toBeNull()
    expect(store.load).toHaveBeenCalledWith('s1')
    const doc = { type: 'doc' }
    await handlers.save('blank', doc)
    await handlers.save('s1', doc)
    await handlers.save('gone', doc)
    expect(store.save.mock.calls).toEqual([
      ['remade', doc],
      ['s1', doc]
    ])
  })
})
