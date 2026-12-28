import { dictationErrorCode, type DictationState, type SpeechModelId } from '../shared'

/**
 * What the mic has to say, one popover on it (as a refused New chat says why on the +). The canvas's boards: first use
 * 1a–1h, errors 4a–4e.
 */
export type Popover =
  /** 1a: no Apple Speech, the model not on this computer yet: what it is, once. */
  | { kind: 'consent'; model: SpeechModelId }
  /** 1b: its download, with progress (read live from `DictationState`); listening starts by itself when it is done. */
  | { kind: 'downloading'; model: SpeechModelId }
  /** 1c: the download failed. */
  | { kind: 'download-failed'; model: SpeechModelId; error?: string }
  /** 1h: macOS 26, the model picked in Settings → Voice is still downloading (the mic never offers a download there). */
  | { kind: 'still-downloading'; model: SpeechModelId }
  /** 4e: the model file is missing or damaged; `canDownload` off macOS 26, else "Open Voice settings". */
  | { kind: 'model'; model: SpeechModelId; canDownload: boolean }
  /** 1e / 4b. */
  | { kind: 'blocked' }
  /** 4a. */
  | { kind: 'no-mic' }
  /** 4c: goes by itself at the next key or click. */
  | { kind: 'no-speech' }
  /** 4d: what was heard still lands; goes at the next key. `device`: its name. */
  | { kind: 'disconnected'; device: string }
  /** 1g: macOS could not fetch its speech pack for `locale`. */
  | { kind: 'pack-failed'; locale?: string }
  /** Anything else: one line of why. */
  | { kind: 'failed'; message: string }

/** The popovers that go at the next key or click. */
export const isTransient = (popover: Popover | null) => popover?.kind === 'no-speech' || popover?.kind === 'disconnected'

/**
 * Whether the engine in use can start now, else what the mic says first (decided 11: on macOS 26 the mic never offers a
 * download). `wait`: a download is running; dictation starts by itself once that model is ready.
 */
export function modelGate(state: DictationState): { popover: Popover; wait?: SpeechModelId } | null {
  const model = state.engine
  if (model === 'apple') return null
  const status = state.models[model]
  const mac26 = state.apple.available
  switch (status.state) {
    case 'ready':
      return null
    case 'downloading':
      return { popover: { kind: mac26 ? 'still-downloading' : 'downloading', model }, wait: model }
    case 'absent':
      return { popover: mac26 ? { kind: 'model', model, canDownload: false } : { kind: 'consent', model } }
    case 'failed':
      return { popover: mac26 ? { kind: 'model', model, canDownload: false } : { kind: 'download-failed', model, error: status.error } }
    case 'damaged':
      return { popover: { kind: 'model', model, canDownload: !mac26 } }
  }
}

/** The popover for a rejected `start` / `finish` (`dictation:<code>`, else the error's own words). */
export function errorPopover(message: string, state: DictationState | null): Popover {
  const code = dictationErrorCode(message)
  const engine = state?.engine
  switch (code) {
    case 'model-missing':
    case 'model-damaged': {
      // Main says missing while the model downloads too: the gate tells which.
      const gate = state && modelGate(state)
      if (gate) return gate.popover
      return engine && engine !== 'apple'
        ? { kind: 'model', model: engine, canDownload: !state?.apple.available }
        : { kind: 'failed', message: 'The voice model is not on this computer.' }
    }
    case 'pack-failed':
      return { kind: 'pack-failed', locale: state?.apple.pack?.locale ?? state?.apple.systemLocale }
    case 'no-speech':
      return { kind: 'no-speech' }
    case 'busy':
      return { kind: 'failed', message: 'Dictation is on in another chat. Finish it there first.' }
    case 'language':
      return { kind: 'failed', message: 'The language picked in Settings › Voice is not one this voice model knows.' }
    case 'engine-failed':
      return { kind: 'failed', message: 'The voice engine stopped. Try again.' }
    default:
      return { kind: 'failed', message: message || 'Something went wrong.' }
  }
}

/** Why the microphone could not open: the mic's popover says which. */
export type RecordingFailure = 'no-mic' | 'blocked' | 'failed'

/** The failure a rejected `getUserMedia` stands for (its DOMException's name). */
export function recordingFailure(err: unknown): RecordingFailure {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : ''
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'no-mic'
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') return 'blocked'
  return 'failed'
}

/** A size as the popovers say it: "740 MB". */
export const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`

/** A locale's language as the popovers name it: `fr-BE` → "French". */
export function languageName(locale: string | undefined): string {
  if (!locale) return ''
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(locale.split(/[-_]/)[0]) ?? locale
  } catch {
    return locale
  }
}
