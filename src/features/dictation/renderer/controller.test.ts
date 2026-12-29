import { describe, expect, it } from 'vitest'
import { DEFAULT_DICTATION, SPEECH_MODEL_IDS, type DictationSettings, type DictationState, type ModelStatus, type SpeechModelId } from '../shared'
import type { MicrophoneAccess } from '../shared'
import { DictationController, type DictationClient, type DictationPorts } from './controller'
import type { RecordingOptions } from './recorder'

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)))
  return { promise, resolve, reject }
}

const models = (status: Partial<Record<SpeechModelId, ModelStatus>> = {}) =>
  Object.fromEntries(SPEECH_MODEL_IDS.map((id) => [id, status[id] ?? { state: 'absent' }])) as Record<SpeechModelId, ModelStatus>

const APPLE: DictationState = { apple: { available: true, locales: ['fr-BE'], systemLocale: 'fr-BE' }, models: models(), engine: 'apple' }
const PARAKEET = 'parakeet-tdt-0.6b-v3' as const
const NO_APPLE = (status: ModelStatus): DictationState => ({ apple: { available: false, locales: [] }, models: models({ [PARAKEET]: status }), engine: PARAKEET })

/** A fake main, microphone and message box, recording what the controller did. */
function setup({ state = APPLE, access = 'granted' as MicrophoneAccess, settings = DEFAULT_DICTATION as DictationSettings, draft = false } = {}) {
  const log: string[] = []
  const handlers: { partial?: (p: { id: string; text: string }) => void } = {}
  const finish = deferred<{ text: string }>()
  let start = Promise.resolve()
  let recordError: unknown = null
  let mic: RecordingOptions | null = null
  const audio: Float32Array[] = []
  const tracked: unknown[] = []
  const client = {
    get: async () => state,
    microphoneAccess: async () => access,
    askMicrophone: async () => (log.push('ask'), true),
    openMicrophoneSettings: async () => void log.push('open mic settings'),
    download: async (model: SpeechModelId) => void log.push(`download ${model}`),
    cancelDownload: async (model: SpeechModelId) => void log.push(`cancel download ${model}`),
    remove: async () => {},
    start: (id: string) => (log.push(`start ${id}`), start),
    audio: (_id: string, pcm: Float32Array) => void audio.push(pcm),
    finish: (id: string) => (log.push(`finish ${id}`), finish.promise),
    cancel: (id: string) => void log.push(`cancel ${id}`),
    on: (event: 'partial', cb: never) => {
      handlers[event] = cb
      return () => {}
    }
  } as unknown as DictationClient
  // `useDictationState`'s store, as main's `changed` events fill it.
  let live: DictationState | null = null
  const stateListeners = new Set<() => void>()
  const ports: DictationPorts = {
    client,
    state: {
      get: () => live,
      subscribe: (cb) => (stateListeners.add(cb), () => void stateListeners.delete(cb))
    },
    record: async (options) => {
      if (recordError) throw recordError
      mic = options
      log.push('mic on')
      return { label: 'AirPods Pro', stop: async () => void log.push('mic off') }
    },
    text: {
      show: (text) => void log.push(`show ${text}`),
      land: (text) => void log.push(`land ${text}`),
      clear: () => void log.push('clear'),
      hasDraft: () => draft
    },
    settings: () => settings,
    send: () => void log.push('send'),
    voiceSettings: () => void log.push('voice settings'),
    newId: () => 'd1',
    now: () => 1000,
    track: (event) => void tracked.push(event)
  }
  const c = new DictationController(ports)
  return {
    c,
    log,
    audio,
    tracked,
    finish,
    phase: () => c.getSnapshot().phase,
    popover: () => c.getSnapshot().popover,
    partial: (text: string, id = 'd1') => handlers.partial?.({ id, text }),
    changed: (next: DictationState) => {
      live = next
      for (const cb of stateListeners) cb()
    },
    chunk: (n = 1) => mic?.onChunk(new Float32Array(n), 0.5),
    lose: () => mic?.onLost(),
    startWith: (p: Promise<void>) => (start = p),
    failRecording: (name: string) => (recordError = Object.assign(new Error(name), { name }))
  }
}

