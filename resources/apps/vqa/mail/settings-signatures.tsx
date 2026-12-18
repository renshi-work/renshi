import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { format } from 'date-fns'
import { useQuery } from '@renshi/app'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  RichTextEditor,
  RichTextToolbar,
  Skeleton,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
  type RichTextEditorHandle,
  type RichTextPictures,
  type RichTextWebPicture
} from '@renshi/ui'
import { CheckIcon, CircleAlertIcon, CodeIcon, ImageIcon, MoreHorizontalIcon, PencilIcon, PlusIcon, RotateCcwIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'
import { mail } from './calls'
import { movedCaret, newSignatureName, removedTitle, savedText, signaturesHelp, sourceOf, webPicturesNote, withSavedPictures } from './format'
import { ProblemAlert } from './parts'
import { sanitize } from './safe-html'
import { SAVE_MS } from './settings-parts'
import { cleanSignature } from './signature'
import { MAX_PICTURE_BYTES, PICTURE_TYPES, mailboxLabel, type AccountId, type AccountView, type MailboxSignatures, type SaveSignatureOptions, type Signature } from './types'

/** What a signature's editor says while empty. */
const PLACEHOLDER = 'Write your signature here, or paste the one you already use in Gmail, Outlook or a signature generator.'

/** A signature shows on white whatever the theme, as it will when read. */
const PAPER: CSSProperties = { background: '#ffffff', color: '#18181b', colorScheme: 'light' }

type Tab = 'write' | 'html'

/** Where the signature being edited stands with the server. */
type SaveState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; at: number } | { kind: 'failed'; error: string }

const said = (err: unknown) => (err instanceof Error ? err.message : String(err))
const newId = () => crypto.randomUUID()

/**
 * A mailbox's signatures, on its page (`docs/architecture/mail-signatures-plan.md`, boards 3a–4d): the names (one the
 * default, marked when there are several; ⋯ Rename, Make default, Delete with Undo; Add signature), and the one picked
 * in Write (Renshi's editor, `mode="signature"`) or HTML (its source in numbered lines, the result under it only when
 * the editor cannot hold it). Saved 400 ms after typing (`saveSignature`, which cleans it); what the cleaner took out
 * listed once; pictures kept with the mailbox (`addSignaturePicture`), those of a paste fetched from the web.
 */
export function Signatures({ account, onChanged }: { account: AccountView; onChanged: () => void }) {
  const id = account.id
  const loaded = useQuery(() => mail.signatures(id), [id])
  const [list, setList] = useState<MailboxSignatures>()
  const add = useRef<() => void>(undefined)
  useEffect(() => {
    if (loaded.data) setList(loaded.data)
  }, [loaded.data])

  const label = mailboxLabel(account) || 'this mailbox'
  const count = list?.signatures.length ?? account.signatures.length
  return (
    <Field>
      <div className="flex items-center gap-2">
        <FieldLabel>Signatures</FieldLabel>
        <span className="flex-1" />
        {list && <AddSignature onAdd={() => add.current?.()} />}
      </div>
      {list ? (
        <Editor account={id} list={list} setList={setList} onChanged={onChanged} addRef={add} />
      ) : loaded.error ? (
        <ProblemAlert title="Could not read the signatures" description={loaded.error} action={<Button variant="outline" size="sm" onClick={loaded.reload}>Try again</Button>} />
      ) : (
        <Loading />
      )}
      <FieldDescription>{signaturesHelp(label, count)}</FieldDescription>
    </Field>
  )
}

/** Add signature, in the field's head: the list under it answers it. */
type AddRef = { current: (() => void) | undefined }

function AddSignature({ onAdd }: { onAdd: () => void }) {
  return (
    <Button variant="outline" size="sm" onClick={onAdd}>
      <PlusIcon data-icon="inline-start" />
      Add signature
    </Button>
  )
}

