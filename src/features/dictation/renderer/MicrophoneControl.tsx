import { useCallback, useEffect, useState } from 'react'
import { Button } from '@renshi/design/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { cn } from '@/lib/utils'
import { ignore, report } from '@/lib/report'
import { saveSettings } from '@/hooks/use-settings'
import type { DictationSettings, MicrophoneAccess } from '../shared'
import { dictationClient } from './client'
import { useMicLevel } from './use-mic-level'

const DEFAULT = 'default'
const BARS = 12

/** The microphones plugged in or paired now (the browser's own "default" and "communications" entries left out). */
async function microphones(): Promise<MediaDeviceInfo[]> {
  const all = await navigator.mediaDevices.enumerateDevices()
  return all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications')
}

/**
 * The Microphone row's controls: a level meter (the test: speak, it moves) and the list, "System default" first. The
 * system is asked for the microphone only when the user opens the list or presses Test, never on opening the page:
 * macOS shows its prompt once, so it comes from a gesture that is about the microphone.
 */
export function MicrophoneControl({ picked, access, onAccess }: { picked: DictationSettings['microphone']; access: MicrophoneAccess | null; onAccess: (access: MicrophoneAccess) => void }) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const granted = access === 'granted'
  const list = useCallback(() => void microphones().then(setDevices).catch(ignore), [])
  useEffect(() => {
    list()
    navigator.mediaDevices.addEventListener('devicechange', list)
    return () => navigator.mediaDevices.removeEventListener('devicechange', list)
  }, [list])

  const deviceId = picked && devices.some((d) => d.deviceId === picked.deviceId) ? picked.deviceId : DEFAULT
  const { level, live } = useMicLevel(granted ? deviceId : null)
  // The names come once the page may use the microphone.
  useEffect(() => {
    if (live) list()
  }, [live, list])

  const ask = () => {
    if (access !== 'not-determined') return
    report(
      dictationClient.askMicrophone().then((yes) => onAccess(yes ? 'granted' : 'denied')),
      'Could not ask for the microphone'
    )
  }
  const choose = (value: string) => {
    if (value === DEFAULT) return saveSettings({ type: 'dictation.set', patch: { microphone: undefined } })
    const device = devices.find((d) => d.deviceId === value)
    if (device) saveSettings({ type: 'dictation.set', patch: { microphone: { deviceId: device.deviceId, label: device.label || 'Microphone' } } })
  }
  const away = picked && !devices.some((d) => d.deviceId === picked.deviceId) ? picked : undefined
  const lit = Math.round(level * BARS)

  return (
    <>
      {access === 'not-determined' ? (
        <Button variant="outline" onClick={ask}>
          Test
        </Button>
      ) : (
        <span role="img" aria-label={granted ? `Microphone level ${Math.round(level * 100)}%` : 'Microphone level unavailable'} className="flex items-center gap-0.5">
          {Array.from({ length: BARS }, (_, i) => (
            <span key={i} className={cn('h-3 w-1 rounded-xs', i < lit ? 'bg-success' : 'bg-muted')} />
          ))}
        </span>
      )}
      <Select value={away ? away.deviceId : deviceId} onValueChange={choose} onOpenChange={(open) => open && ask()}>
        <SelectTrigger className="w-62" aria-label="Microphone">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end" position="popper">
          <SelectItem value={DEFAULT}>System default</SelectItem>
          {devices.map((d, i) => (
            <SelectItem key={d.deviceId || i} value={d.deviceId || `device-${i}`} disabled={!d.deviceId}>
              {d.label || `Microphone ${i + 1}`}
            </SelectItem>
          ))}
          {away && <SelectItem value={away.deviceId}>{away.label} · not connected</SelectItem>}
        </SelectContent>
      </Select>
    </>
  )
}