describe('DictationController: idle → listening → transcribing → landed', () => {
  it('records, shows the tentative words, lands the final ones', async () => {
    const t = setup()
    t.c.click()
    expect(t.phase()).toBe('opening')
    await flush()
    expect(t.phase()).toBe('listening')
    expect(t.c.getSnapshot()).toMatchObject({ since: 1000, ready: true })
    t.chunk()
    expect(t.audio).toHaveLength(1)
    t.partial('go with the')
    t.partial('other id', 'd0')
    t.c.click()
    expect(t.phase()).toBe('transcribing')
    await flush()
    t.finish.resolve({ text: 'Go with the second option.' })
    await flush()
    expect(t.phase()).toBe('idle')
    expect(t.log).toEqual(['start d1', 'mic on', 'show go with the', 'mic off', 'finish d1', 'land Go with the second option.'])
    expect(t.tracked).toEqual([
      { event: 'dictation_started', via: 'mic', engine: 'apple' },
      { event: 'dictation_finished', outcome: 'landed', sent: false }
    ])
  })

  it('sends audio at once while the engine starts (main keeps it), and says when it takes audio', async () => {
    const t = setup()
    const start = deferred<void>()
    t.startWith(start.promise)
    t.c.click()
    await flush()
    expect(t.c.getSnapshot()).toMatchObject({ phase: 'listening', ready: false })
    t.chunk()
    t.chunk()
    expect(t.audio).toHaveLength(2)
    start.resolve()
    await flush()
    expect(t.c.getSnapshot().ready).toBe(true)
  })

  it('nothing heard: nothing lands, the popover says so and goes at the next key', async () => {
    const t = setup()
    t.c.click()
    await flush()
    t.c.click()
    t.finish.resolve({ text: '  ' })
    await flush()
    expect(t.log.at(-1)).toBe('clear')
    expect(t.popover()).toEqual({ kind: 'no-speech' })
    expect(t.c.key({ key: 'a' })).toBe(false)
    expect(t.popover()).toBeNull()
  })

  it('× or Esc: the tentative words go, nothing is transcribed', async () => {
    const t = setup()
    t.c.click()
    await flush()
    t.partial('hello')
    expect(t.c.key({ key: 'Escape' })).toBe(true)
    expect(t.phase()).toBe('idle')
    expect(t.log.slice(-3)).toEqual(['mic off', 'cancel d1', 'clear'])
    // Esc with no dictation is the box's.
    expect(t.c.key({ key: 'Escape' })).toBe(false)
  })
})

describe('DictationController: Enter while listening holds the send', () => {
  it('stops, lands the words, then sends', async () => {
    const t = setup()
    t.c.click()
    await flush()
    expect(t.c.submit()).toBe(true)
    expect(t.c.getSnapshot()).toMatchObject({ phase: 'transcribing', heldSend: true })
    // Enter again while it transcribes is still held, not a second message.
    expect(t.c.submit()).toBe(true)
    t.finish.resolve({ text: 'Ship it.' })
    await flush()
    expect(t.log.slice(-2)).toEqual(['land Ship it.', 'send'])
    expect(t.c.getSnapshot().heldSend).toBe(false)
    expect(t.tracked.at(-1)).toEqual({ event: 'dictation_finished', outcome: 'landed', sent: true })
  })

  it('Esc meanwhile cancels the send too', async () => {
    const t = setup()
    t.c.click()
    await flush()
    t.c.submit()
    t.c.key({ key: 'Escape' })
    t.finish.resolve({ text: 'Ship it.' })
    await flush()
    expect(t.log).not.toContain('send')
    expect(t.log).not.toContain('land Ship it.')
  })

  it('nothing heard, an empty draft: nothing is sent, "No speech heard"', async () => {
    const t = setup()
    t.c.click()
    await flush()
    t.c.submit()
    t.finish.resolve({ text: '' })
    await flush()
    expect(t.log).not.toContain('send')
    expect(t.popover()).toEqual({ kind: 'no-speech' })
  })

  it('nothing heard, a draft with text: the draft is sent as it is', async () => {
    const t = setup({ draft: true })
    t.c.click()
    await flush()
    t.c.submit()
    t.finish.resolve({ text: ' ' })
    await flush()
    expect(t.log.slice(-2)).toEqual(['clear', 'send'])
    expect(t.c.getSnapshot()).toMatchObject({ phase: 'idle', heldSend: false, popover: null })
    expect(t.tracked.at(-1)).toEqual({ event: 'dictation_finished', outcome: 'no_speech', sent: true })
  })

  it('without a dictation, Enter is the composer’s', () => {
    expect(setup().c.submit()).toBe(false)
  })
})

