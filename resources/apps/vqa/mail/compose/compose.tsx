import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useData, useStored } from '@renshi/app'
import { toast } from '@renshi/ui'
import { mail } from '../calls'
import { useMail } from '../shell'
import { MAX_ATTACHMENTS_BYTES, type Draft, type DraftKind, type Person } from '../types'
import { said, useWriter, WriterContext, type Upload, type Writer, type Writing } from './context'
import { Dock } from './dock'
import { SendingToast } from './held'
import { problemsOf, wordsOf } from './people'
import { WritingBox } from './writer'

/**
 * Writing: a reply under the message it answers (`InlineReply`), popped out or new in windows docked at the bottom
 * right (`ComposeDock`), minimised to bars there. The conversation and the list start them through `useCompose`.
 *
 * Each change is kept on this computer a second after it (`mail.saveDraft`), in the mailbox's Drafts after 30 s of
 * changes and when it closes. The windows open are remembered (`useStored`), so they come back after a reload; a reply
 * kept as a draft shows under its message again when its conversation opens. Send holds it for Undo (the toast, the
 * conversation's "Sending in 8 s · Undo"), then says Sent, or opens it again with why it was not sent.
 */
export interface Compose {
  /** New message, in a docked window. */
  newMessage(options?: { to?: Person[] }): void
  /** A reply, reply to all or forward of a message, under it (in its conversation). */
  reply(kind: Exclude<DraftKind, 'new'>, message: number, thread: string): void
  /** A draft from the mailbox's Drafts, to go on with. */
  editDraft(message: number): void
  /** The reply being written under a conversation, if any. */
  replyIn(thread: string): Draft | undefined
  /** A reply of a conversation being sent (held for Undo), if any. */
  heldIn(thread: string): Draft | undefined
  /** Undo of a message being sent: it opens again as it was. */
  undoSend(id: string): void
}

const ComposeContext = createContext<Compose | null>(null)

export function useCompose(): Compose {
  const found = useContext(ComposeContext)
  if (!found) throw new Error('useCompose outside ComposeProvider')
  return found
}

/** A local save a second after the last change, at least every 5 s while typing; the mailbox's after 30 s of changes. */
const SAVE_MS = 1000
const SAVE_MAX_MS = 5000
const SERVER_MS = 30_000

interface Saver {
  timer?: ReturnType<typeof setTimeout>
  serverTimer?: ReturnType<typeof setTimeout>
  /** The first change not yet kept here, and not yet in the mailbox's Drafts. */
  firstAt?: number
  dirtySince?: number
  dirty: boolean
  /** Saves one after the other, so an older one never lands last. */
  chain: Promise<unknown>
}

/** What a draft holds, to tell whether it changed since it started. */
const fingerprint = (d: Draft) => JSON.stringify([d.kind, wordsOf(d.html), d.to, d.cc, d.bcc, d.subject, d.attachments.map((a) => a.id)])

const isReply = (d: Draft) => d.kind !== 'new' && !!d.thread
const isHeld = (d: Draft) => d.sendAt != null
/** "reply", "forward", "message": what Not sent says is kept. */
const whatOf = (d: Draft) => (d.kind === 'new' ? 'message' : d.kind === 'forward' ? 'forward' : 'reply')
/** The toast once it went. */
const sentWord = (d: Draft) => (d.kind === 'new' ? 'Sent' : d.kind === 'forward' ? 'Forwarded' : 'Reply sent')
/** The toast of a message being sent, replaced by Sent or Not sent. */
const toastOf = (id: string) => `send:${id}`
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** After its time, how long it may take to go before the page stops asking (a slow server). */
const SENDING_TRIES = 90

