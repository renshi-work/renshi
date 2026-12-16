/** Names shorter than this are never shortened in their middle: their end alone would be most of them. */
const SHORT = 16
/** What is kept of a name before its extension. */
const BEFORE_EXTENSION = 6

/**
 * A name in two parts, the end of which always shows: "an-extremely-long-component-name.integ" and "ration.test.tsx". `tail`: how many
 * characters the end has at least; left out, the extensions and a little before them. A short name is all in the first, and
 * one without an extension (a folder's): its end says no more than its start.
 */
export function middleSplit(text: string, tail?: number): [head: string, tail: string] {
  if (text.length < SHORT) return [text, '']
  const extension = /(\.[a-z\d]{1,8}){1,2}$/i.exec(text)?.[0].length ?? 0
  if (!extension && tail === undefined) return [text, '']
  // At most half: both ends say something.
  const end = Math.min(tail ?? extension + BEFORE_EXTENSION, Math.floor(text.length / 2))
  return [text.slice(0, text.length - end), text.slice(text.length - end)]
}
