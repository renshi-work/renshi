import { describe, expect, it } from 'vitest'
import { appsToPreinstall, includedAppOffered, undecidedApps } from './preinstalled'

const none = { newUser: false, testBatch: false, testCases: false, testConfig: false }

describe('the included apps that come installed', () => {
  it('are decided once', () => {
    expect(undecidedApps(['vqa/testing', 'vqa/board'], ['vqa/testing'])).toEqual(['vqa/board'])
  })

  it('are all installed for a new user', () => {
    expect(appsToPreinstall(['vqa/testing', 'vqa/board'], [], { ...none, newUser: true })).toEqual(['vqa/testing', 'vqa/board'])
  })

  it('for anyone else, only with a proof that they used what the app took over', () => {
    expect(appsToPreinstall(['vqa/testing', 'vqa/board'], [], none)).toEqual([])
    for (const proof of ['testBatch', 'testCases', 'testConfig']) expect(appsToPreinstall(['vqa/testing', 'vqa/board'], [], { ...none, [proof]: true })).toEqual(['vqa/testing'])
  })

  it('never a second time', () => {
    expect(appsToPreinstall(['vqa/testing'], ['vqa/testing'], { ...none, newUser: true })).toEqual([])
  })
})

describe('an included app not ready yet', () => {
  it('is offered in a development build, or once installed, and not otherwise', () => {
    expect(includedAppOffered('vqa/testing', false, false)).toBe(false)
    expect(includedAppOffered('vqa/testing', false, true)).toBe(true)
    expect(includedAppOffered('vqa/testing', true, false)).toBe(true)
    expect(includedAppOffered('vqa/linear', false, false)).toBe(true)
  })
})
