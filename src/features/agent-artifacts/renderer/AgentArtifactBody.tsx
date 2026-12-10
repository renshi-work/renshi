import { ErrorBoundary } from '@/components/ErrorBoundary'
import { useMemo } from 'react'
import type { AgentArtifact, ArtifactComment } from '../shared'
import type { ChatId } from '../../../shared/core/ids'
import { Spinner } from '@renshi/design/components/spinner'
import { ArtifactDocument, type VersionRequest } from './ArtifactDocument'
import { ArtifactFileViewer } from './ArtifactFileViewer'
import { FolderSummary } from '@/workspace/list-tab/FolderSummary'
import { AppPreview, isAppFolder } from '../../apps/renderer'
import { baseName, entryAt, type FolderListing } from '@/workspace/list-tab'

/**
 * What an agent artifact shows under its header or strip: the page of a document, or what is open
 * in a folder (picked in the tree or the strip; `defaultFile` until then): a file, or a folder (the
 * folder itself or one inside it) with what it holds.
 */
export function AgentArtifactBody(props: BodyProps) {
  // A file that cannot be shown leaves the list usable: picking another file, or the agent's next write, tries again.
  return (
    <ErrorBoundary title="This file could not be shown" resetKey={`${props.artifact.id}:${props.open ?? ''}:${props.artifact.updatedAt}`}>
      <Body {...props} />
    </ErrorBoundary>
  )
}

interface BodyProps {
  sessionId: string
  chatId: ChatId
  artifact: AgentArtifact
  /** What is open in a folder: a file or folder inside it, null for the folder itself. Ignored for a document. */
  open: string | null
  /** A folder's files. */
  listing: FolderListing
  /** The comments on this artifact (every file of a folder). */
  comments: ArtifactComment[]
  /** The Comments side panel is open. */
  showComments: boolean
  versionRequest: VersionRequest | null
}

function Body({ sessionId, chatId, artifact, open, listing, comments, showComments, versionRequest }: BodyProps) {
  const fileComments = useMemo(() => comments.filter((c) => c.file === open), [comments, open])

  if (artifact.type === 'document') {
    return (
      <ArtifactDocument
        key={artifact.id}
        sessionId={sessionId}
        chatId={chatId}
        artifact={artifact}
        file=""
        comments={comments}
        showComments={showComments}
        versionRequest={versionRequest}
      />
    )
  }
  if (listing.error) return <p className="p-4 text-xs text-destructive">{listing.error}</p>
  if (!listing.entries) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    )
  }
  const entry = entryAt(listing.entries, open)
  if (!open && isAppFolder(listing.entries)) {
    // The whole pane: the app lays itself out.
    return <AppPreview sessionId={sessionId} artifactId={artifact.id} version={artifact.updatedAt} />
  }
  if (!open || entry?.type !== 'file') {
    return (
      <div className="overflow-y-auto p-4">
        <FolderSummary
          name={entry ? baseName(entry.path) : artifact.title}
          entries={listing.entries}
          dir={entry?.path}
        />
      </div>
    )
  }
  const file = open
  return (
    <ArtifactFileViewer
      key={`${artifact.id}:${file}`}
      sessionId={sessionId}
      chatId={chatId}
      artifact={artifact}
      file={file}
      comments={fileComments}
      showComments={showComments}
      versionRequest={versionRequest}
    />
  )
}
