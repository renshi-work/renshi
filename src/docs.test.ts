import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The CLAUDE.md files are seams, not inventories (docs/architecture/deepening/grill-renderer.md, R28–R30). Checked on
 * every CLAUDE.md of the repository (node_modules, build output and .claude/ left out):
 *
 * - Budgets: the root file ≤ 14 KB, any other ≤ 8 KB, one paragraph or bullet ≤ 800 characters. `OVER_BUDGET` lists the
 *   files over today, with their size and longest paragraph: a listed file may not grow past its number, and once it is
 *   within budget it must leave the list.
 * - Paths: a backticked token that looks like a path (it has a `/` or ends in a known extension) resolves from the
 *   repository, src/ or one of its process roots, the doc's folder or one above it, `@/` (src/renderer/src) or, in a
 *   feature's doc, one of its sides (`main/` …); `main/SessionDownloads` = a module and a name it holds. A bare file name
 *   exists somewhere in the repository's code (src/, packages/, resources/, scripts/, workflows, root files). A name the
 *   app writes at run time (`userData/notes`, `upload.json`) passes when the code spells it.
 * - Symbols: a backticked `Name.member` whose `Name` is a class, interface or type declared in src/ or packages/ has
 *   `member` in the file that declares it.
 *
 * Plain identifiers are not checked (settings keys and tokens would give too many false alarms). A token that is
 * deliberately not in the code (an old name a migration reads, a file of the user's computer) goes in `KNOWN_TOKENS`
 * with its reason; anything else the check finds is a stale doc to fix.
 */

const KB = 1024
const ROOT_BUDGET = 14 * KB
const FOLDER_BUDGET = 8 * KB
const PARAGRAPH_BUDGET = 800

/** CLAUDE.md files over budget today: their size in bytes and longest paragraph in characters. Only ever shrink it. */
const OVER_BUDGET: Record<string, { bytes?: number; paragraph?: number }> = {}

/** Backticked tokens the checks would flag that name something on purpose outside the repository. Reason per entry. */
const KNOWN_TOKENS: Record<string, string> = {
  '.claude/commands': "Claude Code's commands folder in the user's home and projects, which the \"/\" menu scans",
  '.vscode/mcp.json': "VS Code's MCP file in the user's project, named because Copilot is deliberately not given it"
}

const ROOT = resolve(__dirname, '..')
const SKIPPED_FOLDERS = new Set(['node_modules', 'out', 'dist', '.git', '.claude'])
const PATH_EXTENSIONS = /\.(ts|tsx|js|cjs|mjs|json|md|css|html|yml|yaml|svg|png|sh|plist|toml|sqlite|jsonl)$/

function walk(dir: string, keep: (name: string) => boolean): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return SKIPPED_FOLDERS.has(entry.name) ? [] : walk(path, keep)
    return keep(entry.name) ? [path] : []
  })
}

const rel = (file: string) => relative(ROOT, file).split(sep).join('/')
const docs = walk(ROOT, (name) => name === 'CLAUDE.md').sort()
const codeFiles = [...walk(join(ROOT, 'src'), () => true), ...walk(join(ROOT, 'packages'), () => true)]
/** What the repository holds besides src/ and packages/: the included apps, scripts, workflows, root files. */
const otherFiles = [
  ...['resources', 'scripts', '.github'].flatMap((dir) => walk(join(ROOT, dir), () => true)),
  ...readdirSync(ROOT, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(ROOT, entry.name))
]
const fileNames = new Set([...codeFiles, ...otherFiles].map((file) => basename(file)))
/** Every text file's content, to find a name the code writes at run time (`upload.json`, `userData/notes`). */
const corpus = [...codeFiles, ...otherFiles]
  .filter((file) => /\.(tsx?|[cm]?js|json|ya?ml|sh)$/.test(file) && !file.endsWith('.test.ts'))
  .map((file) => readFileSync(file, 'utf8'))
  .join('\n')