describe('DictationController: the microphone', () => {
  it('asks macOS once when it has not been asked', async () => {
    const t = setup({ access: 'not-determined' })
    t.c.click()
    await flush()
    expect(t.log.slice(0, 2)).toEqual(['ask', 'start d1'])
  })

  it('blocked: the popover, the mic off', async () => {
    const t = setup({ access: 'denied' })
    await flush()
    expect(t.c.getSnapshot().blocked).toBe(true)
    t.c.click()
    await flush()
    expect(t.popover()).toEqual({ kind: 'blocked' })
    t.c.openMicrophoneSettings()
    expect(t.log).toEqual(['open mic settings'])
    expect(t.popover()).toBeNull()
  })

  it('no microphone', async () => {
    const t = setup()
    t.failRecording('NotFoundError')
    t.c.click()
    await flush()
    expect(t.popover()).toEqual({ kind: 'no-mic' })
    expect(t.phase()).toBe('idle')
    expect(t.log).toContain('cancel d1')
  })

  it('disconnected mid-way: what was heard still lands', async () => {
    const t = setup()
    t.c.click()
    await flush()
    t.lose()
    expect(t.c.getSnapshot()).toMatchObject({ phase: 'transcribing', popover: { kind: 'disconnected', device: 'AirPods Pro' } })
    t.finish.resolve({ text: 'Go with the second' })
    await flush()
    expect(t.log.at(-1)).toBe('land Go with the second')
    expect(t.popover()?.kind).toBe('disconnected')
  })
})

