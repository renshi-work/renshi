/**
 * About how long `value` is as JSON, or undefined once it passes `limit` or when it is not plain JSON data. Stops at the
 * limit, so a message made to be slow to measure (huge, cyclic) costs no more than one of the limit's size.
 */
export function jsonSize(value: unknown, limit: number): number | undefined {
  let size = 0
  const left: unknown[] = [value]
  while (left.length) {
    const item = left.pop()
    if (typeof item === 'string') size += item.length + 2
    else if (item === null || item === undefined || typeof item === 'boolean' || typeof item === 'number') size += 5
    else if (Array.isArray(item)) {
      size += item.length + 2
      if (size > limit) return undefined
      for (const entry of item) left.push(entry)
    } else if (typeof item === 'object' && (Object.getPrototypeOf(item) === Object.prototype || Object.getPrototypeOf(item) === null)) {
      size += 2
      for (const key in item) {
        size += key.length + 4
        if (size > limit) return undefined
        left.push((item as Record<string, unknown>)[key])
      }
    } else return undefined
    if (size > limit) return undefined
  }
  return size
}
