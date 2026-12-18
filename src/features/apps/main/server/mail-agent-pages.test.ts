import { describe, expect, it } from 'vitest'
import {
  actionContext,
  actionIdOf,
  actionWords,
  changeMessage,
  countsOf,
  listContext,
  nextOpen,
  positionText,
  queryPath,
  recipientsLine,
  repliesText,
  reviewContext,
  reviewDone,
  savedAction,
  savedSet,
  savedText,
  setIdOf,
  STATE_LABEL,
  summaryParts,
  tallyText
} from '../../../../../resources/apps/vqa/mail/agent/data'
import { wordCountChange, wordDiff } from '../../../../../resources/apps/vqa/mail/agent/diff'
import type { AgentAction, AgentSet, AgentSetItem, AgentSetItemState } from '../../../../../resources/apps/vqa/mail/types'

/** Mail's pages in the chat (resources/apps/vqa/mail/agent): what a call's data names, the review's steps, the change. */

const item = (thread: string, state: AgentSetItemState, draft?: string): AgentSetItem => ({
  thread,
  account: '1',
  subject: `Subject ${thread}`,
  people: 'Rui Tavares',
  snippet: '',
  at: 0,
  unread: false,
  state,
  ...(draft && { draft })
})

const set: AgentSet = { id: 's1', kind: 'review', title: 'From Acme Chandlery', count: 2, items: [item('t1', 'open', 'd_1')], createdAt: 0, expiresAt: 1 }

const action: AgentAction = { id: 'a1', action: { kind: 'archive' }, count: 37, first: [], state: 'pending', createdAt: 0 }

describe('Mail’s pages in the chat', () => {
  it('reads the set or the action a call saved, as given or by id', () => {
    expect(savedSet(set)).toBe(set)
    expect(savedSet({ set })).toBe(set)
    expect(savedSet({ set: 's1' })).toBeUndefined()
    expect(setIdOf(set)).toBe('s1')
    expect(setIdOf({ set: 's2' })).toBe('s2')
    expect(setIdOf({ setId: 's3' })).toBe('s3')
    expect(setIdOf(undefined)).toBeUndefined()
    expect(setIdOf('s1')).toBeUndefined()
    expect(savedAction(action)).toBe(action)
    expect(savedAction({ action })).toBe(action)
    expect(actionIdOf({ action: 'a2' })).toBe('a2')
    expect(actionIdOf({ actionId: 'a3' })).toBe('a3')
    expect(actionIdOf(action)).toBe('a1')
  })

  it('says where a review stands', () => {
    const items = [item('t1', 'sent'), item('t2', 'sent'), item('t3', 'kept'), item('t4', 'open'), item('t5', 'open'), item('t6', 'skipped')]
    const counts = countsOf(items)
    expect(counts).toEqual({ total: 6, open: 2, sent: 2, sending: 0, kept: 1, skipped: 1, archived: 0 })
    expect(positionText(3, counts.total)).toBe('4 of 6')
    // Kept (a page opened before Skip kept the draft) and skipped are both in Drafts.
    expect(tallyText(counts)).toBe('2 sent · 2 in Drafts')
    expect(tallyText(countsOf([item('t1', 'open')]))).toBe('')
    expect(nextOpen(items)).toBe(3)
    expect(nextOpen(items, 4)).toBe(4)
    expect(nextOpen(items, 5)).toBe(3)
    expect(nextOpen([item('t1', 'sent')])).toBe(-1)
    expect(reviewDone(items)).toBe(false)
    expect(reviewDone([item('t1', 'sent'), item('t2', 'skipped')])).toBe(true)
    expect(reviewDone([])).toBe(false)
  })

  it('sums a finished review up in one line of words', () => {
    // Held for Undo: sending, whatever its state says, until it went.
    const items = [item('a', 'sent'), item('b', 'sent'), { ...item('c', 'open'), sendAt: 1 }, item('d', 'skipped'), item('e', 'archived')]
    const counts = countsOf(items)
    expect(counts).toMatchObject({ total: 5, sent: 2, sending: 1, skipped: 1, archived: 1, open: 0 })
    expect(summaryParts(counts)).toEqual([
      { count: 2, word: 'sent' },
      { count: 1, word: 'sending' },
      { count: 1, word: 'in Drafts' },
      { count: 1, word: 'archived' }
    ])
    expect(tallyText(counts)).toBe('2 sent · 1 sending · 1 in Drafts · 1 archived')
    expect(repliesText(5)).toBe('5 replies')
    expect(repliesText(1)).toBe('1 reply')
    expect(STATE_LABEL.skipped).toBe('In Drafts')
    expect(STATE_LABEL.kept).toBe('In Drafts')
  })

  it('says who a reply goes to only when it is more than the one who wrote', () => {
    const rui = { name: 'Rui Tavares', address: 'rui@acme.example' }
    const dana = { name: 'Dana Whitlock', address: 'dana@acme.example' }
    const quay = { name: '', address: 'quay-ops@harbourline.example' }
    expect(recipientsLine({ to: [rui], cc: [] })).toBe('')
    expect(recipientsLine({ to: [rui], cc: [dana, quay] })).toBe('To Rui Tavares · Cc Dana Whitlock, quay-ops@harbourline.example')
    expect(recipientsLine({ to: [rui, dana], cc: [] })).toBe('To Rui Tavares, Dana Whitlock')
  })

  it('says where the draft stands, in the buttons’ row', () => {
    const at = new Date(2026, 11, 18, 15, 49).getTime()
    expect(savedText(at, false)).toBe('Saved in Drafts 15:49')
    expect(savedText(at, true)).toBe('Edited · saved in Drafts 15:49')
    expect(savedText(undefined, true)).toBe('Edited')
    expect(savedText(undefined, false)).toBe('')
  })

  it('tells the agent the review’s state in a few words', () => {
    const items = [item('t1', 'sent', 'd_1'), item('t2', 'sent', 'd_2'), item('t3', 'kept', 'd_3'), item('t4', 'open', 'd_4')]
    expect(reviewContext({ items, index: 3, edited: ['d_4'] })).toBe('on 4 of 4 (draft d_4) · sent 2 · kept 1 · the user edited draft d_4')
    expect(reviewContext({ items, index: 3, changing: 'd_4' })).toBe('on 4 of 4 (draft d_4) · sent 2 · kept 1 · waiting for your change to draft d_4')
    expect(reviewContext({ items: [item('t1', 'sent'), item('t2', 'skipped')], index: 1 })).toBe('review done (2) · sent 1 · skipped 1')
    // Held for Undo: not sent yet.
    expect(reviewContext({ items: [{ ...item('t1', 'sent'), sendAt: 1 }, item('t2', 'sent')], index: 1 })).toBe('review done (2) · sent 1 · sending 1 (the user can still undo)')
  })

  it('writes Ask for changes as the user’s message', () => {
    expect(changeMessage('Can we move Thursday’s call?', 'd_4', ' shorter, and propose Friday 10:00 ')).toBe(
      'Change the reply for “Can we move Thursday’s call?” (draft d_4): shorter, and propose Friday 10:00'
    )
    expect(changeMessage(' ', undefined, 'shorter')).toBe('Change the reply for “No subject”: shorter')
  })

  it('says each action, and what came of it', () => {
    expect(actionWords({ kind: 'archive' }, 37)).toEqual({ question: 'Archive 37 conversations?', button: 'Archive', done: 'Archived 37 conversations' })
    expect(actionWords({ kind: 'move', folder: 'Customers' }, 1).question).toBe('Move 1 conversation to Customers?')
    expect(actionWords({ kind: 'read', read: false }, 6).button).toBe('Mark as unread')
    expect(actionWords({ kind: 'star', star: true }, 6).done).toBe('Starred 6 conversations')
    expect(actionContext(action)).toBe('waiting for the user to confirm: Archive 37 conversations?')
    expect(actionContext({ ...action, state: 'done' })).toBe('the user confirmed: archived 37 conversations (Undo is offered)')
    expect(actionContext({ ...action, state: 'cancelled' })).toBe('the user cancelled: nothing changed')
  })

  it('tells the agent what the user did from the list', () => {
    expect(listContext(8, [])).toBe('showing 8 conversations')
    expect(listContext(1, [{ subject: 'Invoice 2291', said: 'Archived' }])).toBe('showing 1 conversation · the user archived: “Invoice 2291”')
  })

  it('opens the search a set came from', () => {
    expect(queryPath({ place: { box: 'inbox' }, q: 'from:acme invoice' })).toBe('/inbox?q=from%3Aacme+invoice')
    expect(queryPath({ place: { box: 'inbox', account: 'b2' }, unread: true, everywhere: true })).toBe('/m/b2/inbox?tab=unread&all=1')
    expect(queryPath({ place: { folder: 'Customers/Acme' } })).toBe('/folder/Customers%2FAcme')
  })
})

