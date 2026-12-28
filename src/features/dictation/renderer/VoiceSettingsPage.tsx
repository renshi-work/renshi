import { useEffect, useState } from 'react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { Skeleton } from '@renshi/design/components/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import type { SettingsPageProps } from '@/settings/page-entry'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { isMac } from '@/lib/platform'
import { ignore, report } from '@/lib/report'
import { shortcutLabel } from '@/lib/shortcuts'
import type { DictationSettings, MicrophoneAccess } from '../shared'
import { dictationClient } from './client'
import { MicrophoneControl } from './MicrophoneControl'
import { useDictationState } from './use-dictation-state'
import { VoiceModelList } from './VoiceModelList'
import { AUTO, languageRow } from './voice-words'

/** The dictation key (decision 4). The composer's branch defines it in shared/core/shortcuts.ts: read it from there once merged. */
const DICTATION_KEYS = 'mod+shift+d'

const SHORTCUT_MODES: Array<{ value: DictationSettings['shortcutMode']; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'tap', label: 'Tap to toggle' },
  { value: 'hold', label: 'Hold to talk' }
]

const LANGUAGE_HELP = 'What the model listens for. The list offers the languages the model picked understands.'

/**
 * Settings → Voice (design boards 6a–6f): the voice model list, the language it listens for, how the key works, the
 * microphone with its level. Nothing on the page moves when the model changes: the Language row stays, disabled with
 * its reason for a one-language model.
 */
export function VoiceSettingsPage({ onNavigate }: SettingsPageProps) {
  const { dictation } = useSettings()
  const state = useDictationState()
  const [access, setAccess] = useState<MicrophoneAccess | null>(null)
  useEffect(() => void dictationClient.microphoneAccess().then(setAccess).catch(ignore), [])

  const apple = state?.apple.available
  const language = state ? languageRow(state.engine, dictation.language, state.apple) : undefined
  const blocked = access === 'denied' || access === 'restricted'

  return (
    <SettingsPage title="Voice" description="Dictate into the message box with the mic, or the shortcut.">
      <SettingRow
        id="voice-model"
        stacked
        label="Voice model"
        description={
          apple
            ? 'Speech becomes text on this computer. Apple Speech is built into macOS 26; a model you pick is downloaded once and kept. The audio never leaves this computer.'
            : 'Speech becomes text on this computer. A model is downloaded once and kept. The audio never leaves this computer.'
        }
      >
        {state ? <VoiceModelList state={state} /> : <Skeleton className="h-72 w-full" />}
      </SettingRow>
      <SettingRow id="voice-language" label="Language" description={language?.disabledReason ?? LANGUAGE_HELP}>
        {language ? (
          <Select
            value={language.value}
            disabled={!!language.disabledReason}
            onValueChange={(value) => saveSettings({ type: 'dictation.set', patch: { language: value || AUTO } })}
          >
            <SelectTrigger className="w-62" aria-label="Language">
              <SelectValue>
                <span className="min-w-0 truncate">{language.options.find((o) => o.value === language.value)?.label}</span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="end" position="popper" className="max-h-96">
              {language.options.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Skeleton className="h-8 w-62" />
        )}
      </SettingRow>
      <SettingRow
        id="voice-shortcut"
        label="Shortcut"
        description={
          <>
            <Kbd>{shortcutLabel(DICTATION_KEYS)}</Kbd>: tap to start and stop, or hold to talk. Auto tells the two apart by how long the key is held. Every key is in{' '}
            <Button variant="link" size="inline" onClick={() => onNavigate('shortcuts')}>
              Keyboard shortcuts
            </Button>
            .
          </>
        }
      >
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={0}
          aria-label="Shortcut"
          value={dictation.shortcutMode}
          onValueChange={(value) => value && saveSettings({ type: 'dictation.set', patch: { shortcutMode: value as DictationSettings['shortcutMode'] } })}
        >
          {SHORTCUT_MODES.map((m) => (
            <ToggleGroupItem key={m.value} value={m.value}>
              {m.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </SettingRow>
      <SettingRow
        id="voice-microphone"
        label="Microphone"
        description={
          blocked ? (
            <>
              Renshi may not use the microphone.{' '}
              {isMac && (
                <Button variant="link" size="inline" onClick={() => report(dictationClient.openMicrophoneSettings(), 'Could not open System Settings')}>
                  Allow it in System Settings
                </Button>
              )}
            </>
          ) : (
            'Speak: the bar moves when the microphone picked hears you.'
          )
        }
      >
        <MicrophoneControl picked={dictation.microphone} access={access} onAccess={setAccess} />
      </SettingRow>
    </SettingsPage>
  )
}
