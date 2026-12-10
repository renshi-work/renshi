import { describe, expect, it } from 'vitest'
import { changeRequests, reconcilePlan, type DraftPill } from './draft-sync'

const titles: Record<string, string> = { a: 'login.png', b: 'mock.png', c: 'trace.zip' }
const titleOf = (id: string) => titles[id]
const pill = (id: string | null, pending: string | null = null): DraftPill => ({ id, pending })
const plan = (over: Partial<Parameters<typeof reconcilePlan>[0]>) =>
  reconcilePlan({ pills: [], attached: [], intents: new Map(), placing: new Set(), sending: false, titleOf, ...over })

describe('reconcilePlan: the pills brought in line with what main attaches', () => {
  it('leaves a draft that agrees alone', () => {
    expect(plan({ pills: [pill('a'), pill('b')], attached: ['a', 'b'] })).toEqual({ remove: [], add: [], settled: [] })
  })

  it('takes out a pill whose item left (sent, unticked, deleted)', () => {
    expect(plan({ pills: [pill('a'), pill('b')], attached: ['b'] }).remove).toEqual([0])
  })

  it('keeps a pill while its attach request is in flight', () => {
    expect(plan({ pills: [pill('a')], attached: [], intents: new Map([['a', true]]) }).remove).toEqual([])
  })

  it('takes out the second pill of the same item', () => {
    expect(plan({ pills: [pill('a'), pill('b'), pill('a')], attached: ['a', 'b'] }).remove).toEqual([2])
  })

  it('keeps a pending pill this composer is placing, drops one it is not (left over from a failed copy)', () => {
    expect(plan({ pills: [pill(null, 'k1'), pill(null, 'k2')], placing: new Set(['k1']) }).remove).toEqual([1])
    expect(plan({ pills: [pill(null)] }).remove).toEqual([0])
  })

  it('adds a pill at the end for an attached item without one, titled by its item', () => {
    expect(plan({ pills: [pill('a')], attached: ['a', 'c'] }).add).toEqual([{ id: 'c', title: 'trace.zip' }])
  })

  it('adds none for an item it does not know yet, or one being detached', () => {
    expect(plan({ attached: ['zz'] }).add).toEqual([])
    expect(plan({ attached: ['a'], intents: new Map([['a', false]]) }).add).toEqual([])
  })

  it('adds nothing while uploads are placed or a message goes out (the draft is already empty then)', () => {
    expect(plan({ attached: ['a'], placing: new Set(['k']) }).add).toEqual([])
    expect(plan({ attached: ['a'], sending: true }).add).toEqual([])
  })

  it('settles the requests main now agrees with, before deciding', () => {
    const result = plan({ pills: [], attached: ['a'], intents: new Map([['a', true], ['b', false], ['c', true]]) })
    expect(result.settled).toEqual(['a', 'b'])
    // `a` agreed (attached): its missing pill comes back; `c` still in flight.
    expect(result.add).toEqual([{ id: 'a', title: 'login.png' }])
  })
})

describe('changeRequests: the user\'s own edits go to main', () => {
  const change = (added: string[], removed: string[], sync = false) => ({ added, removed, ids: [], sync })

  it('detaches a pill taken out and attaches one brought back (undo)', () => {
    expect(changeRequests(change(['b'], ['a']), ['a'], new Map())).toEqual([
      { id: 'a', attach: false },
      { id: 'b', attach: true }
    ])
  })

  it('detaches a pill whose attach is still in flight', () => {
    expect(changeRequests(change([], ['a']), [], new Map([['a', true]]))).toEqual([{ id: 'a', attach: false }])
  })

  it('asks nothing for what main already has, or for the app\'s own edits', () => {
    expect(changeRequests(change(['a'], ['b']), ['a'], new Map())).toEqual([])
    expect(changeRequests(change(['b'], ['a'], true), ['a'], new Map())).toEqual([])
  })
})
