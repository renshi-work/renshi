import '@/test-window-api'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { localMoment, type RoutineAsk, type RoutineRun, type RoutineState } from '../shared'

const state = vi.hoisted(() => ({ routines: [] as RoutineState[], runs: [] as RoutineRun[], loaded: true }))
// Its clock is a store without a server side, which this static rendering asks for.
vi.mock('@/hooks/use-now', () => ({ useNow: () => Date.now(), useTimerNow: () => Date.now() }))
vi.mock('./use-routines', () => ({ useRoutines: () => state, useRoutinesLoaded: () => state.loaded, useRoutine: (id: string) => state.routines.find((r) => r.id === id) }))

const { RoutineAskBody } = await import('./RoutineAskBody')
const { RoutineLinkCard } = await import('./RoutineLinkCard')
const { RoutineRunLine } = await import('./RoutineRunLine')

const at = (s: string) => localMoment(s) as number
beforeEach(() => {
  vi.useFakeTimers({ now: at('2026-12-16T10:21') })
  state.routines = [{ id: 'r1', name: 'Summarize new tickets', schedule: { kind: 'weekdays', time: '09:00' }, nextAt: at('2026-12-17T09:00') } as RoutineState]
  state.runs = []
  state.loaded = true
  return () => void vi.useRealTimers()
})

// The app's `configureRoutines` is never called here: drawing them needs no app.
describe('RoutineLinkCard', () => {
  const card = (id: string, look?: 'card' | 'row' | 'chip') => renderToStaticMarkup(createElement(RoutineLinkCard, { id, look, children: 'Old words' }))

  it('shows the routine as it is now, not the words of the link', () => {
    const html = card('r1')
    expect(html).toContain('Summarize new tickets')
    expect(html).toContain('Weekdays at 09:00')
    expect(html).toContain('Tomorrow 09:00')
    expect(html).not.toContain('Old words')
    expect(card('r1', 'chip')).toMatch(/<button.*Summarize new tickets<\/button>/)
  })

  it("a deleted one is the link's words", () => {
    expect(card('gone')).toBe('<p>Old words</p>')
    expect(card('gone', 'chip')).toBe('Old words')
    expect(card('gone', 'row')).not.toContain('<button')
    // Not known yet: its place is held.
    state.loaded = false
    expect(card('gone')).toMatch(/<button.*Old words/)
  })
})

describe('RoutineRunLine', () => {
  const line = (id?: string) => renderToStaticMarkup(createElement(RoutineRunLine, { meta: id ? { routine: { id, name: 'x', run: 'a', at: at('2026-12-16T09:00') } } : {} }))

  it('says when the run was for, and opens its routine while it exists', () => {
    expect(line('r1')).toMatch(/<button.*Routine, today at 09:00/)
    expect(line('gone')).toContain('Routine, today at 09:00')
    expect(line('gone')).not.toContain('<button')
    expect(line()).toBe('')
  })
})

describe('RoutineAskBody', () => {
  const body = (over: Partial<RoutineAsk>) =>
    renderToStaticMarkup(createElement(RoutineAskBody, { ask: { routineAsk: true, title: 'Create this routine?', confirm: 'Create', rows: [], ...over }, onRespond: () => {} }))

  it('a changed row shows what it was, struck, before what it becomes', () => {
    const html = body({ confirm: 'Change', rows: [{ label: 'When', value: 'Weekdays at 08:00', before: 'Weekdays at 09:00' }] })
    expect(html).toMatch(/<del[^>]*line-through[^>]*>Weekdays at 09:00<\/del>.* .*<ins[^>]*>Weekdays at 08:00<\/ins>/)
  })

  it('the accepting button has the keyboard first, red when it deletes', () => {
    expect(body({})).toMatch(/data-variant="default"[^>]*data-ask-default|data-ask-default[^>]*data-variant="default"/)
    expect(body({ confirm: 'Delete', destructive: true })).toMatch(/data-ask-default[^>]*data-variant="destructive"|data-variant="destructive"[^>]*data-ask-default/)
  })
})
