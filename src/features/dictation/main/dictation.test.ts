import { describe, expect, it } from 'vitest'
import { DEFAULT_DICTATION, SPEECH_MODEL_IDS, dictationError, dictationErrorCode, type AppleSpeechStatus, type DictationSettings, type DictationState, type ModelStatus, type SpeechModelId } from '../shared'
import { createDictation, type DictationHost } from './dictation'
import type { AppleEngine, EngineSession, EngineStartOptions, LocalEngine, ModelStore } from './engine'

/** An engine session that records what it was fed and finishes with `text`. */
function fakeSession(text = 'hello world ') {
  const fed: number[] = []
  let cancelled = false
  const session: EngineSession = {
    feed: (pcm) => fed.push(pcm.length),
    finish: async () => text,
    cancel: () => {
      cancelled = true
    }
  }
  return { session, fed, cancelled: () => cancelled }
}

function setup(options: { apple?: Partial<AppleSpeechStatus>; models?: Partial<Record<SpeechModelId, ModelStatus>>; settings?: Partial<DictationSettings>; throws?: Array<'store' | 'local' | 'apple'> } = {}) {
  let settings: DictationSettings = { ...DEFAULT_DICTATION, ...options.settings }
  const settingsListeners: Array<() => void> = []
  const storeListeners: Array<() => void> = []
  const appleListeners: Array<() => void> = []
  let models = Object.fromEntries(SPEECH_MODEL_IDS.map((id) => [id, { state: 'absent' }])) as Record<SpeechModelId, ModelStatus>
  models = { ...models, ...options.models }
  let appleStatus: AppleSpeechStatus = { available: false, locales: [], ...options.apple }
  const calls: string[] = []
  const starts: Array<{ engine: string; options: EngineStartOptions }> = []
  let next = fakeSession()
  let startGate: Promise<void> | undefined
  let startError: Error | undefined
  const begin = async () => {
    await startGate
    if (startError) throw startError
    return next.session
  }

  const store: ModelStore = {
    status: () => models,
    download: async (model) => void calls.push(`download ${model}`),
    cancel: (model) => void calls.push(`cancel ${model}`),
    remove: async (model) => void calls.push(`remove ${model}`),
    path: () => undefined,
    vadPath: () => undefined,
    onChange: (l) => (storeListeners.push(l), () => {})
  }
  const local: LocalEngine = {
    start: async (model, opts) => {
      starts.push({ engine: model, options: opts })
      return begin()
    },
    dispose: () => void calls.push('local dispose')
  }
  const apple: AppleEngine = {
    status: () => appleStatus,
    refresh: async () => {},
    start: async (opts) => {
      starts.push({ engine: 'apple', options: opts })
      return begin()
    },
    onChange: (l) => (appleListeners.push(l), () => {}),
    dispose: () => void calls.push('apple dispose')
  }
  const changed: DictationState[] = []
  const partials: Array<{ id: string; text: string }> = []
  const logs: string[] = []
  const throws = options.throws ?? []
  const host: DictationHost = {
    settings: () => settings,
    onSettingsChange: (l) => (settingsListeners.push(l), () => {}),
    makeStore: () => {
      if (throws.includes('store')) throw new Error('createModelStore: not implemented yet')
      return store
    },
    makeLocal: () => {
      if (throws.includes('local')) throw new Error('createLocalEngine: not implemented yet')
      return local
    },
    makeApple: () => {
      if (throws.includes('apple')) throw new Error('createAppleEngine: not implemented yet')
      return apple
    },
    changed: (s) => changed.push(s),
    partial: (id, text) => partials.push({ id, text }),
    log: (m) => logs.push(m)
  }
  const dictation = createDictation(host)
  return {
    dictation,
    calls,
    starts,
    changed,
    partials,
    logs,
    nextSession: (text?: string) => (next = fakeSession(text)),
    useSession: (session: EngineSession) => (next = { ...fakeSession(), session }),
    failStart: (err: Error) => (startError = err),
    gate: () => {
      let open!: () => void
      startGate = new Promise((r) => (open = r))
      return () => open()
    },
    setSettings: (patch: Partial<DictationSettings>) => {
      settings = { ...settings, ...patch }
      settingsListeners.forEach((l) => l())
    },
    setModel: (id: SpeechModelId, status: ModelStatus) => {
      models = { ...models, [id]: status }
      storeListeners.forEach((l) => l())
    },
    setApple: (status: Partial<AppleSpeechStatus>) => {
      appleStatus = { ...appleStatus, ...status }
      appleListeners.forEach((l) => l())
    }
  }
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (err) {
    return dictationErrorCode((err as Error).message)
  }
  return 'resolved'
}

