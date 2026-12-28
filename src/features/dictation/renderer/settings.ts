import { MicIcon } from 'lucide-react'
import type { SettingEntry, SettingsPageEntry } from '@/settings/page-entry'
import { VoiceSettingsPage } from './VoiceSettingsPage'

/** Settings → Voice: the voice model, its language, the shortcut's mode, the microphone. */
export const voiceSettingsPage: SettingsPageEntry<'voice'> = { id: 'voice', label: 'Voice', icon: MicIcon, group: 'Personal', Page: VoiceSettingsPage }

const KEYWORDS = 'voice dictation dictate speech speak talk transcribe mic microphone'

/** Settings → Voice's searchable rows. */
export const voiceSettingRows: SettingEntry[] = [
  { id: 'voice-model', page: 'voice', label: 'Voice model', keywords: `${KEYWORDS} model apple speech parakeet cohere canary download delete offline` },
  { id: 'voice-language', page: 'voice', label: 'Dictation language', keywords: `${KEYWORDS} language detect automatically english french` },
  { id: 'voice-shortcut', page: 'voice', label: 'Dictation shortcut', keywords: `${KEYWORDS} key shortcut hold to talk tap to toggle push` },
  { id: 'voice-microphone', page: 'voice', label: 'Microphone', keywords: `${KEYWORDS} input device level test permission` }
]
