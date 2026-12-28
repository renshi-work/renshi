import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CopyIcon, EyeIcon, LockIcon, RotateCcwIcon, Undo2Icon } from 'lucide-react'
import type { AddedMedia, MediaToAdd, PageComment } from '../../shared'
import type { ChatId } from '../../../../shared/core/ids'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@renshi/design/components/resizable'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { Spinner } from '@renshi/design/components/spinner'
import { useElementWidth } from '@/hooks/use-element-width'
import { errorMessage } from '@/lib/errors'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { anchorLabel, fileExtension, formatSize } from '../../shared'
import { CodeView } from './CodeView'
import { commentsLayout } from './comments-layout'
import { CommentsPanel, shownComments } from './CommentsPanel'
import { CommentThread } from './CommentThread'
import { CompareView } from './CompareView'
import { DocumentView } from './DocumentView'
import { FileHeader } from './FileHeader'
import { keptView } from './kept-views'
import { MediaView } from './MediaView'
import { NotText } from './NotText'
import { isEditable, type OpenFile, type OpenFiles } from './open-files'
import { SaveChip } from './SaveChip'
import { registerSaveHost } from './save-host'
import { StateStrip } from './StateStrip'
import { StatusBar } from './StatusBar'
import { stripOf, type StripAction } from './strip'
import { TableView } from './TableView'
import { askToSave } from './unsaved-question'
import type { OpenElsewhere, PageComments, PageHeaderProps, Passage, ShownVersion } from './types'
import { useSteadyText } from './use-steady-text'
import { useCommentsPanel } from './use-comments-panel'
import { TEXT_MIN, useCommentsSize } from './use-comments-size'
import { useThreads } from './use-threads'
import type { ViewHandle } from './view-props'
import { fileView, isTextView, nameOf } from './views'

export interface FilePageProps {
  /** The tab's open files (`keptOpenFiles`): the text, its edits and its saves. */
  files: OpenFiles
  /** This one among them. */
  id: string
  /** Its path or name: the type and the language come from it. */
  path: string
  mimeType?: string
  /** A line to show, once per object: a table or a page then shows its source. */
  goTo?: { line: number }
  /** The caret goes in the text as it shows (a file just made). */
  focusText?: boolean
  /** Null: the page without a header (a dialog that has its own). */
  header: PageHeaderProps | null
  /** What the strip calls it. */
  noun?: 'file' | 'document'
  /** Where the window loads a picture, a PDF, a video or a sound from. Another address is another file, or a newer one. */
  mediaUrl: string
  /** A picture was clicked: it opens in full. */
  onOpenImage?: () => void
  /** Where a document's own pictures, videos and sounds load from, "" to refuse (`documentMediaSrc`). */
  documentMedia: (src: string) => string
  /** Changes when the files beside a document may have: the missing ones are tried again. */
  mediaVersion?: string | number
  /** Copies a picture, video or sound beside the document, for what is pasted, dropped or saved from the web. Left out: nothing is added. */
  addMedia?: (media: MediaToAdd) => Promise<AddedMedia>
  /** A link of a document to another file was clicked (`linkedPaths`); left out, they lead nowhere. */
  onOpenFile?: (href: string) => void
  /** Left out: no comments here. */
  comments?: PageComments
  /** Left out: no "Add to chat" over a selection. */
  onAddToChat?: (passage: Passage) => void
  elsewhere: OpenElsewhere
  /** "Close" on a deleted file, once its unsaved edits are saved or dropped (`asked`: it had some). */
  onClose?: (asked: boolean) => void
  /** What `askToSave` calls the tab's files: "Close" asks about the edits it would drop. */
  filesKey?: string
  version?: ShownVersion | null
  /** An action of the tab failed. */
  error?: string
  /** Under the page: facts about the file. */
  footer?: ReactNode
  /**
   * Set, the tab lets nothing change here (no edit, no media added, no save), and this is why, said after the name
   * ("Read-only until the first message"): one prop is both the switch and the reason.
   */
  readOnly?: string
}

/** A markdown or CSV file showing its source, remembered by type until Renshi quits. */
const sourceShown = { markdown: false, csv: false }