/** The text of a doc outside fenced code blocks, then its paragraphs and bullets (a bullet without its sub-bullets). */
function prose(text: string): string {
  return text.replace(/^```[\s\S]*?^```/gm, '')
}

function paragraphs(text: string): string[] {
  const blocks: string[][] = []
  let current: string[] | undefined
  for (const line of prose(text).split('\n')) {
    if (!line.trim()) current = undefined
    else if (/^\s*([-*]|\d+\.)\s/.test(line) || /^#/.test(line) || !current) blocks.push((current = [line.trim()]))
    else current.push(line.trim())
  }
  return blocks.map((lines) => lines.join(' '))
}

function backticked(text: string): string[] {
  return [...prose(text).matchAll(/`([^`\n]+)`/g)].map((match) => match[1].trim())
}

/** npm package names the repository depends on, so `react/jsx-runtime` is read as a package, not a path. */
const packageNames = new Set(
  [join(ROOT, 'package.json'), ...walk(join(ROOT, 'packages'), (name) => name === 'package.json')].flatMap((file) => {
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    return ['dependencies', 'devDependencies', 'peerDependencies'].flatMap((key) => Object.keys((pkg[key] as object | undefined) ?? {}))
  })
)

function looksLikePath(token: string): boolean {
  if (/[\s<>*{}$:~…|()=?#[\]'",]/.test(token)) return false // placeholders, globs, URLs, schemes, code
  if (/^\.\w+$/.test(token)) return false // an extension alone
  if (token.startsWith('/') || (token.startsWith('@') && !token.startsWith('@/'))) return false // routes, npm scopes
  if (packageNames.has(token.split('/')[0])) return false
  return token.includes('/') || PATH_EXTENSIONS.test(token)
}

const listings = new Map<string, Set<string>>()
/** Whether a path exists with exactly this case: macOS and Windows would find `chat.ts` for `Chat.ts`, Linux not. */
function existsExactly(path: string): boolean {
  if (!existsSync(path)) return false
  for (let p = resolve(path); p.startsWith(ROOT + sep); p = dirname(p)) {
    const parent = dirname(p)
    if (!listings.has(parent)) listings.set(parent, new Set(readdirSync(parent)))
    if (!listings.get(parent)!.has(basename(p))) return false
  }
  return true
}

/** The file or folder a path names, trying the module extensions an import leaves out. */
function found(path: string): string | undefined {
  const bare = path.replace(/\/$/, '')
  return [bare, `${bare}.ts`, `${bare}.tsx`].find(existsExactly)
}

/** Where a doc's paths may start: the repository, src/ and its three process roots, the doc's folder and the folders above it,
 * and in a feature's doc each of its sides. */
function bases(doc: string): string[] {
  const list = [ROOT, join(ROOT, 'src'), join(ROOT, 'src', 'main'), join(ROOT, 'src', 'renderer', 'src'), join(ROOT, 'src', 'shared')]
  for (let folder = dirname(doc); folder.startsWith(ROOT) && folder !== ROOT; folder = dirname(folder)) list.push(folder)
  const feature = /^src\/features\/[^/]+(?=\/)/.exec(rel(doc))?.[0]
  if (feature) list.push(...['main', 'renderer', 'shared'].map((side) => join(ROOT, feature, side)))
  return list
}

/** `main/SessionDownloads`: a module, then a name it holds (its index.ts when the module is a folder). */
function moduleHolds(base: string, token: string): boolean {
  const cut = token.lastIndexOf('/')
  const name = token.slice(cut + 1)
  if (cut < 0 || !/^[A-Za-z_$][\w$]*$/.test(name)) return false
  const module = found(join(base, token.slice(0, cut)))
  if (!module) return false
  const file = [module, join(module, 'index.ts'), join(module, 'index.tsx')].find((f) => /\.tsx?$/.test(f) && existsExactly(f))
  return !!file && new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`).test(readFileSync(file, 'utf8'))
}

