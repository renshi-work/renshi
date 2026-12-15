import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import type { Node as PmNode } from '@tiptap/pm/model'
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Transaction } from '@tiptap/pm/state'
import { EyeIcon, HistoryIcon, LockIcon, RotateCcwIcon } from 'lucide-react'
import type { AgentArtifact, ArtifactComment, ArtifactVersion, CommentAnchor } from '../shared'
import type { ChatId } from '../../../shared/core/ids'
import { Button } from '@renshi/design/components/button'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { Spinner } from '@renshi/design/components/spinner'
import { ArtifactCommentThread } from './ArtifactCommentThread'
import { ArtifactCommentsPanel } from './ArtifactCommentsPanel'
import { ArtifactStatusBar } from './ArtifactStatusBar'
import { anchorLabel, artifactMediaSrc, isUnread } from './lib'
import { useChatTargets } from '@/chat/chat-targets'
import { useOpenInBrowser } from '@/workspace/open-in-browser'
import {
  CommentHighlights,
  commentAt,
  followPassages,
  loadWithoutHistory,
  quoteAnchor,
  resolveTextAnchor,
  setCommentHighlights,
  type CommentHighlight,
  type TextAnchor
} from './artifact-editor'
import { useFind } from '../../find/renderer'
import { NoteEditor, REPLACE_META, docText, editorFindTarget, joinFrontMatter, openedMarkdown, retryMedia, splitFrontMatter, type MarkdownSource } from '@/editor'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { agentArtifactsClient as client } from './client'
import { ignore } from '@/lib/report'

const SAVE_DELAY = 600
const SEEN_DELAY = 2000
/** How long a passage picked in the side panel stays lit. */
const FLASH_MS = 1500
const EDITOR_EXTENSIONS = [CommentHighlights]
/** Document states around replacements kept for their comments' anchors (an undo puts back exactly the old ones). */
const SNAPSHOTS = 100

const sameAnchor = (a: CommentAnchor, b: CommentAnchor) =>
  a.type === 'text' && b.type === 'text' ? a.quote === b.quote && a.prefix === b.prefix && a.suffix === b.suffix : a.type === b.type

/** A version to show read-only or to put back (from the header's Version history); `n` repeats a request. */
export interface VersionRequest {
  version: ArtifactVersion
  action: 'view' | 'restore'
  n: number
}

interface Loaded {
  body: string
  /** The artifact's `updatedAt` when this was read: anything newer from the agent is reloaded. */
  updatedAt: number
}

interface Draft {
  from: number
  to: number
  anchor: CommentAnchor
}

/**
 * A markdown file of an agent artifact as a Notes page: the same editor, editable, saved back as
 * markdown after a real edit, its other blocks and its front matter as they were. Reloads when the agent writes and keeps
 * the user's text as a version on a conflict. Comments highlight their passage; one thread at a time
 * opens in a popover at its passage, and the side panel lists them all. The page never makes room
 * for them.
 */
