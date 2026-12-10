import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * The structure the restructure plan holds the code to (docs/architecture/restructure-plan.md, decision 22), checked
 * on the import graph of src/** and packages/**, read with the TypeScript parser (no type checking, so it stays fast).
 *
 * - Runtime import cycles may only shrink: the strongly connected components of the graph of value imports must be
 *   exactly `RUNTIME_CYCLES`. A new or grown cycle fails; a cycle that got smaller or went away fails too, asking you
 *   to shrink the list, so it never hides a cycle that comes back.
 * - No cycle at all (type-only imports included) between two features of src/features/*, directly or through src/shared.
 */

/** Runtime cycles left today, each a list of files relative to the repository. Only ever remove from it. */
const RUNTIME_CYCLES: string[][] = []

const ROOT = resolve(__dirname, '..')
const RENDERER_ALIAS = join(ROOT, 'src', 'renderer', 'src')

type Edge = { to: string; typeOnly: boolean }

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : []
  })
}

const files = [...sourceFiles(join(ROOT, 'src')), ...sourceFiles(join(ROOT, 'packages'))]
const known = new Set(files)

/** The workspace packages' `exports` (packages/*): package name → [subpath pattern, file pattern] pairs. */
const PACKAGE_EXPORTS = new Map(
  readdirSync(join(ROOT, 'packages')).flatMap((dir) => {
    const path = join(ROOT, 'packages', dir, 'package.json')
    if (!existsSync(path)) return []
    const pkg = JSON.parse(readFileSync(path, 'utf8')) as { name: string; exports?: Record<string, unknown> }
    const targets = Object.entries(pkg.exports ?? {}).flatMap(([key, target]) =>
      typeof target === 'string' ? [[key.replace(/^\./, pkg.name), join(ROOT, 'packages', dir, target)] as const] : []
    )
    return [[pkg.name, targets] as const]
  })
)

/** A workspace package's import (`@renshi/design/components/button`) to its file, through its `exports`. */
function packageFile(specifier: string): string | undefined {
  const name = /^@[^/]+\/[^/]+/.exec(specifier)?.[0]
  for (const [key, target] of (name && PACKAGE_EXPORTS.get(name)) || []) {
    if (key === specifier) return target
    const [head, tail] = key.split('*')
    if (tail !== undefined && specifier.startsWith(head) && specifier.endsWith(tail))
      return target.replace('*', specifier.slice(head.length, specifier.length - tail.length))
  }
  return undefined
}

/** A module specifier to a file of the graph (workspace packages through their exports); npm packages and assets
 * (`?raw`, .css, .md) resolve to nothing. */
function resolveImport(from: string, specifier: string): string | undefined {
  const bare = specifier.replace(/\?.*$/, '')
  let base: string
  if (bare.startsWith('@/')) base = join(RENDERER_ALIAS, bare.slice(2))
  else if (bare.startsWith('.')) base = resolve(dirname(from), bare)
  else return ((file) => file && known.has(file) ? file : undefined)(packageFile(bare))
  const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
  if (base.endsWith('.js')) candidates.push(base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'))
  return candidates.find((c) => known.has(c))
}

/** `import type`, `export type`, or braces holding only `type` names: gone at runtime. */
function typeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause
  if (!clause) return false // import './side-effect'
  if (clause.isTypeOnly) return true
  if (clause.name) return false
  const bindings = clause.namedBindings
  return !!bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every((e) => e.isTypeOnly)
}

function typeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true
  const clause = node.exportClause
  return !!clause && ts.isNamedExports(clause) && clause.elements.length > 0 && clause.elements.every((e) => e.isTypeOnly)
}

function edgesOf(file: string): Edge[] {
  const text = readFileSync(file, 'utf8')
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const edges: Edge[] = []
  const add = (specifier: ts.Expression | undefined, typeOnly: boolean) => {
    if (!specifier || !ts.isStringLiteral(specifier)) return
    const to = resolveImport(file, specifier.text)
    if (to) edges.push({ to, typeOnly })
  }
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) add(statement.moduleSpecifier, typeOnlyImport(statement))
    else if (ts.isExportDeclaration(statement)) add(statement.moduleSpecifier, typeOnlyExport(statement))
  }
  // `import('…')` and `import('…').Type`: never part of a load-order cycle, but still a dependency between modules.
  if (text.includes('import(')) {
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0], true)
      else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal as ts.Expression, true)
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return edges
}

