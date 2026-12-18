import { describe, expect, it, vi } from 'vitest'
import type { ScreenContext } from '@renshi/app-sdk'
import { parseFrameOp } from '../shared/frame'
import { clippedSet, declaredScreen, PageScreen } from './screen'

/** A page's screen with its sends done at once (`flush`). */
function page() {
  const sent: unknown[] = []
  const replies: unknown[] = []
  const tasks: (() => void)[] = []
  const ask = vi.fn()
  const screen = new PageScreen(
    (context) => sent.push(context),
    (answer) => replies.push(answer),
    ask,
    (task) => void tasks.push(task)
  )
  const flush = () => tasks.splice(0).forEach((t) => t())
  return { screen, sent, replies, ask, flush }
}

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, title: `Conversation ${i}` }))

const selection = (count = 12): ScreenContext => ({
  kind: 'selection',
  label: `${count} selected`,
  count,
  ids: rows(count).map((r) => r.id),
  item: () => ({ title: `${count} selected`, text: '', set: { of: 'selection', count, at: 1, rows: rows(Math.min(count, 60)), ids: rows(count).map((r) => r.id) } })
})

const conversation: ScreenContext = { kind: 'item', label: 'Re: Q3 invoice', item: () => ({ title: 'Re: Q3 invoice', text: 'Hi' }) }

describe("what a page shows (useScreenContext's frame side)", () => {
  it('goes to Renshi without its item, once a task and only when it changed; the last mounted that says something wins', () => {
    const { screen, sent, flush } = page()
    const shell = screen.slot()
    const reader = screen.slot()
    screen.set(shell, selection(3))
    screen.set(reader, null)
    flush()
    expect(sent).toEqual([{ kind: 'selection', label: '3 selected', count: 3, ids: ['t0', 't1', 't2'] }])
    screen.set(reader, conversation)
    screen.set(shell, selection(3))
    flush()
    expect(sent.at(-1)).toEqual({ kind: 'item', label: 'Re: Q3 invoice' })
    screen.set(reader, conversation)
    flush()
    expect(sent).toHaveLength(2)
    screen.drop(reader)
    screen.drop(shell)
    flush()
    expect(sent.at(-1)).toBeNull()
  })

  it('is cut to what the screen op takes, and the op accepts it', () => {
    const big: ScreenContext = { ...selection(80), label: 'x'.repeat(300), query: 'q'.repeat(3_000) }
    const declared = declaredScreen(big)!
    expect(declared.ids).toHaveLength(50)
    expect(declared.label).toHaveLength(200)
    expect(parseFrameOp({ op: 'screen', context: declared }).ok).toBe(true)
    expect(declaredScreen({ ...conversation, label: '  ' })).toBeNull()
    expect(declaredScreen({ ...conversation, kind: 'nonsense' as never })).toBeNull()
  })

  it('makes the item when Renshi asks, its set cut to 50 rows, and says why it could not', async () => {
    const { screen, replies, flush } = page()
    await screen.answer(1)
    expect(replies).toEqual([{ request: 1, item: null }])
    const slot = screen.slot()
    screen.set(slot, selection(80))
    flush()
    await screen.answer(2)
    const answer = replies.at(-1) as { request: number; item: { set: { rows: unknown[]; count: number } } }
    expect(answer.request).toBe(2)
    expect(answer.item.set.rows).toHaveLength(50)
    expect(answer.item.set.count).toBe(80)
    expect(parseFrameOp({ op: 'screenItem', ...answer }).ok).toBe(true)
    screen.set(slot, { ...conversation, item: () => Promise.reject(new Error('Mailbox offline')) })
    await screen.answer(3)
    expect(replies.at(-1)).toEqual({ request: 3, item: null, error: 'Mailbox offline' })
  })

  it('opens Ask agent on ⌘J with something on screen, never over an editor that writes with the agent', () => {
    const { screen, ask, flush } = page()
    const doc = (inEditor: boolean) => ({ activeElement: { closest: (selector: string) => (inEditor && selector === '[data-editor-ask]' ? {} : null) } }) as never
    expect(screen.askKey(doc(false))).toBe(false)
    screen.set(screen.slot(), conversation)
    flush()
    expect(screen.has()).toBe(true)
    expect(screen.askKey(doc(true))).toBe(false)
    expect(ask).not.toHaveBeenCalled()
    expect(screen.askKey(doc(false))).toBe(true)
    expect(ask).toHaveBeenCalledOnce()
  })

  it('tells its listeners when the page starts or stops having something on screen (its claim on ⌘J)', () => {
    const { screen, flush } = page()
    const heard = vi.fn()
    screen.subscribe(heard)
    const slot = screen.slot()
    screen.set(slot, conversation)
    flush()
    screen.set(slot, selection(2))
    flush()
    expect(heard).toHaveBeenCalledOnce()
    screen.drop(slot)
    flush()
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('cuts a set to 50 rows and 10,000 ids, its count kept', () => {
    const ids = Array.from({ length: 10_050 }, (_, i) => `${i}`)
    const set = clippedSet({ of: 'search', count: 10_050, at: 1, rows: rows(70), ids })
    expect(set.rows).toHaveLength(50)
    expect(set.ids).toHaveLength(10_000)
    expect(set.count).toBe(10_050)
  })
})
