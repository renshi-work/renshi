/**
 * What the renderer knows of one Attachable kind (docs/adr/0002). A leaf: a feature defines its kinds against it
 * (`downloadRendererKind`…), and core lists them all in `KINDS` (@/attachables), which features never import.
 */
import type { ComponentType } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { SessionData } from '../../../shared/core/sessions'
import type { WorkspaceTab } from '../../../shared/core/workspace'
import type { MentionGroup } from '@/chat/composer/use-mentions'
import type { RevealItem } from '@/workspace/tab-entry'

export interface RendererKind<A> {
  /** The kind's name: "Recording", "Download". */
  label: string
  icon: LucideIcon
  /** The workspace tab its pill shows it in, as the hover card names it. */
  tabLabel(a: A): string
  /** One line under its title. */
  summary(a: A): string
  /** Its picture, relative to its folder (loaded as a data URL). */
  thumbnail?(a: A): string | undefined
  /** Where a click on its pill shows it: the tab, and the item to select there. */
  reveal(a: A, session: SessionData): RevealTarget
  /** Its group in the composer's @ menu; none: not offered there. */
  mention?(a: A): Exclude<MentionGroup, 'Files'> | null
  /**
   * Its group in the composer's paperclip (and so offered to @); none or null: not offered there (the one-message
   * references). `attached`: it goes with the chat's next message.
   */
  paperclip?(a: A, ctx: { attached: boolean }): PaperclipGroup | null
  /** Lists show its own pill icon and no kind label: it says what it is itself (an upload's "PNG image"). */
  selfDescribing?: true
  /** What a click on its pill does; none: `'reveal'` (its workspace tab). */
  open?(a: A, ctx: OpenContext): OpenAction
  /** Text it holds that can go back into the message box (a pasted text's "Insert as text"). */
  inlineText?: {
    has(a: A): boolean
    read(a: A, sessionId: string): Promise<string>
  }
  /** The id of the whole item it stands for (an agent artifact's, for a ref to all of it); none: undefined. */
  refersTo?(a: A): string | undefined
  /** Its pill in a message. */
  pill: PillKind<A>
}

/** The paperclip's groups, in the order it lists them. */
export const PAPERCLIP_GROUPS = ['Uploads', 'Captures'] as const
export type PaperclipGroup = (typeof PAPERCLIP_GROUPS)[number]

/** What `open` is told. */
export interface OpenContext {
  /** The session's copy went out with a message. */
  sent: boolean
  /** The session whose chat shows it. */
  sessionId: string
  /** Its project (a path, or No project's). */
  project: string
  /** The computer's default browser (features cannot import `@/lib/clients`). */
  openExternal(url: string): void
}

/**
 * `'reveal'`: shown in its workspace tab; `'preview'`: its kind's `pill.Preview` is mounted by the chat; a function:
 * the kind's own navigation (an app item opens in its app). Side effects on data stay session slice hooks.
 */
export type OpenAction = 'reveal' | 'preview' | (() => void)

export interface RevealTarget {
  tab: WorkspaceTab
  item?: RevealItem
}

/** The session's comments, for `PillKind.pendingComments`. */
export type CommentedSession = Pick<SessionData, 'meta' | 'comments' | 'fileComments'>

/** How its pill differs from the others'. */
export interface PillKind<A> {
  /** Shown when there is no picture. */
  Icon: ComponentType<{ attachable: A; className?: string }>
  /** A picture served from its folder (renshi-artifact://) instead of the thumbnail's data URL; null: none. */
  image?(a: A, sessionId: string): string | null
  /** The comments on it that its next message would take, saved but not sent yet. */
  pendingComments?(a: A, session: CommentedSession): number
  /** A count shown before the title (the comments it went with); `pending`: `pendingComments`, in the composer. */
  count?(a: A, pending: number): number
  /** In place of the title. */
  Label?: ComponentType<{ attachable: A }>
  /** The hover card. */
  Details: ComponentType<PillDetailsProps<A>>
  /** What its pill opens when `open` says `'preview'` (an upload's preview dialog); `attachable` null: closed. */
  Preview?: ComponentType<PreviewProps<A>>
  /**
   * A card drawn under a sent message's bubble when its `count` is above 0 (an agent artifact or a project file with the
   * comments that went with it). It names the attachment, so a message without words is the card alone, its pill left out.
   */
  AfterMessage?: ComponentType<{ attachable: A; onOpen: () => void }>
}

export interface PreviewProps<A> {
  sessionId: string
  /** Null once closed (kept mounted so it can animate out). */
  attachable: A | null
  onClose: () => void
  /** Still in the composer: its text back into the message box. */
  onInsertText?: () => void
}

export interface PillDetailsProps<A> {
  attachable: A
  kind: RendererKind<A>
  /** The session whose chat shows the pill (its files are served from it). */
  sessionId: string
  /** In a chat's composer: that chat (a clip's card says what sending does with its browser). */
  chatId?: ChatId
  thumbnail: string | null | undefined
  /** Things that went wrong in it (`attachableProblems`). */
  problems: number
  /** In the composer: the comments on it saved but not sent yet (`PillKind.pendingComments`). */
  pendingComments?: number
  /** Still in the composer. */
  unsent: boolean
  /** A pasted text: back into the message box at its place. */
  onInsertText?: () => void
}