const APPLE = { available: true, locales: ['fr-BE', 'fr-FR', 'en-US'], systemLocale: 'fr-BE' }

describe('createDictation: the state', () => {
  it('uses Apple Speech by default where it is available, else the recommended model', () => {
    expect(setup({ apple: APPLE }).dictation.state().engine).toBe('apple')
    expect(setup().dictation.state().engine).toBe('parakeet-tdt-0.6b-v3')
    expect(setup({ apple: APPLE, settings: { engine: 'canary-180m-flash' } }).dictation.state().engine).toBe('canary-180m-flash')
  })

  it('sends changed when the store, Apple Speech or the settings change it, once per change', () => {
    const t = setup()
    t.setModel('canary-180m-flash', { state: 'downloading', received: 1, total: 2 })
    expect(t.changed.at(-1)?.models['canary-180m-flash']).toEqual({ state: 'downloading', received: 1, total: 2 })
    t.setApple(APPLE)
    expect(t.changed.at(-1)?.engine).toBe('apple')
    t.setSettings({ engine: 'canary-180m-flash' })
    expect(t.changed.at(-1)?.engine).toBe('canary-180m-flash')
    const count = t.changed.length
    t.setSettings({ microphone: { deviceId: 'x', label: 'Mic' } })
    expect(t.changed.length).toBe(count)
  })

  it('tolerates factories that throw: logs each once, Apple Speech unavailable, models failed', async () => {
    const t = setup({ throws: ['store', 'apple'] })
    expect(t.logs).toHaveLength(2)
    const state = t.dictation.state()
    expect(state.apple.available).toBe(false)
    expect(state.models['parakeet-tdt-0.6b-v3'].state).toBe('failed')
    expect(await codeOf(t.dictation.start('d1'))).toBe('model-missing')
    expect(await codeOf(t.dictation.download('canary-180m-flash'))).toBe('engine-failed')
  })

  it('a missing local engine rejects engine-failed for a ready model', async () => {
    const t = setup({ throws: ['local'], models: { 'parakeet-tdt-0.6b-v3': { state: 'ready' } } })
    expect(await codeOf(t.dictation.start('d1'))).toBe('engine-failed')
  })
})