export function ComposeProvider({ children }: { children: ReactNode }) {
  const { thread, sync } = useMail()
  const [items, setItems] = useState<Writing[]>([])
  const ref = useRef<Writing[]>([])
  const [activeId, setActiveId] = useState<string>()
  const savers = useRef(new Map<string, Saver>())
  /** Each writer's editor's `settled()` (`setSettled`). */
  const settles = useRef(new Map<string, () => Promise<void>>())
  /** Sent or discarded: never shown back from a stale list. */
  const gone = useRef(new Set<string>())
  /** Closed while their conversation is open: back only when it is opened again. */
  const dismissed = useRef(new Set<string>())
  /** The files added, by attachment id, for Undo after a discard. */
  const files = useRef(new Map<string, File>())
  const latest = useRef({ thread, sync })
  latest.current = { thread, sync }

  const update = (fn: (list: Writing[]) => Writing[]) => {
    ref.current = fn(ref.current)
    setItems(ref.current)
  }
  const patch = (id: string, fn: (w: Writing) => Writing) => update((list) => list.map((w) => (w.draft.id === id ? fn(w) : w)))
  const get = (id: string) => ref.current.find((w) => w.draft.id === id)
  const remove = (id: string) => {
    update((list) => list.filter((w) => w.draft.id !== id))
    setActiveId((a) => (a === id ? undefined : a))
  }

  // ---- saving ----

  const saverOf = (id: string) => {
    let s = savers.current.get(id)
    if (!s) {
      s = { dirty: false, chain: Promise.resolve() }
      savers.current.set(id, s)
    }
    return s
  }
  const forgetSaver = (id: string) => {
    const s = savers.current.get(id)
    if (!s) return
    clearTimeout(s.timer)
    clearTimeout(s.serverTimer)
    savers.current.delete(id)
  }

  /** Keeps the draft here now (and in the mailbox's Drafts when `server`, or after 30 s of changes). */
  const save = (id: string, { server = false, draft }: { server?: boolean; draft?: Draft } = {}): Promise<boolean> => {
    const s = saverOf(id)
    clearTimeout(s.timer)
    s.timer = undefined
    const toServer = server || (s.dirtySince != null && Date.now() - s.dirtySince >= SERVER_MS)
    if (!s.dirty && !toServer) return s.chain.then(() => true)
    s.dirty = false
    s.firstAt = undefined
    if (toServer) {
      s.dirtySince = undefined
      clearTimeout(s.serverTimer)
      s.serverTimer = undefined
    } else if (s.dirtySince != null && !s.serverTimer) {
      s.serverTimer = setTimeout(() => {
        s.serverTimer = undefined
        void save(id)
      }, s.dirtySince + SERVER_MS - Date.now())
    }
    const kept = (saved: Draft) => patch(id, (w) => ({ ...w, draft: { ...w.draft, savedAt: saved.savedAt, saved: saved.saved } }))
    const run = async () => {
      const now = draft ?? get(id)?.draft
      if (!now || gone.current.has(id)) return true
      try {
        kept(await mail.saveDraft(now, { server: toServer }))
        return true
      } catch {
        // Kept here at least; the mailbox is asked again at the next change.
        s.dirty = true
        if (toServer) s.dirtySince ??= Date.now()
        if (toServer) await mail.saveDraft(now).then(kept, () => undefined)
        return false
      }
    }
    const next = s.chain.then(run)
    s.chain = next.catch(() => false)
    return next
  }

  const schedule = (id: string) => {
    const s = saverOf(id)
    const now = Date.now()
    s.dirty = true
    s.firstAt ??= now
    s.dirtySince ??= now
    clearTimeout(s.timer)
    s.timer = setTimeout(() => void save(id), Math.max(0, Math.min(SAVE_MS, s.firstAt + SAVE_MAX_MS - now)))
  }

  // What was typed in the last second is kept when the page goes.
  useEffect(() => {
    const keep = () => {
      for (const [id, s] of savers.current) {
        const w = get(id)
        if (s.dirty && w) void mail.saveDraft(w.draft)
      }
    }
    window.addEventListener('pagehide', keep)
    const all = savers.current
    return () => {
      window.removeEventListener('pagehide', keep)
      keep()
      for (const s of all.values()) {
        clearTimeout(s.timer)
        clearTimeout(s.serverTimer)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- opening ----

  const open = (draft: Draft, place: Writing['place'], { focus = true, back = false, fresh = false, min = false } = {}) => {
    gone.current.delete(draft.id)
    dismissed.current.delete(draft.id)
    update((list) => {
      // One window open at a time: the others go down to their bars.
      const others = place === 'window' && !min ? list.map((w) => (w.place === 'window' && w.draft.id !== draft.id ? { ...w, min: true } : w)) : list
      const was = others.find((w) => w.draft.id === draft.id)
      // A send that failed in the background (`sendError`) opens saying why, as one that failed here.
      const failed = draft.sendError ? { status: 'failed' as const, error: `${draft.sendError} Your ${whatOf(draft)} is kept in Drafts.` } : { status: 'writing' as const }
      const w: Writing = was
        ? { ...was, place, min, back: was.back && back, focus: was.focus + (focus ? 1 : 0) }
        : { draft, place, min, ...failed, uploads: [], edited: !fresh, back, start: fingerprint(draft), fresh, focus: focus ? 1 : 0 }
      return [...others.filter((x) => x.draft.id !== draft.id), w]
    })
    if (focus) setActiveId(draft.id)
  }

  const minimise = (id: string, min: boolean) => {
    update((list) => list.map((w) => (w.draft.id === id ? { ...w, min, focus: min ? w.focus : w.focus + 1 } : !min && w.place === 'window' ? { ...w, min: true } : w)))
    if (!min) setActiveId(id)
  }

  /** Stops a double press from starting two drafts. */
  const starting = useRef(new Set<string>())
  const once = async (key: string, run: () => Promise<void>) => {
    if (starting.current.has(key)) return
    starting.current.add(key)
    try {
      await run()
    } catch (err) {
      toast.error(said(err))
    } finally {
      starting.current.delete(key)
    }
  }

  // Every draft kept on this computer: the windows left open come back after a reload, a reply under its message.
  const local = useData(() => mail.openDrafts(), [])
  const [stored, setStored, storedLoaded] = useStored<Record<string, { min: boolean }>>('compose.windows', {})
  const [restored, setRestored] = useState(false)
  useEffect(() => {
    if (restored || !storedLoaded || !local.data) return
    setRestored(true)
    const back = local.data.filter((d) => stored[d.id] && !isHeld(d))
    // The latest open stays open; the others are bars.
    const up = back.find((d) => !stored[d.id].min)
    for (const d of [...back].reverse()) open(d, 'window', { focus: false, min: d !== up })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, storedLoaded, local.data])
  useEffect(() => {
    if (!restored) return
    const next = Object.fromEntries(items.filter((w) => w.place === 'window').map((w) => [w.draft.id, { min: w.min }]))
    if (JSON.stringify(next) !== JSON.stringify(stored)) setStored(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, restored])

  // Another conversation opened: a reply written in goes to a bar, an empty one just closes.
  const shownThread = useRef(thread)
  useEffect(() => {
    if (shownThread.current === thread) return
    shownThread.current = thread
    dismissed.current.clear()
    for (const w of ref.current) {
      if (w.place !== 'inline' || w.draft.thread === thread) continue
      if (blank(w)) closeBlank(w)
      // Shown back and left as it was: it stays kept, and comes back with its conversation.
      else if (unchanged(w)) remove(w.draft.id)
      else update((list) => list.map((x) => (x === w ? { ...x, place: 'window', min: true } : x)))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread])

  // A reply kept as a draft shows under its message again when its conversation opens.
  useEffect(() => {
    if (!thread || !local.data) return
    if (ref.current.some((w) => isReply(w.draft) && w.draft.thread === thread)) return
    const kept = local.data.find((d) => isReply(d) && d.thread === thread && !isHeld(d) && !gone.current.has(d.id) && !dismissed.current.has(d.id))
    if (kept) open(kept, 'inline', { focus: false, back: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread, local.data])

  // ---- closing ----

  const unchanged = (w: Writing) => !w.uploads.length && fingerprint(w.draft) === w.start
  const blank = (w: Writing) => w.fresh && unchanged(w)

  const closeBlank = (w: Writing) => {
    remove(w.draft.id)
    gone.current.add(w.draft.id)
    forgetSaver(w.draft.id)
    void mail.discardDraft(w.draft.id).catch(() => undefined)
  }

  const close = (id: string) => {
    const w = get(id)
    if (!w) return
    if (blank(w)) return closeBlank(w)
    remove(id)
    dismissed.current.add(id)
    if (unchanged(w) && w.draft.saved) return forgetSaver(id)
    void save(id, { server: true, draft: w.draft }).then(() => forgetSaver(id))
  }

  const discard = (id: string) => {
    const w = get(id)
    if (!w) return
    remove(id)
    gone.current.add(id)
    forgetSaver(id)
    const added = w.draft.attachments.flatMap((a) => {
      const file = files.current.get(a.id)
      return file ? [file] : []
    })
    const discarding = mail.discardDraft(id).catch((err: unknown) => toast.error(said(err)))
    toast('Draft discarded', {
      action: {
        label: 'Undo',
        onClick: () =>
          void once(`undo:${id}`, async () => {
            await discarding
            // Its files went with it: those added here are added again.
            await mail.saveDraft(w.draft)
            for (const file of added) await mail.addAttachment(id, file.name, file.type, await readBase64(file))
            const back = await mail.draftOf(id)
            if (!back) return
            const inline = isReply(back) && back.thread === latest.current.thread && w.place === 'inline'
            open(back, inline ? 'inline' : 'window')
          })
      }
    })
  }

  // ---- changing ----

  const change = (id: string, p: Partial<Draft>) => {
    patch(id, (w) => {
      const problems = w.problems && Object.fromEntries(Object.entries(w.problems).filter(([row]) => !(row in p)))
      // The user's version now: the agent's change (`previous`) is no longer shown as one (`saveDraft` keeps both as given).
      return { ...w, draft: { ...w.draft, ...p, by: 'user', previous: undefined }, edited: true, back: false, problems: problems && Object.keys(problems).length ? problems : undefined }
    })
    schedule(id)
  }

  const switchKind = (id: string, kind: Exclude<DraftKind, 'new'>) =>
    void once(`kind:${id}`, async () => {
      const w = get(id)
      if (w?.draft.about == null || w.draft.kind === kind) return
      const fields = (await mail.draftKinds(w.draft.about))[kind]
      const own = (get(id)?.draft.attachments ?? []).filter((a) => !a.id.startsWith('fwd:'))
      change(id, { kind, to: fields.to, cc: fields.cc, subject: fields.subject, attachments: [...fields.attachments, ...own] })
    })

  const setUpload = (id: string, key: string, change: Partial<Upload>) =>
    patch(id, (w) => ({ ...w, uploads: w.uploads.map((u) => (u.key === key ? { ...u, ...change } : u)) }))

  const upload = async (id: string, u: Upload) => {
    setUpload(id, u.key, { state: 'reading', read: 0, why: undefined })
    let base64: string
    try {
      base64 = await readBase64(u.file, (read) => setUpload(id, u.key, { read }))
    } catch {
      return setUpload(id, u.key, { state: 'unreadable' })
    }
    setUpload(id, u.key, { state: 'adding', read: u.file.size })
    try {
      // The draft is kept before its file joins it.
      await saverOf(id).chain
      const a = await mail.addAttachment(id, u.file.name, u.file.type, base64)
      files.current.set(a.id, u.file)
      patch(id, (w) => ({ ...w, uploads: w.uploads.filter((x) => x.key !== u.key), draft: { ...w.draft, attachments: [...w.draft.attachments, a] } }))
    } catch (err) {
      const why = said(err)
      setUpload(id, u.key, /25 MB/.test(why) ? { state: 'tooLarge' } : { state: 'unreadable', why })
    }
  }

  const attach = (id: string, list: File[]) => {
    const w = get(id)
    if (!w || !list.length) return
    let total = w.draft.attachments.reduce((n, a) => n + a.size, 0) + w.uploads.filter((u) => u.state === 'reading' || u.state === 'adding').reduce((n, u) => n + u.file.size, 0)
    const added: Upload[] = list.map((file) => {
      const fits = total + file.size <= MAX_ATTACHMENTS_BYTES
      if (fits) total += file.size
      return { key: crypto.randomUUID(), file, state: fits ? 'reading' : 'tooLarge' }
    })
    patch(id, (x) => ({ ...x, edited: true, back: false, uploads: [...x.uploads, ...added] }))
    for (const u of added) if (u.state === 'reading') void upload(id, u)
  }

  // ---- sending ----

  const send = (id: string) =>
    void once(`send:${id}`, async () => {
      const w = get(id)
      if (!w || w.status === 'sending' || w.uploads.some((u) => u.state === 'reading' || u.state === 'adding')) return
      const problems = problemsOf(w.draft)
      if (problems) return patch(id, (x) => ({ ...x, problems, focus: x.focus + 1 }))
      patch(id, (x) => ({ ...x, status: 'sending', error: undefined, problems: undefined }))
      const what = whatOf(w.draft)
      try {
        // A picture still being added goes in first (Send shows Sending meanwhile): once held, the draft takes none.
        await settles.current.get(id)?.()
        saverOf(id).dirty = true
        await save(id)
        const held = await mail.sendDraft(id)
        const draft = { ...(get(id)?.draft ?? w.draft), sendAt: held.sendAt }
        gone.current.add(id)
        forgetSaver(id)
        remove(id)
        // Held for Undo: the toast counts down, then says Sent (`watch`).
        settled.current.delete(id)
        wasAt.current.set(id, w.place)
        toasted.current.add(id)
        setSendingHere((all) => ({ ...all, [id]: draft }))
        toast(<SendingToast sendAt={held.sendAt} />, { id: toastOf(id), duration: Infinity, action: { label: 'Undo', onClick: () => undoSend(id) } })
      } catch (err) {
        const why = said(err)
        const kept = await mail.saveDraft(get(id)?.draft ?? w.draft, { server: true }).then(
          () => true,
          () => false
        )
        patch(id, (x) => ({ ...x, status: 'failed', error: kept ? `${why} Your ${what} is kept in Drafts.` : why }))
      }
    })

  // ---- held for Undo ----

  /** Being sent, as this page sent them (the list of drafts may not say it yet). */
  const [sendingHere, setSendingHere] = useState<Record<string, Draft>>({})
  /** Sent, back, or undone: never shown held again from a list read before. */
  const settled = useRef(new Set<string>())
  /** Where each was written, to open it there again. */
  const wasAt = useRef(new Map<string, Writing['place']>())
  /** Sent from this page: its toast says how it went. */
  const toasted = useRef(new Set<string>())
  const watching = useRef(new Set<string>())
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // Every draft being sent: sent here, or found held (the agent's, the review's, before a reload).
  const heldMap = new Map<string, Draft>()
  for (const d of local.data ?? []) if (isHeld(d) && !settled.current.has(d.id)) heldMap.set(d.id, d)
  for (const d of Object.values(sendingHere)) if (!settled.current.has(d.id)) heldMap.set(d.id, d)
  const held = [...heldMap.values()]

  const settle = (id: string) => {
    settled.current.add(id)
    setSendingHere(({ [id]: _, ...rest }) => rest)
  }

  /** Opens a draft back from sending where it was written: under its message when that conversation is open. */
  const reopen = (back: Draft) => {
    const inline = isReply(back) && back.thread === latest.current.thread && wasAt.current.get(back.id) !== 'window'
    open(back, inline ? 'inline' : 'window')
  }

  /** Asks after a draft being sent once its time came, until it went (Sent), came back (Not sent) or was undone elsewhere. */
  const watch = async (d: Draft) => {
    let sendAt = d.sendAt!
    await wait(Math.max(0, sendAt - Date.now()) + 800)
    for (let tries = 0; tries < SENDING_TRIES && alive.current && !settled.current.has(d.id); tries++) {
      const now = await mail.draftOf(d.id).catch(() => 'unknown' as const)
      if (now == null) {
        settle(d.id)
        // In the toast's place, without its Undo.
        if (toasted.current.has(d.id)) toast.success(sentWord(d), { id: toastOf(d.id), duration: 4000, action: undefined })
        void latest.current.sync()
        local.reload()
        break
      }
      if (now !== 'unknown' && now.sendAt == null) {
        settle(d.id)
        // Sent from here: its writer opens again saying why (`open`). Else (the agent's) a toast says it.
        if (now.sendError && toasted.current.has(d.id)) {
          toast.dismiss(toastOf(d.id))
          reopen(now)
        } else if (now.sendError) toast.error('Not sent', { id: toastOf(d.id), duration: 8000, description: now.sendError, action: undefined })
        else toast.dismiss(toastOf(d.id))
        local.reload()
        break
      }
      // Undone and sent again elsewhere: its new time.
      if (now !== 'unknown' && now.sendAt != null && now.sendAt !== sendAt) {
        sendAt = now.sendAt
        await wait(Math.max(0, sendAt - Date.now()) + 800)
      } else await wait(1000)
    }
    watching.current.delete(d.id)
  }
  useEffect(() => {
    for (const d of held) {
      if (watching.current.has(d.id)) continue
      watching.current.add(d.id)
      void watch(d)
    }
  })

  const undoSend = (id: string) =>
    void once(`undo-send:${id}`, async () => {
      const back = await mail.undoSend(id)
      settle(id)
      toast.dismiss(toastOf(id))
      reopen(back)
      local.reload()
    })

  // ---- the writer's parts ----

  const pickers = useRef(new Map<string, () => void>())
  const visible = (w: Writing) => (w.place === 'inline' ? w.draft.thread === thread : !w.min)
  const activeItem = items.find((w) => w.draft.id === activeId && visible(w))

  const writer: Writer = {
    items,
    active: activeItem,
    change,
    saveNow: (id) => save(id),
    send,
    close,
    discard,
    popOut: (id) => {
      update((list) => list.map((w) => (w.draft.id === id ? { ...w, place: 'window', min: false, focus: w.focus + 1 } : w.place === 'window' ? { ...w, min: true } : w)))
      setActiveId(id)
    },
    minimise,
    attach,
    retryUpload: (id, key) => {
      const u = get(id)?.uploads.find((x) => x.key === key)
      if (u?.state === 'unreadable') void upload(id, u)
    },
    dropUpload: (id, key) => patch(id, (w) => ({ ...w, uploads: w.uploads.filter((u) => u.key !== key) })),
    removeAttachment: (id, attachmentId) => {
      patch(id, (w) => ({ ...w, edited: true, draft: { ...w.draft, attachments: w.draft.attachments.filter((a) => a.id !== attachmentId) } }))
      files.current.delete(attachmentId)
      void saverOf(id).chain.then(() => mail.removeAttachment(id, attachmentId)).catch((err: unknown) => toast.error(said(err)))
    },
    switchKind,
    activate: (id) => {
      setActiveId(id)
      if (get(id)?.back) patch(id, (w) => ({ ...w, back: false }))
    },
    setPicker: (id, pick) => {
      if (pick) pickers.current.set(id, pick)
      else pickers.current.delete(id)
    },
    pick: (id) => pickers.current.get(id)?.(),
    setSettled: (id, settled) => {
      if (settled) settles.current.set(id, settled)
      else settles.current.delete(id)
    }
  }

  const compose: Compose = {
    newMessage: (options) =>
      void once('new', async () => {
        const draft = await mail.startDraft('new')
        open(options?.to?.length ? { ...draft, to: options.to } : draft, 'window', { fresh: !options?.to?.length })
        if (options?.to?.length) schedule(draft.id)
      }),
    reply: (kind, message, inThread) =>
      void once(`reply:${inThread}`, async () => {
        const here = ref.current.find((w) => isReply(w.draft) && w.draft.thread === inThread)
        const kept = here?.draft ?? local.data?.find((d) => isReply(d) && d.thread === inThread && !isHeld(d) && !gone.current.has(d.id))
        if (kept) {
          if (here?.place === 'window') minimise(kept.id, false)
          else open(here?.draft ?? kept, 'inline')
          if (kept.kind !== kind) switchKind(kept.id, kind)
          return
        }
        open(await mail.startDraft(kind, message), 'inline', { fresh: true })
      }),
    editDraft: (message) =>
      void once(`edit:${message}`, async () => {
        const draft = await mail.draftFromMessage(message)
        if (isHeld(draft)) return void toast('This message is being sent: undo it first.')
        const here = get(draft.id)
        if (here?.place === 'inline' && here.draft.thread === latest.current.thread) open(here.draft, 'inline')
        else open(here?.draft ?? draft, 'window')
      }),
    replyIn: (t) => items.find((w) => w.place === 'inline' && isReply(w.draft) && w.draft.thread === t)?.draft,
    heldIn: (t) => held.find((d) => isReply(d) && d.thread === t),
    undoSend
  }

  return (
    <ComposeContext.Provider value={compose}>
      <WriterContext.Provider value={writer}>{children}</WriterContext.Provider>
    </ComposeContext.Provider>
  )
}

/** The windows and bars of what is being written, bottom right. */
export function ComposeDock() {
  return <Dock />
}

/** The reply being written under the last message of a conversation, in the reply row's place. */
export function InlineReply({ thread }: { thread: string }) {
  const { items } = useWriter()
  const w = items.find((x) => x.place === 'inline' && x.draft.kind !== 'new' && x.draft.thread === thread)
  if (!w) return null
  return <WritingBox key={w.draft.id} item={w} />
}

/** A file's bytes as base64 (they cross to server.ts as JSON), `onRead` told as it reads. */
export function readBase64(file: File, onRead?: (bytes: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onprogress = (e) => onRead?.(e.loaded)
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'))
    reader.onload = () => {
      const url = String(reader.result ?? '')
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.readAsDataURL(file)
  })
}

/** Outside Mail's own pages (a page in a chat): nothing is written here, so a mailto link says where to write it. */
const OUTSIDE: Compose = {
  newMessage: () => toast('Open Mail to write a new message'),
  reply: () => toast('Open Mail to reply'),
  editDraft: () => toast('Open Mail to go on with this draft'),
  replyIn: () => undefined,
  heldIn: () => undefined,
  undoSend: () => toast('Open Mail to undo it')
}

/** For the parts of Mail's pages that start writing (`reading.tsx`'s links), in a page without `ComposeProvider`. */
export function ComposeOutside({ children }: { children: ReactNode }) {
  return <ComposeContext.Provider value={OUTSIDE}>{children}</ComposeContext.Provider>
}
