import { lstatSync, readlinkSync, realpathSync } from 'node:fs'
import nodePath from 'node:path'

type PlatformPath = typeof nodePath.posix

/**
 * Path containment: is a path inside a folder? One rule for every place that takes a relative path from somewhere it
 * should not fully trust (a session file, the renderer, the agent): compared with `path.relative`, so on Windows the
 * case does not matter and another drive is outside.
 */

export interface ContainedOptions {
  /** Resolve links on both sides first (folders the agent can write into and the app then serves or writes back). */
  real?: boolean
  /** The root itself counts as inside (a folder that is opened as a whole). Default false. */
  allowRoot?: boolean
  /** The path rules to use: Node's own, or `posix` / `win32` in tests. */
  path?: PlatformPath
}

/** Whether `target` is `root` (with `allowRoot`) or inside it; both absolute. */
export function isInside(root: string, target: string, options: Pick<ContainedOptions, 'allowRoot' | 'path'> = {}): boolean {
  const path = options.path ?? nodePath
  const rel = path.relative(root, target)
  if (rel === '') return !!options.allowRoot
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}

/**
 * `rel` (or an absolute path) resolved against `root`, or undefined when it leads out of it. With `real`, what counts is
 * where it really goes, inside where the root really is (`realTarget`: a file not written yet is judged by its deepest
 * existing folder), so a link out is refused and the same folder reached through a link (macOS's /var and
 * /private/var) is not.
 */
export function containedPath(root: string, rel: string, options: ContainedOptions = {}): string | undefined {
  const path = options.path ?? nodePath
  const base = path.resolve(root)
  const target = path.resolve(base, rel)
  if (!options.real) return isInside(base, target, options) ? target : undefined
  const realBase = realTarget(base)
  const realPath = realTarget(target)
  return realBase && realPath && isInside(realBase, realPath, options) ? target : undefined
}

/**
 * Where `path` really goes: the deepest part that exists with its links resolved, the rest (a file or folders not made
 * yet) appended. A link that points nowhere yet is followed to its target, so writing through it is judged by where the
 * write lands. Undefined when the links go round in circles.
 */
export function realTarget(path: string, hops = 0): string | undefined {
  if (hops > 40) return undefined
  const rest: string[] = []
  let head = nodePath.resolve(path)
  for (;;) {
    try {
      return nodePath.join(realpathSync.native(head), ...rest)
    } catch {
      try {
        // A dangling link: go where it points.
        if (lstatSync(head).isSymbolicLink()) return realTarget(nodePath.join(nodePath.resolve(nodePath.dirname(head), readlinkSync(head)), ...rest), hops + 1)
      } catch {
        /* nothing there yet */
      }
      const parent = nodePath.dirname(head)
      if (parent === head) return nodePath.join(head, ...rest)
      rest.unshift(nodePath.basename(head))
      head = parent
    }
  }
}
