import type { ClientOf } from '../../../shared/ipc-contract'
import { errorMessage } from '../../../shared/core/errors'
import { ignore, report } from '@/lib/report'
import type { UiEvent } from '../../../shared/core/telemetry'
import type { DictationSettings, DictationState, dictationContract, SpeechModelId } from '../shared'
import { errorPopover, isTransient, modelGate, recordingFailure, type Popover } from './popovers'
import { createPressReader, type DictateCommand } from './press'
import type { Recording, RecordingOptions } from './recorder'

export type DictationClient = ClientOf<typeof dictationContract>

/**
 * - `idle`: nothing, or a popover.
 * - `waiting`: a model is downloading; dictation starts by itself once it is ready (1b, 1h).
 * - `opening`: reading main's state, asking for the microphone, opening it.
 * - `listening`: recording; the engine may still be loading (`ready` false: the audio waits, the speech pack shows).
 * - `transcribing`: the accurate pass after finish (✓, the key, Enter or Send).
 */
export type DictationPhase = 'idle' | 'waiting' | 'opening' | 'listening' | 'transcribing'

export interface DictationSnapshot {
  phase: DictationPhase
  /** When listening began (the ports' clock). */
  since: number
  /** The engine takes audio (`start` resolved: a first model load takes ~5 s, a speech pack longer). */
  ready: boolean
  popover: Popover | null
  /** Enter or Send while listening: the message goes once the words land (3d–3g). */
  heldSend: boolean
  /** The system refuses the microphone: the mic draws its off icon in red (1e). */
  blocked: boolean
}

/** What the controller needs from the composer and the window. */
export interface DictationPorts {
  client: DictationClient
  /** Main's state, live (`useDictationState`'s store): the downloads, the speech pack, the engine in use. */
  state: { get(): DictationState | null; subscribe(listener: () => void): () => void }
  record(options: RecordingOptions): Promise<Recording>
  /** The message box: the tentative words, the final words, or neither; `hasDraft`: it holds something already. */
  text: { show(text: string): void; land(text: string): void; clear(): void; hasDraft(): boolean }
  settings(): DictationSettings
  /** Sends (or queues) the message: a send held while listening, once the words landed. */
  send(): void
  /** Settings → Voice. */
  voiceSettings(): void
  newId(): string
  now(): number
  track(event: UiEvent): void
}

/** One dictation: its id with main, the microphone. */
interface Session {
  id: string
  recording: Recording | null
  /** Resolves true once main's engine takes audio, false when it could not start. Audio goes to main meanwhile. */
  started: Promise<boolean>
  ready: boolean
  finishing: boolean
  /** The microphone was let go. */
  stopped: boolean
  /** Cancelled, failed or done: nothing more of it counts. */
  dead: boolean
}

/** Bars of the level, the newest at the right. */
export const LEVEL_BARS = 22

export const IDLE: DictationSnapshot = { phase: 'idle', since: 0, ready: false, popover: null, heldSend: false, blocked: false }

/**
 * One chat's dictation (the mic, the dictate key, Enter while listening), plain code over `DictationPorts` so it is
 * tested in Node; `useDictation` gives it the real client, the recorder and the message box.
 */
export class DictationController {
  private snapshot: DictationSnapshot = IDLE
  private readonly listeners = new Set<() => void>()
  private levels: number[] = Array<number>(LEVEL_BARS).fill(0)
  private readonly levelListeners = new Set<() => void>()
  private session: Session | null = null
  private readonly readPress = createPressReader()
  private readonly unsubscribe: Array<() => void>
  private via: 'mic' | 'key' = 'mic'
  private disposed = false

  constructor(private readonly ports: DictationPorts) {
    const { client } = ports
    this.unsubscribe = [
      client.on('partial', ({ id, text }) => {
        const s = this.session
        if (s && !s.dead && s.id === id) ports.text.show(text)
      }),
      ports.state.subscribe(() => {
        const state = ports.state.get()
        if (state) this.changed(state)
      })
    ]
    client
      .microphoneAccess()
      .then((access) => this.set({ blocked: access === 'denied' || access === 'restricted' }))
      .catch(ignore)
  }

  // ---- reading it (useSyncExternalStore)

  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  /** The level bars, on their own: they change ten times a second, the rest of the composer need not. */
  getLevels = () => this.levels
  subscribeLevels = (listener: () => void) => {
    this.levelListeners.add(listener)
    return () => void this.levelListeners.delete(listener)
  }

  /** Listening or about to: what Enter, the key and the mic finish. */
  get on() {
    return this.snapshot.phase === 'opening' || this.snapshot.phase === 'listening'
  }
  /** The tentative words are in the box, or will be. */
  get active() {
    return this.on || this.snapshot.phase === 'transcribing'
  }

  // ---- what the user does

  /** The mic: starts, or finishes. While a model downloads, main is asked again: its progress, or listening if it is in. */
  click() {
    const { phase } = this.snapshot
    if (phase === 'idle' || phase === 'waiting') return void this.start('mic')
    if (this.on) void this.finish()
  }

