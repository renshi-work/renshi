/** The dictation feature in the renderer: what the rest of the renderer may use (see ../CLAUDE.md). */
export { dictationClient } from './client'
export { DictationController, type DictationClient, type DictationPhase, type DictationSnapshot } from './controller'
export { DictationPill } from './DictationPill'
export { MicButton } from './MicButton'
export { DictationTextExtension } from './tentative'
export { useDictation } from './use-dictation'

/** Settings → Voice's page id (its page: Settings' registry, `settings/page-ids.ts`). */
export const VOICE_SETTINGS_PAGE = 'voice'
export { useDictationState } from './use-dictation-state'
export { voiceSettingRows, voiceSettingsPage } from './settings'
