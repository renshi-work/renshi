import type { ReactNode } from 'react'
import type { CommentAnchor } from '../../shared'
import type { Keep } from './kept-views'
import type { ThreadMarks } from './use-threads'
import type { Passage } from './types'

/** What the page does with the editor on screen. */
export interface ViewHandle {
  focus(): void
  /** What scrolls the text. */
  scroller: HTMLElement
  /** Scrolls as little as it takes to have the caret in view. */
  showCaret(): void
  /** Puts the caret on a line (from 1) and shows it; none in a document, whose source has the lines. */
  showLine?(line: number): void
  /** Makes the text `text` as an edit of the user's, which undo takes back; false: this view cannot. */
  replaceText(text: string): boolean
}

/** What the page gives a view of the file's text. */
export interface TextViewProps {
  name: string
  text: string
  /** Changes when `text` is replaced other than by this view: it then shows it anew. */
  revision: string
  readOnly: boolean
  /** The text of the file now, what was typed a moment ago included: `text` may be from just before. */
  textNow: () => string
  /** Where the view leaves its undo, caret and scroll for the next time; none for an old version. */
  keep?: <T>(kind: 'code' | 'document') => Keep<T>
  /** Asked when text comes from outside: true has the first place it changed shown. */
  showsChange: () => boolean
  onHandle: (handle: ViewHandle | null) => void
  onEdit(text: string | (() => string)): void
  marks: ThreadMarks
  /** Comments are taken here. */
  onComment?: (anchor: CommentAnchor) => void
  onAddToChat?: (passage: Passage) => void
  /** Whether the passages missing now are to be told (not while an old version shows). */
  judges: boolean
  /** Places the find widget over the view. */
  findSlot: (bar: ReactNode) => ReactNode
}