describe('the agent’s change to a draft', () => {
  const text = (parts: ReturnType<typeof wordDiff>, kind: 'same' | 'del' | 'ins') =>
    parts
      .filter((p) => p.kind === kind)
      .map((p) => p.text)
      .join('|')

  it('marks the words removed and added, the rest kept', () => {
    const parts = wordDiff('Hi Rui,\nThursday is difficult for me.\nBest regards,\nSam', 'Hi Rui,\nFriday at 10:00 works.\nBest,\nSam')
    expect(parts[0]).toEqual({ kind: 'same', text: 'Hi Rui,\n' })
    expect(parts.at(-1)).toEqual({ kind: 'same', text: '\nSam' })
    expect(text(parts, 'del')).toBe('Thursday is difficult for me.|Best regards,')
    expect(text(parts, 'ins')).toBe('Friday at 10:00 works.|Best,')
    // Before and after come back whole.
    expect(parts.filter((p) => p.kind !== 'ins').map((p) => p.text).join('')).toBe('Hi Rui,\nThursday is difficult for me.\nBest regards,\nSam')
    expect(parts.filter((p) => p.kind !== 'del').map((p) => p.text).join('')).toBe('Hi Rui,\nFriday at 10:00 works.\nBest,\nSam')
  })

  it('shows no change for the same text, and a whole change past its size', () => {
    expect(wordDiff('same words', 'same words')).toEqual([{ kind: 'same', text: 'same words' }])
    const big = wordDiff(Array.from({ length: 2100 }, (_, i) => `a${i}`).join(' '), Array.from({ length: 2100 }, (_, i) => `b${i}`).join(' '))
    expect(big.map((p) => p.kind)).toEqual(['del', 'ins'])
  })

  it('counts the words', () => {
    expect(wordCountChange('one two three', 'one')).toBe('3 words → 1')
  })
})
