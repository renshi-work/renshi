import { createContext, useContext } from 'react'
import type { Draft, DraftKind } from '../types'
import type { Row } from './people'

/** A file being added to a draft, or refused: it joins `draft.attachments` once the server has it. */
export interface Upload {
  key: string
  file: File
  state: 'reading' | 'adding' | 'unreadable' | 'tooLarge'
  /** Bytes read so far. */
  read?: number
  /** Why it was refused, in the server's words. */
  why?: string
}

/** A message being written, where it shows: under its message (`inline`), or in a window docked bottom right. */
export interface Writing {
  draft: Draft
  place: 'inline' | 'window'
  /** A window minimised to its bar. */
  min: boolean
  status: 'writing' | 'sending' | 'failed'
  /** Why the last Send failed, said over the foot. */
  error?: string
  /** What Send refused, said under each row. */
  problems?: Partial<Record<Row, string>>
  uploads: Upload[]
  /** Changed since it opened: its "Draft saved" shows. */
  edited: boolean
  /** Shown back under its message and not yet touched: drawn quieter. */
  back: boolean
  /** What it held when it opened (`fingerprint`). */
  start: string
  /** Started here: closed unchanged, it leaves nothing behind. */
  fresh: boolean
  /** Bumped when the writer should take the focus. */
  focus: number
}

/** What the writing parts do, given by `ComposeProvider`. */
export interface Writer {
  items: Writing[]
  /** The draft the "This message" commands act on: the last one focused or opened. */
  active?: Writing
  change(id: string, patch: Partial<Draft>): void
  /** Keeps the draft here now, its changes so far included (the server then reads its mailbox): false when it failed. */
  saveNow(id: string): Promise<boolean>
  send(id: string): void
  /** Esc or ×: kept as a draft (in the mailbox's Drafts too). */
  close(id: string): void
  discard(id: string): void
  popOut(id: string): void
  minimise(id: string, min: boolean): void
  attach(id: string, files: File[]): void
  retryUpload(id: string, key: string): void
  dropUpload(id: string, key: string): void
  removeAttachment(id: string, attachmentId: string): void
  switchKind(id: string, kind: Exclude<DraftKind, 'new'>): void
  /** Focused: it becomes the active one, and no longer quieter. */
  activate(id: string): void
  /** The writer's file picker, for "Attach files…" in ⌘K. */
  setPicker(id: string, open: (() => void) | undefined): void
  pick(id: string): void
  /** The writer's editor's `settled()`: Send waits for the pictures being added before it saves. */
  setSettled(id: string, settled: (() => Promise<void>) | undefined): void
}

export const WriterContext = createContext<Writer | null>(null)

export function useWriter(): Writer {
  const found = useContext(WriterContext)
  if (!found) throw new Error('useWriter outside ComposeProvider')
  return found
}

/** What an error says, for a toast or the Not sent line. */
export const said = (err: unknown) => (err instanceof Error ? err.message : String(err))