/** The list, the tabs and the one picked, and the notes under them. */
function Editor({
  account,
  list,
  setList,
  onChanged,
  addRef: add
}: {
  account: AccountId
  list: MailboxSignatures
  setList: (list: MailboxSignatures) => void
  onChanged: () => void
  addRef: AddRef
}) {
  const startOf = (l: MailboxSignatures): Signature => l.signatures.find((s) => s.id === l.defaultSignature) ?? l.signatures[0] ?? { id: newId(), name: 'Signature', html: '' }
  /** The signature being edited, as typed (saved or not); a mailbox without one has a new one, kept once typed in. */
  const [current, setCurrent] = useState<Signature>(() => startOf(list))
  const [tab, setTab] = useState<Tab>('write')
  const [source, setSource] = useState('')
  /** Bumped to start the editor again from `current.html` (another signature, back from HTML). */
  const [generation, setGeneration] = useState(0)
  const [handle, setHandle] = useState<RichTextEditorHandle | null>(null)
  const [state, setState] = useState<SaveState>({ kind: 'idle' })
  const [renaming, setRenaming] = useState<string>()
  /** Whether the editor held the HTML it was started from (`onFit`). */
  const [fit, setFit] = useState<{ html: string; fits: boolean }>()
  const [removed, setRemoved] = useState<{ items: string[]; pasted: boolean }>()
  const [refused, setRefused] = useState<{ name: string; reason: string }[]>([])
  const [webFailed, setWebFailed] = useState<RichTextWebPicture[]>([])

  const latest = useRef({ current, list, tab, source })
  latest.current = { current, list, tab, source }
  /** What waits to be saved, and saves one after the other so an older one never lands last. */
  const waiting = useRef<Signature | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const chain = useRef<Promise<unknown>>(Promise.resolve())

  const inList = (sigId: string) => latest.current.list.signatures.some((s) => s.id === sigId)
  const several = list.signatures.length > 1

  /** Saves `sig` after those before it; its state is shown when it is the one being edited. */
  const persist = (sig: Signature, options: SaveSignatureOptions = {}, from: Tab = 'write') => {
    const run = async () => {
      const mine = () => latest.current.current.id === sig.id
      const isNew = !inList(sig.id)
      if (mine()) setState({ kind: 'saving' })
      try {
        const saved = await mail.saveSignature(account, sig, options)
        setList(saved.list)
        if (mine()) setState({ kind: 'saved', at: saved.signature.savedAt ?? Date.now() })
        if (saved.removed.length) setRemoved({ items: saved.removed, pasted: false })
        // Typed in the HTML tab and nothing typed since: the source shows what was kept, or at least its `data:` pictures
        // as the mailbox's `cid:` ones (else each save would send them again), and the next save starts from the saved.
        if (from === 'html' && mine() && !waiting.current && latest.current.tab === 'html' && latest.current.source === sig.html) {
          const shown = saved.removed.length ? sourceOf(saved.signature.html) : withSavedPictures(sig.html, saved.signature.html)
          if (shown !== undefined) {
            setCurrent(saved.signature)
            setSource(shown)
          }
        }
        if (isNew || options.at !== undefined) onChanged()
        return true
      } catch (err) {
        if (mine()) setState({ kind: 'failed', error: said(err) })
        else toast.error(said(err))
        return false
      }
    }
    const next = chain.current.then(run)
    chain.current = next.catch(() => false)
    return next
  }

  /** Saves what waits now (another signature picked, the page going, Try again). */
  const flush = (from: Tab = latest.current.tab) => {
    clearTimeout(timer.current)
    const sig = waiting.current
    waiting.current = null
    return sig ? persist(sig, {}, from) : chain.current
  }
  useEffect(
    () => () => {
      void flush()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  /** The text changed (Write's editor or the HTML tab): saved after typing pauses; a new one once it holds something. */
  const edit = (html: string, from: Tab) => {
    const sig = { ...latest.current.current, html }
    setCurrent(sig)
    if (!inList(sig.id) && !html.trim() && renaming !== sig.id) return
    waiting.current = sig
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(from), SAVE_MS)
  }

  /** Clears what was said of the signature before (another one picked). */
  const fresh = () => {
    setFit(undefined)
    setRemoved(undefined)
    setRefused([])
    setWebFailed([])
    setState({ kind: 'idle' })
  }

  const pick = (sig: Signature) => {
    if (sig.id === current.id) return
    void flush()
    fresh()
    setCurrent(sig)
    setSource(sourceOf(sig.html))
    setGeneration((g) => g + 1)
  }

  add.current = () => {
    void flush()
    const sig: Signature = { id: newId(), name: newSignatureName(latest.current.list.signatures.map((s) => s.name)), html: '' }
    fresh()
    setCurrent(sig)
    setSource('')
    setTab('write')
    setGeneration((g) => g + 1)
    setRenaming(sig.id)
    void persist(sig)
  }
  useEffect(
    () => () => {
      add.current = undefined
    },
    [add]
  )

  const rename = (sig: Signature, name: string) => {
    setRenaming(undefined)
    const trimmed = name.trim()
    if (!trimmed || trimmed === sig.name) return
    if (sig.id === current.id) {
      clearTimeout(timer.current)
      waiting.current = null
      const next = { ...latest.current.current, name: trimmed }
      setCurrent(next)
      void persist(next).then((ok) => ok && onChanged())
    } else void persist({ ...sig, name: trimmed }).then((ok) => ok && onChanged())
  }

  const makeDefault = async (sig: Signature) => {
    await chain.current
    try {
      setList(await mail.setDefaultSignature(account, sig.id))
      onChanged()
    } catch (err) {
      toast.error(said(err))
    }
  }

  const remove = async (sig: Signature) => {
    const editing = sig.id === current.id
    const at = list.signatures.findIndex((s) => s.id === sig.id)
    const wasDefault = list.defaultSignature === sig.id
    const kept: Signature = editing ? { ...sig, html: current.html } : sig
    if (editing) {
      clearTimeout(timer.current)
      waiting.current = null
    }
    await chain.current
    try {
      const next = await mail.deleteSignature(account, sig.id)
      setList(next)
      onChanged()
      if (editing) {
        fresh()
        const start = next.signatures.find((s) => s.id === next.defaultSignature) ?? next.signatures[0] ?? { id: newId(), name: 'Signature', html: '' }
        setCurrent(start)
        setSource(sourceOf(start.html))
        setGeneration((g) => g + 1)
      }
      toast(`Signature “${sig.name}” deleted`, {
        action: { label: 'Undo', onClick: () => void persist(kept, { at, ...(wasDefault && { makeDefault: true }) }) }
      })
    } catch (err) {
      toast.error(said(err))
    }
  }

  const switchTab = (next: Tab) => {
    if (next === tab) return
    if (next === 'html') setSource(sourceOf(current.html))
    else setGeneration((g) => g + 1)
    setTab(next)
  }

  // Pictures: kept with the mailbox, shown from there; a paste's web pictures fetched once (`web`).
  const pictures = useMemo<RichTextPictures>(
    () => ({
      add: (picture) => mail.addSignaturePicture(account, picture),
      accept: PICTURE_TYPES,
      maxBytes: MAX_PICTURE_BYTES,
      web: true,
      onWebPictures: (failed) => setWebFailed(failed),
      onRefused: (list) => setRefused(list)
    }),
    [account]
  )
  const shown = useRef(new Map<string, Promise<string>>())
  const imageSrc = useMemo(
    () => (src: string) => {
      if (!/^cid:/i.test(src.trim())) return ''
      let found = shown.current.get(src)
      if (!found) {
        found = mail.signaturePicture(account, src).catch(() => '')
        shown.current.set(src, found)
      }
      return found
    },
    [account]
  )

  /** A paste in Write: what the cleaner will take out of it, said at once (the editor leaves it out of the text). */
  const onPaste = (pasted: string) => {
    if (!pasted.trim()) return
    try {
      const gone = cleanSignature(pasted, { for: 'save', pictures: new Set() }).removed
      if (gone.length) setRemoved({ items: gone, pasted: true })
    } catch {
      // The cleaner is the server's to build; without it the save's own list says it.
    }
  }

  const rows = inList(current.id) || renaming !== current.id ? list.signatures : [...list.signatures, current]
  const unfit = fit !== undefined && !fit.fits
  const lastSaved = list.signatures.find((s) => s.id === current.id)?.savedAt

  let status: { text: string; bad?: boolean } = { text: '' }
  if (state.kind === 'failed') status = { text: 'Not saved', bad: true }
  else if (state.kind === 'saving') status = { text: 'Saving…' }
  else if (!list.signatures.length && !current.html.trim()) status = { text: 'No signature yet' }
  else if (!current.html.trim()) status = { text: 'Empty' }
  else if (state.kind === 'saved') status = { text: savedText(state.at) }
  else if (lastSaved) status = { text: savedText(lastSaved) }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-col rounded-xl border border-input transition-shadow focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        {rows.length > 0 && (
          <div className="flex flex-col">
            {rows.map((sig, i) => (
              <SignatureRow
                key={sig.id}
                sig={sig}
                first={i === 0}
                selected={sig.id === current.id}
                isDefault={several && sig.id === list.defaultSignature}
                several={several}
                renaming={renaming === sig.id}
                onPick={() => pick(sig.id === current.id ? current : sig)}
                onRename={() => setRenaming(sig.id)}
                onRenamed={(name) => rename(sig.id === current.id ? current : sig, name)}
                onMakeDefault={() => void makeDefault(sig)}
                onDelete={() => void remove(sig)}
              />
            ))}
          </div>
        )}
        <div className={cn('flex items-center gap-2 border-b py-1.5 pr-2.5 pl-1.5', rows.length > 0 && 'border-t')}>
          <Tabs value={tab} onValueChange={(v) => switchTab(v as Tab)}>
            <TabsList aria-label="How to edit">
              <TabsTrigger value="write">Write</TabsTrigger>
              <TabsTrigger value="html">HTML</TabsTrigger>
            </TabsList>
          </Tabs>
          <span className="flex-1" />
          {status.bad ? (
            <span className="flex items-center gap-1 text-xs font-medium text-destructive">
              <CircleAlertIcon className="size-3" />
              {status.text}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">{status.text}</span>
          )}
        </div>
        {tab === 'write' ? (
          unfit && fit.html === current.html ? (
            <div className="flex min-h-15 items-center gap-3 p-3.5">
              <p className="min-w-0 flex-1 text-sm text-muted-foreground">The editor cannot show this signature without changing its layout.</p>
              <Button variant="outline" size="sm" onClick={() => switchTab('html')}>
                <CodeIcon data-icon="inline-start" />
                Edit as HTML
              </Button>
            </div>
          ) : (
            <>
              <div
                className="m-2 min-h-22 rounded-md p-1.5"
                style={PAPER}
                onPasteCapture={(e) => onPaste(e.clipboardData.getData('text/html'))}
              >
                <SignatureWriter
                  key={`${current.id}:${generation}`}
                  value={current.html}
                  pictures={pictures}
                  imageSrc={imageSrc}
                  onChange={(html) => edit(html, 'write')}
                  onFit={(html, fits) => setFit({ html, fits })}
                  onReady={setHandle}
                />
              </div>
              <div className="border-t px-2 py-1">
                <RichTextToolbar editor={handle} picture />
              </div>
            </>
          )
        ) : (
          <>
            <SourceEditor
              value={source}
              onChange={(text) => {
                setSource(text)
                edit(text, 'html')
              }}
            />
            {unfit && (
              <div className="flex flex-col gap-2 border-t px-3.5 py-3">
                <span className="text-xs text-muted-foreground">Result</span>
                <SignaturePreview account={account} html={current.html} />
              </div>
            )}
          </>
        )}
      </div>
      {refused.map((r, i) => (
        <ProblemAlert
          key={`${r.name}:${i}`}
          title={`${r.name} was not added`}
          description={r.reason}
          action={
            <Button
              variant="outline"
              size="sm"
              disabled={!handle || tab !== 'write'}
              onClick={() => {
                setRefused([])
                handle?.choosePicture()
              }}
            >
              <ImageIcon data-icon="inline-start" />
              Choose another file
            </Button>
          }
        />
      ))}
      {webFailed.length > 0 && <WebPicturesNote failed={webFailed} handle={tab === 'write' ? handle : null} onLeft={setWebFailed} />}
      {state.kind === 'failed' && (
        <ProblemAlert
          title="Not saved"
          description={`${state.error.trim().replace(/\.?$/, '.')} What you wrote is still here; ${
            lastSaved ? `messages keep the signature saved at ${format(lastSaved, 'HH:mm')} until this one is.` : 'messages go without it until it is saved.'
          }`}
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                waiting.current = latest.current.current
                void flush()
              }}
            >
              <RotateCcwIcon data-icon="inline-start" />
              Try again
            </Button>
          }
        />
      )}
      {removed && (
        <Alert>
          <TriangleAlertIcon className="text-warning-text" />
          <AlertTitle>{removedTitle(removed.items.length, removed.pasted)}</AlertTitle>
          <AlertDescription>
            <p>Mail apps block these, so recipients would not have seen them:</p>
            <ul className="list-disc pl-4.5">
              {removed.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </AlertDescription>
          <div className="col-start-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setRemoved(undefined)}>
              Dismiss
            </Button>
          </div>
        </Alert>
      )}
    </div>
  )
}

