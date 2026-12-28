export type * from './types'
export { DICTATION_ERROR_PREFIX } from './types'
export {
  DEFAULT_DICTATION,
  RECOMMENDED_MODEL,
  SPEECH_MODELS,
  SPEECH_MODEL_IDS,
  VAD_FILE,
  appleLocaleFor,
  defaultEngine,
  detectsLanguage,
  dictationError,
  dictationErrorCode,
  effectiveLanguage,
  engineLanguages,
  fileUrl,
  isEngineId,
  isSpeechModelId,
  normalizeDictation,
  speechModel
} from './catalog'
export { dictationContract, type DictationCalls, type DictationEvents, type MicrophoneAccess } from './contract'