describe('DictationController: first use and the model', () => {
  it('off macOS 26, no model yet: consent, the download, then listening by itself', async () => {
    const t = setup({ state: NO_APPLE({ state: 'absent' }) })
    t.c.click()
    await flush()
    expect(t.popover()).toEqual({ kind: 'consent', model: PARAKEET })
    t.c.download(PARAKEET)
    expect(t.c.getSnapshot()).toMatchObject({ phase: 'waiting', popover: { kind: 'downloading', model: PARAKEET } })
    t.changed(NO_APPLE({ state: 'downloading', received: 312e6, total: 740e6 }))
    expect(t.phase()).toBe('waiting')
    // Closed, then the mic again: the progress again.
    t.c.dismiss()
    t.c.click()
    await flush()
    expect(t.c.getSnapshot()).toMatchObject({ phase: 'idle', popover: { kind: 'consent' } })
    t.c.download(PARAKEET)
    // Ready: `get` now answers with it.
    t.changed(NO_APPLE({ state: 'ready' }))
    expect(t.popover()).toBeNull()
    expect(t.phase()).toBe('opening')
  })

  it('off macOS 26, the download fails: Try again', async () => {
    const t = setup({ state: NO_APPLE({ state: 'absent' }) })
    t.c.click()
    await flush()
    t.c.download(PARAKEET)
    t.changed(NO_APPLE({ state: 'failed', error: 'The connection dropped.' }))
    expect(t.c.getSnapshot()).toMatchObject({ phase: 'idle', popover: { kind: 'download-failed', model: PARAKEET } })
  })

  it('Cancel stops the download', async () => {
    const t = setup({ state: NO_APPLE({ state: 'absent' }) })
    t.c.click()
    await flush()
    t.c.download(PARAKEET)
    t.c.cancelDownload(PARAKEET)
    expect(t.log).toEqual([`download ${PARAKEET}`, `cancel download ${PARAKEET}`])
    expect(t.c.getSnapshot()).toMatchObject({ phase: 'idle', popover: null })
  })

  it('macOS 26, a picked model still downloading: says so, never offers a download', async () => {
    const t = setup({ state: { ...NO_APPLE({ state: 'downloading', received: 1, total: 2 }), apple: APPLE.apple } })
    t.c.click()
    await flush()
    expect(t.c.getSnapshot()).toMatchObject({ phase: 'waiting', popover: { kind: 'still-downloading', model: PARAKEET } })
  })

  it('macOS 26, the model damaged: Open Voice settings, not a download', async () => {
    const t = setup({ state: { ...NO_APPLE({ state: 'damaged' }), apple: APPLE.apple } })
    t.c.click()
    await flush()
    expect(t.popover()).toEqual({ kind: 'model', model: PARAKEET, canDownload: false })
  })

  it('the speech pack could not be fetched: its popover, Try again starts over', async () => {
    const t = setup()
    t.startWith(Promise.reject(new Error('dictation:pack-failed')))
    t.c.click()
    await flush()
    await flush()
    expect(t.c.getSnapshot()).toMatchObject({ phase: 'idle', popover: { kind: 'pack-failed', locale: 'fr-BE' } })
    expect(t.log).toContain('mic off')
    t.startWith(Promise.resolve())
    t.c.retry()
    await flush()
    expect(t.phase()).toBe('listening')
  })
})

describe('DictationController: the key', () => {
  it('auto: a long press is hold-to-talk', async () => {
    const t = setup()
    t.c.press({ press: 'down' })
    await flush()
    expect(t.phase()).toBe('listening')
    t.c.press({ press: 'up', heldMs: 900 })
    expect(t.phase()).toBe('transcribing')
    expect(t.tracked[0]).toEqual({ event: 'dictation_started', via: 'key', engine: 'apple' })
  })

  it('auto: a short press toggles', async () => {
    const t = setup()
    t.c.press({ press: 'down' })
    await flush()
    t.c.press({ press: 'up', heldMs: 80 })
    expect(t.phase()).toBe('listening')
    t.c.press({ press: 'down' })
    expect(t.phase()).toBe('transcribing')
  })

  it('finished before the microphone opened: it finishes as soon as it is', async () => {
    const t = setup({ settings: { ...DEFAULT_DICTATION, shortcutMode: 'hold' } })
    t.c.press({ press: 'down' })
    // The release comes once the session is there, the microphone still opening: it is held for the session.
    await Promise.resolve()
    await flush()
    t.c.press({ press: 'up', heldMs: 40 })
    expect(t.phase()).toBe('transcribing')
  })

  it('let go while main is still asked (no session yet): the opening stops, nothing starts', async () => {
    const t = setup({ settings: { ...DEFAULT_DICTATION, shortcutMode: 'hold' } })
    t.c.press({ press: 'down' })
    t.c.press({ press: 'up', heldMs: 40 })
    expect(t.phase()).toBe('idle')
    await flush()
    expect(t.phase()).toBe('idle')
    expect(t.log).toEqual([])
  })

  it('Enter while main is still asked: the opening stops and the send goes at once', async () => {
    const t = setup()
    t.c.click()
    expect(t.c.submit()).toBe(true)
    expect(t.log).toEqual(['send'])
    await flush()
    expect(t.phase()).toBe('idle')
    expect(t.log).toEqual(['send'])
  })
})
