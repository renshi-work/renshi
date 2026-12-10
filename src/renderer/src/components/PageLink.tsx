import { ExternalLinkIcon } from 'lucide-react'
import { useOpenInBrowser } from '@/workspace/open-in-browser'

/** A URL that opens in the workspace's browser. */
export function PageLink({ url }: { url: string }) {
  const open = useOpenInBrowser()
  if (!url) return <span className="text-muted-foreground">a blank page</span>
  return (
    <button
      type="button"
      title="Open in the browser"
      className="inline-flex max-w-full items-center gap-1 text-left break-all underline-offset-2 hover:underline"
      onClick={() => open(url)}
    >
      {url}
      <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground" />
    </button>
  )
}