function resolvesPath(doc: string, token: string): boolean {
  const path = token.startsWith('@/') ? `src/renderer/src/${token.slice(2)}` : token
  if (bases(doc).some((base) => found(join(base, path)) || moduleHolds(base, path))) return true
  if (!path.includes('/') && fileNames.has(path)) return true
  // A file or folder the app writes at run time (in the data folder, a session's `.renshi/`, the user's home) is named in
  // the code that writes it.
  const runtime = path.replace(/\/$/, '').replace(/^userData\//, '')
  return corpus.includes(runtime)
}

/** Where each class, interface, type and enum of src/ and packages/ is declared. */
const declarations = new Map<string, { file: string; text: string }[]>()
for (const file of codeFiles) {
  if (!/\.tsx?$/.test(file)) continue
  const text = readFileSync(file, 'utf8')
  for (const match of text.matchAll(/\b(?:class|interface|type|enum)\s+([A-Z][A-Za-z0-9]*)\b/g)) {
    const list = declarations.get(match[1]) ?? []
    if (!list.some((entry) => entry.file === file)) list.push({ file, text })
    declarations.set(match[1], list)
  }
}

function staleSymbol(token: string): boolean {
  const match = /^([A-Z][A-Za-z0-9]*)\.([A-Za-z_$][\w$]*)(?:\.[\w$.]+)?(?:\(\))?$/.exec(token)
  const declared = match && declarations.get(match[1])
  if (!match || !declared || PATH_EXTENSIONS.test(token)) return false // `Chat.tsx` is a file
  const member = new RegExp(`\\b${match[2].replace(/\$/g, '\\$')}\\b`)
  return !declared.some((entry) => member.test(entry.text))
}

const texts = new Map(docs.map((doc) => [doc, readFileSync(doc, 'utf8')]))

describe('CLAUDE.md files', () => {
  it('stay within their budgets, and the over-budget list only shrinks', () => {
    const problems: string[] = []
    for (const [doc, text] of texts) {
      const name = rel(doc)
      const budget = name === 'CLAUDE.md' ? ROOT_BUDGET : FOLDER_BUDGET
      const bytes = Buffer.byteLength(text)
      const paragraph = Math.max(0, ...paragraphs(text).map((p) => p.length))
      const listed = OVER_BUDGET[name] ?? {}
      const check = (what: string, value: number, limit: number, recorded: number | undefined) => {
        if (recorded === undefined) {
          if (value > limit) problems.push(`${name}: ${what} ${value} is over its budget of ${limit}: shorten it.`)
        } else if (value > recorded) {
          problems.push(`${name}: ${what} grew to ${value}, past the ${recorded} recorded in OVER_BUDGET: shorten it.`)
        } else if (value <= limit) {
          problems.push(`${name}: ${what} ${value} is within budget now: remove it from OVER_BUDGET in src/docs.test.ts.`)
        }
      }
      check('size', bytes, budget, listed.bytes)
      check('longest paragraph', paragraph, PARAGRAPH_BUDGET, listed.paragraph)
    }
    for (const name of Object.keys(OVER_BUDGET)) {
      if (!docs.some((doc) => rel(doc) === name)) problems.push(`${name} is gone: remove it from OVER_BUDGET.`)
    }
    expect(problems).toEqual([])
  })

  it('name paths and symbols that exist', () => {
    const problems: string[] = []
    const used = new Set<string>()
    for (const [doc, text] of texts) {
      for (const token of new Set(backticked(text))) {
        const stale = (looksLikePath(token) && !resolvesPath(doc, token)) || staleSymbol(token)
        if (!stale) continue
        if (token in KNOWN_TOKENS) used.add(token)
        else problems.push(`${rel(doc)}: \`${token}\``)
      }
    }
    for (const token of Object.keys(KNOWN_TOKENS)) {
      if (!used.has(token)) problems.push(`KNOWN_TOKENS: \`${token}\` is no longer needed: remove it.`)
    }
    expect(problems).toEqual([])
  })
})