  /** The dictate key (main's `down` / `up`, the menu's or the palette's `toggle`), by Settings → Voice's shortcut mode. */
  press(command: Pick<DictateCommand, 'press' | 'heldMs'>) {
    const action = this.readPress(this.ports.settings().shortcutMode, command, this.on)
    if (action === 'start' && this.snapshot.phase === 'idle') void this.start('key')
    else if (action === 'finish') void this.finish()
  }

  /** Enter or Send: while dictating, the send waits for the words (true); otherwise it is the composer's (false). */
  submit(): boolean {
    if (!this.active) return false
    this.set({ heldSend: true })
    void this.finish()
    return true
  }

  /** A key in the message box: Esc cancels a dictation (and a held send); any key closes a passing popover. */
  key(event: Pick<KeyboardEvent, 'key'>): boolean {
    if (event.key === 'Escape' && this.active) {
      this.cancel()
      return true
    }
    if (isTransient(this.snapshot.popover)) this.dismiss()
    return false
  }

  /** ×, Esc: nothing lands, a held send is dropped. While a model downloads, the download goes on. */
  cancel() {
    const s = this.session
    if (!s) {
      if (this.snapshot.phase !== 'idle') this.set({ phase: 'idle', popover: null, heldSend: false })
      return
    }
    this.end(s)
    this.ports.client.cancel(s.id)
    this.ports.text.clear()
    this.set({ phase: 'idle', heldSend: false })
    this.track('cancelled', false)
  }

  /** ✓, the mic, the key: the accurate pass, then the words land. */
  async finish() {
    const s = this.session
    if (!s) return this.stopOpening()
    if (s.dead || s.finishing) return
    s.finishing = true
    this.set({ phase: 'transcribing' })
    // Still opening: `open` goes on to here once the microphone is.
    if (s.recording) await this.complete(s)
  }

  /** The popover closed (outside, Esc, Not now). A running download goes on. */
  dismiss() {
    if (this.snapshot.popover) this.set({ popover: null })
  }

  /** "Download and start", "Try again", "Download again": the model's download, then listening by itself. */
  download(model: SpeechModelId) {
    this.set({ phase: 'waiting', popover: { kind: 'downloading', model } })
    this.ports.client.download(model).catch((err: unknown) => {
      if (this.snapshot.phase === 'waiting') this.set({ phase: 'idle', popover: { kind: 'download-failed', model, error: errorMessage(err) } })
    })
  }

  /** The download popover's Cancel: the part downloaded stays for next time. */
  cancelDownload(model: SpeechModelId) {
    report(this.ports.client.cancelDownload(model), 'Could not cancel the download')
    this.set({ phase: 'idle', popover: null })
  }

  /** The speech pack's or a failure's Try again. */
  retry() {
    this.set({ popover: null })
    void this.start(this.via)
  }

  openMicrophoneSettings() {
    report(this.ports.client.openMicrophoneSettings(), 'Could not open the microphone settings')
    this.dismiss()
  }

  openVoiceSettings() {
    this.ports.voiceSettings()
    this.dismiss()
  }

  /** The chat unmounts: the microphone goes, nothing lands. */
  dispose() {
    if (this.session) this.cancel()
    this.disposed = true
    for (const off of this.unsubscribe) off()
    this.listeners.clear()
    this.levelListeners.clear()
  }

  // ---- the steps

  private async start(via: 'mic' | 'key') {
    this.via = via
    this.set({ phase: 'opening', popover: null, heldSend: false })
    const { client } = this.ports
    let state: DictationState
    let access: Awaited<ReturnType<DictationClient['microphoneAccess']>>
    try {
      ;[state, access] = await Promise.all([client.get(), client.microphoneAccess()])
    } catch (err) {
      if (this.stillOpening()) this.set({ phase: 'idle', popover: errorPopover(errorMessage(err), this.ports.state.get()) })
      return
    }
    if (!this.stillOpening()) return
    const gate = modelGate(state)
    if (gate) return this.set({ phase: gate.wait ? 'waiting' : 'idle', popover: gate.popover })
    if (access === 'denied' || access === 'restricted') return this.set({ phase: 'idle', blocked: true, popover: { kind: 'blocked' } })
    // macOS asks once (1d).
    if (access === 'not-determined') {
      const granted = await client.askMicrophone().catch(() => false)
      if (!this.stillOpening()) return
      if (!granted) return this.set({ phase: 'idle', blocked: true, popover: { kind: 'blocked' } })
    }
    this.set({ blocked: false })
    await this.open(state)
  }

  /**
   * Finished before there was a session (main's state still read, or macOS's prompt up): nothing was heard, so the
   * opening stops (a hold-to-talk key let go) and a held send goes now, with the draft as it is.
   */
  private stopOpening() {
    if (this.snapshot.phase !== 'opening') return
    const send = this.snapshot.heldSend
    this.set({ phase: 'idle', heldSend: false })
    if (send) this.ports.send()
  }