/** One signature in the list: its name (a click edits it), Default, and ⋯; or the name being typed (Add, Rename). */
function SignatureRow({
  sig,
  first,
  selected,
  isDefault,
  several,
  renaming,
  onPick,
  onRename,
  onRenamed,
  onMakeDefault,
  onDelete
}: {
  sig: Signature
  first: boolean
  selected: boolean
  isDefault: boolean
  several: boolean
  renaming: boolean
  onPick: () => void
  onRename: () => void
  onRenamed: (name: string) => void
  onMakeDefault: () => void
  onDelete: () => void
}) {
  return (
    <div className={cn('flex min-h-9 items-center gap-1.5 pr-1 pl-2', !first && 'border-t', first && 'rounded-t-xl', selected && 'bg-muted')}>
      {renaming ? (
        <NameField name={sig.name} onDone={onRenamed} />
      ) : (
        <button type="button" aria-pressed={selected} className="flex h-9 min-w-0 flex-1 items-center gap-2 pl-1 text-left text-sm outline-none focus-visible:underline" onClick={onPick}>
          <span className={cn('truncate', selected && 'font-medium')}>{sig.name}</span>
          {isDefault && (
            <Badge variant={selected ? 'outline' : 'secondary'} className={cn(selected && 'bg-background')}>
              Default
            </Badge>
          )}
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label={`More for ${sig.name}`}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onSelect={onRename}>
            <PencilIcon />
            Rename
          </DropdownMenuItem>
          {several && (
            <DropdownMenuItem disabled={isDefault} onSelect={onMakeDefault}>
              <CheckIcon />
              Make default
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            <Trash2Icon />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** A signature's name being typed: Enter (or leaving it) keeps it, Esc keeps the one before. */
function NameField({ name, onDone }: { name: string; onDone: (name: string) => void }) {
  const [value, setValue] = useState(name)
  const done = useRef(false)
  const finish = (next: string) => {
    if (done.current) return
    done.current = true
    onDone(next)
  }
  return (
    <Input
      aria-label="Signature name"
      value={value}
      autoFocus
      // After the menu that asked for it gives the focus back.
      onFocus={(e) => e.currentTarget.select()}
      className="h-6.5 min-w-0 flex-1 px-2"
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          finish(value)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          finish(name)
        }
      }}
      onBlur={() => finish(value)}
    />
  )
}

/**
 * Write: Renshi's editor holding one signature (`mode="signature"`), started from `value` (read once: a new `key`
 * starts it again). `onFit` names the HTML it was started from.
 */
function SignatureWriter({
  value,
  pictures,
  imageSrc,
  onChange,
  onFit,
  onReady
}: {
  value: string
  pictures: RichTextPictures
  imageSrc: (src: string) => string | Promise<string>
  onChange: (html: string) => void
  onFit: (html: string, fits: boolean) => void
  onReady: (handle: RichTextEditorHandle | null) => void
}) {
  const [start] = useState(value)
  useEffect(() => () => onReady(null), []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <RichTextEditor
      value={start}
      format="html"
      mode="signature"
      placeholder={PLACEHOLDER}
      blockHandle={false}
      pictures={pictures}
      imageSrc={imageSrc}
      onChange={onChange}
      onFit={(fits) => onFit(start, fits)}
      onReady={onReady}
    />
  )
}

/** HTML: the source in numbered lines, to read, edit or paste into. */
function SourceEditor({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const lines = Math.max(1, value.split('\n').length)
  const field = useRef<HTMLTextAreaElement>(null)
  /** The text and selection last seen in the field: a text given from outside (a save's pictures) keeps the caret near. */
  const seen = useRef({ text: value, start: 0, end: 0 })
  const note = (el: HTMLTextAreaElement) => {
    seen.current = { text: el.value, start: el.selectionStart, end: el.selectionEnd }
  }
  useLayoutEffect(() => {
    const el = field.current
    const before = seen.current
    if (!el || before.text === value) return
    if (document.activeElement === el) el.setSelectionRange(movedCaret(before.text, value, before.start), movedCaret(before.text, value, before.end))
    note(el)
  }, [value])
  return (
    <div className="flex min-h-22 gap-3 overflow-x-auto p-3.5 font-mono text-xs leading-5">
      <div aria-hidden className="flex flex-none flex-col text-right text-muted-foreground tabular-nums select-none">
        {Array.from({ length: lines }, (_, i) => (
          <span key={i}>{i + 1}</span>
        ))}
      </div>
      <textarea
        ref={field}
        aria-label="Signature HTML"
        wrap="off"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        value={value}
        placeholder="<p>Your signature’s HTML</p>"
        className="field-sizing-content min-w-0 flex-1 resize-none overflow-hidden bg-transparent whitespace-pre outline-none placeholder:text-muted-foreground"
        onChange={(e) => {
          note(e.target)
          onChange(e.target.value)
        }}
        onSelect={(e) => note(e.currentTarget)}
      />
    </div>
  )
}

/**
 * The result under the source, when the editor cannot hold it: the HTML read inert, its pictures from the mailbox's,
 * cleaned as a stranger's would be (`safe-html.ts`), in its own shadow root on white. Links are never followed.
 */
function SignaturePreview({ account, html }: { account: AccountId; html: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let stale = false
    void (async () => {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      await Promise.all(
        Array.from(doc.querySelectorAll('img')).map(async (img) => {
          const src = img.getAttribute('src') ?? ''
          if (/^cid:/i.test(src.trim())) img.setAttribute('src', await mail.signaturePicture(account, src).catch(() => ''))
        })
      )
      sanitize(doc.documentElement, false)
      const host = ref.current
      if (stale || !host) return
      const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
      const style = document.createElement('style')
      style.textContent = ':host { display: block; contain: content; overflow-x: auto; } .signature { padding: 12px; font: 14px/1.5 system-ui, sans-serif; } .signature img { max-width: 100%; }'
      const box = document.createElement('div')
      box.className = 'signature'
      box.append(...Array.from(document.importNode(doc.body, true).childNodes))
      root.replaceChildren(style, box)
    })()
    return () => {
      stale = true
    }
  }, [account, html])
  return <div ref={ref} className="overflow-hidden rounded-md" style={PAPER} onClickCapture={(e) => e.preventDefault()} />
}

/** A paste's web pictures that were not added: the signature works without them; the file chosen, or fetched again. */
function WebPicturesNote({ failed, handle, onLeft }: { failed: RichTextWebPicture[]; handle: RichTextEditorHandle | null; onLeft: (left: RichTextWebPicture[]) => void }) {
  const [trying, setTrying] = useState(false)
  const note = webPicturesNote(failed)
  return (
    <ProblemAlert
      title={note.title}
      description={note.description}
      action={
        <>
          <Button size="sm" disabled={!handle} onClick={() => handle?.choosePicture({ replace: failed[0].src })}>
            <ImageIcon data-icon="inline-start" />
            Choose the file
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!handle || trying}
            onClick={async () => {
              if (!handle) return
              setTrying(true)
              try {
                onLeft(await handle.fetchWebPictures())
              } catch (err) {
                toast.error(said(err))
              } finally {
                setTrying(false)
              }
            }}
          >
            <RotateCcwIcon data-icon="inline-start" />
            Try again
          </Button>
        </>
      }
    />
  )
}

/** Until the signatures are read: the tabs and the formatting row hold their place, not yet usable. */
function Loading() {
  return (
    <div className="flex flex-col rounded-xl border border-input" aria-busy>
      <div className="flex min-h-9 items-center px-3">
        <Skeleton className="h-3 w-30" />
      </div>
      <div className="flex items-center border-y py-1.5 pl-1.5">
        <Tabs value="write">
          <TabsList aria-label="How to edit">
            <TabsTrigger value="write" disabled>
              Write
            </TabsTrigger>
            <TabsTrigger value="html" disabled>
              HTML
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="flex min-h-22 flex-col gap-2 p-3.5">
        <Skeleton className="size-13 rounded-lg" />
        <Skeleton className="h-3 w-44" />
        <Skeleton className="h-3 w-64" />
      </div>
      <div className="border-t px-2 py-1">
        <RichTextToolbar editor={null} picture />
      </div>
    </div>
  )
}
