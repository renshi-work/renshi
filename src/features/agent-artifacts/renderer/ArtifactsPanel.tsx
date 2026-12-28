import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CopyIcon, FileTextIcon, FolderOpenIcon, HistoryIcon, KeyRoundIcon, PaperclipIcon, PencilIcon, Share2Icon, SparklesIcon, Trash2Icon } from 'lucide-react'
import { FileHeader, PageContextItems, type OpenFiles, type PageHeaderProps, type PageMenuItem, type PathSegment } from '../../files/renderer'
import { Spinner } from '@renshi/design/components/spinner'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import type { AgentArtifact, ArtifactComment, ArtifactEntry, ArtifactRef } from '../shared'
import { entryNameError, entrySiblings } from '../../files/shared'
import type { ChatId } from '../../../shared/core/ids'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { AppDataLine, AppKeyLine, AppPreview, InstallAppButton, ShareAppDialog, ChangeAppKeyDialog, useAppInstallStatus, useApp, usePreviewApp, appKeyState, isAppFolder } from '../../apps/renderer'
import { artifactFileId, artifactFiles, renameArtifactFiles } from './artifact-files'
import { ArtifactFilePage, hasVersions } from './ArtifactFilePage'
import { DeleteAgentArtifactDialog } from './DeleteAgentArtifactDialog'
import { FolderSummary } from '@/workspace/list-tab/FolderSummary'
import { baseName, entryAt, type FoundItem, ItemMarks, ItemTree, HideListButton, ListSearch, type ListShape, type NameEditing, nameSelection, openPathOf, pathInFolder, perSession, ShowListButton, type TreeItem, useFolderListings, useItemSearch } from '@/workspace/list-tab'
import { ListDetail } from '@/workspace/list-tab/ListDetail'
import { commentsOf, isUnread, isUnresolved, refFor, renamedPath, sortAgentArtifacts } from './lib'
import { AGENT_ARTIFACT_DRAG_TYPE, AGENT_ARTIFACT_PART_DRAG_TYPE } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { agentArtifactsClient as client } from './client'
import { attachablesClient, chatsClient } from '@/lib/clients'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { ignore } from '@/lib/report'

/** An app as the Share dialog takes it (the apps' `AppListing`, named through the dialog: the apps' renderer side is still core until step 4.3b). */
type AppListing = Parameters<typeof ShareAppDialog>[0]['app']


const listEntries = (sessionId: string, id: string) => client.entries(sessionId, id)
/** What each session's tab had open (in each folder, and the artifact shown), found again when the tab shows again. */
const keptOpen = perSession<{ openPaths: Record<string, string>; held: AgentArtifact | null }>(() => ({ openPaths: {}, held: null }))
/** A link to a file in a document: `from` is the document's folder in the session's; `own` shows a path that is an artifact, and says so. */
export interface FileLink {
  href: string
  from: string
  own: (path: string) => boolean
}

/** The file of an artifact with unsaved edits, as its folder names it ("" for one at the top), if any. */
function unsavedIn(files: OpenFiles, artifactId: string): string | undefined {
  for (const file of files.store.get().values()) if (file.dirty && file.id.startsWith(`${artifactId}/`)) return file.id.slice(artifactId.length + 1)
  return undefined
}

/** How long the latest state is on screen before it counts as seen. */
const SEEN_DELAY = 2000

/**
 * The Artifacts tab: the documents and folders the agent wrote for this session, newest activity
 * first (the one being written on top), in one of two shapes (`listLayout`): a lone document
 * on its own; or the tree on the side (ListDetail's rail, a folder unfolding its files in place, searched by name),
 * which can be hidden. Both share what is held
 * here: what is open in each folder (a file, a folder inside it, or the folder itself) and the
 * dialogs. A file shows on the page every tab shares (`ArtifactFilePage`); a folder and an app have the same header. Its
 * actions act on what is open: a file or folder inside a folder attaches on its own (an ArtifactRef with `file`).
 */
