import { CircleAlertIcon, ExternalLinkIcon, RotateCwIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'
import { useDefaultBrowser } from '../../../links/renderer'

/**
 * Over the page's place when the page says its item does not exist or is out of reach (the frame's `missing` op):
 * opening it again, or at its address on the web when known.
 */
export function MissingCover({ appName, webUrl, onRetry }: { appName?: string; webUrl?: string; onRetry: () => void }) {
  return (
    <Empty className="absolute inset-0 overflow-auto">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CircleAlertIcon />
        </EmptyMedia>
        <EmptyTitle>This item can&apos;t be opened</EmptyTitle>
        <EmptyDescription>It was deleted, or you don&apos;t have access to it in {appName ?? 'this app'}.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RotateCwIcon data-icon="inline-start" />
            Try again
          </Button>
          {webUrl && <OpenInBrowser url={webUrl} />}
        </div>
      </EmptyContent>
    </Empty>
  )
}

function OpenInBrowser({ url }: { url: string }) {
  const browser = useDefaultBrowser()
  return (
    <Button variant="outline" size="sm" onClick={() => void report(systemClient.openExternal(url), 'Could not open the link')}>
      <ExternalLinkIcon data-icon="inline-start" />
      Open in {browser ?? 'default browser'}
    </Button>
  )
}
