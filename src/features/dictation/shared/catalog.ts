import type { DictationEngineId, DictationErrorCode, DictationSettings, PinnedFile, SpeechModel, SpeechModelId } from './types'
import { DICTATION_ERROR_PREFIX } from './types'

const EUROPEAN_25 = ['fr', 'en', 'de', 'es', 'nl', 'it', 'pt', 'pl', 'sv', 'da', 'fi', 'cs', 'sk', 'sl', 'hr', 'bg', 'ro', 'hu', 'el', 'et', 'lv', 'lt', 'mt', 'ru', 'uk']

/**
 * The models Settings → Voice offers, in its order, pinned by revision, size and SHA-256 (GGUF files of
 * handy-computer's Hugging Face repositories, run by transcribe-cpp).
 */
export const SPEECH_MODELS: readonly SpeechModel[] = [
  {
    id: 'parakeet-tdt-0.6b-v3',
    name: 'Parakeet TDT 0.6B v3',
    languages: EUROPEAN_25,
    detectsLanguage: true,
    license: 'CC-BY-4.0',
    recommended: true,
    file: {
      repo: 'handy-computer/parakeet-tdt-0.6b-v3-gguf',
      revision: '85ac09ea12fc4b1112fa76810059364bc6adc9de',
      filename: 'parakeet-tdt-0.6b-v3-Q8_0.gguf',
      size: 739508576,
      sha256: '5859f77944efcd8eafa23a6350731960b2b55b2203df51f319665c807d802cc7'
    }
  },
  {
    id: 'parakeet-unified-en-0.6b',
    name: 'Parakeet Unified English 0.6B',
    languages: ['en'],
    detectsLanguage: false,
    license: 'NVIDIA Open Model License',
    file: {
      repo: 'handy-computer/parakeet-unified-en-0.6b-gguf',
      revision: '7e948f21b7bdbac698d3318db9d350f1096f3b6c',
      filename: 'parakeet-unified-en-0.6b-Q8_0.gguf',
      size: 731357568,
      sha256: '4b50b6dd862bf6e346929aaf4f5eaacec003bfa3f56462d6c874b41ef2f38795'
    }
  },
  {
    id: 'cohere-transcribe-2-nano',
    name: 'Cohere Transcribe 2 Nano',
    languages: ['en', 'fr', 'de', 'it', 'es', 'pt', 'el', 'nl', 'pl', 'zh', 'ja', 'ko', 'vi', 'ar'],
    detectsLanguage: true,
    license: 'Apache-2.0',
    file: {
      repo: 'handy-computer/cohere-transcribe-2.0-nano-gguf',
      revision: 'e964315c3683c5c767418452ccce0819f455ac11',
      filename: 'cohere-transcribe-2.0-nano-Q8_0.gguf',
      size: 527797280,
      sha256: '2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89'
    }
  },
  {
    id: 'canary-180m-flash',
    name: 'Canary 180M Flash',
    languages: ['en', 'de', 'es', 'fr'],
    detectsLanguage: false,
    license: 'CC-BY-4.0',
    file: {
      repo: 'handy-computer/canary-180m-flash-gguf',
      revision: '46b86384d1db59108d6e060a0fc00924cb58499f',
      filename: 'canary-180m-flash-Q8_0.gguf',
      size: 218447648,
      sha256: 'f942ab746040b531a29ab78ca3afc8dc9564efd8e4c942b5541e53644be9c408'
    }
  }
]

/** Silero VAD: finds the pauses that cut a downloaded model's live phrases, and skips silence. Downloaded with the first model. */
export const VAD_FILE: PinnedFile = {
  repo: 'handy-computer/silero-vad-v6.2-gguf',
  revision: '97bbd75179f535e4708bccdf61e9278b8b60dfc7',
  filename: 'silero-vad-v6.2-F32.gguf',
  size: 1241056,
  sha256: '0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6'
}

export const SPEECH_MODEL_IDS = SPEECH_MODELS.map((m) => m.id) as SpeechModelId[]

export const RECOMMENDED_MODEL: SpeechModelId = 'parakeet-tdt-0.6b-v3'

export function speechModel(id: SpeechModelId): SpeechModel {
  const model = SPEECH_MODELS.find((m) => m.id === id)
  if (!model) throw new Error(`No speech model ${id}`)
  return model
}