/** The lines asked for and shown already (`goTo`): the file opened again stays where it was left. */
const linesShown = new WeakSet<object>()

/**
 * One open file, whatever tab it is in: its header, the strip of its state, its text or preview by type, the comments.
 * Everything that differs between tabs comes through the props; the text and what happens to it is `open-files.ts`.
 * Give it a `key` that names the file.
 */
export function FilePage(props: FilePageProps) {
  const view = fileView(props.path, props.mimeType)
  const { header, error, footer } = props
  if (isTextView(view)) return <TextPage {...props} />
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {header && <FileHeader {...header} status={props.readOnly && <ReadOnlyBadge why={props.readOnly} />} />}
      {error && <ErrorLine>{error}</ErrorLine>}
      <MediaView key={props.mediaUrl} view={view as Exclude<typeof view, 'markdown' | 'csv' | 'text'>} name={nameOf(props.path)} src={props.mediaUrl} onOpenImage={props.onOpenImage} elsewhere={props.elsewhere} />
      {footer}
    </div>
  )
}

const ErrorLine = ({ children }: { children: string }) => (
  <p role="alert" className="shrink-0 px-4 py-2 text-xs wrap-break-word text-destructive">
    {children}
  </p>
)

/** The tab's reason the file is read-only, after its name in place of the Save chip. */
const ReadOnlyBadge = ({ why }: { why: string }) => (
  <Badge variant="outline">
    <LockIcon data-icon="inline-start" />
    {why}
  </Badge>
)

function TextPage(props: FilePageProps) {
  const { files, id } = props
  useEffect(() => files.open(id), [files, id])
  const file = useStore(files.store, (all) => all.get(id))
  if (file?.disk) return <ReadPage {...props} file={file} />
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {props.header && <FileHeader {...props.header} status={props.readOnly && <ReadOnlyBadge why={props.readOnly} />} />}
      {file?.error ? <ErrorLine>{file.error.message}</ErrorLine> : <Spinner className="m-auto" />}
      {props.footer}
    </div>
  )
}

/** Indented when it parses, as it came otherwise: a read-only JSON file is for reading. */
function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

