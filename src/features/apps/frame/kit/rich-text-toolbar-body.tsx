import type { RichTextToolbarProps } from '@renshi/app-sdk'
import { NoteFormatBar } from '@/editor'
import { handleEditor, handlePictures } from './rich-text-editors'

/** RichTextToolbar's buttons, once TipTap is loaded (RichTextToolbar.tsx): Renshi's mail formatting bar. */
export default function RichTextToolbarBody({ editor, foldBelow, picture, className }: RichTextToolbarProps) {
  const found = handleEditor(editor)
  // The picture button: an editor with `pictures`, unless the app says not.
  const pictures = picture === false ? undefined : handlePictures(editor)
  return <NoteFormatBar editor={found && !found.isDestroyed ? found : null} foldBelow={foldBelow} picture={pictures} className={className} />
}
