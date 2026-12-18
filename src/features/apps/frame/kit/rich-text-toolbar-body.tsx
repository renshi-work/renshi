import type { RichTextToolbarProps } from '@renshi/app-sdk'
import { NoteFormatBar } from '@/editor'
import { handleEditor, handlePictures, handleSignatures } from './rich-text-editors'

/** RichTextToolbar's buttons, once TipTap is loaded (RichTextToolbar.tsx): Renshi's mail formatting bar. */
export default function RichTextToolbarBody({ editor, foldBelow, picture, signature, className }: RichTextToolbarProps) {
  const found = handleEditor(editor)
  // The picture button: an editor with `pictures`, unless the app says not; the Signature button alike, with `signatures`.
  const pictures = picture === false ? undefined : handlePictures(editor)
  const signatures = signature === false ? undefined : handleSignatures(editor)
  return <NoteFormatBar editor={found && !found.isDestroyed ? found : null} foldBelow={foldBelow} picture={pictures} signature={signatures} className={className} />
}
