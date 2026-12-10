import { readdirSync, readlinkSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

function within(root: string, path: string): boolean {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** The first link under `root` whose target (followed, or read when broken) is outside it, relative to `root`. */
export function linkLeaving(root: string): string | undefined {
  const top = realpathSync(root)
  const stack = [top]
  while (stack.length) {
    const dir = stack.pop()!
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isSymbolicLink()) {
        let target: string
        try {
          target = realpathSync(path)
        } catch {
          target = resolve(dirname(path), readlinkSync(path))
        }
        if (!within(top, target)) return relative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
    }
  }
  return undefined
}
