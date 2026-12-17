import type { Power } from './powers'
import type { Refusal } from './remote'

/**
 * What a preview needs beyond its confinement, in the words check_app's question shows the user and its
 * report gives the agent: "run commands (git branch --format=%(refname:short))", "read files outside its folder
 * (~/Downloads/notes.txt)". Grouped by kind, at most two examples each.
 */

type Need = Refusal['power'] | 'scripts' | 'programs' | 'session'

/** What an app's npm package among its MCP servers does (`localPrograms`). */
export const RUN_PROGRAM = 'run a program on this computer'

const WORDS: Record<Need, string> = {
  programs: RUN_PROGRAM,
  commands: 'run commands',
  read: 'read files outside its folder',
  write: 'write files outside its data folder',
  databases: 'open databases outside its data folder',
  sockets: 'connect to local sockets or pipes',
  udp: 'use UDP',
  network: 'connect to this computer or its local network',
  workers: 'start worker threads',
  addons: 'load native code',
  wasi: 'run WASI programs',
  inspector: "use Node's inspector",
  scripts: "run its packages' install scripts",
  session: "run commands in its session, with the session's variables"
}

const EXAMPLES = 2
const LONGEST = 80

/** No control, format (bidi) or line-separating character, and no space but a plain one. */
const PLAIN = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]*$/u
/** How a path starts: a root, a drive, `~`, `./` or `../`, a `file:` name, or a name alone or with a folder. */
const PATH_START = /^(?:[\\/~]|\.{1,2}[\\/]|[A-Za-z]:[\\/]|file:|[\w.-]+(?:[\\/]|$))/
const path = (detail: string) => detail.length <= 1024 && PATH_START.test(detail)
/** `host:port`, an IPv6 address in brackets or not. */
const hostPort = (detail: string) => detail.length <= 300 && /^[\w.:%[\]-]+:\w+$/.test(detail)
/** A command line as the child words it (`commandOf`): words one space apart, the first a command's name or path. */
const commandLine = (detail: string) => detail.length <= 200 && /^[\w.~\\/:=+@%-]+(?: \S+)*$/.test(detail)

/**
 * What each power's example may be: a refusal's `detail` comes from the child (the agent's code may post any), so only
 * the shape a real one has reaches the Allow card; none for the powers that never have one.
 */
const DETAIL: Record<Refusal['power'], ((detail: string) => boolean) | undefined> = {
  commands: commandLine,
  read: path,
  write: path,
  databases: path,
  sockets: path,
  addons: path,
  wasi: path,
  network: hostPort,
  udp: undefined,
  workers: undefined,
  inspector: undefined
}

/** A refusal as a child told it, kept only when its power is one Renshi knows, its example only when plain; else undefined. */
export function knownRefusal(value: unknown): Refusal | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { power, detail } = value as { power?: unknown; detail?: unknown }
  if (typeof power !== 'string' || !Object.hasOwn(DETAIL, power)) return undefined
  const shape = DETAIL[power as Refusal['power']]
  const plain = typeof detail === 'string' && shape !== undefined && PLAIN.test(detail) && shape(detail)
  return plain ? { power: power as Refusal['power'], detail } : { power: power as Refusal['power'] }
}

/** A path under the user's home folder as `~/…`, cut when long. */
function shown(detail: string, home: string | undefined): string {
  const short = home && (detail === home || detail.startsWith(`${home}/`) || detail.startsWith(`${home}\\`)) ? `~${detail.slice(home.length)}` : detail
  return short.length > LONGEST ? `${short.slice(0, LONGEST - 1)}…` : short
}

/**
 * One line per kind of need: the programs it runs, the refusals in the order they came, then the packages whose install
 * scripts did not run, then the jobs an app with `"session": true` may run (`session`).
 */
export function needLines(refusals: readonly Refusal[], scripts: readonly string[] = [], home?: string, programs: readonly string[] = [], session = false): string[] {
  const kinds = new Map<Need, string[]>()
  if (programs.length) kinds.set('programs', programs.slice(0, EXAMPLES + 1))
  for (const told of refusals) {
    const known = knownRefusal(told)
    if (!known) continue
    const { power, detail } = known
    const examples = kinds.get(power) ?? []
    if (detail && examples.length < EXAMPLES && !examples.includes(shown(detail, home))) examples.push(shown(detail, home))
    kinds.set(power, examples)
  }
  if (scripts.length) kinds.set('scripts', scripts.slice(0, EXAMPLES + 1))
  if (session) kinds.set('session', [])
  return [...kinds].map(([kind, examples]) => (examples.length ? `${WORDS[kind]} (${examples.join(', ')})` : WORDS[kind]))
}

/** Powers beyond its folders that only the user's Allow gives (`system`): an app installed without it runs confined. */
const NAMED: readonly Refusal['power'][] = ['addons', 'commands', 'inspector', 'wasi', 'workers']

/**
 * What a preview's code names beyond its folders (`appUses`), as needs without an example: asked with what a render
 * tried, so an app that runs a command only on a click is asked about before its Install leaves it confined.
 */
export const namedNeeds = (uses: readonly Power[]): Refusal[] =>
  uses.filter((power): power is Refusal['power'] & Power => (NAMED as readonly string[]).includes(power)).map((power) => ({ power }))
