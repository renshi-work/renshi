import type { Editor } from '@tiptap/react'
import type { RichTextEditorHandle } from '@renshi/app-sdk'
import type { NoteFormatPicture, NoteFormatSignature } from '@/editor'

/**
 * Each RichTextEditor's TipTap editor, by the handle the app was given (`onReady`): RichTextToolbar formats the one the
 * app hands it. Type-only TipTap here, so the toolbar's own chunk loads TipTap only once it draws.
 */
const editors = new WeakMap<RichTextEditorHandle, Editor>()

export const setHandleEditor = (handle: RichTextEditorHandle, editor: Editor) => void editors.set(handle, editor)
export const handleEditor = (handle: RichTextEditorHandle | null | undefined): Editor | null => (handle && editors.get(handle)) || null

/** The editors with `pictures`: what RichTextToolbar's picture button adds the files picked through. */
const pictures = new WeakMap<RichTextEditorHandle, NoteFormatPicture>()

export const setHandlePictures = (handle: RichTextEditorHandle, picture: NoteFormatPicture) => void pictures.set(handle, picture)
export const handlePictures = (handle: RichTextEditorHandle | null | undefined): NoteFormatPicture | undefined => (handle && pictures.get(handle)) || undefined

/** The editors with `signatures`: what RichTextToolbar's Signature button holds. */
const signatures = new WeakMap<RichTextEditorHandle, NoteFormatSignature>()

export const setHandleSignatures = (handle: RichTextEditorHandle, signature: NoteFormatSignature) => void signatures.set(handle, signature)
export const handleSignatures = (handle: RichTextEditorHandle | null | undefined): NoteFormatSignature | undefined => (handle && signatures.get(handle)) || undefined
