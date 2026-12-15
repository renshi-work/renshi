import type { ReactNode } from 'react'
import type { CommentAnchor } from '../../shared'
import type { ThreadMarks } from './use-threads'
import type { Passage } from './types'

/** What the page gives a view of the file's text. */
export interface TextViewProps {
  name: string
  text: string
  /** Changes when `text` is replaced other than by this view: it then shows it anew. */
  revision: string
  readOnly: boolean
  onEdit(text: string | (() => string)): void
  marks: ThreadMarks
  /** Comments are taken here. */
  onComment?: (anchor: CommentAnchor) => void
  onAddToChat?: (passage: Passage) => void
  /** Whether the passages missing now are to be told (not while an old version shows). */
  judges: boolean
  /** Places the find widget over the view, clear of the Comments panel; its end goes to `onFindBottom`. */
  findSlot: (bar: ReactNode) => ReactNode
  onFindBottom: (bottom: number) => void
}
