import { useEffect, useState } from 'react'
import { ExternalLinkIcon, FileIcon, GitCompareIcon } from 'lucide-react'
import type { FileContent } from '../../files/shared'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { Spinner } from '@renshi/design/components/spinner'
import { CodeLines, HIGHLIGHT_LIMIT } from '@/components/CodeLines'
import { errorMessage } from '@/lib/errors'
import { formatSize, languageFor } from '@/lib/workspace'
import { projectFilesClient } from './client'
import { report } from '@/lib/report'

/** Read-only view of one file of the session's folder. Key it by path so it starts empty for each file. */
export function FileViewer({
  sessionId,
  path,
  changed,
  onShowDiff
}: {
  sessionId: string
  path: string | null
  /** The file has uncommitted changes. */
  changed: boolean
  onShowDiff: (path: string) => void
}) {
  const [content, setContent] = useState<FileContent | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!path) return
    let cancelled = false
    projectFilesClient.read(sessionId, path).then(
      (c) => !cancelled && setContent(c),
      (err) => !cancelled && setError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
  }, [sessionId, path])

  if (!path) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileIcon />
          </EmptyMedia>
          <EmptyTitle>No file selected</EmptyTitle>
          <EmptyDescription>Pick a file in the tree to read it.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b py-1.5 pr-2 pl-3">
        <span className="min-w-0 flex-1 truncate font-mono text-xs">{path}</span>
        {content && <span className="text-xs text-muted-foreground">{formatSize(content.size)}</span>}
        {changed && (
          <Button variant="ghost" size="xs" onClick={() => onShowDiff(path)}>
            <GitCompareIcon data-icon="inline-start" />
            Diff
          </Button>
        )}
        <Button variant="ghost" size="icon-xs" title="Open with the default app" aria-label="Open with the default app" onClick={() => report(projectFilesClient.open(sessionId, path), 'Could not open the file')}>
          <ExternalLinkIcon />
        </Button>
      </div>
      {error ? (
        <p className="p-4 text-xs text-destructive">{error}</p>
      ) : !content ? (
        <div className="m-auto">
          <Spinner />
        </div>
      ) : content.kind === 'text' ? (
        <CodeLines text={content.text} language={content.size > HIGHLIGHT_LIMIT ? 'text' : languageFor(path)} />
      ) : (
        <p className="p-4 text-xs text-muted-foreground">
          {content.kind === 'binary' ? 'Binary file, not shown.' : 'This file is too large to show here.'} Open it with the default app instead.
        </p>
      )}
    </div>
  )
}
