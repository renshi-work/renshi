import { Button } from '@renshi/design/components/button'
import type { WorkspaceBrowsers } from './use-workspace-browsers'

/** What a browser action of the strip failed with (open, close, rename, give…), under the strip until dismissed. */
export function WorkspaceBrowserError({ browsers }: { browsers: Pick<WorkspaceBrowsers, 'error' | 'dismissError'> }) {
  if (!browsers.error) return null
  return (
    <div role="alert" className="flex h-8 shrink-0 items-center gap-2 border-b bg-destructive/10 px-3 text-xs text-destructive">
      <span className="truncate">{browsers.error}</span>
      <Button variant="ghost" size="xs" className="ml-auto text-destructive hover:text-destructive" onClick={browsers.dismissError}>
        Dismiss
      </Button>
    </div>
  )
}
