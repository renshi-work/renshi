import { useEffect, useState } from 'react'
import type { ArtifactVersion } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { Spinner } from '@renshi/design/components/spinner'
import { relativeTime } from '@/lib/time'
import { authorLabel } from './lib'
import { errorMessage } from '@/lib/errors'
import { agentArtifactsClient as client } from './client'


/**
 * "Version history…" of a markdown file: every agent write and user save, newest first. View shows
 * one read-only in the editor; Restore puts it back (what is there now is kept as a version).
 */
export function ArtifactVersionsDialog({
  sessionId,
  artifactId,
  file,
  open,
  onOpenChange,
  onView,
  onRestore
}: {
  sessionId: string
  artifactId: string
  /** "" for a document, the file's path inside a folder otherwise. */
  file: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onView: (version: ArtifactVersion) => void
  onRestore: (version: ArtifactVersion) => void
}) {
  const pick = (fn: (v: ArtifactVersion) => void) => (v: ArtifactVersion) => {
    onOpenChange(false)
    fn(v)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Version history</DialogTitle>
          <DialogDescription>Every agent write and every save of yours. Restoring keeps what is there now as a version.</DialogDescription>
        </DialogHeader>
        {open && <VersionList sessionId={sessionId} artifactId={artifactId} file={file} onView={pick(onView)} onRestore={pick(onRestore)} />}
      </DialogContent>
    </Dialog>
  )
}

/** Loaded afresh each time the dialog opens. */
function VersionList({
  sessionId,
  artifactId,
  file,
  onView,
  onRestore
}: {
  sessionId: string
  artifactId: string
  file: string
  onView: (version: ArtifactVersion) => void
  onRestore: (version: ArtifactVersion) => void
}) {
  const [versions, setVersions] = useState<ArtifactVersion[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    client.versions(sessionId, artifactId, file).then(
      (list) => !cancelled && setVersions([...list].reverse()),
      (err) => !cancelled && setError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
  }, [sessionId, artifactId, file])

  if (error) return <p className="text-xs text-destructive">{error}</p>
  if (!versions) {
    return (
      <div className="flex justify-center py-4">
        <Spinner />
      </div>
    )
  }
  if (!versions.length) return <p className="py-2 text-xs text-muted-foreground">No versions saved yet.</p>
  return (
    <ScrollArea className="-mx-1 max-h-80">
      <ul className="flex flex-col px-1">
        {versions.map((v, i) => (
          <li key={v.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/50">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">
                <span className="tabular-nums">v{v.number}</span> · {authorLabel(v.author)} · {relativeTime(v.at)}
                {i === 0 && <span className="text-muted-foreground"> · current</span>}
              </span>
              {v.label && <span className="truncate text-xs text-muted-foreground">{v.label}</span>}
            </span>
            <Button variant="ghost" size="xs" onClick={() => onView(v)}>
              View
            </Button>
            <Button variant="outline" size="xs" disabled={i === 0} onClick={() => onRestore(v)}>
              Restore
            </Button>
          </li>
        ))}
      </ul>
    </ScrollArea>
  )
}
