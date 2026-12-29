/** The dictation feature's types: speech turned into text on this computer, into a chat's message box. */

/** The downloadable models (`SPEECH_MODELS`, catalog.ts). */
export type SpeechModelId = 'parakeet-tdt-0.6b-v3' | 'parakeet-unified-en-0.6b' | 'cohere-transcribe-2-nano' | 'canary-180m-flash'

/** What turns speech into text: Apple Speech (macOS 26 and later, built in) or a downloaded model. */
export type DictationEngineId = 'apple' | SpeechModelId

/** One file on Hugging Face, pinned: `https://huggingface.co/<repo>/resolve/<revision>/<filename>`. */
export interface PinnedFile {
  repo: string
  revision: string
  filename: string
  /** Bytes. */
  size: number
  sha256: string
}

/** A model Settings → Voice offers. */
export interface SpeechModel {
  id: SpeechModelId
  name: string
  /** Base language codes (`fr`, `en`…) it understands, in the order the Language list shows them. */
  languages: string[]
  /** It finds the language by itself: the Language list leads with "Detect automatically". */
  detectsLanguage: boolean
  file: PinnedFile
  /** SPDX-ish, for NOTICE. */
  license: string
  /** The downloadable model recommended (one). */
  recommended?: true
}

/** Settings → Voice (`Settings.dictation`). */
export interface DictationSettings {
  /** The engine picked; unset: the recommended one (`defaultEngine`: Apple Speech where it is available, else Parakeet TDT v3). */
  engine?: DictationEngineId
  /**
   * What the engine listens for: `auto` = the model detects it (Apple Speech: the system language), or a language
   * code (`fr`, `fr-BE`…). A value the engine does not offer counts as `auto` (`effectiveLanguage`).
   */
  language: string
  /** How the shortcut (⌘⇧D) works: Auto (a short press toggles, a long press is hold-to-talk), Tap to toggle, Hold to talk. */
  shortcutMode: 'auto' | 'tap' | 'hold'
  /** The microphone picked (a `MediaDeviceInfo.deviceId`, with its label to show it while unplugged); unset: the system default. */
  microphone?: { deviceId: string; label: string }
}

/** The `dictation.*` members of core's `SettingsAction`. */
export type DictationSettingsAction = { type: 'dictation.set'; patch: Partial<DictationSettings> }

/** Where a downloadable model stands on this computer. */
export type ModelStatus =
  | { state: 'absent' }
  | { state: 'downloading'; received: number; total: number }
  | { state: 'ready' }
  /** On disk but its checksum is wrong, or the file is gone after it was ready. */
  | { state: 'damaged' }
  | { state: 'failed'; error: string }

/** Apple Speech on this computer. */
export interface AppleSpeechStatus {
  /** macOS 26 or later with the helper present. */
  available: boolean
  /** BCP-47 locales it can transcribe (e.g. `fr-BE`), read from the system; empty when unavailable. */
  locales: string[]
  /** The system language's locale, if Apple Speech supports it. */
  systemLocale?: string
  /** macOS fetching the speech pack for a locale (first use of that language). */
  pack?: { locale: string; state: 'downloading'; progress: number } | { locale: string; state: 'failed'; error: string }
}

/** What main knows about dictation, sent on every change. */
export interface DictationState {
  apple: AppleSpeechStatus
  models: Record<SpeechModelId, ModelStatus>
  /** The engine dictation uses now (the setting, or the default). */
  engine: DictationEngineId
}

/** Why a dictation could not start or finish: the mic's popover says which. */
export type DictationErrorCode =
  /** The picked model is not downloaded (or still downloading). */
  | 'model-missing'
  | 'model-damaged'
  /** macOS could not fetch the speech pack. */
  | 'pack-failed'
  /** Nothing was heard. */
  | 'no-speech'
  /** The language picked is not one the engine offers. */
  | 'language'
  /** Another dictation runs already. */
  | 'busy'
  | 'engine-failed'

/** A rejected dictation call carries one of these as its message: `dictation:<code>` (`dictationError`). */
export const DICTATION_ERROR_PREFIX = 'dictation:'
