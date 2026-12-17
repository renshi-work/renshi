import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeclaredGroup } from '../../shared/commands'

const saved = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) })

const store = await import('./store')
const { closePlace, declare, hideShortcuts, mergeKeys, openPlace, pageOnScreen, placeCommands, readSavedKeys, runCommand, savedKeysKey, showShortcuts, subscribe, updatePlace } = store

/** A place's live facts, set by the test. */
function live(facts: { onScreen?: boolean; keyboardAt?: number; focused?: boolean } = {}) {
  return { onScreen: () => facts.onScreen ?? true, keyboardAt: () => facts.keyboardAt ?? -Infinity, focused: () => facts.focused ?? false, run: vi.fn() }
}

const mail: DeclaredGroup[] = [
  { title: 'This conversation', commands: [{ id: 'archive', label: 'Archive', icon: 'archive', keys: ['e'] }, { id: 'attach', label: 'Attach to chat…' }] },
  { title: 'Mail', commands: [{ id: 'inbox', label: 'Go to Inbox', keys: ['g i'] }] }
]

beforeEach(() => {
  saved.clear()
  for (const place of ['a', 'b', 'c']) closePlace(place)
  hideShortcuts()
})

describe("the window's command store", () => {
  it('lists a place once it shows, its commands once its page declares them, nothing once it is gone', () => {
    declare('a', mail)
    expect(placeCommands('a')).toBeUndefined()
    openPlace('a', { installation: 'i1', name: 'Mail' }, live())
    declare('a', mail)
    updatePlace('a', { title: 'Meridian arrival' })
    expect(placeCommands('a')).toEqual({ place: 'a', installation: 'i1', name: 'Mail', title: 'Meridian arrival', groups: mail })
    closePlace('a')
    expect(placeCommands('a')).toBeUndefined()
  })

  it('says when something changed, and not when nothing did', () => {
    const heard = vi.fn()
    const off = subscribe(heard)
    openPlace('a', { name: 'Mail' }, live())
    updatePlace('a', { name: 'Mail' })
    expect(heard).toHaveBeenCalledOnce()
    updatePlace('a', { title: 'Inbox' })
    expect(heard).toHaveBeenCalledTimes(2)
    off()
  })

  it('takes as "the page" the place on screen that had the keyboard last, where it is now first', () => {
    openPlace('a', { name: 'Mail' }, live({ keyboardAt: 5 }))
    openPlace('b', { name: 'Linear' }, live({ keyboardAt: 9 }))
    openPlace('c', { name: 'Jira' }, live({ onScreen: false, keyboardAt: 20 }))
    expect(pageOnScreen()?.place).toBe('b')
    openPlace('a', { name: 'Mail' }, live({ focused: true }))
    expect(pageOnScreen()?.place).toBe('a')
    for (const place of ['a', 'b']) closePlace(place)
    expect(pageOnScreen()).toBeUndefined()
  })

  it('runs a command through its place, and opens the `?` sheet only on a page with commands', () => {
    const now = live()
    openPlace('a', { name: 'Mail' }, now)
    runCommand('a', 'archive', 'This conversation')
    expect(now.run).toHaveBeenCalledWith('archive', 'This conversation')
    runCommand('gone', 'archive')
    showShortcuts('a')
    const sheet = vi.fn()
    const off = subscribe(sheet)
    showShortcuts('a')
    expect(sheet).not.toHaveBeenCalled()
    declare('a', mail)
    showShortcuts('a')
    expect(sheet).toHaveBeenCalledTimes(2)
    off()
  })

  it("keeps an installation's keys for Settings, a group declared again replacing its own, never a preview's", () => {
    openPlace('a', { installation: 'i1', name: 'Mail' }, live())
    declare('a', mail)
    expect(readSavedKeys('i1')).toEqual({
      groups: [
        { title: 'This conversation', commands: [{ label: 'Archive', keys: ['e'] }] },
        { title: 'Mail', commands: [{ label: 'Go to Inbox', keys: ['g i'] }] }
      ]
    })
    // The list page: its own group, the conversation's kept.
    declare('a', [{ title: 'Mail', commands: [{ id: 'new', label: 'New message', keys: ['c'] }] }])
    expect(readSavedKeys('i1').groups.map((g) => g.title)).toEqual(['This conversation', 'Mail'])
    expect(readSavedKeys('i1').groups[1].commands).toEqual([{ label: 'New message', keys: ['c'] }])
    openPlace('b', { name: 'Preview' }, live())
    declare('b', mail)
    expect([...saved.keys()]).toEqual([savedKeysKey('i1')])
  })

  it('opens no sheet on a page whose commands have no keys', () => {
    openPlace('k', { name: 'Mail' }, live())
    declare('k', [{ title: 'Mail', commands: [{ id: 'compose', label: 'Compose' }] }])
    const sheet = vi.fn()
    const off = subscribe(sheet)
    showShortcuts('k')
    expect(sheet).not.toHaveBeenCalled()
    off()
  })

  it('drops the groups declared longest ago, a group declared again counting as new', () => {
    const keyed = (title: string) => ({ title, commands: [{ id: 'x', label: 'X', keys: ['x'] }] })
    const old = { groups: ['Mail', ...Array.from({ length: 11 }, (_, i) => `${i + 1} conversations`)].map((t) => ({ title: t, commands: [{ label: 'X', keys: ['x'] }] })) }
    const merged = mergeKeys(old, [keyed('Mail'), keyed('12 conversations')])
    expect(merged.groups).toHaveLength(12)
    expect(merged.groups.map((g) => g.title)).toContain('Mail')
    expect(merged.groups.map((g) => g.title)).not.toContain('1 conversations')
  })

  it('reads kept keys that do not parse as none', () => {
    saved.set(savedKeysKey('i2'), '{oops')
    expect(readSavedKeys('i2')).toEqual({ groups: [] })
    expect(mergeKeys({ groups: [] }, [{ title: 'None', commands: [{ id: 'x', label: 'X' }] }])).toEqual({ groups: [] })
  })
})
