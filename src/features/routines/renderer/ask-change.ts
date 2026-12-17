/** A piece of a changed value: kept as it was, taken out, or put in. */
export interface ChangePart {
  kind: 'same' | 'removed' | 'added'
  text: string
}

/** From here on a value is a text someone rereads, not a short phrase: only its changed part stands out. */
const LONG = 60

/**
 * How a changed value is drawn: a short one whole, before then after ("Weekdays at 09:00" struck, "Weekdays at
 * 08:00"); a long one (a message) once, with the words it keeps at its start and end muted around what changed.
 */
export function changeParts(before: string, after: string): ChangePart[] {
  const whole: ChangePart[] = [
    { kind: 'removed', text: before },
    { kind: 'added', text: after }
  ]
  const shorter = Math.min(before.length, after.length)
  if (Math.max(before.length, after.length) < LONG) return whole
  const was = before.split(/(?<=\s)/)
  const is = after.split(/(?<=\s)/)
  // The last word of one may lack the space the other has after it.
  const same = (a: string | undefined, b: string | undefined) => a !== undefined && b !== undefined && a.trimEnd() === b.trimEnd()
  let start = 0
  while (start < was.length && start < is.length && same(was[start], is[start])) start++
  let end = 0
  while (end < was.length - start && end < is.length - start && same(was[was.length - 1 - end], is[is.length - 1 - end])) end++
  const join = (words: string[]) => words.join('')
  const head = join(is.slice(0, start))
  const tail = join(is.slice(is.length - end))
  // Another text altogether: a word or two in common would only scatter it.
  if (head.length + tail.length < shorter / 2) return whole
  const parts: ChangePart[] = [
    { kind: 'same', text: head },
    { kind: 'removed', text: join(was.slice(start, was.length - end)) },
    { kind: 'added', text: join(is.slice(start, is.length - end)) },
    { kind: 'same', text: tail }
  ]
  return parts.filter((part) => part.text)
}