  private stillOpening = () => !this.disposed && this.snapshot.phase === 'opening' && !this.session

  /** The engine and the microphone together: main keeps what is said while the engine loads. */
  private async open(state: DictationState) {
    const { client } = this.ports
    const id = this.ports.newId()
    const s: Session = { id, recording: null, started: Promise.resolve(false), ready: false, finishing: false, stopped: false, dead: false }
    this.session = s
    s.started = client.start(id).then(
      () => {
        if (s.dead) return false
        s.ready = true
        if (this.session === s) this.set({ ready: true })
        return true
      },
      (err: unknown) => {
        if (!s.dead) this.fail(s, errorPopover(errorMessage(err), this.ports.state.get() ?? state))
        return false
      }
    )
    try {
      s.recording = await this.ports.record({
        deviceId: this.ports.settings().microphone?.deviceId,
        onChunk: (pcm, level) => this.chunk(s, pcm, level),
        onLost: () => this.lost(s)
      })
    } catch (err) {
      if (s.dead) return
      const failure = recordingFailure(err)
      client.cancel(id)
      this.fail(s, failure === 'no-mic' ? { kind: 'no-mic' } : failure === 'blocked' ? { kind: 'blocked' } : { kind: 'failed', message: errorMessage(err) })
      if (failure === 'blocked') this.set({ blocked: true })
      return
    }
    if (s.dead) return this.stop(s)
    this.ports.track({ event: 'dictation_started', via: this.via, engine: state.engine === 'apple' ? 'apple' : 'model' })
    this.levels = Array<number>(LEVEL_BARS).fill(0)
    this.emitLevels()
    if (s.finishing) return this.complete(s)
    this.set({ phase: 'listening', since: this.ports.now(), ready: s.ready })
  }

  private chunk(s: Session, pcm: Float32Array, level: number) {
    if (s.dead) return
    this.levels = [...this.levels.slice(1), level]
    this.emitLevels()
    // From the first chunk: main keeps what comes before its engine takes audio (a model loading, the speech pack).
    this.ports.client.audio(s.id, pcm)
  }

  /** The microphone went away: what was heard is finished and lands (4d). */
  private lost(s: Session) {
    if (s.dead || s !== this.session) return
    this.set({ popover: { kind: 'disconnected', device: s.recording?.label ?? '' } })
    void this.finish()
  }

  private async complete(s: Session) {
    await this.stop(s)
    if (!(await s.started) || s.dead) return
    let text: string
    try {
      ;({ text } = await this.ports.client.finish(s.id))
    } catch (err) {
      if (!s.dead) this.fail(s, errorPopover(errorMessage(err), this.ports.state.get()))
      return
    }
    if (s.dead) return
    const send = this.snapshot.heldSend
    this.end(s)
    if (!text.trim()) {
      this.ports.text.clear()
      // Enter or Send held: nothing to add, the draft goes as it is (Enter was pressed to send it).
      if (send && this.ports.text.hasDraft()) {
        this.set({ phase: 'idle', heldSend: false, popover: this.snapshot.popover?.kind === 'disconnected' ? this.snapshot.popover : null })
        this.track('no_speech', true)
        return this.ports.send()
      }
      // A disconnected microphone already said why.
      this.set({ phase: 'idle', heldSend: false, popover: this.snapshot.popover?.kind === 'disconnected' ? this.snapshot.popover : { kind: 'no-speech' } })
      return this.track('no_speech', false)
    }
    this.ports.text.land(text)
    this.set({ phase: 'idle', heldSend: false })
    this.track('landed', send)
    if (send) this.ports.send()
  }

  private fail(s: Session, popover: Popover) {
    this.end(s)
    this.ports.text.clear()
    this.set({ phase: 'idle', heldSend: false, popover })
    this.track('failed', false)
  }

  private end(s: Session) {
    s.dead = true
    if (this.session === s) this.session = null
    void this.stop(s)
  }

  /** Lets the microphone go, once (its last chunk posted first). */
  private async stop(s: Session) {
    if (!s.recording || s.stopped) return
    s.stopped = true
    await s.recording.stop()
  }

  private changed(state: DictationState) {
    if (this.snapshot.phase !== 'waiting') return
    const gate = modelGate(state)
    if (!gate) {
      // The model is in: listening starts by itself.
      this.set({ phase: 'idle', popover: null })
      return void this.start(this.via)
    }
    if (!gate.wait) this.set({ phase: 'idle', popover: this.snapshot.popover ? gate.popover : null })
  }

  private track(outcome: 'landed' | 'no_speech' | 'cancelled' | 'failed', sent: boolean) {
    this.ports.track({ event: 'dictation_finished', outcome, sent })
  }

  private set(patch: Partial<DictationSnapshot>) {
    if (this.disposed) return
    this.snapshot = { ...this.snapshot, ...patch }
    for (const listener of [...this.listeners]) listener()
  }

  private emitLevels() {
    for (const listener of [...this.levelListeners]) listener()
  }
}