export function ArtifactDocument({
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
  /** "" for a document, the file's path inside a folder otherwise. */
  file: string
  /** The comments on this file. */
  comments: ArtifactComment[]
  /** The Comments side panel is open. */
  showComments: boolean
  versionRequest?: VersionRequest | null
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState('')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [conflict, setConflict] = useState(false)
  const [viewing, setViewing] = useState<ArtifactVersion | null>(null)
  /** The thread open in the popover: a comment id, or 'draft'. */
  const [open, setOpen] = useState<string | null>(null)
  /** A passage picked in the side panel, lit for a moment. */
  const [flash, setFlash] = useState<string | null>(null)
  /** Rendered again after every edit: the passages moved. */
  const [, edited] = useReducer((n: number) => n + 1, 0)
  const frontMatter = useRef('')
  const mtime = useRef(0)
  const dirty = useRef(false)
  /** The body as last read or saved: nothing is written when the document still says the same. */
  const baseline = useRef('')
  /** The body the editor was last given, which a save changes only where the document was edited. */
  const source = useRef<MarkdownSource | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const reportedOutdated = useRef(new Map<string, boolean>())
  /** Anchors moved by a replacement in this page, until the comments from main carry them. */
  const [moved, setMoved] = useState<ReadonlyMap<string, TextAnchor>>(new Map())
  const snapshots = useRef<{ doc: PmNode; anchors: Map<string, TextAnchor> }[]>([])

  // ---- find and replace ------------------------------------------------------------------

  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const findTarget = useMemo(() => (editor ? editorFindTarget(editor, () => scroller) : null), [editor, scroller])
  const find = useFind({ target: findTarget, scroller, replace: artifact.writing || viewing ? 'disabled' : 'enabled' })

  // ---- reading and writing ---------------------------------------------------------------

  const read = useCallback(async () => {
    const t = await client.readText(sessionId, artifact.id, file)
    const parts = splitFrontMatter(t.text)
    frontMatter.current = parts.frontMatter
    mtime.current = t.mtime
    baseline.current = parts.body
    return parts.body
  }, [sessionId, artifact.id, file])

  useEffect(() => {
    let cancelled = false
    read().then(
      (body) => !cancelled && setLoaded({ body, updatedAt: artifact.updatedAt }),
      (err) => !cancelled && setError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
    // Only the first read: later states arrive through the reload effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read])

  // The agent's writes and versions are not undoable steps: the history starts over with them (older steps would be
  // replayed on text they were not made for), and so do the states kept for the comments' anchors.
  const showBody = useCallback(
    (body: string) => {
      if (!editor) return
      loadWithoutHistory(editor, body)
      source.current = openedMarkdown(editor, body)
      snapshots.current = []
    },
    [editor]
  )

  const onReady = useCallback((ready: Editor) => {
    source.current = openedMarkdown(ready, baseline.current)
    setEditor(ready)
  }, [])

  /** Writes the user's edits now; returns the result, or undefined when there was nothing to save. */
  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    if (!editor || !source.current || !dirty.current || viewing) return undefined
    dirty.current = false
    try {
      const body = source.current.save(editor.state.doc)
      if (body === baseline.current) return undefined
      const result = await client.writeText(sessionId, artifact.id, file, joinFrontMatter(frontMatter.current, body), mtime.current)
      mtime.current = result.mtime
      baseline.current = body
      return result
    } catch (err) {
      setError(errorMessage(err))
      dirty.current = true
      return undefined
    }
  }, [editor, viewing, sessionId, artifact.id, file])

  // Save on unmount too.
  useEffect(() => () => void flush(), [flush])

  const onChange = useCallback(() => {
    dirty.current = true
    setError('')
    edited()
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), SAVE_DELAY)
  }, [flush])

  // Looking at the latest state for a moment counts as having seen it (clears the dot in the list).
  const unread = isUnread(artifact)
  useEffect(() => {
    if (!unread || !loaded || viewing) return
    const t = setTimeout(() => void client.seen(sessionId, artifact.id).catch(ignore), SEEN_DELAY)
    return () => clearTimeout(t)
  }, [unread, loaded, viewing, sessionId, artifact.id, artifact.updatedAt])

  // ---- reloading when the agent writes -------------------------------------------------------

  useEffect(() => {
    if (!editor || !loaded || viewing) return
    if (artifact.updatedBy !== 'agent' || artifact.updatedAt <= loaded.updatedAt) return
    let cancelled = false
    void (async () => {
      const result = await flush()
      const body = await read()
      if (cancelled) return
      showBody(body)
      setLoaded({ body, updatedAt: artifact.updatedAt })
      if (result?.conflict) setConflict(true)
    })().catch((err) => !cancelled && setError(errorMessage(err)))
    return () => {
      cancelled = true
    }
  }, [editor, loaded, viewing, artifact.updatedAt, artifact.updatedBy, flush, read, showBody])

  // A picture missing when the page was drawn may have come with the agent's next write.
  useEffect(() => {
    if (editor && loaded && !artifact.writing) retryMedia(editor)
  }, [editor, loaded, artifact.updatedAt, artifact.writing])

  // ---- versions ----------------------------------------------------------------------------

  const viewVersion = useCallback(
    async (version: ArtifactVersion) => {
      await flush()
      const text = await client.version(sessionId, artifact.id, file, version.id)
      showBody(splitFrontMatter(text).body)
      setViewing(version)
      setDraft(null)
      setOpen(null)
    },
    [flush, sessionId, artifact.id, file, showBody]
  )

  const backToCurrent = useCallback(async () => {
    const body = await read()
    showBody(body)
    setLoaded({ body, updatedAt: artifact.updatedAt })
    setViewing(null)
  }, [read, showBody, artifact.updatedAt])

  const restore = useCallback(
    async (version: ArtifactVersion) => {
      const t = await client.restore(sessionId, artifact.id, file, version.id)
      const parts = splitFrontMatter(t.text)
      frontMatter.current = parts.frontMatter
      mtime.current = t.mtime
      baseline.current = parts.body
      showBody(parts.body)
      setLoaded({ body: parts.body, updatedAt: Math.max(artifact.updatedAt, t.mtime) })
      setViewing(null)
      setConflict(false)
    },
    [sessionId, artifact.id, file, showBody, artifact.updatedAt]
  )

  const restoreMine = useCallback(async () => {
    const versions = await client.versions(sessionId, artifact.id, file)
    const mine = versions.findLast((v) => v.author === 'user')
    if (mine) await restore(mine)
    else setConflict(false)
  }, [sessionId, artifact.id, file, restore])

  const run = (action: Promise<unknown>) => void action.catch((err) => setError(errorMessage(err)))

  // The request this page was mounted with is an old one (the panel keeps the last request while the
  // page remounts on a layout change): only requests made after that are carried out.
  const handledRequest = useRef(versionRequest)
  useEffect(() => {
    if (!versionRequest || versionRequest === handledRequest.current) return
    handledRequest.current = versionRequest
    const { version, action } = versionRequest
    run(Promise.resolve().then(() => (action === 'view' ? viewVersion(version) : restore(version))))
    // Only when a new request comes in, not when the callbacks are recreated.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versionRequest])

  // ---- comments ----------------------------------------------------------------------------

  const anchorOf = useCallback((c: ArtifactComment) => moved.get(c.id) ?? c.anchor, [moved])
  const latest = useRef({ comments, moved })
  useEffect(() => {
    latest.current = { comments, moved }
  })
  // A replacement keeps a comment on its passage, which now says something else; its undo / redo puts back the
  // anchor of that state. The new anchors go to main (the thread, its replies and status are unchanged).
  useEffect(() => {
    if (!editor) return
    const follow = ({ transaction: tr }: { transaction: Transaction }) => {
      if (!tr.docChanged) return
      const replacing = !!tr.getMeta(REPLACE_META)
      if (!replacing && !isHistoryTransaction(tr)) return
      const live = latest.current.comments.filter((c) => c.anchor.type === 'text' && c.status !== 'resolved')
      const before = docText(tr.before)
      const anchors = new Map<string, TextAnchor>()
      const ranges = new Map<string, { from: number; to: number }>()
      for (const c of live) {
        const anchor = (latest.current.moved.get(c.id) ?? c.anchor) as TextAnchor
        const range = resolveTextAnchor(before, anchor)
        if (!range) continue
        anchors.set(c.id, anchor)
        ranges.set(c.id, range)
      }
      // Back to a state seen around a replacement (undo / redo): exactly the anchors it had.
      const snapshot = replacing ? undefined : snapshots.current.findLast((s) => s.doc.eq(tr.doc))
      const next = new Map([...followPassages(tr, ranges), ...(snapshot?.anchors ?? [])])
      if (replacing) {
        snapshots.current.push({ doc: tr.before, anchors }, { doc: tr.doc, anchors: new Map([...anchors, ...next]) })
        snapshots.current = snapshots.current.slice(-SNAPSHOTS)
      }
      const changed = [...next].filter(([id, anchor]) => {
        const c = live.find((l) => l.id === id)
        return c && !sameAnchor(anchor, latest.current.moved.get(id) ?? c.anchor)
      })
      if (changed.length === 0) return
      setMoved((prev) => new Map([...prev, ...changed]))
      for (const [id, anchor] of changed) void client.updateComment(sessionId, id, { anchor }).catch(() => {})
    }
    editor.on('transaction', follow)
    return () => void editor.off('transaction', follow)
  }, [editor, sessionId])
  // Main has the moved anchors now: its comments are the truth again.
  const [seenComments, setSeenComments] = useState(comments)
  if (comments !== seenComments) {
    setSeenComments(comments)
    if (moved.size > 0) {
      const pending = new Map([...moved].filter(([id, anchor]) => {
        const c = comments.find((x) => x.id === id)
        return c && !sameAnchor(c.anchor, anchor)
      }))
      if (pending.size !== moved.size) setMoved(pending)
    }
  }

  const startComment = useCallback((ed: Editor) => {
    const { from, to } = ed.state.selection
    if (from === to) return
    setDraft({ from, to, anchor: quoteAnchor(ed.state.doc, from, to) })
    setOpen('draft')
    // The highlight takes over from the selection, and the bubble menu goes with it.
    ed.commands.setTextSelection(to)
  }, [])

  /** Closes the popover; an unsaved draft is dropped with it. */
  const close = useCallback(() => {
    setOpen(null)
    setDraft(null)
  }, [])

  // Clicking a highlighted passage opens its thread; clicking elsewhere in the page closes the one open.
  useEffect(() => {
    if (!editor) return
    const dom = editor.view.dom
    const onClick = (e: MouseEvent) => {
      // Ctrl/⌘-click on a link opens it in Renshi's browser (NoteLinkCard), commented or not.
      if ((e.ctrlKey || e.metaKey) && (e.target as Element).closest('a')?.querySelector('.note-link')) return
      const id = commentAt(editor.view, e.target as Element)
      if (id) setOpen(id)
      else close()
    }
    dom.addEventListener('click', onClick)
    return () => dom.removeEventListener('click', onClick)
  }, [editor, close])

  // On a commented link the thread wins the plain click; its card and Ctrl/⌘-click still open the link.
  const claimsClick = useCallback((target: Element) => !!editor && !!commentAt(editor.view, target), [editor])
  const openInBrowser = useOpenInBrowser()

  // A thread picked in the side panel: its passage scrolls into view and lights up for a moment.
  const locate = useCallback((id: string) => {
    setOpen(null)
    setFlash(id)
  }, [])
  useEffect(() => {
    if (!editor || !flash) return
    editor.view.dom.querySelector(`[data-comment="${flash}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const t = setTimeout(() => setFlash(null), FLASH_MS)
    return () => clearTimeout(t)
  }, [editor, flash])

  // Where every passage is now (null when its text is gone), found again in each state of the document.
  const doc = loaded ? editor?.state.doc : undefined
  const ranges = useMemo(() => {
    const map = new Map<string, { from: number; to: number } | null>()
    if (!doc) return map
    const dt = docText(doc)
    for (const c of comments) {
      const anchor = anchorOf(c)
      map.set(c.id, anchor.type === 'text' ? resolveTextAnchor(dt, anchor) : null)
    }
    if (draft) map.set('draft', draft.anchor.type === 'text' ? (resolveTextAnchor(dt, draft.anchor) ?? draft) : draft)
    return map
  }, [doc, comments, draft, anchorOf])

  // The highlights in the page (resolved threads only while picked), and a word to main when a passage is gone or back.
  useLayoutEffect(() => {
    if (!editor || !loaded) return
    const highlights: CommentHighlight[] = []
    for (const c of comments) {
      const range = ranges.get(c.id) ?? null
      if (c.anchor.type === 'text' && c.status !== 'resolved') {
        const outdated = !range
        if (outdated !== !!c.outdated && reportedOutdated.current.get(c.id) !== outdated) {
          reportedOutdated.current.set(c.id, outdated)
          void client.updateComment(sessionId, c.id, { outdated }).catch(() => {})
        }
      }
      const active = open === c.id || flash === c.id
      if (c.status === 'resolved' && !active) continue
      if (range) highlights.push({ id: c.id, ...range, tone: c.status === 'resolved' ? 'resolved' : 'comment', active })
    }
    const draftRange = draft ? ranges.get('draft') : null
    if (draftRange) highlights.push({ id: 'draft', ...draftRange, tone: 'draft', active: true })
    setCommentHighlights(editor, highlights)
  }, [editor, loaded, comments, draft, ranges, open, flash, sessionId])

  // The popover follows the highlighted span (looked up on each measure: ProseMirror redraws it).
  const anchor = useMemo(() => {
    if (!editor) return null
    return {
      current: {
        contextElement: editor.view.dom,
        getBoundingClientRect: () => editor.view.dom.querySelector(`[data-comment="${open}"]`)?.getBoundingClientRect() ?? new DOMRect()
      }
    }
  }, [editor, open])

  /**
   * `target`: the chat picked in the draft's menu, or null for a new chat tab holding the artifact's chip; by default
   * the chat on screen. That chat is then shown with the caret in its composer (as a browser comment's), so Enter sends.
   */
  const chatTargets = useChatTargets()
  const saveDraft = async (body: string, target?: ChatId | null) => {
    if (!draft) return
    close()
    const { ref } = await client.addComment(sessionId, target === undefined ? chatId : target, artifact.id, {
      file,
      anchor: draft.anchor,
      body
    })
    if (target !== null) chatTargets?.show(target ?? chatId)
    else chatTargets?.newChat(ref)
  }

  const thread = (c: ArtifactComment) => (
    <ArtifactCommentThread
      comment={c}
      quote={anchorLabel(c)}
      onEdit={(body) => run(client.updateComment(sessionId, c.id, { body }))}
      onDelete={() => {
        if (open === c.id) close()
        run(client.deleteComment(sessionId, c.id))
      }}
      onReply={(body) => run(client.reply(sessionId, c.id, body))}
      onResolve={() => run(client.updateComment(sessionId, c.id, { status: 'resolved' }))}
      onReopen={() => run(client.updateComment(sessionId, c.id, { status: c.sentIn ? 'sent' : 'open' }))}
    />
  )
  const openComment = open && open !== 'draft' ? comments.find((c) => c.id === open) : undefined
  // Document order for the side panel: passages first, lost ones last, then by creation.
  const ordered = useMemo(
    () => [...comments].sort((a, b) => (ranges.get(a.id)?.from ?? Infinity) - (ranges.get(b.id)?.from ?? Infinity) || a.createdAt - b.createdAt),
    [comments, ranges]
  )

  if (error && !loaded) return <p className="p-4 text-xs text-destructive">{error}</p>
  if (!loaded) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    )
  }

  const bar = viewing ? (
    <ArtifactStatusBar
      icon={<EyeIcon />}
      actions={
        <>
          <Button variant="outline" size="xs" onClick={() => run(restore(viewing))}>
            <RotateCcwIcon data-icon="inline-start" />
            Restore this version
          </Button>
          <Button variant="ghost" size="xs" onClick={() => run(backToCurrent())}>
            Back to current
          </Button>
        </>
      }
    >
      Viewing v{viewing.number} · {viewing.author === 'agent' ? 'Agent' : 'You'} · read-only
      {viewing.label && ` · ${viewing.label}`}
    </ArtifactStatusBar>
  ) : conflict ? (
    <ArtifactStatusBar
      tone="agent"
      icon={<HistoryIcon />}
      actions={
        <>
          <Button variant="ghost" size="xs" onClick={() => setConflict(false)}>
            Dismiss
          </Button>
          <Button variant="outline" size="xs" onClick={() => run(restoreMine())}>
            <RotateCcwIcon data-icon="inline-start" />
            Restore mine
          </Button>
        </>
      }
    >
      The agent updated this document while you were editing. Your edits were kept as a version.
    </ArtifactStatusBar>
  ) : artifact.writing ? (
    <ArtifactStatusBar tone="agent" icon={<LockIcon />}>
      The agent is writing · read-only until it finishes
    </ArtifactStatusBar>
  ) : null

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {bar}
      {error && <p className="px-4 pt-2 text-xs text-destructive">{error}</p>}
      {/* A container, so the page's margins and the Comments panel follow this pane's width, not the window's. */}
      <div className="@container relative flex min-h-0 min-w-0 flex-1">
        <div className="relative flex min-h-0 min-w-0 flex-1">
        {/* Never over the Comments panel: beside it while that one lies over the page, above it in a pane too narrow for both. */}
        <div className={cn('pointer-events-none absolute inset-0 z-20', showComments && '@min-[36rem]:@max-2xl:right-80')}>{find.bar}</div>
        <div ref={setScroller} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {/* Room on the left for the block handle ("+" and grip), which the scroller would clip. */}
          <div className="mx-auto w-full max-w-3xl py-6 pr-5 pl-14 @lg:px-14 @lg:pt-8">
            <NoteEditor
              key={`${artifact.id}/${file}`}
              content={loaded.body}
              contentType="markdown"
              extensions={EDITOR_EXTENSIONS}
              imageSrc={(src) => artifactMediaSrc(sessionId, artifact.id, file, src)}
              editable={!artifact.writing && !viewing}
              autofocus={false}
              onChange={onChange}
              onComment={startComment}
              linkAuthor="agent"
              claimsClick={claimsClick}
              onOpenInApp={openInBrowser}
              onReady={onReady}
              className="artifact-prose"
            />
          </div>
        </div>
        {find.marks}
        </div>
        {showComments && (
          <ArtifactCommentsPanel
            findBottom={find.bottom}
            comments={ordered}
            renderThread={thread}
            onPick={(c) => locate(c.id)}
          />
        )}
      </div>
      {anchor && (
        <Popover open={!!open && (open === 'draft' ? !!draft : !!openComment)} onOpenChange={(o) => !o && close()}>
          <PopoverAnchor virtualRef={anchor} className="hidden" />
          <PopoverContent side="bottom" align="start" updatePositionStrategy="always" className="w-80 gap-0 p-0">
            {open === 'draft' && draft ? (
              <ArtifactCommentThread quote={anchorLabel({ anchor: draft.anchor })} onSave={(body, target) => run(saveDraft(body, target))} onCancel={close} />
            ) : (
              openComment && thread(openComment)
            )}
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
