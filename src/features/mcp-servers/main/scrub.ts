import { homedir } from 'node:os'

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

/** The words every MCP address has: not worth hiding, and errors read badly without them. */
const COMMON = new Set(['mcp', 'sse', 'api', 'http', 'https', 'stdio', 'true', 'false', 'null', 'server', 'servers', 'stream', 'localhost', 'npx', 'node', 'uvx', 'python', 'docker', 'run'])

/** Every form in which a value that must not be shown can come back: whole, after `--key=` or `Bearer `, inside an address, encoded. */
function secretForms(value: string): string[] {
  const whole = value.replace(/\s+/g, ' ').trim()
  const forms = [whole]
  for (const piece of whole.split(/[\s;,]+/)) {
    forms.push(piece)
    const at = piece.search(/[=:]/)
    if (at >= 0) forms.push(piece.slice(at + 1).replace(/^["']|["']$/g, ''))
    forms.push(...addressForms(piece), ...(at >= 0 ? addressForms(piece.slice(at + 1)) : []))
  }
  return forms
}

function addressForms(address: string): string[] {
  if (!address.includes('://')) return []
  try {
    const { username, password, pathname, search, searchParams, hash } = new URL(address)
    return [username, password, `${pathname}${search}`, search.slice(1), hash.slice(1), ...pathname.split('/'), ...searchParams.values()]
  } catch {
    return []
  }
}

const escape = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')

function withoutSecrets(text: string, secrets: string[]): string {
  const forms = new Set<string>()
  for (const form of secrets.flatMap(secretForms)) {
    let decoded = form
    try {
      decoded = decodeURIComponent(form)
    } catch {
      // Not encoded.
    }
    for (const f of [form, decoded, encodeURIComponent(decoded)]) {
      if (f.length < 3 || COMMON.has(f.toLowerCase()) || /^[./\\]+$/.test(f)) continue
      forms.add(f)
    }
  }
  if (!forms.size) return text
  // The longest first: a value is gone before a part of it is looked for. Short ones as whole words only.
  const alternatives = [...forms].sort((a, b) => b.length - a.length).map((f) => (f.length < 8 ? `(?<![\\w-])${escape(f)}(?![\\w-])` : escape(f)))
  return text.replace(new RegExp(alternatives.join('|'), 'gi'), HIDDEN)
}

/** An error as the card shows it. `secrets`: the values known to be secret (arguments, variables, headers, addresses, the chat's token). */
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
  out = out.replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'`<>]+/gi, (url) => cleanHost(url.replace(/[).,;:\]}]+$/, '')) ?? HIDDEN)
  // A name and password before a host, then an address written without its scheme.
  out = out.replace(/(?<![^\s"'`(<=,])[^\s:@/"'`]+:[^\s"'`]*@(?=[\w[])/g, `${HIDDEN}@`)
  out = out.replace(/(?<![\w/\\.-])((?:localhost|[\w-]+(?:\.[\w-]+)+)(?::\d+)?)[/?][^\s"'`<>]+/gi, '$1')
  out = withoutSecrets(out, secrets)
  out = out
    .replace(/\b(Bearer|Basic)\s+[^\s"',;]+/gi, `$1 ${HIDDEN}`)
    .replace(/\b([\w-]*(?:key|token|secret|password|passwd|pwd|credentials?|signature|cookie|code|state)|auth|authorization)(["']?\s*=\s*["']?)[^\s"'&,;]+/gi, `$1$2${HIDDEN}`)
    .replace(/\b([\w-]*(?:key|token|secret|password|passwd|pwd|credentials?|cookie)|authorization)(["']?\s*:\s*["']?)(?!Bearer|Basic)[^\s"'&,;]{8,}/gi, `$1$2${HIDDEN}`)
    // After a flag (`--api-key abc`), in quotes (`password "abc"`), or alone when it looks like one (`invalid token abc123`).
    .replace(/(?<![\w-])(--?[\w-]*(?:key|token|secret|password|passwd|pwd|credentials?|auth))\s+(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|(?!(?:is|was|are|must|not|and|or|to|for|in|flag|option|argument|missing|required)\b)[^\s"',;]+)/gi, `$1 ${HIDDEN}`)
    .replace(/\b((?:api[ _-]?)?key|token|secret|password|passwd|pwd|passphrase)\s+(?:"(?=[^"]{3})[^"]*(?:"|$)|'(?=[^']{3})[^']*(?:'|$)|(?=[^\s\d]*\d)(?=[^\sa-z]*[a-z])[^\s"',;:()]{6,})/gi, `$1 ${HIDDEN}`)
    // Keys by their looks: a known prefix, or a long run of letters and digits.
    .replace(/\b(?:sk|pk|rk|gh[a-z]|github_pat|xox[a-z]|glpat|lin_api|ntn|AKIA|eyJ)[\w.-]{8,}/g, HIDDEN)
    .replace(/(?<![\w-])(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{28,}/gi, HIDDEN)
  // Folders: the home first (its name may hold a space), quoted paths whole, then any other path.
  const home = homedir()
  if (home.length > 1) out = out.split(home).join('~')
  out = out
    .replace(/(["'`])((?:~|[a-z]:)?[\\/][^"'`]*)\1/gi, (_, quote: string, path: string) => `${quote}${baseName(path)}${quote}`)
    // A folder's name may hold spaces, the last part's is not told from the words after it.
    .replace(/(?<![\w.…])(?:~|[a-z]:)?(?:[\\/]+[^\s\\/:"'`<>|,;()]+(?:(?: [^\s\\/:"'`<>|,;()]+){1,3}(?=[\\/]))?)+[\\/]*/gi, baseName)
  if (out.length > MAX_ERROR || long) return `${out.slice(0, MAX_ERROR - 1).trimEnd()}…`
  return out || undefined
}
