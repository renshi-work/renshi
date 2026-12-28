import {
  DICTATION_ERROR_PREFIX,
  SPEECH_MODEL_IDS,
  defaultEngine,
  dictationError,
  effectiveLanguage,
  type AppleSpeechStatus,
  type DictationEngineId,
  type DictationSettings,
  type DictationState,
  type ModelStatus,
  type SpeechModelId
} from '../shared'
import type { AppleEngine, EngineSession, LocalEngine, ModelStore } from './engine'

/** What the orchestrator needs from main. The engines come from factories, each of which may throw (then that part is unavailable). */
export interface DictationHost {
  settings(): DictationSettings
  onSettingsChange(listener: () => void): () => void
  makeStore(): ModelStore
  makeLocal(store: ModelStore): LocalEngine
  makeApple(): AppleEngine
  /** The state changed (sent as the `changed` event). */
  changed(state: DictationState): void
  /** Dictation `id`'s tentative text so far (the `partial` event). */
  partial(id: string, text: string): void
  log(message: string): void
}

/** Main's dictation: the state Settings → Voice and the mic show, and the one dictation running. */
export interface Dictation {
  state(): DictationState
  download(model: SpeechModelId): Promise<void>
  cancelDownload(model: SpeechModelId): void
  remove(model: SpeechModelId): Promise<void>
  start(id: string): Promise<void>
  audio(id: string, pcm: Float32Array): void
  finish(id: string): Promise<{ text: string }>
  cancel(id: string): void
  dispose(): void
}

const NO_APPLE: AppleSpeechStatus = { available: false, locales: [] }

/** The one dictation running: its engine session once started, the audio heard before that. */
interface Active {
  id: string
  engine: DictationEngineId
  session?: EngineSession
  ready: Promise<EngineSession | undefined>
  early: Float32Array[]
  done: boolean
}

/**
 * The dictation orchestrator. Rules:
 * - The engine is `defaultEngine(settings.engine, apple.available)`; the language `effectiveLanguage` of the settings'.
 * - One dictation at a time: `start` while another runs rejects `busy`.
 * - A downloaded model starts only when ready: absent, downloading or failed reject `model-missing`, damaged
 *   `model-damaged`; an engine that is not there (its factory threw) rejects `engine-failed`.
 * - Audio sent while the engine starts is kept and fed once it takes audio. A cancel during the start stops it.
 * - `finish` resolves with the trimmed text, '' when nothing was heard: the composer says "No speech heard".
 * - `changed` goes out whenever the state differs from the last one sent: a store or Apple Speech change, the settings.
 */
export function createDictation(host: DictationHost): Dictation {
  const make = <T>(what: string, factory: () => T): T | undefined => {
    try {
      return factory()
    } catch (err) {
      host.log(`Dictation: ${what} is unavailable: ${message(err)}`)
      return undefined
    }
  }
  const store = make('the model store', host.makeStore)
  const local = store && make('the local engine', () => host.makeLocal(store))
  const apple = make('Apple Speech', host.makeApple)

  const unavailable: ModelStatus = { state: 'failed', error: 'Downloaded models are not available in this build.' }
  const models = (): Record<SpeechModelId, ModelStatus> =>
    store?.status() ?? (Object.fromEntries(SPEECH_MODEL_IDS.map((id) => [id, unavailable])) as Record<SpeechModelId, ModelStatus>)

  const state = (): DictationState => {
    const appleStatus = apple?.status() ?? NO_APPLE
    return { apple: appleStatus, models: models(), engine: defaultEngine(host.settings().engine, appleStatus.available) }
  }

  let sent = ''
  const update = () => {
    const now = state()
    const json = JSON.stringify(now)
    if (json === sent) return
    sent = json
    host.changed(now)
  }
  const offs = [store?.onChange(update), apple?.onChange(update), host.onSettingsChange(update)]
  sent = JSON.stringify(state())
  void apple?.refresh().then(update, (err: unknown) => host.log(`Dictation: Apple Speech could not be read: ${message(err)}`))

  let active: Active | undefined

  /** Starts the engine session for `run`, or rejects with the code the mic shows. */
  async function open(run: Active): Promise<EngineSession> {
    const settings = host.settings()
    const onPartial = (text: string) => {
      if (active === run && !run.done) host.partial(run.id, text)
    }
    if (run.engine === 'apple') {
      const status = apple?.status()
      if (!apple || !status?.available) throw dictationError('engine-failed')
      const language = effectiveLanguage('apple', settings.language, status.locales, status.systemLocale)
      return apple.start({ language, onPartial })
    }
    const status = models()[run.engine]
    if (status.state === 'damaged') throw dictationError('model-damaged')
    if (status.state !== 'ready') throw dictationError('model-missing')
    if (!local) throw dictationError('engine-failed')
    return local.start(run.engine, { language: effectiveLanguage(run.engine, settings.language, []), onPartial })
  }

  /** An engine's rejection as a dictation error: its own code, else `engine-failed` (the cause logged). */
  const asDictationError = (err: unknown) => {
    if (message(err).includes(DICTATION_ERROR_PREFIX)) return err
    host.log(`Dictation: the engine failed: ${message(err)}`)
    return dictationError('engine-failed')
  }

  const stop = (run: Active) => {
    run.done = true
    run.session?.cancel()
    if (active === run) active = undefined
  }

  return {
    state,

    async download(model) {
      if (!store) throw dictationError('engine-failed')
      // The download runs on: its progress, its end and a failure reach the page as `changed`.
      store.download(model).catch((err: unknown) => host.log(`Dictation: the download of ${model} failed: ${message(err)}`))
    },

    cancelDownload: (model) => store?.cancel(model),

    async remove(model) {
      if (!store) throw dictationError('engine-failed')
      if (active?.engine === model) stop(active)
      await store.remove(model)
    },

    async start(id) {
      if (active) throw dictationError('busy')
      const run: Active = { id, engine: state().engine, early: [], done: false, ready: Promise.resolve(undefined) }
      active = run
      const opening = open(run)
      run.ready = opening.then(
        (session) => session,
        () => undefined
      )
      let session: EngineSession
      try {
        session = await opening
      } catch (err) {
        if (active === run) active = undefined
        if (run.done) return
        throw asDictationError(err)
      }
      if (run.done) return session.cancel()
      run.session = session
      for (const pcm of run.early.splice(0)) session.feed(pcm)
    },

    audio(id, pcm) {
      if (active?.id !== id || active.done || !(pcm instanceof Float32Array)) return
      if (active.session) active.session.feed(pcm)
      else active.early.push(pcm)
    },

    async finish(id) {
      const run = active
      if (run?.id !== id) throw dictationError('engine-failed')
      const session = run.session ?? (await run.ready)
      if (!session || run.done) {
        if (active === run) active = undefined
        throw dictationError('engine-failed')
      }
      try {
        return { text: (await session.finish()).trim() }
      } catch (err) {
        throw asDictationError(err)
      } finally {
        run.done = true
        if (active === run) active = undefined
      }
    },

    cancel(id) {
      if (active?.id === id) stop(active)
    },

    dispose() {
      if (active) stop(active)
      for (const off of offs) off?.()
      for (const id of SPEECH_MODEL_IDS) if (store?.status()[id].state === 'downloading') store.cancel(id)
      local?.dispose()
      apple?.dispose()
    }
  }
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
