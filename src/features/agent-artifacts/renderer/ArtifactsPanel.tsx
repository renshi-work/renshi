import { useMemo, useRef, useState } from 'react'
import { CopyIcon, FileTextIcon, HistoryIcon, KeyRoundIcon, MessageSquareTextIcon, PencilIcon, Share2Icon, SparklesIcon } from 'lucide-react'
import type { AgentArtifact, ArtifactComment, ArtifactRef } from '../shared'
import type { ChatId } from '../../../shared/core/ids'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { AppDataLine, AppKeyLine, InstallAppButton, ShareAppDialog, ChangeAppKeyDialog, useAppInstallStatus, useApp, usePreviewApp, appKeyState, isAppFolder } from '../../apps/renderer'
import { AgentArtifactBody } from './AgentArtifactBody'
import { AgentArtifactView } from './AgentArtifactView'
import type { VersionRequest } from './ArtifactDocument'
import { ArtifactVersionsDialog } from './ArtifactVersionsDialog'
import { DeleteAgentArtifactDialog } from './DeleteAgentArtifactDialog'
import type { DetailActionsProps } from '@/workspace/list-tab/DetailHeader'
import { entryAt, isMarkdownFile, ItemFileStrip, ItemMarks, ItemStrip, ItemTree, ListLayoutMenu, type ListShape, openPathOf, pathInFolder, ShowListButton, type TreeItem, useFolderListings } from '@/workspace/list-tab'
import { ListDetail } from '@/workspace/list-tab/ListDetail'
import { RenameArtifactDialog } from './RenameArtifactDialog'
import { commentsOf, isUnread, isUnresolved, refFor, sortAgentArtifacts } from './lib'
import { AGENT_ARTIFACT_DRAG_TYPE, AGENT_ARTIFACT_PART_DRAG_TYPE } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { agentArtifactsClient as client } from './client'
import { attachablesClient } from '@/lib/clients'

/** An app as the Share dialog takes it (the apps' `AppListing`, named through the dialog: the apps' renderer side is still core until step 4.3b). */
type AppListing = Parameters<typeof ShareAppDialog>[0]['app']


const listEntries = (sessionId: string, id: string) => client.entries(sessionId, id)
const documentIcon = (className: string) => <FileTextIcon className={className} />

/** Whether the Comments side panel is open, remembered across sessions and artifacts. */
const COMMENTS_OPEN = 'renshi:artifact-comments'

function useCommentsPanel(): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(COMMENTS_OPEN) === 'true'
    } catch {
      return false
    }
  })
  const toggle = () => {
    setOpen(!open)
    try {
      localStorage.setItem(COMMENTS_OPEN, String(!open))
    } catch {
      /* storage unavailable */
    }
  }
  return [open, toggle]
}

/**
 * The Artifacts tab: the documents and folders the agent wrote for this session, newest activity
 * first (the one being written on top), in one of three shapes (`listLayout`): a lone document
 * on its own; the tree on the side (ListDetail's rail, a folder unfolding its files in place), which can be hidden; or
 * the strip on top (artifact pills, then the open folder's files). Every layout shares what is held
 * here: what is open in each folder (a file, a folder inside it, or the folder itself), the
 * Comments panel, the version history and the dialogs. The header's actions act on what is open:
 * a file or folder inside a folder attaches on its own (an ArtifactRef with `file`).
 */
