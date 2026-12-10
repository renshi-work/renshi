import type { AppKeyDef } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { appKeyState, keyConnectedLine, keyRefusedLine, keyWithArticle } from '../apps'
import { cn } from '@/lib/utils'

/**
 * The key's line of an app being built, under its title in the artifact's header: the installed page's words ("Connected
 * to globex as Ada", "Sentry no longer accepts this key" + Change key), "Needs a Sentry token" + Add key before it was
 * entered, "Key saved" when the app has no check. Nothing for an app without keys.
 */
export function AppKeyLine({
  keys,
  holder,
  onKey
}: {
  keys: AppKeyDef[]
  holder: Parameters<typeof appKeyState>[1]
  /** Add key / Change key. */
  onKey: () => void
}) {
  if (!keys.length) return null
  const { refused, refusedLine, missing, connected } = appKeyState(keys, holder)
  const line = refused ? (refusedLine ?? keyRefusedLine(refused, true, keys)) : missing ? `Needs ${keyWithArticle(missing)}` : connected ? keyConnectedLine(connected) : 'Key saved'
  const fix = !!(refused ?? missing)
  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', fix ? 'bg-warning' : 'bg-success')} />
      <span className="truncate">{line}</span>
      {fix && (
        <Button variant="outline" size="xs" className="ml-1" onClick={onKey}>
          {refused ? 'Change key' : 'Add key'}
        </Button>
      )}
    </span>
  )
}