export const isSpeechModelId = (value: unknown): value is SpeechModelId => SPEECH_MODEL_IDS.includes(value as SpeechModelId)

export const isEngineId = (value: unknown): value is DictationEngineId => value === 'apple' || isSpeechModelId(value)

export const fileUrl = (file: PinnedFile) => `https://huggingface.co/${file.repo}/resolve/${file.revision}/${file.filename}`

/** The engine dictation uses: the one picked, else Apple Speech where available, else the recommended model. */
export function defaultEngine(picked: DictationEngineId | undefined, appleAvailable: boolean): DictationEngineId {
  if (picked === 'apple') return appleAvailable ? 'apple' : RECOMMENDED_MODEL
  return picked ?? (appleAvailable ? 'apple' : RECOMMENDED_MODEL)
}

/** The languages the Language list offers for an engine (Apple Speech: the system's locales). */
export function engineLanguages(engine: DictationEngineId, appleLocales: string[]): string[] {
  return engine === 'apple' ? appleLocales : speechModel(engine).languages
}

/** Whether the engine can find the language itself ("Detect automatically" first). Apple Speech cannot: `auto` is the system language. */
export const detectsLanguage = (engine: DictationEngineId) => engine !== 'apple' && speechModel(engine).detectsLanguage

const localeBase = (code: string) => code.split(/[-_]/)[0].toLowerCase()

/**
 * Apple Speech's locale for a language picked (a model's `fr`, or a locale): the one offered (any case, `_` or `-`),
 * else one of its language: the system's when it is of that language (`fr` → `fr-BE`), else the first. Undefined when
 * Apple Speech has none.
 */
export function appleLocaleFor(language: string, locales: string[], systemLocale?: string): string | undefined {
  const canonical = (code: string) => code.replace(/_/g, '-').toLowerCase()
  const exact = locales.find((l) => canonical(l) === canonical(language))
  if (exact) return exact
  const same = locales.filter((l) => localeBase(l) === localeBase(language))
  return systemLocale && same.includes(systemLocale) ? systemLocale : same[0]
}

/**
 * The language the engine is given: `undefined` = detect (a model that detects) or the system locale (Apple Speech);
 * a single-language model gets its one language; Apple Speech takes a bare language in one of its locales
 * (`appleLocaleFor`); a value the engine does not offer counts as `auto`.
 */
export function effectiveLanguage(engine: DictationEngineId, language: string, appleLocales: string[], systemLocale?: string): string | undefined {
  if (engine === 'apple') return (language !== 'auto' && appleLocaleFor(language, appleLocales, systemLocale)) || (systemLocale ?? appleLocales[0])
  const offered = engineLanguages(engine, appleLocales)
  if (offered.length === 1) return offered[0]
  if (language !== 'auto' && offered.includes(language)) return language
  return detectsLanguage(engine) ? undefined : offered[0]
}

export const DEFAULT_DICTATION: DictationSettings = { language: 'auto', shortcutMode: 'auto' }

/** Settings read from disk: anything unknown falls back to the defaults. */
export function normalizeDictation(stored: unknown): DictationSettings {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<DictationSettings>
  const out: DictationSettings = {
    language: typeof s.language === 'string' && s.language ? s.language : 'auto',
    shortcutMode: s.shortcutMode === 'tap' || s.shortcutMode === 'hold' ? s.shortcutMode : 'auto'
  }
  if (isEngineId(s.engine)) out.engine = s.engine
  if (s.microphone && typeof s.microphone.deviceId === 'string' && typeof s.microphone.label === 'string') {
    out.microphone = { deviceId: s.microphone.deviceId, label: s.microphone.label }
  }
  return out
}

/** The error a dictation call rejects with (main), read back by `dictationErrorCode` (renderer). */
export const dictationError = (code: DictationErrorCode) => new Error(DICTATION_ERROR_PREFIX + code)

export function dictationErrorCode(message: string): DictationErrorCode | undefined {
  const at = message.indexOf(DICTATION_ERROR_PREFIX)
  return at < 0 ? undefined : (message.slice(at + DICTATION_ERROR_PREFIX.length).split(/\s/)[0] as DictationErrorCode)
}
