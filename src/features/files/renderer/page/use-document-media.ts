import { useMemo, useState } from 'react'
import type { Editor } from '@tiptap/react'
import type { Node as PmNode } from '@tiptap/pm/model'
import { saveWebMedia, webMedia, type NoteMedia, type WebMedia } from '@/editor'
import type { AddedMedia, MediaToAdd } from '../../shared'
import { mediaGiven } from '../given-files'
import { addingRefused, dismissed, mediaMessage, NO_NOTE, pasteBrought, savingEnded, savingStarted, type MediaNote } from './media-note'

/** Media added to a document: what its editor is given, and what the bar says (`MediaBar`). `add` is left out where nothing can be. */
export function useDocumentMedia({ editor, doc, imageSrc, add }: { editor: Editor | null; doc: PmNode | null; imageSrc: (src: string) => string; add?: (media: MediaToAdd) => Promise<AddedMedia> }) {
  const [note, setNote] = useState<MediaNote>(NO_NOTE)
  const save = async (wanted: WebMedia[]) => {
    const web = wanted.filter((m) => !note.saving.some((s) => s.href === m.href))
    if (!editor || !add || !web.length) return
    setNote((now) => savingStarted(now, web))
    const reasons = await saveWebMedia(editor, web.map((m) => m.href), add, imageSrc)
    setNote((now) => savingEnded(now, web, reasons))
  }
  const media: NoteMedia | undefined = add && {
    read: mediaGiven,
    add,
    onRefused: (reasons) => setNote((now) => addingRefused(now, reasons)),
    onBrought: (brought) => setNote((now) => pasteBrought(now, brought)),
    keepsPasted: true,
    onSave: (web) => void save(web)
  }
  // Undone or taken out since, they are offered no more; nothing can be saved on a page that is read-only.
  const offered = !!add && !!note.offer
  const named = useMemo(() => new Set(offered && doc ? webMedia(doc, imageSrc).map((m) => m.href) : []), [offered, doc, imageSrc])
  return { media, save, message: mediaMessage(note, named), dismiss: () => setNote(dismissed) }
}