const graph = new Map(files.map((file) => [file, edgesOf(file)]))
const rel = (file: string) => relative(ROOT, file).split(sep).join('/')

/** Tarjan's strongly connected components (of two nodes or more) of a graph, each sorted, the list sorted. */
function components(nodes: Iterable<string>, next: (node: string) => Iterable<string>): string[][] {
  let index = 0
  const stack: string[] = []
  const onStack = new Set<string>()
  const order = new Map<string, number>()
  const low = new Map<string, number>()
  const found: string[][] = []
  const connect = (v: string) => {
    order.set(v, index)
    low.set(v, index)
    index++
    stack.push(v)
    onStack.add(v)
    for (const w of next(v)) {
      if (!order.has(w)) {
        connect(w)
        low.set(v, Math.min(low.get(v)!, low.get(w)!))
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, order.get(w)!))
    }
    if (low.get(v) === order.get(v)) {
      const component: string[] = []
      let w: string
      do {
        w = stack.pop()!
        onStack.delete(w)
        component.push(w)
      } while (w !== v)
      if (component.length > 1) found.push(component.sort())
    }
  }
  for (const node of nodes) if (!order.has(node)) connect(node)
  return found.sort((a, b) => a[0].localeCompare(b[0]))
}

/** The feature a file belongs to (src/features/<name>/…), else undefined. */
const featureOf = (file: string) => /^src\/features\/([^/]+)\//.exec(rel(file))?.[1]

describe('architecture', () => {
  it('has no new runtime import cycle, and the baseline is no larger than what is left', () => {
    const current = components(files, (file) => graph.get(file)!.flatMap((edge) => (edge.typeOnly ? [] : [edge.to]))).map((c) => c.map(rel).sort())
    const key = (component: string[]) => component.join(' ')
    const baseline = new Set(RUNTIME_CYCLES.map((c) => key([...c].sort())))
    const now = new Set(current.map(key))
    const added = current.filter((c) => !baseline.has(key(c)))
    const gone = RUNTIME_CYCLES.filter((c) => !now.has(key([...c].sort())))
    if (added.length) {
      const contained = added.every((c) => RUNTIME_CYCLES.some((b) => c.every((f) => b.includes(f))))
      if (!contained) {
        expect.fail(
          `New runtime import cycle (break it, for example with a type-only import or by moving the shared code down):\n${added
            .map((c) => `- ${c.join('\n  ')}`)
            .join('\n')}`
        )
      }
    }
    if (added.length || gone.length) {
      expect.fail(
        `Import cycles shrank: replace RUNTIME_CYCLES in src/architecture.test.ts with what is left:\n${JSON.stringify(current, null, 2)}`
      )
    }
  })

  it('has no import cycle between features, type-only imports included, through src/shared too', () => {
    // One node per feature (its files contracted), an edge where a file of one reaches a file of another: directly, or
    // through files of src/shared (core types, composition files). Paths through src/main and src/renderer do not
    // count: they are the composition roots, which reach every feature.
    const next = new Map<string, Set<string>>()
    for (const [file] of graph) {
      const from = featureOf(file)
      if (!from) continue
      const targets = next.get(from) ?? new Set<string>()
      const seen = new Set([file])
      const queue = [file]
      while (queue.length) {
        for (const { to } of graph.get(queue.pop()!)!) {
          if (seen.has(to)) continue
          seen.add(to)
          const feature = featureOf(to)
          if (feature) {
            if (feature !== from) targets.add(feature)
          } else if (rel(to).startsWith('src/shared/')) queue.push(to)
        }
      }
      next.set(from, targets)
    }
    expect(components(next.keys(), (feature) => next.get(feature) ?? [])).toEqual([])
  })
})
