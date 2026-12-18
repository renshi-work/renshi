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

/** The formatting bar's groups (`NoteFormatBar`): B, I, U, Link, picture; lists, quote, clear; size and colour. */
export type FormatGroupName = 'marks' | 'blocks' | 'style'

/**
 * How the bar folds as its room shrinks, one step at a time: first the blocks behind ⋯, then the Signature button's
 * word, then the marks too (⋯ becomes "Aa"), and last the style: then "Aa" holds every button but Signature. Size and
 * colour stay in the row while there is room for them.
 */
export const FOLDS = [
  { folded: [], word: true },
  { folded: ['blocks'], word: true },
  { folded: ['blocks'], word: false },
  { folded: ['marks', 'blocks'], word: false },
  { folded: ['marks', 'blocks', 'style'], word: false }
] as const satisfies { folded: readonly FormatGroupName[]; word: boolean }[]
export const LAST_FOLD = FOLDS.length - 1

/**
 * The step that fits `room` (px), from the step on screen (`at`, whose width `needs[at]` was just measured): one up while
 * it overflows, one down while the one below fits or was never measured (its width changes with the text's size and
 * what the bar holds). Below `foldBelow`, the last.
 */
export function foldStep(at: number, room: number, needs: readonly (number | undefined)[], foldBelow: number): number {
  if (room < foldBelow) return LAST_FOLD
  if (at < LAST_FOLD && (needs[at] ?? 0) > room) return at + 1
  if (at > 0 && (needs[at - 1] === undefined || needs[at - 1]! <= room)) return at - 1
  return at
}
