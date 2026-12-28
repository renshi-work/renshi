import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { ChatId } from '../../../../shared/core/ids'
import type { CommentAnchor, PageComment, PageCommentPatch } from '../../shared'
import type { NameEditing } from '@/workspace/list-tab'

/*
 * What a tab gives the page of an open file. The page never asks which tab it is in: what a tab leaves out is not there.
 */

/** A file or folder in a folder's menu. */
export interface PathFile {
  label: string
  folder?: boolean
  current?: boolean
  onSelect(): void
}

/** One segment of the path in the header; the last one is what is open. */
export interface PathSegment {
  label: string
  /** What a folder holds, folders first, in the menu the segment opens: known, or listed as it opens. */
  files?: PathFile[] | (() => Promise<PathFile[]>)
  /** Without `files`: what a click does (rename an artifact). `actionLabel` names it for a screen reader. */
  onSelect?: () => void
  actionLabel?: string
  /** The last segment only: its name is a field (renamed in place), the reason a name is refused under the header. */
  editing?: NameEditing | null
}

/** An entry of the ⋯ menu. */
export interface PageMenuItem {
  icon: LucideIcon
  label: string
  onSelect?: () => void
  disabled?: boolean
  destructive?: boolean
  /** Its key, in `shared/core/shortcuts` form ("f2"). */
  keys?: string
  /** What its submenu holds (`DropdownMenuItem`s), in place of `onSelect` ("Open in"). */
  submenu?: ReactNode
}

/** The header, above a file's page or above anything else a tab shows (a folder, an app). */
export interface PageHeaderProps {
  path: PathSegment[]
  /** Before the path: "Show the list" while it is hidden. */
  leading?: ReactNode
  /** Back to the list this page covers (a narrow workspace): the path is then the last segment alone. */
  onBack?: () => void
  /** The tab's own buttons, before the page's icons ("Install app"). */
  actions?: ReactNode
  attached: boolean
  onAttach: () => void
  /** The ⋯ menu's groups, a line between them; "Copy contents" comes first by itself for a text file. */
  menu: PageMenuItem[][]
}

/** The comments on the open file: the tab keeps and sends them, the page shows them where they belong. */
export interface PageComments {
  list: PageComment[]
  /** Saves a new one for the next message of `chat` (nothing: the chat on screen; null: a new chat). */
  add(anchor: CommentAnchor, body: string, chat?: ChatId | null): Promise<unknown>
  /** Its text, its status, where its passage is now (edits move it), or that its passage is gone. */
  update(id: string, patch: PageCommentPatch): Promise<unknown>
  reply(id: string, body: string): Promise<unknown>
  remove(id: string): Promise<unknown>
  /** Puts what carries its unsent comments in the chat on screen again (once its chip was taken off), and shows that chat's message box. */
  attach?(): Promise<unknown>
}

/** Selected text to hand to the chat. `lines`: where it is in the file, when it was selected in its text. */
export interface Passage {
  text: string
  lines?: { from: number; to: number }
}

/** Ways to open the file elsewhere; each is offered where it helps, and left out when the tab has none. */
export interface OpenElsewhere {
  /** A text too large to show whole. */
  inEditor?: () => void
  /** Documents and data only (`isOpenableFile`), never a program. */
  inDefaultApp?: () => void
  reveal?: () => void
}

/** A saved version shown in place of the file, read-only. */
export interface ShownVersion {
  id: string
  text: string
  /** "v3 · Agent". */
  label: string
  onRestore: () => void
  onBack: () => void
}
