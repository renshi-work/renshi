import { DownloadIcon } from 'lucide-react'
import { DownloadProgress, downloadsClient } from '../../../../features/downloads/renderer'
import { Button } from '@renshi/design/components/button'
import { report } from '@/lib/report'
import type { SendWait } from '@/chat/composer/send-wait'

/**
 * Above a draft's message box while its Send waits for a download of its browsers (`sendWait`): what, how far, and
 * Cancel download, which stops them (each stays listed as cancelled) so Send goes on without them.
 */
export function SendWaitRow({ sessionId, wait }: { sessionId: string; wait: SendWait }) {
  const several = wait.downloads.length > 1
  const cancel = () => report(Promise.all(wait.downloads.map((id) => downloadsClient.cancel(sessionId, id))), several ? 'Could not cancel the downloads' : 'Could not cancel the download')
  return (
    <div role="status" className="flex h-8 shrink-0 items-center gap-2 rounded-lg border bg-accent pr-1 pl-3 text-xs text-accent-foreground">
      <DownloadIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{wait.text}</span>
      <DownloadProgress download={wait.bytes} label={wait.text} inline />
      <Button variant="ghost" size="xs" className="shrink-0" onClick={cancel}>
        {several ? 'Cancel downloads' : 'Cancel download'}
      </Button>
    </div>
  )
}
