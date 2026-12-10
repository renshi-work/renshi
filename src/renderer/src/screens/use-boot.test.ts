import '@/test-window-api'
import { describe, expect, it } from 'vitest'
import { bootScreen } from './use-boot'

describe('bootScreen: what the launch shows first', () => {
  it('first launch (no project, never onboarded): the onboarding, from the name', () => {
    expect(bootScreen({}, 0)).toEqual({ screen: { kind: 'onboarding', initial: { step: 'name' } }, markOnboarded: false })
  })

  it('a name already given: the onboarding from the computer step', () => {
    expect(bootScreen({ userName: 'Ada' }, 0).screen).toEqual({ kind: 'onboarding', initial: { step: 'computer' } })
  })

  it('projects but never onboarded: marked onboarded silently, nothing shown', () => {
    expect(bootScreen({ userName: 'Ada' }, 2)).toEqual({ screen: null, markOnboarded: true })
  })

  it('onboarded before the name was asked: that one step alone', () => {
    expect(bootScreen({ onboarded: true }, 1)).toEqual({ screen: { kind: 'onboarding', initial: { step: 'name', only: true } }, markOnboarded: false })
    expect(bootScreen({}, 1)).toEqual({ screen: { kind: 'onboarding', initial: { step: 'name', only: true } }, markOnboarded: true })
  })

  it('onboarded and named: nothing', () => {
    expect(bootScreen({ onboarded: true, userName: 'Ada' }, 0)).toEqual({ screen: null, markOnboarded: false })
  })
})
