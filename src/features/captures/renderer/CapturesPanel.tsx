import { useState } from 'react'
import { CameraIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { captureTitle, type Capture } from '../shared'
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@renshi/design/components/empty'
import { DeleteArtifactDialog } from '@/workspace/list-tab/DeleteArtifactDialog'
import { ListDetail } from '@/workspace/list-tab/ListDetail'
import { ListRow } from '@/workspace/list-tab/ListRow'
import {
  ARTIFACT_DRAG_TYPE,
  attachableTime,
  shortUrl,
} from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { CaptureView } from './CaptureView'
import { CAPTURE_LABELS, screenshotExtent } from './lib'
import { CaptureIcon } from './CaptureIcon'
import { clipHeading } from './clip-card'
import { attachablesClient } from '@/lib/clients'


/**
 * The Captures tab: everything the user captured in the browser this session (recordings, element
 * comments), newest first, and the selected one in full, in the shell the other list tabs share
 * (ListDetail).
 */
export function CapturesPanel({
  sessionId,
  chatId,
  artifacts,
  attached,
  sent,
  selected,
  onSelect,
}: {
  sessionId: string;
  /** The chat whose next message attachments go to, and whose browser opens links. */
  chatId: ChatId;
  artifacts: Capture[];
  /** Ids going out with the next message. */
  attached: string[];
  /** Ids already sent with a message. */
  sent: Set<string>;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const [deleting, setDeleting] = useState<Capture | null>(null)
  const [error, setError] = useState('')

  if (!artifacts.length) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CameraIcon />
          </EmptyMedia>
          <EmptyTitle>No captures yet</EmptyTitle>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <>
      <ListDetail
        items={[...artifacts].reverse()}
        selected={selected}
        onSelect={onSelect}
        error={error}
        renderRow={(a, row) => (
          <CaptureRow
            key={a.id}
            artifact={a}
            state={
              attached.includes(a.id)
                ? 'attached'
                : sent.has(a.id)
                  ? 'sent'
                  : null
            }
            {...row}
          />
        )}
        renderDetail={(a, { onBack }) => (
          <CaptureView
            key={a.id}
            sessionId={sessionId}
            chatId={chatId}
            artifact={a}
            attached={attached.includes(a.id)}
            sent={sent.has(a.id)}
            onBack={onBack}
            onDelete={() => setDeleting(a)}
          />
        )}
      />
      <DeleteArtifactDialog
        artifact={deleting}
        noun={deleting ? CAPTURE_LABELS[deleting.kind].toLowerCase() : ''}
        onClose={() => setDeleting(null)}
        onDelete={(a) => {
          setDeleting(null)
          setError('')
          if (a.id === selected) onSelect(null)
          void attachablesClient
            .delete(sessionId, a.id)
            .catch((err) => setError(errorMessage(err)))
        }}
      />
    </>
  )
}

/**
 * One capture in the list: its kind, what it is about (a comment's own words, the page a recording
 * started on), and for a recording its steps and page errors (in color), then the time.
 */
function CaptureRow({
  artifact,
  active,
  stacked,
  state,
  onSelect,
}: {
  artifact: Capture;
  active: boolean;
  stacked: boolean;
  state: 'attached' | 'sent' | null;
  onSelect: () => void;
}) {
  const recording = artifact.kind === 'recording' ? artifact : null
  const title =
    artifact.kind === 'annotation'
      ? artifact.feedback.replace(/\s+/g, ' ').trim() || captureTitle(artifact)
      : (recording && shortUrl(recording.startUrl)) || captureTitle(artifact)
  return (
    <ListRow
      dragType={ARTIFACT_DRAG_TYPE}
      dragId={artifact.id}
      leading={
        <CaptureIcon capture={artifact} className="size-4 shrink-0 text-muted-foreground" />
      }
      title={title}
      state={state}
      facts={
        artifact.kind === 'screenshot' ? (
          <span className="truncate">{screenshotExtent(artifact)}</span>
        ) : artifact.kind === 'clip' ? (
          <span className="truncate">{clipHeading(artifact)}</span>
        ) : recording && (
          <>
            <span className="truncate">
              {recording.steps.length} step
              {recording.steps.length === 1 ? '' : 's'}
            </span>
            {recording.issues.length > 0 && (
              <span className="shrink-0 text-destructive">
                · {recording.issues.length} error
                {recording.issues.length === 1 ? '' : 's'}
              </span>
            )}
          </>
        )
      }
      time={attachableTime(artifact)}
      active={active}
      stacked={stacked}
      onSelect={onSelect}
    />
  )
}