function ReadPage({ files, id, path, mimeType, goTo, focusText, header, noun = 'file', documentMedia, mediaVersion = '', addMedia, onOpenFile, comments, onAddToChat, elsewhere, onClose, filesKey = '', version, error: tabError, footer, readOnly, file }: FilePageProps & { file: OpenFile }) {
  const name = nameOf(path)
  const view = fileView(path, mimeType)
  const { saving } = files
  const disk = file.disk!
  const text = disk.kind === 'text'
  const partial = disk.kind === 'too-large' && disk.text !== undefined
  // A table or a page needs the whole file.
  const other = text && (view === 'markdown' || view === 'csv') ? view : null
  const [inSource, setInSource] = useState(() => other !== null && sourceShown[other])
  const source = !other || inSource
  const toggleSource = () => {
    if (!other) return
    // What was typed in the page is in the source, and the other way round.
    files.settle(id)
    sourceShown[other] = !inSource
    setInSource(!inSource)
  }

  const [failed, setFailed] = useState('')
  const run = (action: Promise<unknown>) => {
    setFailed('')
    void action.catch((err) => setFailed(errorMessage(err)))
  }
  const save = useCallback(() => void files.save(id), [files, id])
  useEffect(() => (saving === 'manual' && !readOnly ? registerSaveHost(save) : undefined), [saving, readOnly, save])

  // ---- the editor ----------------------------------------------------------------------------

  const [handle, setHandle] = useState<ViewHandle | null>(null)
  const pane = useRef<HTMLDivElement>(null)
  useSteadyText(pane, handle)
  /** The next text from outside is shown where it changed. */
  const shows = useRef(false)
  const showsChange = useCallback(() => {
    const now = shows.current
    shows.current = false
    return now
  }, [])
  const textNow = useCallback(() => {
    files.settle(id)
    return files.get(id)?.text ?? ''
  }, [files, id])
  const keep = useCallback(<T,>(kind: 'code' | 'document') => keptView<T>(files, id, kind), [files, id])

  /** What the next editor does as it is there. */
  const next = useRef<{ focus?: boolean; discard?: boolean }>(focusText ? { focus: true } : {})
  const onHandle = useCallback(
    (ready: ViewHandle | null) => {
      setHandle(ready)
      if (!ready) return
      const { focus, discard: dropped } = next.current
      next.current = {}
      const disk = files.get(id)?.disk
      if (dropped && disk?.kind === 'text') ready.replaceText(disk.text)
      if (focus) ready.focus()
    },
    [files, id]
  )
  useEffect(() => {
    if (!goTo || linesShown.has(goTo)) return
    if (!source) {
      files.settle(id)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the request comes from outside; the source's editor then takes it
      setInSource(true)
    } else if (handle?.showLine) {
      linesShown.add(goTo)
      handle.showLine(goTo.line)
    }
  }, [goTo, source, handle, files, id])
  /** A choice was made outside the text: typing goes on in it. */
  const goOn = () => (handle ? handle.focus() : void (next.current.focus = true))
  /** "Discard changes", as an edit: undo brings them back. A table, or a page whose front matter was edited, does it in its source. */
  const discard = () => {
    files.settle(id)
    discarded.current = true
    if (disk.kind !== 'text' || handle?.replaceText(disk.text)) return
    next.current = { discard: true, focus: true }
    setInSource(true)
  }
  const discarded = useRef(false)
  /** The ⋯ menu closed: the text takes the focus after Discard. */
  const onMenuClosed = () => {
    if (!discarded.current) return false
    discarded.current = false
    goOn()
    return true
  }

  // ---- the state ----------------------------------------------------------------------------

  const [comparing, setComparing] = useState(false)
  /** Where Compare puts its "1 of 3", in the strip. */
  const [compareSlot, setCompareSlot] = useState<HTMLElement | null>(null)
  /** Where a document says what it could not add or left on the web, under the strip. */
  const [mediaSlot, setMediaSlot] = useState<HTMLElement | null>(null)
  const { theirs } = file
  const compared = comparing && theirs?.disk.kind === 'text' && text && !file.writing ? { base: disk.text, theirs: theirs.disk.text, by: theirs.by, at: theirs.at } : null
  if (comparing && !theirs) setComparing(false)
  const strip = version ? null : stripOf(file, { noun, comparing: !!compared })
  const open = elsewhere.inEditor ?? elsewhere.inDefaultApp ?? elsewhere.reveal
  const openLabel = elsewhere.inEditor ? 'Open in editor' : elsewhere.inDefaultApp ? 'Open in default app' : SHOW_IN_FOLDER
  const shownStrip = strip && {
    ...strip,
    actions: strip.actions.filter((a) => (a.id !== 'open' || open) && (a.id !== 'close' || onClose) && (a.id !== 'compare' || theirs?.disk.kind === 'text')).map((a) => (a.id === 'open' ? { ...a, label: openLabel } : a))
  }
  const closeDeleted = async () => {
    const ids = files.unsaved().filter((unsaved) => unsaved === id)
    if (await askToSave([{ key: filesKey, files, ids }])) onClose?.(ids.length > 0)
  }
  const act = (action: StripAction) => {
    if (action !== 'compare' && action !== 'close' && action !== 'open') goOn()
    switch (action) {
      case 'keep-both':
        shows.current = true
        return files.keepBoth(id)
      case 'keep-mine':
        return files.keepMine(id)
      case 'use-theirs':
        return files.useTheirs(id)
      case 'compare':
        files.settle(id)
        return setComparing(true)
      case 'end-compare':
        return setComparing(false)
      case 'try-again':
        return save()
      case 'save-again':
        return void files.saveAgain(id)
      case 'close':
        return run(closeDeleted())
      case 'open':
        return open?.()
    }
  }

  // ---- the comments -------------------------------------------------------------------------

  const panel = useCommentsPanel()
  const takesComments = comments && text && !version
  const showComments = !!takesComments && panel.shown && !compared
  const threads = useThreads({ files, id, comments: takesComments ? comments : undefined, saved: !file.dirty })
  const isLine = (c: Pick<PageComment, 'anchor'>) => c.anchor.type === 'line'
  const thread = (c: PageComment) => (
    <CommentThread
      comment={c}
      quote={anchorLabel({ anchor: threads.anchorOf(c) }, name)}
      mono={isLine(c)}
      onEdit={(body) => run(comments!.update(c.id, { body }))}
      onDelete={() => {
        if (threads.open === c.id) threads.close()
        run(comments!.remove(c.id))
      }}
      onReply={(body) => run(comments!.reply(c.id, body))}
      onResolve={() => run(comments!.update(c.id, { status: 'resolved' }))}
      onReopen={() => run(comments!.update(c.id, { status: c.sentIn ? 'sent' : 'open' }))}
      onAddToChat={
        comments!.attach &&
        (() => {
          if (threads.open === c.id) threads.close()
          run(comments!.attach!())
        })
      }
    />
  )
  const pick = (c: PageComment) => {
    // A comment this view cannot show (a table has no lines) is shown where it was made.
    const here = threads.marks.comments.length > 0 && threads.orderOf(c.id) !== null
    if (!here && other && isLine(c) !== source) toggleSource()
    threads.locate(c.id)
  }
  const openThread = threads.open && threads.open !== 'draft' ? comments?.list.find((c) => c.id === threads.open) : undefined
  const { places, open: openId } = threads
  const anchor = useMemo(
    () => places && { current: { contextElement: places.context, getBoundingClientRect: () => (openId && places.rect(openId)) || new DOMRect() } },
    [places, openId]
  )
  // Beside the text or under it, never over it; under it, an empty list is a short block with no edge to drag.
  const [resolvedOnly, setResolvedOnly] = useState(false)
  const paneWidth = useElementWidth(pane)
  const layout = commentsLayout(paneWidth, shownComments(threads.ordered, resolvedOnly).length > 0)
  const beside = layout === 'beside'
  const commentsSize = useCommentsSize(beside)
  const commentsPanel = (
    <CommentsPanel comments={threads.ordered} active={threads.open ?? threads.flash} renderThread={thread} onPick={pick} resolvedOnly={resolvedOnly} onResolvedOnly={setResolvedOnly} topLine={layout !== 'under'} short={layout === 'under-empty'} />
  )
  const add = (body: string, chat?: ChatId | null) => {
    const { draft } = threads
    if (!draft || !comments) return
    threads.close()
    run(comments.add(draft, body, chat))
  }

  // ---- the text -----------------------------------------------------------------------------

  const findSlot = (bar: ReactNode) => <div className="pointer-events-none absolute inset-0 z-20">{bar}</div>
  const pretty = saving === 'never' && fileExtension(name) === 'json'
  const shownText = useMemo(() => (version ? version.text : pretty ? prettyJson(file.text) : file.text), [version, pretty, file.text])
  const locked = !!version || !!readOnly || !isEditable(file, saving)
  const viewProps = {
    name,
    text: shownText,
    revision: version ? `version ${version.id}` : `${file.revision}`,
    readOnly: locked,
    textNow: version ? () => version.text : textNow,
    keep: version ? undefined : keep,
    showsChange,
    onHandle,
    onEdit: (edited: string | (() => string)) => files.edit(id, edited),
    marks: threads.marks,
    onComment: takesComments ? threads.start : undefined,
    onAddToChat: version ? undefined : onAddToChat,
    judges: !!takesComments,
    findSlot
  }
  const body = compared ? (
    <CompareView name={name} base={compared.base} theirs={compared.theirs} mine={file.text} by={compared.by} at={compared.at} slot={compareSlot} onUseTheirs={() => act('use-theirs')} onKeepMine={() => act('keep-mine')} />
  ) : !text && !partial ? (
    <NotText name={name} elsewhere={elsewhere}>
      {disk.kind === 'missing' ? `This ${noun} is no longer there` : `Not a text file · ${formatSize(disk.size)}`}
    </NotText>
  ) : other === 'markdown' && !source ? (
    <DocumentView {...viewProps} key={version ? 'version' : 'file'} imageSrc={documentMedia} mediaVersion={`${mediaVersion} ${!!file.writing}`} addMedia={locked ? undefined : addMedia} mediaSlot={mediaSlot} linkAuthor="agent" onOpenFile={onOpenFile} />
  ) : other === 'csv' && !source ? (
    <TableView name={name} text={shownText} findSlot={findSlot} />
  ) : (
    <CodeView {...viewProps} key={version ? 'version' : 'file'} />
  )

  const copyContents = () => {
    files.settle(id)
    run(navigator.clipboard.writeText(files.get(id)?.text ?? file.text))
  }
  const [first = [], ...rest] = header?.menu ?? []
  const own = [
    { icon: CopyIcon, label: 'Copy contents', onSelect: copyContents },
    ...(saving === 'manual' && file.dirty && !file.theirs && !file.deleted && !locked ? [{ icon: Undo2Icon, label: 'Discard changes', onSelect: discard }] : [])
  ]
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {header && (
        <FileHeader
          {...header}
          menu={text ? [[...own, ...first], ...rest] : header.menu}
          onMenuClosed={onMenuClosed}
          status={readOnly ? <ReadOnlyBadge why={readOnly} /> : saving === 'manual' && text && <SaveChip file={file} onSave={() => (save(), goOn())} />}
          source={other && !compared ? { shown: source, onToggle: toggleSource } : undefined}
          comments={takesComments ? { open: comments.list.filter((c) => c.status !== 'resolved').length, shown: panel.shown, onToggle: panel.toggle } : undefined}
        />
      )}
      {version && (
        <StatusBar
          icon={<EyeIcon />}
          actions={
            <>
              <Button variant="outline" size="xs" onClick={version.onRestore}>
                <RotateCcwIcon data-icon="inline-start" />
                Restore this version
              </Button>
              <Button variant="ghost" size="xs" onClick={version.onBack}>
                Back to current
              </Button>
            </>
          }
        >
          Viewing {version.label} · read-only
        </StatusBar>
      )}
      {shownStrip && (
        <StateStrip strip={shownStrip} busy={file.saving} onAction={act}>
          {compared && <span ref={setCompareSlot} className="flex items-center" />}
        </StateStrip>
      )}
      {addMedia && other === 'markdown' && <div ref={setMediaSlot} className={cn('shrink-0', shownStrip && 'not-empty:-mt-px')} />}
      {(failed || tabError || file.error?.doing === 'read') && <ErrorLine>{failed || tabError || file.error!.message}</ErrorLine>}
      <div ref={pane} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* One group whether the panel shows or not, so opening it or crossing the width never mounts the text again. */}
        <ResizablePanelGroup orientation={beside ? 'horizontal' : 'vertical'} className="min-h-0 min-w-0 flex-1" onLayoutChanged={commentsSize.onLayoutChanged}>
          {/* A container, so the page's margins follow the text's width, not the window's. */}
          <ResizablePanel id="text" minSize={showComments && beside ? TEXT_MIN : undefined} className="@container relative flex min-h-0 min-w-0">
            {body}
          </ResizablePanel>
          {showComments && layout !== 'under-empty' && (
            <>
              <ResizableHandle aria-label="Resize the comments" onDoubleClick={commentsSize.reset} />
              <ResizablePanel key={layout} id={`comments-${layout}`} {...commentsSize.panel} className="flex min-h-0 min-w-0">
                {commentsPanel}
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
        {showComments && layout === 'under-empty' && <div className="flex h-32 shrink-0">{commentsPanel}</div>}
      </div>
      {anchor && (
        <Popover open={!!openId && (openId === 'draft' ? !!threads.draft : !!openThread)} onOpenChange={(next) => !next && threads.close()}>
          <PopoverAnchor virtualRef={anchor} className="hidden" />
          <PopoverContent side="bottom" align="start" sideOffset={6} updatePositionStrategy="always" padding="none" className="w-80">
            {openId === 'draft' && threads.draft ? (
              <CommentThread quote={anchorLabel({ anchor: threads.draft }, name)} mono={threads.draft.type === 'line'} onSave={add} onCancel={threads.close} />
            ) : (
              openThread && thread(openThread)
            )}
          </PopoverContent>
        </Popover>
      )}
      {footer}
    </div>
  )
}
