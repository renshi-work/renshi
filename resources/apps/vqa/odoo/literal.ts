import type { Domain } from './domain'

/**
 * Odoo's domains as agents write them, for the tools' `search` and `read_group`: a Python literal, as Odoo's own MCP
 * server takes it (`[('state', '=', 'sale'), '|', ('a', '=', 1), ('b', '!=', False)]`), or JSON (`[["state","=","sale"]]`).
 * Read by a small parser, never evaluated: lists, tuples, strings in ' or ", numbers, True / False / None (and JSON's
 * true / false / null). A domain that does not parse is an error, never `[]` (which would match every record), and so is
 * one that would not mean what it says once sent: a number JSON cannot carry (1e999) or an integer a double rounds.
 */

export class DomainError extends Error {}

const OPERATORS = new Set(['&', '|', '!'])
/** Odoo's own server takes a domain of at most 5000 characters. */
const MAX = 5000

/** A domain from the agent's text or array, checked: terms of three, and `&` `|` `!` each with what they join. */
export function parseDomain(input: string | unknown[] | undefined): Domain {
  if (input === undefined) return []
  if ((typeof input === 'string' ? input : JSON.stringify(input)).length > MAX) throw new DomainError(`A domain is at most ${MAX} characters`)
  const value = typeof input === 'string' ? (input.trim() ? literal(input) : []) : input
  // The text's numbers are checked as read; an array's were read by JSON already, 1e999 as Infinity.
  if (typeof input !== 'string') exact(value)
  if (!Array.isArray(value)) throw new DomainError('A domain is a list of terms, such as [("state", "=", "sale")]')
  value.forEach((item, i) => {
    if (typeof item === 'string' && OPERATORS.has(item)) return
    if (!Array.isArray(item) || item.length !== 3) throw new DomainError(`Item ${i + 1} of the domain is not a term (field, operator, value) nor '&', '|', '!': ${JSON.stringify(item)}`)
    const [field, operator] = item
    // Odoo's TRUE_LEAF and FALSE_LEAF: (1, '=', 1), (0, '=', 1).
    if ((typeof field !== 'string' || !field) && field !== 0 && field !== 1) throw new DomainError(`Term ${i + 1} of the domain does not start with a field name: ${JSON.stringify(item)}`)
    if (typeof operator !== 'string' || !operator) throw new DomainError(`Term ${i + 1} of the domain has no operator: ${JSON.stringify(item)}`)
  })
  // Polish notation, read from the end: a term is one expression, '!' takes one, '&' and '|' two.
  let open = 0
  for (let i = value.length - 1; i >= 0; i--) {
    const item = value[i]
    if (item === '!') {
      if (open < 1) throw new DomainError(`'!' at item ${i + 1} of the domain has no term after it`)
    } else if (item === '&' || item === '|') {
      if (open < 2) throw new DomainError(`'${item}' at item ${i + 1} of the domain needs two terms after it`)
      open--
    } else open++
  }
  return value as Domain
}

/** Odoo would get null for a number past a double, and another integer for one past 2^53. */
function exact(value: unknown): void {
  if (Array.isArray(value)) return value.forEach(exact)
  if (typeof value !== 'number') return
  if (!Number.isFinite(value)) throw new DomainError('A number of the domain is too large to send')
  if (Number.isInteger(value) && !Number.isSafeInteger(value))
    throw new DomainError(`${value} is past the integers a domain keeps exactly (${Number.MAX_SAFE_INTEGER}): it may have been rounded`)
}

/** One Python (or JSON) literal, the whole text. */
export function literal(text: string): unknown {
  let at = 0
  const fail = (what: string): never => {
    throw new DomainError(`The domain does not parse at character ${at + 1}: ${what}`)
  }
  const space = () => {
    while (at < text.length && /\s/.test(text[at])) at++
  }

  function value(): unknown {
    space()
    const c = text[at]
    if (c === '[') return sequence(']')
    if (c === '(') return sequence(')')
    if (c === "'" || c === '"') return string()
    if (c !== undefined && /[-+\d.]/.test(c)) return number()
    const word = /^[A-Za-z_]\w*/.exec(text.slice(at))?.[0]
    if (word) {
      const constants: Record<string, unknown> = { True: true, False: false, None: null, true: true, false: false, null: null }
      if (word in constants) {
        at += word.length
        return constants[word]
      }
      return fail(`only literals are read, not "${word}"`)
    }
    return fail(c === undefined ? 'it ends too soon' : `unexpected "${c}"`)
  }

  /** A list, or a tuple: `(x)` alone is x, as in Python; `(x,)` a tuple of one. */
  function sequence(close: ']' | ')'): unknown {
    at++
    const items: unknown[] = []
    let comma = false
    for (;;) {
      space()
      if (text[at] === close) {
        at++
        return close === ')' && items.length === 1 && !comma ? items[0] : items
      }
      if (items.length && !comma) fail(`expected "," or "${close}"`)
      items.push(value())
      space()
      comma = text[at] === ','
      if (comma) at++
    }
  }

  function string(): string {
    const quote = text[at++]
    let out = ''
    for (;;) {
      const c = text[at++]
      if (c === undefined || c === '\n') return fail('a string is not closed')
      if (c === quote) return out
      if (c !== '\\') {
        out += c
        continue
      }
      const e = text[at++]
      const simple: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', '/': '/', b: '\b', f: '\f' }
      if (e in simple) out += simple[e]
      else if (e !== undefined && /[0-7]/.test(e)) {
        // Python's octal escape, one to three digits: '\012' is a newline, '\0' NUL.
        const digits = e + (/^[0-7]{0,2}/.exec(text.slice(at))?.[0] ?? '')
        out += String.fromCharCode(parseInt(digits, 8))
        at += digits.length - 1
      } else if (e === 'u' || e === 'x') {
        const size = e === 'u' ? 4 : 2
        const hex = text.slice(at, at + size)
        if (!new RegExp(`^[0-9a-fA-F]{${size}}$`).test(hex)) fail(`a bad \\${e} escape`)
        out += String.fromCharCode(parseInt(hex, 16))
        at += size
      } else fail(`an unknown escape \\${e ?? ''}`)
    }
  }

  function number(): number {
    const found = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(text.slice(at))?.[0]
    if (!found) return fail('a bad number')
    const n = Number(found)
    const integer = /^[-+]?\d+$/.test(found)
    if (!Number.isFinite(n)) fail(`${found} is too large to send`)
    if (integer && !Number.isSafeInteger(n)) fail(`${found} is past the integers a domain keeps exactly (${Number.MAX_SAFE_INTEGER})`)
    // Python 3 refuses 012; Python 2 read it as octal 10.
    if (integer && /^[-+]?0\d/.test(found) && /[1-9]/.test(found)) fail(`${found}: an integer does not start with 0`)
    at += found.length
    return n
  }

  const out = value()
  space()
  if (at < text.length) fail(`unexpected "${text[at]}" after the domain`)
  return out
}
