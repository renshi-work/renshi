import { afterEach, describe, expect, it, vi } from 'vitest'
import { dictationErrorCode, type ModelStatus, type SpeechModelId } from '../../../shared'
import type { ModelStore } from '../../engine'
import { SAMPLE_RATE } from './audio'
import { fakeSpeech, speak, type FakeSpeech } from './fake-speech'
import { createHost } from './host'
import { createLocalEngine, type HostProcess, type LocalEngineHost } from './index'
import type { FromHost, ToHost } from './protocol'

const MODEL: SpeechModelId = 'parakeet-tdt-0.6b-v3'

function store(paths: Partial<Record<SpeechModelId, string>>, status: ModelStatus['state'] = 'absent'): ModelStore {
  return {
    status: () => ({ [MODEL]: { state: status } }) as Record<SpeechModelId, ModelStatus>,
    download: async () => {},
    cancel() {},
    remove: async () => {},
    path: (model) => paths[model],
    vadPath: () => '/models/vad.gguf',
    onChange: () => () => {}
  }
}

/** The host in this process, messages structured-cloned both ways as a utility process would. */
function inProcess(speech: FakeSpeech) {
  const spawned: { entry: string; killed: boolean; exit(code: number): void; sent: ToHost[] }[] = []
  const spawn = (entry: string): HostProcess => {
    const listeners: ((m: FromHost) => void)[] = []
    const exits: ((code: number) => void)[] = []
    const record = { entry, killed: false, sent: [] as ToHost[], exit: (code: number) => exits.forEach((l) => l(code)) }
    spawned.push(record)
    const host = createHost(speech, (m) => {
      if (!record.killed) setTimeout(() => listeners.forEach((l) => l(structuredClone(m))))
    })
    let queue = Promise.resolve()
    return {
      post(message) {
        record.sent.push(message)
        const copy = structuredClone(message)
        if (copy.type === 'cancel') void host.handle(copy)
        else queue = queue.then(() => host.handle(copy))
      },
      onMessage: (l) => listeners.push(l),
      onExit: (l) => exits.push(l),
      kill() {
        record.killed = true
        record.exit(0)
      }
    }
  }
  return { spawn, spawned }
}

const engines: { dispose(): void }[] = []
function engine(host: Partial<LocalEngineHost> & Pick<LocalEngineHost, 'store'>) {
  const made = createLocalEngine({ mainDir: '/app/resources/app.asar/out/main', log: () => {}, ...host })
  engines.push(made)
  return made
}
afterEach(() => {
  engines.splice(0).forEach((e) => e.dispose())
  vi.useRealTimers()
})

const code = (err: unknown) => dictationErrorCode((err as Error).message)