export function ArtifactsPanel({
  sessionId,
  chatId,
  artifactsDir,
  artifacts,
  comments,
  attached,
  draftCommand,
  selected,
  onSelect,
  openRequest,
  onCompose,
  shape,
  narrow
}: {
  sessionId: string
  /** The chat whose next message attachments go to. */
  chatId: ChatId
  /** Absolute path of the session's artifacts folder, for Copy path. */
  artifactsDir: string
  artifacts: AgentArtifact[]
  comments: ArtifactComment[]
  /** The refs waiting in the composer. */
  attached: ArtifactRef[]
  /** What the empty tab's "Draft test cases" puts in the composer; null: not offered (no skill, or not a testing chat). */
  draftCommand: string | null
  selected: string | null
  onSelect: (id: string | null) => void
  /** A file or folder of a folder artifact to open (an attachment was clicked); a new object per request. */
  openRequest: { id: string; file: string } | null
  /** Puts text in the chat composer and focuses it. */
  onCompose: (text: string) => void
  /** From `listLayout` (WorkspacePanel knows the width). */
  shape: ListShape
  /** Under 500 px: the strip, without its layout menu. */
  narrow: boolean
}) {
  const [renaming, setRenaming] = useState<AgentArtifact | null>(null)
  const [deleting, setDeleting] = useState<AgentArtifact | null>(null)
  const [error, setError] = useState('')
  const run = (action: Promise<unknown>) => {
    setError('')
    void action.catch((err) => setError(errorMessage(err)))
  }
  const sorted = useMemo(() => sortAgentArtifacts(artifacts, comments), [artifacts, comments])
  const items = useMemo((): TreeItem[] => sorted.map((a) => ({ id: a.id, title: a.title, folder: a.type === 'folder', icon: documentIcon })), [sorted])
  const folders = useMemo(() => artifacts.filter((a) => a.type === 'folder').map((a) => ({ id: a.id, version: a.updatedAt })), [artifacts])
  const listingOf = useFolderListings(sessionId, folders, listEntries)
  // Unresolved comments per artifact, and per `artifactId/file`.
  const unresolvedCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const c of comments) {
      if (!isUnresolved(c)) continue
      counts.set(c.artifactId, (counts.get(c.artifactId) ?? 0) + 1)
      if (c.file) counts.set(`${c.artifactId}/${c.file}`, (counts.get(`${c.artifactId}/${c.file}`) ?? 0) + 1)
    }
    return counts
  }, [comments])
  // What is open in each folder artifact ("" = the folder itself), kept across layouts and artifacts.
  const [openPaths, setOpenPaths] = useState<Record<string, string>>({})
  const [handledRequest, setHandledRequest] = useState(openRequest)
  if (openRequest !== handledRequest) {
    setHandledRequest(openRequest)
    if (openRequest) setOpenPaths({ ...openPaths, [openRequest.id]: openRequest.file })
  }
  const [showComments, toggleComments] = useCommentsPanel()
  const root = useRef<HTMLDivElement>(null)

  const current = sorted.find((a) => a.id === selected) ?? sorted[0]
  const isApp = !!current && current.type === 'folder' && isAppFolder(listingOf(current.id).entries)
  // An app being built: its key's line under the title, Change key… in ⋯ (the installed page's, on the preview's key).
  const preview = usePreviewApp(sessionId, isApp ? current.id : null, current?.updatedAt ?? 0)
  const { status, refresh } = useAppInstallStatus(sessionId, isApp && current ? current : null)
  const app = useApp(status?.app)
  // Kept as it was when shared: sharing gives the app another id.
  const [sharing, setSharing] = useState<{ app: AppListing; open: boolean } | null>(null)
  const [changingKey, setChangingKey] = useState(false)

  /** What a folder shows: what was picked if it still exists, else `defaultFile` ("" = the folder itself). */
  const openOf = (id: string): string | null =>
    sorted.find((a) => a.id === id)?.type === 'folder' ? openPathOf(listingOf(id).entries, openPaths[id]) : null
  // A file or folder open inside the current folder; null for the artifact itself.
  const target = (current && openOf(current.id)) || null
  const targetEntry = current && entryAt(listingOf(current.id).entries, target)
  const file = targetEntry?.type === 'file' ? target : null
  // Versions exist for markdown files: the document, or the markdown file open in a folder.
  const versionFile = !current ? null : current.type === 'document' ? '' : file && isMarkdownFile(file) ? file : null
  const versionTarget = current && versionFile !== null ? `${current.id}\0${versionFile}` : null
  // The history dialog and a version request belong to one file: another artifact or file drops them.
  const [historyFor, setHistoryFor] = useState<string | null>(null)
  const [versions, setVersions] = useState<{ target: string; request: VersionRequest } | null>(null)
  if (historyFor && historyFor !== versionTarget) setHistoryFor(null)
  if (versions && versions.target !== versionTarget) setVersions(null)

  if (!current) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileTextIcon />
          </EmptyMedia>
          <EmptyTitle>No artifacts yet</EmptyTitle>
        </EmptyHeader>
        {draftCommand && (
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={() => onCompose(draftCommand)}>
              <SparklesIcon data-icon="inline-start" />
              Draft test cases
            </Button>
          </EmptyContent>
        )}
      </Empty>
    )
  }

  const currentComments = commentsOf(comments, current.id)
  const unresolved = currentComments.filter(isUnresolved).length
  const open = (artifactId: string, path: string) => {
    setOpenPaths((paths) => ({ ...paths, [artifactId]: path }))
    onSelect(artifactId)
  }
  const targetRef = refFor(attached, current.id, target ?? undefined)
  const appFolder = isApp
  const appKeys = (!target && preview?.manifest?.keys) || []
  const keyLine = appKeys.length > 0 && preview && (
    <AppKeyLine keys={appKeys} holder={preview.holder} onKey={() => setChangingKey(true)} />
  )
  const keyState = preview && appKeyState(appKeys, preview.holder)
  // A missing or refused key comes first: nothing works without it.
  const dataLine = !target && status?.outdated && status.data && !current.writing && !keyState?.missing && !keyState?.refused && <AppDataLine data={status.data} />
  const appFacts =
    keyLine && dataLine ? (
      <span className="inline-flex max-w-full gap-3">
        {keyLine}
        {dataLine}
      </span>
    ) : (
      keyLine || dataLine || undefined
    )
  const actions: DetailActionsProps = {
    actions: (
      <>
        {appFolder && status && (
          <InstallAppButton key={current.id} sessionId={sessionId} chatId={chatId} artifact={current} status={status} app={app} onChanged={refresh} onError={setError} />
        )}
        <Button variant={showComments ? 'secondary' : 'ghost'} size="sm" aria-pressed={showComments} aria-label="Comments" onClick={toggleComments}>
          <MessageSquareTextIcon data-icon="inline-start" />
          {unresolved > 0 && <span className="tabular-nums">{unresolved}</span>}
        </Button>
      </>
    ),
    // With a file or folder inside a folder open, Attach, Copy path and Show in Finder act on it;
    // Rename and Delete can only act on the folder (the agent's references name the files), so they say so.
    attached: !!targetRef,
    onAttach: () => run(targetRef ? attachablesClient.attach(chatId, targetRef.id, false) : client.attach(chatId, current.id, target ?? undefined)),
    menu: [
      ...(appKeys.length ? [{ icon: KeyRoundIcon, label: 'Change key…', onSelect: () => setChangingKey(true) }] : []),
      ...(!target && app?.owner && !app.included && !app.repository && status?.installations
        ? [{ icon: Share2Icon, label: 'Share…', onSelect: () => setSharing({ app, open: true }) }]
        : []),
      { icon: PencilIcon, label: target ? 'Rename folder' : 'Rename', onSelect: () => setRenaming(current) },
      {
        icon: CopyIcon,
        label: 'Copy path',
        onSelect: () => {
          const path = pathInFolder(artifactsDir, current.path)
          run(navigator.clipboard.writeText(target ? pathInFolder(path, target) : path))
        }
      },
      { icon: HistoryIcon, label: 'Version history…', onSelect: () => setHistoryFor(versionTarget), disabled: versionTarget === null }
    ],
    onReveal: () => run(client.reveal(sessionId, current.id, target ?? undefined)),
    onDelete: () => setDeleting(current),
    deleteLabel: target ? 'Delete folder' : 'Delete'
  }
  const body = (
    <AgentArtifactBody
      sessionId={sessionId}
      chatId={chatId}
      artifact={current}
      open={target}
      listing={listingOf(current.id)}
      comments={currentComments}
      showComments={showComments}
      versionRequest={versions?.request ?? null}
    />
  )
  const errorLine = error && <p className="border-b px-3 py-2 text-xs wrap-break-word text-destructive">{error}</p>
  const focusRow = (selector: string) => root.current?.querySelector<HTMLElement>(`${selector} [tabindex="0"]`)?.focus()
  const byId = (id: string) => sorted.find((a) => a.id === id)
  const rename = (id: string) => setRenaming(byId(id) ?? null)
  const marks = (id: string, path = '') => {
    const a = byId(id)
    if (!a) return null
    if (path) return <ItemMarks comments={unresolvedCounts.get(`${id}/${path}`)} attached={!!refFor(attached, id, path)} />
    return <ItemMarks comments={unresolvedCounts.get(id)} attached={!!refFor(attached, id)} dot={a.writing ? 'writing' : isUnread(a) ? 'unread' : null} />
  }
  // The artifact drags as itself; a file or folder inside a folder as a part of it.
  const drag = (id: string, path = '') =>
    path ? { type: AGENT_ARTIFACT_PART_DRAG_TYPE, data: JSON.stringify({ id, file: path }) } : { type: AGENT_ARTIFACT_DRAG_TYPE, data: id }

  let content
  if (shape === 'strip') {
    content = (
      <div ref={root} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <ItemStrip
          label="Artifacts"
          items={items}
          selected={current.id}
          marks={marks}
          drag={drag}
          onSelect={onSelect}
          onRename={rename}
          onDown={() => focusRow('[data-item-files]')}
          trailing={!narrow && <ListLayoutMenu list="items" />}
          last={current.type !== 'folder'}
        />
        {current.type === 'folder' && (
          <ItemFileStrip
            title={current.title}
            listing={listingOf(current.id)}
            open={openOf(current.id)}
            onOpen={(path) => open(current.id, path)}
            onUp={() => focusRow('[data-item-strip]')}
          />
        )}
        {/* The same header as in the tree, so the actions sit with the open artifact, not among the pills. */}
        <AgentArtifactView artifact={current} open={target} actions={actions} facts={appFacts} onRename={() => setRenaming(current)}>
          {errorLine}
          {body}
        </AgentArtifactView>
      </div>
    )
  } else if (shape === 'tree' || shape === 'hidden') {
    content = (
      <ListDetail
        items={sorted}
        // The raw pick, not `current`: a stacked list's Back clears it to show the list again.
        selected={selected}
        onSelect={onSelect}
        error={error}
        listHidden={shape === 'hidden'}
        header={
          <div className="flex h-8 shrink-0 items-start justify-end px-1.5 pt-1">
            <ListLayoutMenu list="items" />
          </div>
        }
        renderList={() => (
          <ItemTree
            label="Artifacts"
            items={items}
            selected={current.id}
            openOf={openOf}
            listingOf={listingOf}
            marks={marks}
            drag={drag}
            onSelect={onSelect}
            onOpen={open}
            onRename={rename}
          />
        )}
        renderDetail={(a, { onBack }) => (
          <AgentArtifactView
            artifact={a}
            open={openOf(a.id) || null}
            actions={actions}
            facts={a.id === current.id ? appFacts : undefined}
            onRename={() => setRenaming(a)}
            onBack={onBack}
            inTree={shape === 'tree'}
            showList={shape === 'hidden' && <ShowListButton list="items" />}
          >
            {body}
          </AgentArtifactView>
        )}
      />
    )
  } else {
    content = (
      <AgentArtifactView artifact={current} actions={actions} facts={appFacts} onRename={() => setRenaming(current)}>
        {errorLine}
        {body}
      </AgentArtifactView>
    )
  }

  return (
    <>
      {content}
      {current && versionTarget !== null && (
        <ArtifactVersionsDialog
          sessionId={sessionId}
          artifactId={current.id}
          file={versionFile ?? ''}
          open={historyFor === versionTarget}
          onOpenChange={(open) => setHistoryFor(open ? versionTarget : null)}
          onView={(version) => setVersions((v) => ({ target: versionTarget, request: { version, action: 'view', n: (v?.request.n ?? 0) + 1 } }))}
          onRestore={(version) => setVersions((v) => ({ target: versionTarget, request: { version, action: 'restore', n: (v?.request.n ?? 0) + 1 } }))}
        />
      )}
      {changingKey && preview && (
        <ChangeAppKeyDialog of={preview.source} holderId={preview.holder.id} defs={appKeys} open onOpenChange={setChangingKey} />
      )}
      {sharing && <ShareAppDialog app={sharing.app} open={sharing.open} onOpenChange={(open) => setSharing({ ...sharing, open })} />}
      <RenameArtifactDialog artifact={renaming} onClose={() => setRenaming(null)} onRename={(a, title) => run(client.rename(sessionId, a.id, title))} />
      <DeleteAgentArtifactDialog
        artifact={deleting}
        comments={deleting ? commentsOf(comments, deleting.id).length : 0}
        onClose={() => setDeleting(null)}
        onDelete={(a) => {
          setDeleting(null)
          if (a.id === current.id) onSelect(null)
          run(client.delete(sessionId, a.id))
        }}
      />
    </>
  )
}
