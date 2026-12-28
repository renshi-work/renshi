import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { EditorView } from '@tiptap/pm/view'
import { useSettings } from '@/hooks/use-settings'
import { trackUi } from '@/lib/telemetry'
import { DictationController, IDLE, type DictationClient } from './controller'
import type { DictateCommand } from './press'
import { openRecording } from './recorder'
import { dictationStateStore } from './use-dictation-state'
import { clearTentative, draftHasContent, landText, showTentative, unland } from './tentative'

/** How long the landed words keep their tint (the CSS fades it meanwhile). */
const LANDED_MS = 1200

const noop = () => () => {}

/**
 * One chat's dictation, for its composer: the controller over the real client, the microphone and the message box
 * (`view`). `sendRequest` counts the sends a dictation held (Enter or Send while listening): the composer sends on
 * each new value, after the render that has the landed words. `command`: the dictate key, for this chat when it is on
 * screen (`n` repeats it). A chat hidden while listening finishes: its words land in its draft.
 */
export function useDictation({
  client,
  view,
  hidden,
  command,
  onVoiceSettings
}: {
  client: DictationClient
  view: () => EditorView | undefined
  hidden: boolean
  command: { command: DictateCommand; n: number } | null
  onVoiceSettings: () => void
}) {
  const settings = useSettings()
  const latest = useRef({ settings, view, onVoiceSettings, hidden })
  useEffect(() => {
    latest.current = { settings, view, onVoiceSettings, hidden }
  })
  const [sendRequest, setSendRequest] = useState(0)
  // Made in an effect, so StrictMode's second mount gets a live one.
  const [controller, setController] = useState<DictationController | null>(null)
  useEffect(() => {
    let tint: ReturnType<typeof setTimeout> | undefined
    const c = new DictationController({
      client,
      state: dictationStateStore,
      record: openRecording,
      text: {
        show: (text) => showTentative(latest.current.view(), text),
        clear: () => clearTentative(latest.current.view()),
        hasDraft: () => draftHasContent(latest.current.view()),
        land: (text) => {
          const v = latest.current.view()
          landText(v, text)
          // The caret after them, unless another chat is on screen by now (the words landed in this one's draft).
          if (!latest.current.hidden) v?.focus()
          clearTimeout(tint)
          tint = setTimeout(() => unland(latest.current.view()), LANDED_MS)
        }
      },
      settings: () => latest.current.settings.dictation,
      send: () => setSendRequest((n) => n + 1),
      voiceSettings: () => latest.current.onVoiceSettings(),
      newId: () => crypto.randomUUID(),
      now: () => Date.now(),
      track: trackUi
    })
    setController(c)
    return () => {
      clearTimeout(tint)
      c.dispose()
    }
  }, [client])
  const snapshot = useSyncExternalStore(controller?.subscribe ?? noop, controller?.getSnapshot ?? (() => IDLE))

  const pressed = useRef(command)
  useEffect(() => {
    if (!controller || command === pressed.current) return
    pressed.current = command
    if (command) controller.press(command.command)
  }, [command, controller])

  useEffect(() => {
    if (hidden && controller?.on) void controller.finish()
  }, [hidden, controller])

  return { controller, snapshot, sendRequest }
}
