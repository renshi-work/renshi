/**
 * Where the agents Renshi runs (and the editors and tools around them) read their configuration inside a project: hooks,
 * MCP servers, settings, skills, instructions, git hooks. The instruction files are those Claude Code, Codex, Copilot
 * (`.github/copilot-instructions.md` too) and DeepSeek load as the user's own words; `.dsh` holds DeepSeek's skills.
 * Each agent protects its own and none the others', so a write there is asked in every mode but Full access, by
 * whichever agent makes it (Claude Code's `PreToolUse` hook, Copilot's `approvedWithoutAsking`, DeepSeek's `decide`);
 * the browser's file tools never write there.
 */
export const AGENT_CONFIG_PATHS = [
  '.agents',
  '.claude',
  '.codex',
  '.dsh',
  '.git',
  '.github',
  '.mcp.json',
  '.vscode',
  'AGENTS.md',
  'AGENTS.local.md',
  'AGENTS.override.md',
  'CLAUDE.md',
  'CLAUDE.local.md'
] as const

const CONFIG = new Set<string>(AGENT_CONFIG_PATHS.map((name) => name.toLowerCase()))

const isAbsolute = (path: string) => /^([/\\]|[a-zA-Z]:)/.test(path)

/** A path's parts, `.` and `..` worked out, lower case: Windows and macOS's disks ignore case, so a match must too. */
function parts(path: string): string[] {
  const out: string[] = []
  for (const part of path.split(/[/\\]+/)) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part.toLowerCase())
  }
  return out
}

/**
 * Whether `path` (absolute, or relative to `root`) lies inside `root` and goes through one of `AGENT_CONFIG_PATHS`, at
 * any depth. Pure and by the letters only: a caller that can resolve links passes where the path really goes too.
 */
export function isAgentConfigPath(path: string, root: string): boolean {
  const base = parts(root)
  const full = parts(isAbsolute(path) ? path : `${root}/${path}`)
  if (full.length <= base.length || base.some((part, i) => full[i] !== part)) return false
  return full.slice(base.length).some((part) => CONFIG.has(part))
}

/** Words that only keep a path out (`--exclude-dir=.git`, `-g '!.git'`, `find -not -path …`, `-path … -prune`). */
const EXCLUSIONS = [
  /--(?:exclude-dir|exclude|ignore-dir|ignore)[= ]\s*\S+/g,
  /(?:^|\s)(?:-not|!)\s+-i?(?:path|name|wholename)\s+\S+/g,
  /-i?(?:path|name)\s+\S+\s+-prune\b/g,
  /(?:^|[\s=])!\S+/g
]

/** `a{b,c}d` → `abd acd`, at most a few dozen words (past that, the text as it is). */
function expandBraces(text: string): string[] {
  let out = [text]
  for (let round = 0; round < 6; round++) {
    let changed = false
    out = out.flatMap((t) => {
      const m = /\{([^{}]*,[^{}]*)\}/.exec(t)
      if (!m) return [t]
      changed = true
      return m[1].split(',').map((choice) => t.slice(0, m.index) + choice + t.slice(m.index + m[0].length))
    })
    if (!changed || out.length > 64) break
  }
  return out.length > 64 ? [text] : out
}

/**
 * Whether one part of a path in a command may be one of `names`: equal, or a glob (`*`, `?`, `[…]`) or a variable
 * (`$d`, `${d}`, which may hold anything) that may expand to it. A glob that starts with a wildcard skips dot names, as
 * the shell does; a part that is wildcards alone says nothing. An option glued to a path (`-o.mcp.json`) counts too.
 */
function partMayBe(part: string, names: Set<string>): boolean {
  if (names.has(part)) return true
  const option = /^-+[a-z0-9]*/.exec(part)
  if (option) for (let i = 1; i <= option[0].length; i++) if (names.has(part.slice(i))) return true
  if (!/[*?[$]/.test(part)) return false
  let pattern = ''
  let literal = false
  let i = 0
  while (i < part.length) {
    const c = part[i]
    const variable = /^\$(?:\{[^}]*\}?|[a-z0-9_]+|.?)/.exec(part.slice(i))
    if (c === '$' && variable) {
      pattern += '.*'
      i += variable[0].length
    } else if (c === '*' || c === '?') {
      pattern += c === '*' ? '.*' : '.'
      i++
    } else if (c === '[' && part.indexOf(']', i + 2) > 0) {
      const end = part.indexOf(']', i + 2)
      const set = part.slice(i + 1, end).replace(/^[!^]/, '^').replace(/[\\\]]/g, '\\$&')
      pattern += `[${set}]`
      literal = true
      i = end + 1
    } else {
      pattern += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      literal = true
      i++
    }
  }
  if (!literal) return false
  const re = new RegExp(`^${pattern}$`)
  const dotsHidden = part[0] === '*' || part[0] === '?'
  return [...names].some((name) => re.test(name) && !(dotsHidden && name.startsWith('.')))
}

/**
 * Whether a shell command names one of `AGENT_CONFIG_PATHS` (or one of `more`: the `renshi` plugin's folder names) as a
 * part of a path, whatever the case: through `cd`, quotes, backslashes, braces, globs, variables, `=` and glued
 * options. By the letters only (a command can still reach a file it never names: `cp -r template/. .`), and wide on
 * purpose: naming the folder is enough, reading it included; running git is not naming `.git`.
 */
export function commandNamesAgentConfig(command: string, more: string[] = []): boolean {
  const names = new Set([...CONFIG, ...more.map((name) => name.toLowerCase())])
  const lower = command.toLowerCase()
  for (const text of [lower.replace(/\\/g, ''), lower.replace(/\\/g, '/')]) {
    const kept = EXCLUSIONS.reduce((t, re) => t.replace(re, ' '), text.replace(/['"]/g, ''))
    for (const expanded of expandBraces(kept)) {
      for (const separators of [/[\s;|&<>()`=,:+]+/, /[\s;|&<>()`=,:+[\]{}$]+/]) {
        for (const word of expanded.split(separators)) if (word.split('/').some((part) => part && partMayBe(part, names))) return true
      }
    }
  }
  return false
}
