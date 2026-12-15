import { useEffect, useState, type ReactNode } from 'react'
import type { AgentArtifact, ArtifactComment } from '../shared'
import type { ChatId } from '../../../shared/core/ids'
import { mediaKind, servedMediaType } from '../../../shared/core/media'
import type { FileContent } from '../../files/shared'
import { Spinner } from '@renshi/design/components/spinner'
import { ArtifactDocument, type VersionRequest } from './ArtifactDocument'
import { CodeLines, HIGHLIGHT_LIMIT } from '@/components/CodeLines'
import { useDomFind, useFind } from '../../find/renderer'
import { NoPreview } from '@/components/NoPreview'
import { agentArtifactFileUrl } from '@/lib/artifacts'
import { isMarkdownFile } from '@/workspace/list-tab'
import { CsvTable, csvDelimiter, previewKind } from '../../files/renderer'
import { errorMessage } from '@/lib/errors'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { languageFor } from '@/lib/workspace'
import { agentArtifactsClient as client } from './client'


/**
 * One file of a folder artifact, by type (where it sits shows in the tree or the strip; Show in
 * Finder is in the ⋯ menu). Markdown opens as a page with its comments; code, JSON and text get
 * line numbers; CSV a table; images, PDFs, videos and sounds come over renshi-artifact://.
 */
export function ArtifactFileViewer({
  sessionId,
  chatId,
  artifact,
  file,
  comments,
  showComments,
  versionRequest
}: {
  sessionId: string
  chatId: ChatId
  artifact: AgentArtifact
  /** Path inside the folder. */
  file: string
  /** The comments on this file. */
  comments: ArtifactComment[]
  /** The Comments side panel is open. */
  showComments: boolean
  versionRequest?: VersionRequest | null
}) {
  const [error, setError] = useState('')

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {error && <p className="px-4 pt-2 text-xs text-destructive">{error}</p>}
      {isMarkdownFile(file) ? (
        <ArtifactDocument
          key={file}
          sessionId={sessionId}
          chatId={chatId}
          artifact={artifact}
          file={file}
          comments={comments}
          showComments={showComments}
          versionRequest={versionRequest}
        />
      ) : (
        <FileBody key={`${file}:${artifact.updatedAt}`} sessionId={sessionId} artifact={artifact} file={file} onError={setError} />
      )}
    </div>
  )
}

function FileBody({ sessionId, artifact, file, onError }: { sessionId: string; artifact: AgentArtifact; file: string; onError: (message: string) => void }) {
  const kind = previewKind(file, '')
  const [content, setContent] = useState<FileContent | null>(null)
  const [unplayable, setUnplayable] = useState(false)
  const mediaType = mediaKind(file)
  // The formats the window plays; another, or a file it cannot read, says there is no preview.
  const player = mediaType && mediaType !== 'image' && servedMediaType(file) && !unplayable ? mediaType : null
  const media = kind === 'image' || kind === 'pdf' || !!player

  useEffect(() => {
    if (media) return
    let cancelled = false
    client.read(sessionId, artifact.id, file).then(
      (c) => !cancelled && setContent(c),
      (err) => !cancelled && onError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
  }, [sessionId, artifact.id, file, media, onError])

  if (player) {
    const props = { controls: true, preload: 'metadata', src: agentArtifactFileUrl(sessionId, artifact.id, file), 'aria-label': file, onError: () => setUnplayable(true) }
    return (
      <div className="flex min-h-0 flex-1 overflow-y-auto p-4">
        {player === 'video' ? (
          <video {...props} className="mx-auto max-h-full max-w-full self-start rounded-lg border bg-muted" />
        ) : (
          <audio {...props} className="mx-auto w-full max-w-md self-start" />
        )}
      </div>
    )
  }
  if (kind === 'image') {
    return (
      <div className="flex min-h-0 flex-1 overflow-y-auto p-4">
        <img src={agentArtifactFileUrl(sessionId, artifact.id, file)} alt={file} className="max-h-full self-start rounded-lg border bg-muted object-contain" />
      </div>
    )
  }
  if (kind === 'pdf') {
    return (
      <div className="flex min-h-0 flex-1 p-4">
        <iframe src={agentArtifactFileUrl(sessionId, artifact.id, file)} title={file} className="min-h-0 w-full flex-1 rounded-lg border bg-muted" />
      </div>
    )
  }
  if (!content) {
    return (
      <div className="m-auto">
        <Spinner />
      </div>
    )
  }
  if (content.kind !== 'text') {
    return (
      <div className="p-4">
        <NoPreview
          file={file}
          reason={`${content.kind === 'binary' ? 'This file is not text.' : 'This file is too large to show here.'} Use ${SHOW_IN_FOLDER} to open it elsewhere.`}
        />
      </div>
    )
  }
  if (kind === 'csv') {
    return (
      <Findable>
        {(scrollerRef) => (
          <div ref={scrollerRef} tabIndex={-1} className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 outline-none">
            <CsvTable text={content.text} delimiter={csvDelimiter(file)} />
          </div>
        )}
      </Findable>
    )
  }
  const text = kind === 'json' ? prettyJson(content.text) : content.text
  const language = content.size > HIGHLIGHT_LIMIT ? 'text' : kind === 'json' ? 'json' : languageFor(file)
  return <Findable>{(scrollerRef) => <CodeLines text={text} language={language} scrollerRef={scrollerRef} />}</Findable>
}

/** Code, JSON and CSV get the find row, its options and find in selection, without replace (not edited here). */
function Findable({ children }: { children: (scrollerRef: (el: HTMLDivElement | null) => void) => ReactNode }) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const find = useFind({ target: useDomFind(scroller, scroller), scroller })
  return (
    <>
      {find.bar}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {children(setScroller)}
        {find.marks}
      </div>
    </>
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
