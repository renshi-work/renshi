import { DRAG_DATA_TYPES, type DragData, type DropEffect, type EffectAllowed } from '../shared/frame'

/**
 * The drag relay's events (docs/adr/0007, both sides: Renshi's window and an app's frame). Chromium delivers no drag
 * between a cross-origin frame and its parent, so the side the drag is over in fact tells the other the point, and that
 * side fires the drag's events on its own element there, with a `DataTransfer` of the drag's data. What a native drop
 * does by itself (text into a field) is done here when no handler took the drop.
 */

const STANDARD_TYPES: readonly string[] = Object.values(DRAG_DATA_TYPES)

/** The data a drag carries that the relay hands on (text, HTML, a link's address), read from a real drag's transfer. */
export function dragDataOf(transfer: DataTransfer | null): DragData {
  const data: DragData = {}
  if (!transfer) return data
  for (const [name, type] of Object.entries(DRAG_DATA_TYPES) as [keyof DragData, string][]) {
    const value = transfer.getData(type)
    if (value) data[name] = value
  }
  return data
}

/** The relayed types among a drag's (its data stays unread until the drop). */
export const relayedTypes = (types: readonly string[]): string[] => types.filter((type) => STANDARD_TYPES.includes(type))

/** The data by type on a `DataTransfer` (`empty`: its types only, as a drag shows them before the drop). */
export function transferValues(data: DragData, empty = false): Record<string, string> {
  const values: Record<string, string> = {}
  for (const [name, type] of Object.entries(DRAG_DATA_TYPES) as [keyof DragData, string][]) if (data[name] !== undefined) values[type] = empty ? '' : data[name]
  return values
}

/** The drop effect a drag starts with over a target, from the effects it allows (HTML's drag-and-drop model). */
export function defaultEffect(allowed: EffectAllowed): DropEffect {
  if (allowed === 'none') return 'none'
  if (allowed === 'move') return 'move'
  if (allowed === 'link' || allowed === 'linkMove') return 'link'
  return 'copy'
}

/** Whether `effect` is one of those `allowed` (else the drop is refused, as the browser refuses it). */
export function effectAllowed(effect: DropEffect, allowed: EffectAllowed): boolean {
  if (effect === 'none' || allowed === 'none') return false
  if (allowed === 'all' || allowed === 'uninitialized') return true
  return allowed.toLowerCase().includes(effect)
}

/**
 * What a target answered to a relayed `dragover`: the effect its handler set when it prevented the event, else, for a
 * field and a drag with text, what the browser's own default does (it takes the text), else nothing.
 */
export function answeredEffect(answer: { prevented: boolean; dropEffect: DropEffect; field: boolean; text: boolean; allowed: EffectAllowed }): DropEffect {
  const effect = answer.prevented ? answer.dropEffect : answer.field && answer.text ? defaultEffect(answer.allowed) : 'none'
  return effectAllowed(effect, answer.allowed) ? effect : 'none'
}

/** The text field (input, textarea, rich editor) an element is in, if it takes typing. */
export function fieldOf(element: Element | null): HTMLElement | null {
  const field = element?.closest<HTMLElement>('input, textarea, [contenteditable]') ?? null
  if (!field) return null
  if (field instanceof HTMLTextAreaElement) return field.disabled || field.readOnly ? null : field
  if (field instanceof HTMLInputElement) return !field.disabled && !field.readOnly && /^(text|search|url|email|tel|password|)$/.test(field.type) ? field : null
  return field.isContentEditable ? field : null
}

/**
 * A `DataTransfer` for one relayed event. One made in script keeps its `dropEffect` and `effectAllowed` at "none"
 * (Chromium writes them only on a real drag's), so both are the instance's own: a handler's choice is read back.
 */
export function relayTransfer(values: Record<string, string>, allowed: EffectAllowed): DataTransfer {
  const transfer = new DataTransfer()
  for (const [type, value] of Object.entries(values)) transfer.setData(type, value)
  let dropEffect: DropEffect = defaultEffect(allowed)
  let effect: EffectAllowed = allowed
  Object.defineProperty(transfer, 'dropEffect', { get: () => dropEffect, set: (value: DropEffect) => void (dropEffect = value) })
  Object.defineProperty(transfer, 'effectAllowed', { get: () => effect, set: (value: EffectAllowed) => void (effect = value) })
  return transfer
}

const fire = (target: Element, type: string, x: number, y: number, transfer: DataTransfer, related: Element | null = null) => {
  const event = new DragEvent(type, { bubbles: true, cancelable: type !== 'dragleave', composed: true, clientX: x, clientY: y, dataTransfer: transfer, relatedTarget: related })
  target.dispatchEvent(event)
  return event
}

/**
 * One relayed drag in a document: enter / over / leave on the element at each point (`hit`), the drop there, and the
 * text a field takes when no handler took the drop (`insertDroppedText`).
 */
export class RelayedDrag {
  private target: Element | null = null

  constructor(
    private hit: (x: number, y: number) => Element | null,
    private allowed: EffectAllowed
  ) {}

  /** The drag at (x, y) with these types (`values` empty): what the element there allows. */
  over(x: number, y: number, values: Record<string, string>): DropEffect {
    const element = this.hit(x, y)
    if (element !== this.target) {
      if (this.target) fire(this.target, 'dragleave', x, y, relayTransfer(values, this.allowed), element)
      if (element) fire(element, 'dragenter', x, y, relayTransfer(values, this.allowed), this.target)
      this.target = element
    }
    if (!element) return 'none'
    const transfer = relayTransfer(values, this.allowed)
    const event = fire(element, 'dragover', x, y, transfer)
    return answeredEffect({ prevented: event.defaultPrevented, dropEffect: transfer.dropEffect, field: !!fieldOf(element), text: DRAG_DATA_TYPES.text in values, allowed: this.allowed })
  }

  /** The drag left (back over its own page, or it ended without a drop here). */
  leave() {
    if (this.target) fire(this.target, 'dragleave', 0, 0, relayTransfer({}, this.allowed))
    this.target = null
  }

  /** The drop at (x, y) with the drag's data: the element's handler takes it, else a field takes its text. */
  drop(x: number, y: number, values: Record<string, string>): boolean {
    const element = this.hit(x, y)
    this.target = null
    if (!element) return false
    const event = fire(element, 'drop', x, y, relayTransfer(values, this.allowed))
    if (event.defaultPrevented) return true
    const text = values[DRAG_DATA_TYPES.text]
    const field = fieldOf(element)
    return !!text && !!field && insertDroppedText(field, x, y, text)
  }
}

type CaretDocument = Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null }

/** What the browser does with a text drop no handler took: the field takes focus and the text where it was dropped. */
export function insertDroppedText(field: HTMLElement, x: number, y: number, text: string): boolean {
  const doc = field.ownerDocument as CaretDocument
  field.focus()
  const caret = doc.caretPositionFromPoint?.(x, y)
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    const at = caret && (caret.offsetNode === field || field.contains(caret.offsetNode)) ? caret.offset : field.value.length
    field.setSelectionRange(at, at)
  } else if (caret && field.contains(caret.offsetNode)) {
    const range = doc.createRange()
    range.setStart(caret.offsetNode, caret.offset)
    range.collapse(true)
    doc.getSelection()?.removeAllRanges()
    doc.getSelection()?.addRange(range)
  }
  // As typed: the field's own input events, undo.
  if (doc.execCommand('insertText', false, text)) return true
  // A document without focus yet (a frame Renshi just focused): a plain field still takes it.
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return false
  field.setRangeText(text, field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length, 'end')
  field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromDrop', data: text }))
  return true
}
