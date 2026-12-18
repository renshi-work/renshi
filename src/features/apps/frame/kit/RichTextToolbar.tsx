import { lazy, Suspense } from 'react'
import type { RichTextToolbarProps } from '@renshi/app-sdk'

/** The bar and TipTap, loaded the first time an app shows one (as RichTextEditor's body). */
const Body = lazy(() => import('./rich-text-toolbar-body'))

/**
 * `@renshi/ui`'s RichTextToolbar (SDK 1.6): a mail editor's formatting buttons (B, I, U, Link, lists, quote, clear, text
 * size and colour; with the editor's `pictures` Add picture, with its `signatures` Signature at the end), folded into
 * the room it has (the editor's `NoteFormatBar`). It formats the editor whose handle it is given (`onReady`'s); without one its buttons wait.
 */
export function RichTextToolbar(props: RichTextToolbarProps) {
  return (
    <Suspense fallback={null}>
      <Body {...props} />
    </Suspense>
  )
}
