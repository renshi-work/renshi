import { useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { StatusDot } from '@/components/StatusDot'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { ignore } from '@/lib/report'
import { keysCount, leftLine } from '../shared'
import { vqaImportClient } from './client'
import { useUnreadableKeys } from './stores'

/** Next to a key's label in Settings when its saved value cannot be read (saved by vQA): enter it again. */
export function EnterAgainBadge() {
  return (
    <Badge variant="outline">
      <StatusDot status="warning" className="size-1.5" />
      Enter again
    </Badge>
  )
}

/**
 * macOS, while vQA's keychain item is there and a key is to enter again: brings every key over, as the first-launch
 * screen's "Bring over" (macOS asks first). The outcome is a toast; the rows update from the store, and `onBrought`
 * (an agent's status checked again).
 */
export function BringOverFromVqa({ size = 'default', onBrought }: { size?: 'default' | 'sm' | 'xs'; onBrought?: () => Promise<void> }) {
  const { canBringOver } = useUnreadableKeys()
  const [busy, setBusy] = useState(false)
  if (!canBringOver) return null
  const bringOver = () => {
    setBusy(true)
    vqaImportClient
      .bringOver()
      .then((result) => {
        const options = { toasterId: RENSHI_TOASTER }
        if (result.outcome === 'done') toast.success(`${keysCount(result.brought)} brought over`, options)
        else if (result.outcome === 'partial')
          toast.warning(`${result.brought} of ${result.brought + result.left.length} keys brought over`, { ...options, description: leftLine(result.left) })
        else toast.error('Keys not brought over', options)
        return onBrought?.()
      })
      .catch(ignore)
      .finally(() => setBusy(false))
  }
  return (
    <Button variant="outline" size={size} disabled={busy} onClick={bringOver}>
      {busy && <Spinner data-icon="inline-start" />}
      Bring over from vQA
    </Button>
  )
}

/** Whether an agent's secret (`provider:connection:field`) or an app's key (`<holder>:<NAME>`) is to enter again. */
export function useEnterAgain(): { agent: (id: string) => boolean; app: (holderId: string, name?: string) => boolean } {
  const { agents, apps } = useUnreadableKeys()
  return {
    agent: (id) => agents.includes(id),
    app: (holderId, name) => apps.some((id) => (name ? id === `${holderId}:${name}` : id.startsWith(`${holderId}:`)))
  }
}

/** Settings → Agents' mark in the sidebar while an agent's key is to enter again (the apps' pages have their own). */
export function AgentKeysToEnterMark() {
  const { agents } = useUnreadableKeys()
  if (!agents.length) return null
  return <span aria-label="A key to enter again" className="size-1.5 rounded-full bg-warning" />
}
