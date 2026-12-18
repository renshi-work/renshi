import type { Editor } from '@tiptap/react'
import { linkAddress } from './link-address'

/** What the formatting buttons (`NoteFormatBar`) and an app's `RichTextEditorHandle.format` apply to the selection. */
export type NoteFormat = 'bold' | 'italic' | 'underline' | 'strike' | 'link' | 'bulletList' | 'orderedList' | 'blockquote' | 'clear' | 'size' | 'color'

/** A mail editor's text sizes (`FontSize`, a `<span style="font-size">` an email keeps): '' is the reader's own. */
export const TEXT_SIZES = [
  { label: 'Small', value: '13px' },
  { label: 'Normal', value: '' },
  { label: 'Large', value: '18px' }
] as const

/** A size the formatting row no longer offers, still named where text was written in it. */
export const OLD_TEXT_SIZES = [{ label: 'Huge', value: '24px' }] as const

/** What the formatting row calls a size: one of its own, Huge, else the size as written ("15px"). */
export function sizeLabel(size: string): string {
  return [...TEXT_SIZES, ...OLD_TEXT_SIZES].find((s) => s.value === size)?.label ?? size
}

/**
 * A mail editor's text colours: mid-tones that read on a light and a dark page alike, written into the email itself
 * (`<span style="color">`), so they are colours, not the theme's tokens. '' is the reader's own.
 */
export const TEXT_COLOURS = [
  { label: 'Default', value: '' },
  { label: 'Grey', value: '#71717a' },
  { label: 'Red', value: '#dc2626' },
  { label: 'Orange', value: '#ea580c' },
  { label: 'Yellow', value: '#ca8a04' },
  { label: 'Green', value: '#16a34a' },
  { label: 'Blue', value: '#2563eb' },
  { label: 'Purple', value: '#9333ea' },
  { label: 'Pink', value: '#db2777' }
] as const

/** A size or colour an app may set: a CSS length or colour, nothing that could carry more into the style attribute. */
const SAFE_STYLE = /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d.,\s%]+\)|\d+(\.\d+)?(px|pt|em|rem|%))$/i

/**
 * Applies `format` to the selection, the editor focused. `link` takes the address (an empty one takes the link off; with
 * nothing selected the address is written, linked); `size` a CSS size and `color` a colour ('' for the default).
 * `clear` takes off every mark but links. True when it applied.
 */
export function applyFormat(editor: Editor, format: NoteFormat, value = ''): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false
  const chain = editor.chain().focus()
  switch (format) {
    case 'bold':
      return chain.toggleBold().run()
    case 'italic':
      return chain.toggleItalic().run()
    case 'underline':
      return chain.toggleUnderline().run()
    case 'strike':
      return chain.toggleStrike().run()
    case 'bulletList':
      return chain.toggleBulletList().run()
    case 'orderedList':
      return chain.toggleOrderedList().run()
    case 'blockquote':
      return chain.toggleBlockquote().run()
    case 'link': {
      const href = value.trim() ? linkAddress(value) : null
      if (!href) return chain.extendMarkRange('link').unsetLink().run()
      if (editor.state.selection.empty && !editor.isActive('link')) {
        return chain.insertContent({ type: 'text', text: value.trim(), marks: [{ type: 'link', attrs: { href } }] }).run()
      }
      return chain.extendMarkRange('link').setLink({ href }).run()
    }
    case 'size':
      if (!editor.can().setFontSize?.('1px')) return false
      return value && SAFE_STYLE.test(value) ? chain.setFontSize(value).run() : chain.unsetFontSize().run()
    case 'color':
      if (!editor.can().setColor?.('#000')) return false
      return value && SAFE_STYLE.test(value) ? chain.setColor(value).run() : chain.unsetColor().run()
    case 'clear': {
      let cleared = chain
      for (const name of Object.keys(editor.schema.marks)) if (name !== 'link') cleared = cleared.unsetMark(name)
      return cleared.run()
    }
  }
}

/** The selection's size and colour as set ('' for the default). */
export function textStyleOf(editor: Editor): { size: string; color: string } {
  const attrs = editor.getAttributes('textStyle') as { fontSize?: string | null; color?: string | null }
  return { size: attrs.fontSize ?? '', color: attrs.color ?? '' }
}
