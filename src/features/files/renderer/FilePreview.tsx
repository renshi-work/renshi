import { useEffect, useState } from 'react'
import type { FileContent } from '../shared'
import { Spinner } from '@renshi/design/components/spinner'
import { ArtifactLightbox } from '@/components/ArtifactLightbox'
import { CodeLines, HIGHLIGHT_LIMIT } from '@/components/CodeLines'
import { CsvTable, csvDelimiter } from './CsvTable'
import { NoPreview } from '@/components/NoPreview'
import { artifactFileUrl } from '@/lib/artifacts'
import { previewKind } from './preview'
import { errorMessage } from '@/lib/errors'
import { languageFor } from '@/lib/workspace'

/**
 * A file of an artifact's folder (a download, an upload), previewed by type: images and PDFs from
 * renshi-artifact://, CSV as a table, JSON and text as code through `loadText`. SVG and HTML are shown
 * as text, never rendered. Anything else: no preview.
 */
export function FilePreview({
  sessionId,
  artifactId,
  file,
  mimeType,
  loadText
}: {
  sessionId: string
  artifactId: string
  /** Inside the artifact's folder. */
  file: string
  mimeType: string
  loadText: () => Promise<FileContent>
}) {
  const kind = previewKind(file, mimeType)
  const [lightbox, setLightbox] = useState<number | null>(null)
  const src = artifactFileUrl(sessionId, artifactId, file)

  if (kind === 'image') {
    return (
      <>
        <button
          type="button"
          aria-label="View full size"
          className="self-start overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          onClick={() => setLightbox(0)}
        >
          <img src={src} alt={file} className="max-h-120 object-contain" />
        </button>
        <ArtifactLightbox sessionId={sessionId} artifactId={artifactId} images={[{ file, title: file }]} index={lightbox} onIndexChange={setLightbox} />
      </>
    )
  }
  if (kind === 'pdf') return <iframe src={src} title={file} className="h-160 w-full rounded-lg border bg-muted" />
  if (kind === 'none') return <NoPreview file={file} />
  return <TextPreview key={`${artifactId}/${file}`} file={file} kind={kind} loadText={loadText} />
}

function TextPreview({ file, kind, loadText }: { file: string; kind: 'csv' | 'json' | 'text'; loadText: () => Promise<FileContent> }) {
  const [content, setContent] = useState<FileContent | null>(null)
  const [error, setError] = useState('')
  // Loaded once per file (the parent keys this by file): `loadText` is a new function on every render.
  const [load] = useState(() => loadText)
  useEffect(() => {
    let cancelled = false
    load().then(
      (c) => !cancelled && setContent(c),
      (err) => !cancelled && setError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
  }, [load])

  if (error) return <p className="text-xs text-destructive">{error}</p>
  if (!content) return <Spinner className="m-auto" />
  if (content.kind === 'too-large') return <NoPreview file={file} reason="The file is too large to show." />
  if (content.kind === 'binary') return <NoPreview file={file} reason="The file is not text." />
  if (kind === 'csv') return <CsvTable text={content.text} delimiter={csvDelimiter(file)} />
  const text = kind === 'json' ? prettyJson(content.text) : content.text
  return (
    <div className="flex min-h-0 flex-col rounded-lg border">
      <CodeLines text={text} language={content.size > HIGHLIGHT_LIMIT ? 'text' : kind === 'json' ? 'json' : languageFor(file)} />
    </div>
  )
}

/** Indented when it parses, as it came otherwise. */
function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}
