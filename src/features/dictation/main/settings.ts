import { isEngineId, type DictationSettings } from '../shared'

/** The `dictation.set` settings action (Settings → Voice): the fields given, checked; the others stay. */
export function dictationSet(settings: { dictation: DictationSettings }, patch: Partial<DictationSettings>): { dictation: DictationSettings } {
  const next = { ...settings.dictation }
  if ('engine' in patch) {
    if (patch.engine === undefined) delete next.engine
    else if (isEngineId(patch.engine)) next.engine = patch.engine
    else throw new Error(`Unknown voice model "${String(patch.engine)}".`)
  }
  if (patch.language !== undefined) {
    if (typeof patch.language !== 'string' || !patch.language) throw new Error('A language is "auto" or a language code.')
    next.language = patch.language
  }
  if (patch.shortcutMode !== undefined) {
    if (!['auto', 'tap', 'hold'].includes(patch.shortcutMode)) throw new Error('The shortcut mode is "auto", "tap" or "hold".')
    next.shortcutMode = patch.shortcutMode
  }
  if ('microphone' in patch) {
    const mic = patch.microphone
    if (mic === undefined) delete next.microphone
    else if (typeof mic.deviceId === 'string' && typeof mic.label === 'string') next.microphone = { deviceId: mic.deviceId, label: mic.label }
    else throw new Error('A microphone is a device id and its label.')
  }
  return { dictation: next }
}
