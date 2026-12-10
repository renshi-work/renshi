import type { LeftKey } from './types'

/** "1 key", "3 keys"; with `what`: "3 saved keys". */
export const keysCount = (n: number, what = '') => `${n} ${what ? `${what} ` : ''}${n === 1 ? 'key' : 'keys'}`

/** The keys still to enter: "Linear's key to enter again" for one, "3 keys to enter again" for more. */
export function leftLine(left: LeftKey[]): string {
  if (left.length === 1) return `${left[0].name}'s key to enter again`
  return `${keysCount(left.length)} to enter again`
}
