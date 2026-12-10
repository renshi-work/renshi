import { useState } from 'react'
import { FileIcon, FootprintsIcon } from 'lucide-react'
import type { TestAttachment, TestBatch, TestRunResult } from '../shared'
import { Button } from '@renshi/design/components/button'
import { ArtifactLightbox } from '@/components/ArtifactLightbox'
import type { LightboxImage } from '@/components/ArtifactLightbox'
import { artifactFileUrl } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { ATTEMPT_STATUS_LABELS, formatTestDuration, isImage, isTrace, isVideo } from './lib'
import { testsClient } from './client'

/**
 * What one Playwright project made of a test in a batch: its errors (with where they were thrown),
 * screenshots, videos, trace and other attachments. Shared by the batch view and the test case detail.
 */
export function TestResultDetails({
  sessionId,
  batch,
  result,
  showProject,
  onOpenFile,
  onError
}: {
  sessionId: string
  batch: TestBatch
  result: TestRunResult
  showProject: boolean
  onOpenFile: (file: string) => void
  onError: (message: string) => void
}) {
  const [lightbox, setLightbox] = useState<number | null>(null)
  const images: LightboxImage[] = result.attachments
    .filter((a) => isImage(a.contentType))
    .map((a) => ({ file: a.path, title: a.name, description: result.project || undefined }))
  const videos = result.attachments.filter((a) => isVideo(a.contentType))
  const others = result.attachments.filter((a) => !isImage(a.contentType) && !isVideo(a.contentType))
  const act = (action: Promise<unknown>) => void action.catch((err) => onError(errorMessage(err)))

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {showProject && <span className="font-medium text-foreground">{result.project || 'Default project'}</span>}
        <span>
          {ATTEMPT_STATUS_LABELS[result.status]}
          {result.retry > 0 && ` on retry ${result.retry}`} · {formatTestDuration(result.durationMs)}
        </span>
      </div>
      {result.errors.map((e, i) => (
        <div key={i} className="flex flex-col gap-1">
          <pre className="max-h-72 overflow-auto rounded-md bg-muted p-2.5 font-mono text-xs whitespace-pre-wrap">{e.message}</pre>
          {e.location && (
            <button
              type="button"
              className="w-fit cursor-default font-mono text-xs text-muted-foreground outline-none hover:underline focus-visible:underline"
              onClick={() => onOpenFile(e.location!.file)}
            >
              {e.location.file}:{e.location.line}:{e.location.column}
            </button>
          )}
        </div>
      ))}
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((image, i) => (
            <button
              key={image.file}
              type="button"
              title={image.title}
              className="cursor-zoom-in overflow-hidden rounded-md border outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={() => setLightbox(i)}
            >
              <img src={artifactFileUrl(sessionId, batch.id, image.file)} alt={image.title} className="h-32 w-auto object-cover object-top" />
            </button>
          ))}
        </div>
      )}
      {videos.map((v) => (
        <video key={v.path} src={artifactFileUrl(sessionId, batch.id, v.path)} controls className="max-h-80 w-full rounded-md border bg-muted" />
      ))}
      {others.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {others.map((a) => (
            <AttachmentButton
              key={a.path}
              attachment={a}
              onOpen={() => act(isTrace(a) ? testsClient.openTrace(sessionId, batch.id, a.path) : testsClient.reveal(sessionId, batch.id, a.path))}
            />
          ))}
        </div>
      )}
      <ArtifactLightbox sessionId={sessionId} artifactId={batch.id} images={images} index={lightbox} onIndexChange={setLightbox} />
    </div>
  )
}

function AttachmentButton({ attachment, onOpen }: { attachment: TestAttachment; onOpen: () => void }) {
  const trace = isTrace(attachment)
  return (
    <Button variant="outline" size="xs" title={trace ? 'Open in Playwright’s trace viewer' : SHOW_IN_FOLDER} onClick={onOpen}>
      {trace ? <FootprintsIcon data-icon="inline-start" /> : <FileIcon data-icon="inline-start" />}
      {trace ? 'Open trace' : attachment.name}
    </Button>
  )
}
