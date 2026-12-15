/** What the rule reads of a document (main has no DOM types, and runs it in a page's own frame). */
interface Field {
  tagName: string
  type?: string
  value?: string
  className?: unknown
  isContentEditable?: boolean
  textContent: string | null
  shadowRoot?: { activeElement: Field | null } | null
  parentElement: Field | null
  querySelector(selector: string): unknown
}
export interface CaretDocument {
  activeElement: unknown
  getSelection(): { modify(alter: string, direction: string, granularity: string): void } | null
}

/**
 * ⌘← / ⌘→ are the previous / next chat's keys on macOS, and the caret's in a text field. The rule: in a text field that
 * holds text they stay the caret's; anywhere else, an empty field included, they change chat. This says what has the
 * focus, and with `move` takes the caret of a field with text to the start (-1) or end (1) of its line, as the menu key
 * that took the press must.
 *
 * Self-contained, only ES the pages run: main sends its source to the focused page (`caretScript`).
 */
export function caretField(document: CaretDocument, move?: 1 | -1): 'text' | 'empty' | 'none' {
  let el = document.activeElement as Field | null
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
  if (!el) return 'none'
  let text: boolean
  // The terminal's hidden field keeps what was last pasted or composed; nothing in it is being written.
  if (el.tagName === 'TEXTAREA') text = !!el.value && !String(el.className).includes('xterm-helper-textarea')
  else if (el.tagName === 'INPUT') {
    if (!['text', 'search', 'url', 'email', 'tel', 'password', 'number'].includes(el.type ?? 'text')) return 'none'
    text = !!el.value
  } else if (el.isContentEditable) {
    // An attachment or a mention in the message box counts as text.
    while (el.parentElement?.isContentEditable) el = el.parentElement
    text = !!el.textContent?.trim() || !!el.querySelector('[contenteditable="false"], img')
  } else return 'none'
  if (text && move) document.getSelection()?.modify('move', move > 0 ? 'right' : 'left', 'lineboundary')
  return text ? 'text' : 'empty'
}

/** The rule as a script for a page's frame. */
export const caretScript = (move?: 1 | -1): string => `(${caretField.toString()})(document, ${move})`