describe('createLocalEngine', () => {
  it('refuses a model that is not downloaded, or damaged', async () => {
    const { spawn, spawned } = inProcess(fakeSpeech())
    await expect(engine({ store: store({}), spawn }).start(MODEL, { onPartial() {} }).catch(code)).resolves.toBe('model-missing')
    await expect(engine({ store: store({}, 'damaged'), spawn }).start(MODEL, { onPartial() {} }).catch(code)).resolves.toBe('model-damaged')
    expect(spawned).toHaveLength(0)
  })

  it('forks the unpacked host, gives live phrases and the accurate text', async () => {
    const speech = fakeSpeech()
    const { spawn, spawned } = inProcess(speech)
    const local = engine({ store: store({ [MODEL]: '/models/m.gguf' }), spawn })
    const partials: string[] = []
    const session = await local.start(MODEL, { language: 'fr-BE', onPartial: (t) => partials.push(t) })
    expect(spawned[0].entry).toBe('/app/resources/app.asar.unpacked/out/main/dictation-host.cjs')
    const pcm = speak(-0.2, 1, 2, -0.8, 3, -0.8)
    for (let i = 0; i < pcm.length; i += 1600) session.feed(pcm.slice(i, i + 1600))
    await vi.waitFor(() => expect(partials.at(-1)).toBe('w1 w2 w3'))
    expect(await session.finish()).toBe('w1 w2 w3')
    // The language as the model knows it.
    expect(speech.runs.every((r) => r.language === 'fr')).toBe(true)
    // The accurate pass: one run over the whole recording, its silence trimmed.
    expect(speech.runs.at(-1)!.seconds).toBeGreaterThan(2)
  })

  it('an empty accurate pass after live words keeps the live words, and logs it without them', async () => {
    const speech = fakeSpeech()
    const { spawn } = inProcess(speech)
    const logs: string[] = []
    const local = engine({ store: store({ [MODEL]: '/models/m.gguf' }), spawn, log: (m) => logs.push(m) })
    const partials: string[] = []
    const session = await local.start(MODEL, { onPartial: (t) => partials.push(t) })
    const pcm = speak(-0.2, 1, 2, -0.8, 3, -0.8)
    for (let i = 0; i < pcm.length; i += 1600) session.feed(pcm.slice(i, i + 1600))
    await vi.waitFor(() => expect(partials.at(-1)).toBe('w1 w2 w3'))
    speech.blankRuns = true
    expect(await session.finish()).toBe('w1 w2 w3')
    await vi.waitFor(() => expect(logs.some((m) => m.includes('accurate pass was empty'))).toBe(true))
    expect(logs.some((m) => m.includes('w1'))).toBe(false)
  })

  it('a clip the model hears nothing in is tried again with silence around it, then without punctuation', async () => {
    // Canary 180M Flash answers '' on some clips that open at once on speech (a noisy microphone: 8 of 21 dictations
    // in the app), live and accurate pass alike, and hears the same clip with silence before it or with PnC off.
    const speech = fakeSpeech()
    const { spawn } = inProcess(speech)
    const local = engine({ store: store({ [MODEL]: '/models/m.gguf' }), spawn })
    const opensOnSilence = (pcm: Float32Array) => pcm.subarray(0, 0.4 * SAMPLE_RATE).every((v) => v === 0)
    const dictate = async () => {
      const partials: string[] = []
      const session = await local.start(MODEL, { onPartial: (t) => partials.push(t) })
      const pcm = speak(-0.2, 1, 2, -0.8, 3, -0.8)
      for (let i = 0; i < pcm.length; i += 1600) session.feed(pcm.slice(i, i + 1600))
      await vi.waitFor(() => expect(partials.at(-1)).toBe('w1 w2 w3'))
      return session.finish()
    }
    speech.hears = opensOnSilence
    expect(await dictate()).toBe('w1 w2 w3')

    expect(speech.runs.some((r) => r.pnc)).toBe(false)

    speech.hears = (_pcm, opts) => opts?.pnc === 'off'
    expect(await dictate()).toBe('w1 w2 w3')

    // A model with no such switch: '' after the second try, as before.
    speech.pnc = false
    speech.runs.length = 0
    const session = await local.start(MODEL, { onPartial() {} })
    session.feed(speak(1, -0.6))
    expect(await session.finish()).toBe('')
    expect(speech.runs.length).toBeGreaterThan(0)
    expect(speech.runs.some((r) => r.pnc)).toBe(false)
  })

  it("keeps the model loaded for the next dictation and returns '' when nothing was heard", async () => {
    const speech = fakeSpeech()
    const { spawn, spawned } = inProcess(speech)
    const local = engine({ store: store({ [MODEL]: '/models/m.gguf' }), spawn })
    const first = await local.start(MODEL, { onPartial() {} })
    first.feed(speak(-2))
    expect(await first.finish()).toBe('')
    const second = await local.start(MODEL, { onPartial() {} })
    second.feed(speak(4, -0.6))
    expect(await second.finish()).toBe('w4')
    expect(spawned).toHaveLength(1)
    expect(speech.loads.filter((p) => p === '/models/m.gguf')).toHaveLength(1)
  })

  it('cancel drops the dictation: no text, no more partials', async () => {
    const speech = fakeSpeech()
    const { spawn, spawned } = inProcess(speech)
    const local = engine({ store: store({ [MODEL]: '/models/m.gguf' }), spawn })
    const partials: string[] = []
    const session = await local.start(MODEL, { onPartial: (t) => partials.push(t) })
    session.feed(speak(1, -0.8))
    session.cancel()
    await new Promise((r) => setTimeout(r, 30))
    expect(partials).toEqual([])
    expect(await session.finish()).toBe('')
    expect(spawned[0].sent.map((m) => m.type)).toEqual(['begin', 'audio', 'cancel'])
  })

  it('a model that does not load fails with engine-failed', async () => {
    const { spawn } = inProcess(fakeSpeech())
    const local = engine({ store: store({ [MODEL]: '/models/broken.gguf' }), spawn })
    await expect(local.start(MODEL, { onPartial() {} }).catch(code)).resolves.toBe('engine-failed')
  })

  it('a failing transcription and a dead process fail the finish with engine-failed; the next start forks again', async () => {
    const speech = fakeSpeech()
    const { spawn, spawned } = inProcess(speech)
    const local = engine({ store: store({ [MODEL]: '/models/m.gguf' }), spawn })
    const failing = await local.start(MODEL, { onPartial() {} })
    failing.feed(speak(1, -0.6))
    speech.failRuns = true
    await expect(failing.finish().catch(code)).resolves.toBe('engine-failed')
    speech.failRuns = false

    const dying = await local.start(MODEL, { onPartial() {} })
    dying.feed(speak(1))
    const finished = dying.finish()
    spawned[0].killed = true
    spawned[0].exit(1)
    await expect(finished.catch(code)).resolves.toBe('engine-failed')
    const next = await local.start(MODEL, { onPartial() {} })
    next.feed(speak(5, -0.6))
    expect(await next.finish()).toBe('w5')
    expect(spawned).toHaveLength(2)
  })

  it('stops the process after the idle time, and on dispose', async () => {
    const { spawn, spawned } = inProcess(fakeSpeech())
    const local = engine({ store: store({ [MODEL]: '/models/m.gguf' }), spawn, idleMs: 20 })
    const session = await local.start(MODEL, { onPartial() {} })
    session.feed(speak(1, -0.6))
    await session.finish()
    expect(spawned[0].killed).toBe(false)
    await vi.waitFor(() => expect(spawned[0].killed).toBe(true))
    await local.start(MODEL, { onPartial() {} })
    expect(spawned).toHaveLength(2)
    local.dispose()
    await vi.waitFor(() => expect(spawned[1].killed).toBe(true))
  })
})
