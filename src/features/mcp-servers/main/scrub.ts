import { homedir } from 'node:os'
import { PLAIN_SETTINGS, SECRET_NAME } from '../../agents/main'
import { logUnexpected } from './unexpected'

/**
 * What may be shown of a server's address, command and error. Agents report them whole: addresses with a key in the
 * path, arguments, headers, the user's folders; and vendors repeat them in their errors.
 */

const HIDDEN = '…'
/** Six lines of the card. */
const MAX_ERROR = 600
/** What is read of an error: it comes from the server, and the patterns below take long on a long text. */
const MAX_READ = 2_000

/** The host of an address (with its port), or nothing for what is not an address. */
export function cleanHost(url: string | undefined): string | undefined {
  try {
    return (url && new URL(url).host) || undefined
  } catch {
    return undefined
  }
}

const baseName = (path: string) => path.split(/[\\/]/).findLast(Boolean) ?? ''

/** A command's name: no folder, no argument or variable written in the same line. */
export function cleanCommand(command: string | undefined): string | undefined {
  const line = command?.trim().replace(/^["']/, '').replace(/^[a-z]:\\Program Files(?: \(x86\))?\\/i, '')
  return (line && baseName(line.split(/[\s"']/)[0]).split('=')[0]) || undefined
}

// ---- known values --------------------------------------------------------------

/** The words every MCP address has: a part of a value that is one of them is not hidden, whatever the value. */
const ADDRESS_WORDS = new Set(['mcp', 'sse', 'api', 'http', 'https', 'stdio', 'server', 'servers', 'stream', 'localhost'])

/** An address in two: the user and password before its host, and what follows the host, which alone may be shown. */
function aroundHost(address: string): [login: string, rest: string] {
  const scheme = address.indexOf('://')
  const start = scheme < 0 ? 0 : scheme + 3
  const end = address.slice(start).search(/[/?#]/)
  const authority = end < 0 ? address.slice(start) : address.slice(start, start + end)
  const login = authority.slice(0, Math.max(0, authority.lastIndexOf('@')))
  // Without a scheme, "mcp@latest" is a package.
  if (scheme < 0) return [login.includes(':') ? login : '', address]
  return [login, end < 0 ? '' : address.slice(start + end)]
}

/**
 * The forms in which a value that must not be shown can come back: whole, without the name or word before it (`--key=`,
 * `Bearer `), and each of its parts. Only a part can be an ordinary word, unless the value names a secret or it is an
 * address' user or password.
 */
function formsOf(value: string): string[] {
  const named = SECRET_NAME.test(value)
  const ordinary = (part: string) =>
    (!named && PLAIN_SETTINGS.has(part.toLowerCase())) || part.toLowerCase().split('/').every((word) => !word || ADDRESS_WORDS.has(word))
  const after = (text: string, mark: RegExp) => text.slice(text.search(mark) + 1)
  const follows = (text: string) => [text, ...[/=/, /:(?!\/\/)/, /\s/].map((mark) => after(text, mark))]
  const logins: string[] = []
  const parts: string[] = []
  // Whole first: a password may hold what separates the parts.
  for (const text of [value, ...value.split(/[\s"'`,;]+/)].flatMap(follows)) {
    const [login, rest] = aroundHost(text)
    logins.push(login, login.split(':', 1)[0], after(login, /:/))
    parts.push(rest, ...(text.includes('://') ? [] : [text]))
  }
  for (const chunk of value.split(/[\s"'`,;]+/)) parts.push(...aroundHost(chunk)[1].split(/[\s=:&?/@#{}()[\]<>|\\]+/))
  return [value, ...logins, ...parts.filter((part) => !ordinary(part))]
}

/** A text, and where each of its characters was in the one it was read from. */
interface Reading {
  text: string
  from: number[]
  to: number[]
}

/** How an error or a file may write a character: `%40` (addresses, forms), `\u0040`, `\"` (JSON, quoted text). */
const ESCAPES: [RegExp, (escape: string) => string][] = [
  [
    /%[\da-f]{2}(?:%[89ab][\da-f])*/gi,
    (escape) => {
      try {
        return decodeURIComponent(escape)
      } catch {
        return escape.replace(/%(..)/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      }
    }
  ],
  [/\\(?:u[\da-f]{4}|x[\da-f]{2}|.)/gi, (escape) => (escape.length > 2 ? String.fromCharCode(parseInt(escape.slice(2), 16)) : /[nrtbf]/.test(escape[1]) ? ' ' : escape[1])]
]
/** Escapes inside escapes: enough for what is written twice, in two ways. */
const MAX_READINGS = 8

/** The text as it is, then as it reads without its escapes. */
function readings(text: string): Reading[] {
  const places = Array.from({ length: text.length }, (_, i) => i)
  const all: Reading[] = [{ text, from: places, to: places.map((i) => i + 1) }]
  for (const { text, from, to } of all) {
    for (const [escapes, read] of ESCAPES) {
      const next: Reading = { text: '', from: [], to: [] }
      const add = (piece: string, at: number, length?: number) => {
        for (let i = 0; i < piece.length; i++) {
          next.from.push(from[length ? at : at + i])
          next.to.push(to[length ? at + length - 1 : at + i])
        }
        next.text += piece
      }
      let at = 0
      for (const { 0: escape, index } of text.matchAll(escapes)) {
        add(text.slice(at, index), at)
        add(read(escape), index, escape.length)
        at = index + escape.length
      }
      if (!at || all.length >= MAX_READINGS) continue
      add(text.slice(at), at)
      if (!all.some((r) => r.text === next.text)) all.push(next)
    }
  }
  return all
}

/** How much of a known value is enough to know it. */
const STARTS = 16

/** Lower case, each character in its place ("İ" alone would become two), and a form's "+" the space it stands for. */
const folded = (text: string) => text.replaceAll('İ', 'i').replaceAll('+', ' ').toLowerCase()

/** Where the known values are in a text, however either writes them. They are looked for as they are: never a pattern made of one. */
function knownIn(text: string, secrets: string[]): [from: number, to: number][] {
  const forms = new Set<string>()
  for (const whole of secrets.flatMap(formsOf)) {
    // Its start is enough: no more of it fits in the text, even all in escapes.
    const form = whole.slice(0, 6 * text.length)
    for (const f of /[%\\]/.test(form) ? readings(form).map((r) => r.text) : [form]) {
      if (f.trim().length < 3 || /^[\s./\\]+$/.test(f)) continue
      forms.add(folded(f))
      // The text has one space where there were several.
      forms.add(folded(f.replace(/\s+/g, ' ').trim()))
    }
  }
  const found: [number, number][] = []
  for (const reading of readings(text)) {
    const inside = folded(reading.text)
    const inWord = (at: number) => /[\w-]/.test(inside[at] ?? ' ')
    for (const form of forms) {
      // By its start, as far as it goes: an error may cut a long one.
      const start = form.slice(0, STARTS)
      for (let at = inside.indexOf(start); at >= 0; at = inside.indexOf(start, at + 1)) {
        let end = at + start.length
        while (end < inside.length && end - at < form.length && inside[end] === form[end - at]) end++
        // A short one only as a whole word.
        if (form.length >= 8 || (!inWord(at - 1) && !inWord(end))) found.push([reading.from[at], reading.to[end - 1]])
      }
    }
  }
  return found
}

// ---- keys nobody told about ------------------------------------------------------

/** A name that announces a secret, and what is after it (read ahead: it may be a name itself). */
const ANNOUNCED =
  /(?<![\w-])(-{0,2}[\w-]*(?:key|token|secret|password|passwd|pwd|passphrase|credentials?|authorization|auth|cookie|signature|code|state))(["']?\s*[=:]\s*|\s+)(?=("[^"]*|'[^']*|[^\s"'&,;]+))/gi
/** By their looks: after `Bearer`, a known prefix, or a long run of letters and digits. */
const LOOKS = [
  /(?<=\b(?:Bearer|Basic) )[^\s"',;]+/gi,
  /\b(?:sk|pk|rk|gh[a-z]|github_pat|xox[a-z]|glpat|lin_api|ntn|AKIA|eyJ)[\w.-]{8,}/g,
  /(?<![\w-])(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{28,}/gi
]
/** What follows a flag in a sentence about it ("the --token is missing"). */
const PROSE = /^(?:is|was|are|must|not|and|or|to|for|in|flag|option|argument|missing|required)$/i

/** Whether what follows the name is its value, not the rest of a sentence ("Invalid token: expired", "Unexpected token '<'"). */
function isValue(name: string, sign: string, value: string): boolean {
  if (sign.includes('=')) return true
  if (/(?:code|state|signature)$/i.test(name)) return false
  if (sign.includes(':')) return value.length >= 8
  if (name.startsWith('-')) return !PROSE.test(value)
  return /^["']/.test(value) ? value.length > 3 : value.length >= 6 && /\d/.test(value) && /[a-z]/i.test(value)
}

function keysIn(text: string): [from: number, to: number][] {
  const announced = [...text.matchAll(ANNOUNCED)].flatMap((m): [number, number][] => {
    const [, name, sign, value] = m
    const from = m.index + m[0].length
    return isValue(name, sign, value) ? [[from, from + value.length + (/^["']/.test(value) ? 1 : 0)]] : []
  })
  return [...announced, ...LOOKS.flatMap((look) => [...text.matchAll(look)].map((m): [number, number] => [m.index, m.index + m[0].length]))]
}

/** The text with those ranges hidden, the ones that touch as one. */
function hide(text: string, ranges: [from: number, to: number][]): string {
  let out = ''
  let at = 0
  for (const [from, to] of ranges.sort((a, b) => a[0] - b[0])) {
    if (from > at || !out) out += text.slice(at, from) + HIDDEN
    at = Math.max(at, to)
  }
  return out + text.slice(at)
}

// ---- folders -------------------------------------------------------------------

const PART = String.raw`[^\s\\/:"'` + '`' + String.raw`<>|,;()]+`
/** What is left of a folder that was a known value (an argument: `/home/ann`), up to the next one. */
const HIDDEN_FOLDER = String.raw`${HIDDEN}(?:${PART})?(?=[\\/])`
/** Where folders' names may hold spaces: the user's, a drive's, the system's, after a hidden one. Not just anywhere: "POST /mcp returned text/html". */
const USER_PATH = new RegExp(
  String.raw`(?<![\w.])(?:~|[a-z]:|${HIDDEN_FOLDER}|(?=/(?:Users|home|root|Volumes|Applications|Library|private|mnt|media|srv|opt|var|tmp)/))(?:[\\/]+(?:${PART}(?: ${PART}){0,3}(?<!\b(?:text|application))(?=[\\/])|${PART}))+[\\/]*`,
  'gi'
)
const PATH = new RegExp(String.raw`(?<![\w.…])(?:[\\/]+${PART}){2,}[\\/]*`, 'g')
const QUOTED_PATH = new RegExp(String.raw`(["'` + '`' + String.raw`])((?:~|[a-z]:|${HIDDEN_FOLDER})?[\\/][^"'` + '`' + String.raw`]*)\1`, 'gi')

/** A path's last name; a route of one ("/mcp") stays. */
const short = (path: string) => (/^[\\/][^\\/]*$/.test(path) ? path : baseName(path))

function withoutFolders(text: string): string {
  const home = homedir()
  return (home.length > 1 ? text.split(home).join('~') : text)
    .replace(QUOTED_PATH, (_, quote: string, path: string) => `${quote}${short(path)}${quote}`)
    .replace(USER_PATH, baseName)
    .replace(PATH, baseName)
}

// --------------------------------------------------------------------------------

/** An address is its host: after a scheme, a name and password, or with a path. */
const withoutAddresses = (text: string) =>
  text
    .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'`<>]+/gi, (url) => cleanHost(url.replace(/[).,;:\]}]+$/, '')) ?? HIDDEN)
    .replace(/(?<![^\s"'`(<=,])[^\s:@/"'`]+:[^\s"'`]*@(?=[\w[])/g, `${HIDDEN}@`)
    .replace(/(?<![\w/\\.-])((?:localhost|[\w-]+(?:\.[\w-]+)+)(?::\d+)?)[/?][^\s"'`<>]+/gi, '$1')

/**
 * An error as the card shows it: addresses cut to their host, then the known values (`secrets`: the server's arguments,
 * variables, headers and address, the chat's token) and what looks like a key hidden, then files without their folders.
 * Nothing when it cannot be cleaned.
 */
export function cleanError(text: string | undefined, secrets: string[] = []): string | undefined {
  const long = (text?.length ?? 0) > MAX_READ
  let out = (text ?? '')
    .slice(0, MAX_READ)
    // eslint-disable-next-line no-control-regex -- terminal colours
    .replace(/\u001b\[[\d;?]*[a-z]/gi, '')
    // eslint-disable-next-line no-control-regex -- and any other control character
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // The last word may be a secret cut in half, which nothing below would know.
  if (long) out = out.slice(0, out.lastIndexOf(' ') + 1)
  try {
    out = withoutAddresses(out)
    out = withoutFolders(hide(out, [...knownIn(out, secrets), ...keysIn(out)]))
  } catch (err) {
    logUnexpected('an error to clean', err)
    return undefined
  }
  if (out.length > MAX_ERROR || long) return `${out.slice(0, MAX_ERROR - 1).trimEnd()}…`
  return out || undefined
}
