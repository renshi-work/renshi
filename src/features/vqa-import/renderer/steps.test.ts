import { describe, expect, it } from 'vitest'
import type { FirstLaunch, LeftKey } from '../shared'
import { afterBringOver, firstStep, leave } from './steps'

const linear: LeftKey = { kind: 'app', holderId: 'i1', name: 'Linear' }
const claude: LeftKey = { kind: 'agent', provider: 'claude', name: 'Claude Code' }
const launch = (over: Partial<FirstLaunch> = {}): FirstLaunch => ({ show: true, system: 'mac', keys: 2, left: [claude, linear], canBringOver: true, oldApp: true, ...over })

describe('the first-launch screen', () => {
  it('starts on bringing keys over on macOS, on keys to enter again elsewhere, else on the old app', () => {
    expect(firstStep(launch())).toEqual({ kind: 'keys' })
    expect(firstStep(launch({ system: 'linux', canBringOver: false }))).toEqual({ kind: 'enter-again', left: [claude, linear] })
    expect(firstStep(launch({ system: 'windows', keys: 0, left: [], canBringOver: false }))).toEqual({ kind: 'old-app', title: 'vQA is now Renshi', then: null })
  })

  it('goes from every key brought over straight to the old app, under the result', () => {
    expect(afterBringOver({ outcome: 'done', brought: 3, left: [] }, launch())).toEqual({ kind: 'old-app', title: '3 keys brought over', then: null })
    expect(afterBringOver({ outcome: 'done', brought: 3, left: [] }, launch({ oldApp: false }))).toEqual({ kind: 'brought', brought: 3 })
    expect(afterBringOver({ outcome: 'partial', brought: 2, left: [linear] }, launch())).toEqual({ kind: 'partial', brought: 2, left: [linear] })
    expect(afterBringOver({ outcome: 'failed', brought: 0, left: [claude, linear] }, launch())).toEqual({ kind: 'failed', left: [claude, linear] })
  })

  it('asks about the old app before leaving, then opens Settings on the key chosen', () => {
    const next = leave(launch(), { kind: 'failed', left: [claude] }, claude)
    expect(next).toEqual({ kind: 'old-app', title: 'vQA is now Renshi', then: claude })
    expect(leave(launch(), next as never, null)).toEqual({ kind: 'closed', then: claude })
    expect(leave(launch({ oldApp: false }), { kind: 'keys' }, null)).toEqual({ kind: 'closed', then: null })
  })
})