export function ArtifactsPanel({
  sessionId,
  chatId,
  artifactsDir,
  artifactsPath,
  artifacts,
  comments,
  attached,
  draftCommand,
  selected,
  onSelect,
  openRequest,
  onFileLink,
  onCompose,
  shape
}: {
  sessionId: string
  /** The chat whose next message attachments go to. */
  chatId: ChatId
  /** Absolute path of the session's artifacts folder, for Copy path. */
  artifactsDir: string
  /** The same from the folder the session works in, as a passage added to the chat names its file. */
  artifactsPath: string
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
  /** A link to a file was clicked: see `ArtifactsTabContext.openFileLink`. */
  onFileLink: (link: FileLink) => void
  /** Puts text in the chat composer and focuses it. */
  onCompose: (text: string) => void
  /** From `listLayout` (WorkspacePanel knows the width). */
  shape: ListShape
}) {
  /**
   * The name typed in place, of the artifact (`path` "") or of a file or folder inside: in its row, or in the header when
   * asked from ⋯ (`fromMenu`) while the tree is not on screen.
   */
  const [editing, setEditing] = useState<{ id: string; path: string; fromMenu: boolean; field: NameEditing } | null>(null)
  const [deleting, setDeleting] = useState<AgentArtifact | null>(null)
  const [error, setError] = useState('')
  const run = (action: Promise<unknown>) => {
    setError('')
    void action.catch((err) => setError(errorMessage(err)))
  }
  const files = artifactFiles(sessionId)
  // The one on screen stays while it holds text that is only here, also when the agent just took it away: main puts it
  // back in the list (`gone`) with the next copy of that text.
  const [held, setHeld] = useState<AgentArtifact | null>(() => keptOpen.get(sessionId).held)
  const missing = !!held && !artifacts.some((a) => a.id === held.id) && unsavedIn(files, held.id) !== undefined
  const sorted = useMemo(() => sortAgentArtifacts(missing && held ? [...artifacts, { ...held, gone: true }] : artifacts, comments), [artifacts, comments, missing, held])
  const items = useMemo((): TreeItem[] => sorted.map((a) => ({ id: a.id, title: a.gone ? `${a.title} (deleted)` : a.title, folder: a.type === 'folder', icon: (className: string) => <FileTypeIcon file={a.path} className={className} /> })), [sorted])
  const folders = useMemo(() => artifacts.filter((a) => a.type === 'folder').map((a) => ({ id: a.id, version: a.updatedAt })), [artifacts])
  const listingOf = useFolderListings(sessionId, folders, listEntries)
  // The list's search: kept here, so the side and the stacked list (two React trees) share it.
  const [query, setQuery] = useState('')
  const found = useItemSearch(query, items, listingOf, 'No artifacts found')
  const rail = useRef<HTMLDivElement>(null)
  /** What a rename just opened in a folder, by artifact, until the folder is listed again under the new names. */
  const [renamedOpen, setRenamedOpen] = useState<Record<string, string>>({})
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
  // What is open in each folder artifact ("" = the folder itself), kept across layouts, artifacts and while another tab shows.
  const [openPaths, setOpenPaths] = useState<Record<string, string>>(() => keptOpen.get(sessionId).openPaths)
  useEffect(() => keptOpen.set(sessionId, { openPaths, held }), [sessionId, openPaths, held])
  const [handledRequest, setHandledRequest] = useState(openRequest)
  if (openRequest !== handledRequest) {
    setHandledRequest(openRequest)
    if (openRequest) setOpenPaths({ ...openPaths, [openRequest.id]: openRequest.file })
  }

  // With none picked the newest shows, and stays: another one written meanwhile never takes its place under the user.
  const current = sorted.find((a) => a.id === selected) ?? sorted.find((a) => a.id === held?.id) ?? sorted[0]
  if (current && !missing && current !== held) setHeld(current)
  const isApp = !!current && current.type === 'folder' && isAppFolder(listingOf(current.id).entries)
  // An app being built: its key's line under the title, Change key… in ⋯ (the installed page's, on the preview's key).
  const preview = usePreviewApp(sessionId, isApp ? current.id : null, current?.updatedAt ?? 0)
  const { status, refresh } = useAppInstallStatus(sessionId, isApp && current ? current : null)
  const app = useApp(status?.app)
  // Kept as it was when shared: sharing gives the app another id.
  const [sharing, setSharing] = useState<{ app: AppListing; open: boolean } | null>(null)
  const [changingKey, setChangingKey] = useState(false)

  /** What a folder shows: what was picked if it still exists, or holds edits that are only here; else `defaultFile` ("" = the folder itself). */
  const openOf = (id: string): string | null => {
    if (sorted.find((a) => a.id === id)?.type !== 'folder') return null
    const picked = openPaths[id]
    if (picked && files.get(artifactFileId(id, picked))?.dirty) return picked
    // Renamed a moment ago: the listing does not have the new name yet.
    if (picked && renamedOpen[id] === picked && !entryAt(listingOf(id).entries, picked)) return picked
    // Nothing picked: the file it opened on, also once it is deleted.
    if (picked === undefined) {
      const unsaved = unsavedIn(files, id)
      if (unsaved) return unsaved
    }
    return openPathOf(listingOf(id).entries, picked)
  }
  // A file or folder open inside the current folder; null for the artifact itself.
  const target = (current && openOf(current.id)) || null
  const targetEntry = current && entryAt(listingOf(current.id).entries, target)
  // What each folder shows once a rename typed in place ends: the user may have opened another file meanwhile (its blur submits).
  const shownNow = useRef({ openPaths, current: current?.id, target })
  useEffect(() => void (shownNow.current = { openPaths, current: current?.id, target }), [openPaths, current?.id, target])
  /** The open file: inside the folder, "" for a document or file at the top; null: a folder shows. */
  const file = !current ? null : current.type !== 'folder' ? '' : target && targetEntry?.type !== 'dir' && (targetEntry || files.get(artifactFileId(current.id, target))) ? target : null
  const fileKey = current && file !== null ? artifactFileId(current.id, file) : null
  // The history dialog belongs to one file: another artifact or file drops it.
  const [historyFor, setHistoryFor] = useState<string | null>(null)
  if (historyFor && historyFor !== fileKey) setHistoryFor(null)

  // Looking at the latest state for a moment counts as having seen it (clears the dot in the list).
  const unread = !!current && isUnread(current) && !current.writing
  const [seenId, seenAt] = [current?.id, current?.updatedAt]
  useEffect(() => {
    if (!unread || !seenId) return
    const timer = setTimeout(() => void client.seen(sessionId, seenId).catch(ignore), SEEN_DELAY)
    return () => clearTimeout(timer)
  }, [unread, sessionId, seenId, seenAt])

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

  const byId = (id: string) => sorted.find((a) => a.id === id)
  const dropEdits = (ids: (id: string) => boolean) => files.discard(files.unsaved().filter(ids))
  const remove = (id: string) => {
    dropEdits((file) => file.startsWith(`${id}/`))
    if (id === current.id) {
      setHeld(null)
      onSelect(null)
    }
    const deleted = client.delete(sessionId, id)
    // One the agent took away may be off main's list already.
    if (missing && id === held?.id) deleted.catch(ignore)
    else run(deleted)
  }
  /** The open folder opens on another of its files. */
  const closeFile = () => setOpenPaths(({ [current.id]: _closed, ...rest }) => rest)
  /** A file of a folder that is no longer there: its versions go, and the folder opens on another if it was open. */
  const forgetFile = (folder: AgentArtifact, file: string) => {
    dropEdits((id) => id === artifactFileId(folder.id, file))
    if (folder.id === current.id && file === target) closeFile()
    run(client.delete(sessionId, folder.id, file))
  }
  const currentComments = commentsOf(comments, current.id)
  const open = (artifactId: string, path: string) => {
    setOpenPaths((paths) => ({ ...paths, [artifactId]: path }))
    onSelect(artifactId)
  }
  /** A search hit: a file inside a folder opens in it, an artifact opens. */
  const openHit = (hit: FoundItem) => (hit.path !== undefined || byId(hit.id)?.type === 'folder' ? open(hit.id, hit.path ?? '') : onSelect(hit.id))
  /** A link to a file: another artifact opens here, a project file in Files. */
  const openLink = (href: string) => {
    const at = `${artifactsPath}/${current.path}${file ? `/${file}` : ''}`
    onFileLink({
      href,
      from: at.slice(0, at.lastIndexOf('/')),
      own: (path) => {
        const linked = sorted.find((a) => `${path}/`.startsWith(`${artifactsPath}/${a.path}/`))
        if (!linked) return false
        const inside = path.slice(`${artifactsPath}/${linked.path}/`.length)
        if (inside && !entryAt(listingOf(linked.id).entries, inside)) return false
        open(linked.id, inside)
        return true
      }
    })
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
  /** Closes the name field; the keyboard goes back to the row (under its new key once renamed), where the tree shows. */
  /** `elsewhere`: the field was left for another row or control, which keeps the keyboard. */
  const doneEditing = (row: string, elsewhere: boolean) => {
    setEditing(null)
    if (!elsewhere) focusWhenShown(rail.current, `[role="treeitem"][data-key="${CSS.escape(row)}"]`)
  }
  /** The artifact's display title; the file keeps its name. Cleared, it goes back to the document's own. */
  const renameArtifact = (a: AgentArtifact, fromMenu = true) => {
    const row = `a:${a.id}`
    setEditing({
      id: a.id,
      path: '',
      fromMenu,
      field: {
        key: `${a.id}:${nextEdit()}`,
        label: `Rename ${a.title}`,
        initial: a.title,
        validate: () => null,
        submit: async (title, elsewhere) => {
          await client.rename(sessionId, a.id, title)
          doneEditing(row, elsewhere)
        },
        onCancel: (elsewhere) => doneEditing(row, elsewhere)
      }
    })
  }
  /** A file or folder inside a folder artifact, renamed on disk in its own folder. */
  const renameEntry = (a: AgentArtifact, path: string, fromMenu = true) => {
    const entry = entryAt(listingOf(a.id).entries, path)
    if (!entry) return
    const name = baseName(path)
    const row = `f:${a.id}/${path}`
    setEditing({
      id: a.id,
      path,
      fromMenu,
      field: {
        key: `${a.id}/${path}:${nextEdit()}`,
        label: `Rename ${name}`,
        initial: name,
        select: nameSelection(name, entry.type === 'dir'),
        validate: (value) => entryNameError(value, name, entrySiblings(listingOf(a.id).entries ?? [], path)),
        submit: async (value, elsewhere) => {
          const key = artifactFileId(a.id, path)
          // What waits to be saved goes to the file it was typed in first.
          const waiting = files.unsaved().filter((id) => id === key || id.startsWith(`${key}/`))
          if (waiting.length) await files.saveAll(waiting).catch(ignore)
          const { file: to } = await client.renameEntry(sessionId, a.id, path, value)
          renameArtifactFiles(sessionId, a.id, path, to)
          // What the folder shows, picked or not, stays open under its new name.
          const now = shownNow.current
          const was = now.openPaths[a.id] ?? (a.id === now.current ? (now.target ?? undefined) : undefined)
          const open = was === undefined ? undefined : renamedPath(was, path, to)
          if (open !== undefined) {
            setOpenPaths((paths) => ({ ...paths, [a.id]: open }))
            setRenamedOpen((renamed) => ({ ...renamed, [a.id]: open }))
          }
          setHistoryFor((shown) => {
            const moved = shown?.startsWith(`${a.id}/`) && renamedPath(shown.slice(a.id.length + 1), path, to)
            return moved ? artifactFileId(a.id, moved) : shown
          })
          doneEditing(`f:${a.id}/${to}`, elsewhere)
        },
        onCancel: (elsewhere) => doneEditing(row, elsewhere)
      }
    })
  }
  /** Whether a file or folder inside a folder can be renamed now: not while the agent writes there, nor while it saves, nor once gone. */
  const canRenameEntry = (a: AgentArtifact, path: string) => {
    const entry = entryAt(listingOf(a.id).entries, path) as ArtifactEntry | undefined
    if (a.writing || !entry || entry.gone) return false
    const key = artifactFileId(a.id, path)
    return ![...files.store.get().values()].some((f) => f.saving && (f.id === key || f.id.startsWith(`${key}/`)))
  }
  /** F2 or Rename on a row of the tree: typed in that row. */
  const rename = (id: string, path?: string) => {
    const a = byId(id)
    if (!a) return
    if (!path) return renameArtifact(a, false)
    if (canRenameEntry(a, path)) renameEntry(a, path, false)
  }
  /** The tree's field: asked from a row, or from ⋯ while the tree is on screen (`covered`: a stacked page over it). */
  const editingOf = (covered: boolean) => (id: string, path: string) =>
    editing && (!editing.fromMenu || !covered) && editing.id === id && editing.path === path ? editing.field : null
  /** The header's: asked from ⋯ while the tree is not on screen (hidden, none, or under the page: `onBack`). */
  const headerEditing = (onBack?: () => void) =>
    editing?.fromMenu && (shape !== 'tree' || !!onBack) && editing.id === current.id && editing.path === (target ?? '') ? editing.field : null
  const listing = listingOf(current.id)
  // Where it is in the artifact.
  const above = target ? target.split('/').slice(0, -1) : []
  const filesIn = (folder: string): PathSegment['files'] =>
    (listing.entries ?? [])
      .filter((e) => e.path === (folder ? `${folder}/` : '') + baseName(e.path))
      .map((e) => ({ label: baseName(e.path), folder: e.type === 'dir', current: e.path === target, onSelect: () => open(current.id, e.path) }))
  /** The path in the header, its name typed in place when `editing` is given. */
  const pathWith = (editing: NameEditing | null): PathSegment[] =>
    !target
      ? [{ label: current.title, onSelect: () => renameArtifact(current), actionLabel: `Rename ${current.title}`, editing }]
      : [
          { label: current.title, files: filesIn('') },
          ...above.map((name, i) => ({ label: name, files: filesIn(above.slice(0, i + 1).join('/')) })),
          { label: baseName(target), editing }
        ]
  const attach = (a: AgentArtifact, inside: string) => {
    const ref = refFor(attached, a.id, inside || undefined)
    run(ref ? attachablesClient.attach(chatId, ref.id, false) : client.attach(chatId, a.id, inside || undefined))
  }
  /** The file at `inside` of an artifact ("" for a document or file at the top); null for a folder. */
  const fileAt = (a: AgentArtifact, inside: string): string | null =>
    a.type !== 'folder' ? '' : inside && entryAt(listingOf(a.id).entries, inside)?.type !== 'dir' ? inside : null
  // The entries of ⋯ and of a row's right-click menu. With a file or folder inside a folder, Copy path, Show in Finder and
  // Rename act on it (renamed on disk); Delete only on the folder, so it says so.
  const menuOf = (a: AgentArtifact, inside: string): PageMenuItem[][] => {
    const at = fileAt(a, inside)
    const isOpen = a.id === current.id && inside === (target ?? '')
    const abs = pathInFolder(artifactsDir, a.path)
    return [
      [{ icon: CopyIcon, label: 'Copy path', onSelect: () => run(navigator.clipboard.writeText(inside ? pathInFolder(abs, inside) : abs)) }],
      [
        ...(isOpen && appKeys.length ? [{ icon: KeyRoundIcon, label: 'Change key…', onSelect: () => setChangingKey(true) }] : []),
        ...(isOpen && !inside && app?.owner && !app.included && !app.repository && status?.installations
          ? [{ icon: Share2Icon, label: 'Share…', onSelect: () => setSharing({ app, open: true }) }]
          : []),
        // F2 renames from the list, where there is one.
        {
          icon: PencilIcon,
          label: 'Rename',
          keys: shape === 'single' || shape === 'hidden' ? undefined : 'f2',
          disabled: !!inside && !canRenameEntry(a, inside),
          onSelect: () => (inside ? renameEntry(a, inside) : renameArtifact(a))
        },
        ...(at !== null && hasVersions(at || a.path)
          ? [
              {
                icon: HistoryIcon,
                label: 'Version history…',
                onSelect: () => {
                  if (!isOpen) open(a.id, inside)
                  setHistoryFor(artifactFileId(a.id, at))
                }
              }
            ]
          : []),
        { icon: FolderOpenIcon, label: SHOW_IN_FOLDER, onSelect: () => run(client.reveal(sessionId, a.id, inside || undefined)) }
      ],
      [
        // Only its versions are left of it, for the edits in them that were never saved.
        ...(inside && (entryAt(listingOf(a.id).entries, inside) as ArtifactEntry | undefined)?.gone
          ? [{ icon: Trash2Icon, label: 'Delete versions', destructive: true, onSelect: () => forgetFile(a, inside) }]
          : []),
        { icon: Trash2Icon, label: inside ? 'Delete folder' : 'Delete', destructive: true, onSelect: () => setDeleting(a) }
      ]
    ]
  }
  /** A row's right-click menu: ⋯ with what the page adds to it ("Copy contents"), after Attach. */
  const rowMenu = (id: string, inside: string) => {
    const a = byId(id)
    if (!a) return null
    const at = fileAt(a, inside)
    const [paths, ...rest] = menuOf(a, inside)
    const copyContents = async (file: string) => {
      const key = artifactFileId(a.id, file)
      files.settle(key)
      const opened = files.get(key)
      const read = opened?.disk ? { kind: 'text' as const, text: opened.text } : await client.read(sessionId, a.id, file)
      if (read.kind !== 'text') throw new Error('This file is not text.')
      await navigator.clipboard.writeText(read.text)
    }
    return (
      <PageContextItems
        groups={[
          ...(refFor(attached, id, inside || undefined) ? [] : [[{ icon: PaperclipIcon, label: 'Attach to chat', onSelect: () => attach(a, inside) }]]),
          [...(at !== null && hasVersions(at || a.path) ? [{ icon: CopyIcon, label: 'Copy contents', onSelect: () => run(copyContents(at)) }] : []), ...paths],
          ...rest
        ]}
      />
    )
  }
  const header: PageHeaderProps = {
    path: pathWith(null),
    leading: shape === 'hidden' && <ShowListButton list="items" />,
    actions: appFolder && status && (
      <InstallAppButton key={current.id} sessionId={sessionId} chatId={chatId} artifact={current} status={status} app={app} onChanged={refresh} onError={setError} />
    ),
    attached: !!targetRef,
    onAttach: () => attach(current, target ?? ''),
    menu: menuOf(current, target ?? '')
  }
  let folderBody: ReactNode
  if (listing.error) folderBody = <p className="p-4 text-xs text-destructive">{listing.error}</p>
  else if (!listing.entries) folderBody = <Spinner className="m-auto" />
  // The whole pane: the app lays itself out.
  else if (!target && appFolder) folderBody = <AppPreview sessionId={sessionId} artifactId={current.id} version={current.updatedAt} />
  else {
    folderBody = (
      <div className="overflow-y-auto p-4">
        <FolderSummary name={target ? baseName(target) : current.title} entries={listing.entries} dir={target ?? undefined} />
      </div>
    )
  }
  /** What is open: a file on its page, else the folder or app under the same header. */
  const page = (onBack?: () => void) => (
    // A file that cannot be shown leaves the list usable: picking another file, or the agent's next write, tries again.
    <ErrorBoundary title="This file could not be shown" resetKey={`${current.id}:${target ?? ''}:${current.updatedAt}`}>
      {file !== null && fileKey ? (
        <ArtifactFilePage
          key={fileKey}
          sessionId={sessionId}
          chatId={chatId}
          artifact={current}
          file={file}
          path={`${artifactsPath}/${current.path}${file && `/${file}`}`}
          comments={currentComments}
          header={{ ...header, path: pathWith(headerEditing(onBack)), onBack }}
          error={error}
          history={historyFor === fileKey}
          onHistory={(shown) => setHistoryFor(shown ? fileKey : null)}
          onOpenFile={openLink}
          // Gone from the disk, its edits saved or dropped: what the folder opens on then, or another artifact.
          onClose={(asked) => {
            if (files.get(fileKey)?.deleted === false) return
            // With nothing asked, what is left may be a version of edits from before: kept, or deleted knowingly.
            if (file) return asked ? forgetFile(current, file) : closeFile()
            if (asked) remove(current.id)
            else setDeleting(current)
          }}
        />
      ) : (
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <FileHeader {...header} path={pathWith(headerEditing(onBack))} onBack={onBack} />
          {appFacts && <div className="truncate px-3 pb-2 text-xs text-muted-foreground tabular-nums">{appFacts}</div>}
          {error && <p className="border-b px-3 py-2 text-xs wrap-break-word text-destructive">{error}</p>}
          {folderBody}
        </div>
      )}
    </ErrorBoundary>
  )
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
  if (shape === 'tree' || shape === 'hidden') {
    content = (
      <ListDetail
        items={sorted}
        // The raw pick, not `current`: a stacked list's Back clears it to show the list again.
        selected={selected}
        onSelect={onSelect}
        error={error}
        listHidden={shape === 'hidden'}
        renderList={({ stacked }) => (
          <div ref={rail} className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-0.5 pt-2 pr-1.5 pb-1 pl-2">
              <ListSearch
                value={query}
                onChange={setQuery}
                placeholder="Search artifacts"
                onDown={() => rail.current?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus()}
                onEnter={() => found?.hits[0] && openHit(found.hits[0])}
              />
              {!stacked && <HideListButton list="items" />}
            </div>
            <ItemTree
              label="Artifacts"
              items={items}
              selected={current.id}
              openOf={openOf}
              listingOf={listingOf}
              marks={marks}
              drag={drag}
              menu={rowMenu}
              onSelect={onSelect}
              onOpen={open}
              onRename={rename}
              editingOf={editingOf(shape === 'hidden' || (stacked && !!selected))}
              found={found}
            />
          </div>
        )}
        renderDetail={(_, { onBack }) => page(onBack)}
      />
    )
  } else content = page()

  return (
    <>
      {content}
      {changingKey && preview && (
        <ChangeAppKeyDialog of={preview.source} holderId={preview.holder.id} defs={appKeys} open onOpenChange={setChangingKey} />
      )}
      {sharing && (
        <ShareAppDialog
          app={sharing.app}
          open={sharing.open}
          onOpenChange={(open) => setSharing({ ...sharing, open })}
          onFix={(prompt) => run(chatsClient.send(chatId, prompt, 'share_dialog'))}
        />
      )}
      <DeleteAgentArtifactDialog
        artifact={deleting}
        comments={deleting ? commentsOf(comments, deleting.id).length : 0}
        onClose={() => setDeleting(null)}
        onDelete={(a) => {
          setDeleting(null)
          remove(a.id)
        }}
      />
    </>
  )
}

let edits = 0
/** Tells one name field from the next. */
const nextEdit = () => ++edits

/**
 * Focuses what `selector` finds under `root` as soon as it is drawn there, for up to 2 s (a list waiting on main), unless
 * the user put the focus elsewhere meanwhile: only from nowhere (the body) or inside `root`.
 */
function focusWhenShown(root: Element | null, selector: string) {
  if (!root) return
  const found = () => {
    const element = root.querySelector<HTMLElement>(selector)
    if (!element) return false
    const now = document.activeElement
    if (!now || now === document.body || root.contains(now)) element.focus()
    return true
  }
  if (found()) return
  const observer = new MutationObserver(() => found() && stop())
  const timer = setTimeout(() => stop(), 2000)
  const stop = () => {
    observer.disconnect()
    clearTimeout(timer)
  }
  observer.observe(root, { childList: true, subtree: true })
}