describe('createDictation: a dictation', () => {
  it('runs on Apple Speech in the system language for auto, or the language picked', async () => {
    const t = setup({ apple: APPLE })
    await t.dictation.start('d1')
    expect(t.starts[0]).toMatchObject({ engine: 'apple', options: { language: 'fr-BE' } })
    expect(await t.dictation.finish('d1')).toEqual({ text: 'hello world' })
    t.setSettings({ language: 'en-US' })
    await t.dictation.start('d2')
    expect(t.starts[1].options.language).toBe('en-US')
  })

  it('runs a ready model with its language: undefined to detect, the one language of a one-language model', async () => {
    const t = setup({ models: { 'parakeet-tdt-0.6b-v3': { state: 'ready' }, 'parakeet-unified-en-0.6b': { state: 'ready' } } })
    await t.dictation.start('d1')
    expect(t.starts[0]).toMatchObject({ engine: 'parakeet-tdt-0.6b-v3' })
    expect(t.starts[0].options.language).toBeUndefined()
    t.dictation.cancel('d1')
    t.setSettings({ engine: 'parakeet-unified-en-0.6b', language: 'fr' })
    await t.dictation.start('d2')
    expect(t.starts[1].options.language).toBe('en')
  })

  it('refuses a model that is not ready', async () => {
    const t = setup({ settings: { engine: 'canary-180m-flash' } })
    expect(await codeOf(t.dictation.start('d1'))).toBe('model-missing')
    t.setModel('canary-180m-flash', { state: 'downloading', received: 10, total: 100 })
    expect(await codeOf(t.dictation.start('d1'))).toBe('model-missing')
    t.setModel('canary-180m-flash', { state: 'damaged' })
    expect(await codeOf(t.dictation.start('d1'))).toBe('model-damaged')
    t.setModel('canary-180m-flash', { state: 'ready' })
    expect(await codeOf(t.dictation.start('d1'))).toBe('resolved')
  })

  it('runs one at a time', async () => {
    const t = setup({ apple: APPLE })
    await t.dictation.start('d1')
    expect(await codeOf(t.dictation.start('d2'))).toBe('busy')
    await t.dictation.finish('d1')
    expect(await codeOf(t.dictation.start('d2'))).toBe('resolved')
  })

  it('keeps the audio heard while the engine starts, then feeds it in order', async () => {
    const t = setup({ apple: APPLE })
    const open = t.gate()
    const session = t.nextSession()
    const started = t.dictation.start('d1')
    t.dictation.audio('d1', new Float32Array(3))
    t.dictation.audio('d1', new Float32Array(5))
    t.dictation.audio('other', new Float32Array(7))
    expect(session.fed).toEqual([])
    open()
    await started
    t.dictation.audio('d1', new Float32Array(2))
    expect(session.fed).toEqual([3, 5, 2])
  })

  it('forwards partials while it runs, never after a cancel', async () => {
    const t = setup({ apple: APPLE })
    await t.dictation.start('d1')
    t.starts[0].options.onPartial('bon')
    t.dictation.cancel('d1')
    t.starts[0].options.onPartial('bonjour')
    expect(t.partials).toEqual([{ id: 'd1', text: 'bon' }])
  })

  it('a cancel during the start stops the session once the engine gives it', async () => {
    const t = setup({ apple: APPLE })
    const open = t.gate()
    const session = t.nextSession()
    const started = t.dictation.start('d1')
    t.dictation.cancel('d1')
    open()
    await started
    expect(session.cancelled()).toBe(true)
    expect(await codeOf(t.dictation.start('d2'))).toBe('resolved')
  })

  it('finish waits for a start still running; nothing heard is an empty text', async () => {
    const t = setup({ apple: APPLE })
    const open = t.gate()
    t.nextSession('   ')
    const started = t.dictation.start('d1')
    const finished = t.dictation.finish('d1')
    open()
    await started
    expect(await finished).toEqual({ text: '' })
  })

  it('an engine error keeps its code; any other is engine-failed, logged', async () => {
    const t = setup({ apple: APPLE })
    t.useSession({ feed: () => {}, finish: () => Promise.reject(dictationError('no-speech')), cancel: () => {} })
    await t.dictation.start('d1')
    expect(await codeOf(t.dictation.finish('d1'))).toBe('no-speech')
    t.failStart(new Error('helper crashed'))
    expect(await codeOf(t.dictation.start('d2'))).toBe('engine-failed')
    expect(t.logs.at(-1)).toContain('helper crashed')
    t.failStart(dictationError('pack-failed'))
    expect(await codeOf(t.dictation.start('d3'))).toBe('pack-failed')
  })

  it('Apple Speech picked but gone falls back to the recommended model', () => {
    const t = setup({ apple: { available: false }, settings: { engine: 'apple' } })
    expect(t.dictation.state().engine).toBe('parakeet-tdt-0.6b-v3')
  })

  it('finish of a dictation that is not running rejects', async () => {
    const t = setup({ apple: APPLE })
    expect(await codeOf(t.dictation.finish('nope'))).toBe('engine-failed')
  })

  it('removing the model in use stops its dictation; dispose cancels downloads and the engines', async () => {
    const t = setup({ models: { 'parakeet-tdt-0.6b-v3': { state: 'ready' }, 'canary-180m-flash': { state: 'downloading', received: 1, total: 9 } } })
    const session = t.nextSession()
    await t.dictation.start('d1')
    await t.dictation.remove('parakeet-tdt-0.6b-v3')
    expect(session.cancelled()).toBe(true)
    expect(t.calls).toContain('remove parakeet-tdt-0.6b-v3')
    t.dictation.dispose()
    expect(t.calls).toEqual(expect.arrayContaining(['cancel canary-180m-flash', 'local dispose', 'apple dispose']))
  })

  it('download starts the store’s download and returns at once', async () => {
    const t = setup()
    await t.dictation.download('canary-180m-flash')
    expect(t.calls).toContain('download canary-180m-flash')
  })
})
