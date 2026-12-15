import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CommentAnchor, PageComment } from '../../shared'
import { ignore } from '@/lib/report'
import { sameAnchor } from './anchors'
import type { OpenFiles } from './open-files'
import type { PageComments } from './types'

/** How long a passage picked in the side panel stays lit. */
const FLASH_MS = 1500
const NONE: PageComment[] = []

/** Where a view shows the comments: for the popover beside a passage, and to bring one into view. */
export interface Places {
  /** The element the passages are in. */
  context: Element
  rect(id: string): DOMRect | null
  show(id: string): void
}

/** What a view needs to mark the passages, and what it tells back. */
export interface ThreadMarks {
  comments: PageComment[]
  /** Where a comment is now: an edit in this page may have moved it since it was saved. */
  anchorOf(comment: PageComment): CommentAnchor
  draft: CommentAnchor | null
  /** Lit: its thread is open, or it was just picked in the panel. */
  active: string | null
  /** A passage was clicked; null: the text elsewhere. */
  onPick(id: string | null): void
  onPlaces(places: Places | null): void
  /** Edits moved these passages. */
  onMoved(anchors: ReadonlyMap<string, CommentAnchor>): void
  /** A comment's passage is gone from the text, or back. */
  onOutdated(id: string, outdated: boolean): void
  /** The place of each comment in the page, for the panel's order; null: not found in this view. */
  onOrder(order: ReadonlyMap<string, number | null>): void
}

/** Anchors moved by edits not saved yet, kept with those edits when another file is opened. */
const unsavedMoves = new WeakMap<OpenFiles, Map<string, ReadonlyMap<string, CommentAnchor>>>()
const movesOf = (files: OpenFiles) => {
  let moves = unsavedMoves.get(files)
  if (!moves) unsavedMoves.set(files, (moves = new Map()))
  return moves
}

/**
 * The comment threads of one open file, whatever view shows it: which one is open, the draft, the order, and the anchors
 * edits moved, saved once the text they are in is (`saved`).
 */
export function useThreads({ files, id, comments, saved }: { files: OpenFiles; id: string; comments?: PageComments; saved: boolean }) {
  const list = comments?.list ?? NONE
  const [draft, setDraft] = useState<CommentAnchor | null>(null)
  /** The thread open in the popover: a comment's id, or 'draft'. */
  const [open, setOpen] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [places, setPlaces] = useState<Places | null>(null)
  const [order, setOrder] = useState<ReadonlyMap<string, number | null>>(new Map())
  const [moved, setMoved] = useState<ReadonlyMap<string, CommentAnchor>>(() => movesOf(files).get(id) ?? new Map())

  useEffect(() => {
    if (moved.size) movesOf(files).set(id, moved)
    else movesOf(files).delete(id)
  }, [files, id, moved])

  // The comments carry the moved anchors now: they are the truth again.
  const [seen, setSeen] = useState(list)
  if (list !== seen) {
    setSeen(list)
    const left = [...moved].filter(([key, anchor]) => {
      const comment = list.find((c) => c.id === key)
      return comment && !sameAnchor(comment.anchor, anchor)
    })
    if (left.length !== moved.size) setMoved(new Map(left))
  }

  const latest = useRef({ list, update: comments?.update })
  useEffect(() => {
    latest.current = { list, update: comments?.update }
  })
  useEffect(() => {
    if (!saved) return
    for (const [key, anchor] of moved) {
      const comment = latest.current.list.find((c) => c.id === key)
      if (comment && anchor.type !== 'file' && !sameAnchor(comment.anchor, anchor)) latest.current.update?.(key, { anchor }).catch(ignore)
    }
  }, [saved, moved])

  const reported = useRef(new Map<string, boolean>())
  const onOutdated = useCallback((key: string, outdated: boolean) => {
    const comment = latest.current.list.find((c) => c.id === key)
    if (!comment || comment.status === 'resolved' || !!comment.outdated === outdated || reported.current.get(key) === outdated) return
    reported.current.set(key, outdated)
    latest.current.update?.(key, { outdated }).catch(ignore)
  }, [])
  const onMoved = useCallback((anchors: ReadonlyMap<string, CommentAnchor>) => {
    const changed = [...anchors].filter(([key, anchor]) => {
      const comment = latest.current.list.find((c) => c.id === key)
      return comment && !(anchor.type === 'line' && !anchor.text)
    })
    if (changed.length) setMoved((before) => new Map([...before, ...changed]))
  }, [])
  const onOrder = useCallback((next: ReadonlyMap<string, number | null>) => {
    setOrder((before) => (before.size === next.size && [...next].every(([key, at]) => before.get(key) === at) ? before : next))
  }, [])

  const close = useCallback(() => {
    setOpen(null)
    setDraft(null)
  }, [])
  const start = useCallback((anchor: CommentAnchor) => {
    setDraft(anchor)
    setOpen('draft')
  }, [])
  const onPick = useCallback(
    (key: string | null) => {
      if (key === 'draft') return
      setDraft(null)
      setOpen(key)
    },
    []
  )
  /** Picked in the panel: its passage comes into view and lights up for a moment. */
  const locate = useCallback((key: string) => {
    setDraft(null)
    setOpen(null)
    setFlash(key)
  }, [])
  useEffect(() => {
    if (!flash) return
    places?.show(flash)
    const timer = setTimeout(() => setFlash(null), FLASH_MS)
    return () => clearTimeout(timer)
  }, [flash, places])

  const anchorOf = useCallback((comment: PageComment) => moved.get(comment.id) ?? comment.anchor, [moved])
  const active = open === 'draft' ? null : (open ?? flash)
  const marks = useMemo(
    (): ThreadMarks => ({ comments: list, anchorOf, draft, active, onPick, onPlaces: setPlaces, onMoved, onOutdated, onOrder }),
    [list, anchorOf, draft, active, onPick, onMoved, onOutdated, onOrder]
  )
  // In the order of the page: lost ones last, then by creation.
  const ordered = useMemo(() => [...list].sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity) || a.createdAt - b.createdAt), [list, order])
  const orderOf = (key: string) => order.get(key) ?? null
  return { marks, ordered, orderOf, places, open, draft, flash, anchorOf, start, close, locate }
}
