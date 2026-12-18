import type { RichTextToolbarProps } from '@renshi/app-sdk'
import { NoteFormatBar } from '@/editor'
import { handleEditor } from './rich-text-editors'

/** RichTextToolbar's buttons, once TipTap is loaded (RichTextToolbar.tsx): Renshi's mail formatting bar. */
export default function RichTextToolbarBody({ editor, foldBelow, className }: RichTextToolbarProps) {
  const found = handleEditor(editor)
  return <NoteFormatBar editor={found && !found.isDestroyed ? found : null} foldBelow={foldBelow} className={className} />
}
