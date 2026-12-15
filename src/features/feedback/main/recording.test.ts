import { describe, expect, it } from 'vitest'
import { ARM_MS, prepareRecording, recordingGate, type RecordingHost, type ScreenAccess } from './recording'

const page = { processId: 4, routingId: 1 }
const own = { frame: { ...page }, videoRequested: true }

function clock() {
  let t = 1000
  return { now: () => t, advance: (ms: number) => (t += ms) }
}

describe('recordingGate', () => {
  it('refuses before Record arms it', () => {
    expect(recordingGate().allows(own, page)).toBe(false)
  })

  it('lets the window’s own page record once, within the grant', () => {
    const c = clock()
    const gate = recordingGate(c.now)
    gate.arm()
    c.advance(ARM_MS)
    expect(gate.allows(own, page)).toBe(true)
    expect(gate.allows(own, page)).toBe(false)
  })

  it('refuses once the grant is past', () => {
    const c = clock()
    const gate = recordingGate(c.now)
    gate.arm()
    c.advance(ARM_MS + 1)
    expect(gate.allows(own, page)).toBe(false)
  })

  it('refuses another frame or a request without video, and keeps the grant for the window', () => {
    const gate = recordingGate()
    gate.arm()
    expect(gate.allows({ frame: { processId: 4, routingId: 2 }, videoRequested: true }, page)).toBe(false)
    expect(gate.allows({ frame: { processId: 9, routingId: 1 }, videoRequested: true }, page)).toBe(false)
    expect(gate.allows({ frame: null, videoRequested: true }, page)).toBe(false)
    expect(gate.allows({ frame: { ...page }, videoRequested: false }, page)).toBe(false)
    expect(gate.allows(own, page)).toBe(true)
  })
})

describe('prepareRecording', () => {
  const host = (access: ScreenAccess, asked: ScreenAccess = access, onRelaunch = false) => {
    let armed = 0
    const h: RecordingHost = {
      access: () => access,
      ask: async () => asked,
      grantedOnRelaunch: async () => onRelaunch,
      openSettings: async () => {},
      relaunch: async () => {},
      arm: () => void armed++
    }
    return { h, armed: () => armed }
  }

  it('arms the gate with the leave', async () => {
    const { h, armed } = host('granted')
    expect(await prepareRecording(h)).toBe('granted')
    expect(armed()).toBe(1)
  })

  it('asks when never asked, and arms only on yes', async () => {
    const yes = host('not-determined', 'granted')
    expect(await prepareRecording(yes.h)).toBe('granted')
    const no = host('not-determined', 'denied')
    expect(await prepareRecording(no.h)).toBe('denied')
    expect(no.armed()).toBe(0)
  })

  it('says to restart when the leave was given since launch', async () => {
    const { h, armed } = host('denied', 'denied', true)
    expect(await prepareRecording(h)).toBe('relaunch')
    expect(armed()).toBe(0)
  })
})
