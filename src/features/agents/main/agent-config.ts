import { basename, dirname, resolve } from 'node:path'
import { containedPath, realTarget } from '../../../main/platform'
import { commandNamesAgentConfig, isAgentConfigPath } from '../../../shared/core/agent-config-paths'

/**
 * Whether a write to any of `paths` (relative ones against `cwd`) lands in an agent's config inside one of `roots`
 * (`AGENT_CONFIG_PATHS`), judged by its letters and by where it really goes (links resolved on both sides, a new
 * file by its deepest existing folder), so a link to `.github` counts and a `.claude` that is a link does too.
 */
export function writesAgentConfig(paths: (string | undefined)[], roots: string[], cwd: string): boolean {
  return paths.some((given) => {
    if (!given) return false
    const path = resolve(cwd, given)
    const targets = [path, realTarget(path)].filter((p): p is string => !!p)
    return roots.some((root) => [root, realTarget(root)].some((base) => base && targets.some((target) => isAgentConfigPath(target, base))))
  })
}

/** Whether a write to any of `paths` (relative ones against `cwd`) lands inside `folder` (the `renshi` plugin), by its letters or where it really goes. */
export function writesInside(paths: (string | undefined)[], folder: string | undefined, cwd: string): boolean {
  if (!folder) return false
  return paths.some((given) => !!given && [false, true].some((real) => !!containedPath(folder, resolve(cwd, given), { real, allowRoot: true })))
}

/**
 * Whether a shell command names an agent's config (`commandNamesAgentConfig`) or the `renshi` plugin (`plugin`), the
 * latter by its folder's name and its parent's (`agent-context/<hash>`), links resolved too: an absolute path, a
 * home-relative one or a glob over the rest all still name them.
 */
export function commandNamesConfig(command: string, plugin: string | undefined): boolean {
  const folders = plugin ? [plugin, realTarget(plugin)].filter((p): p is string => !!p) : []
  return commandNamesAgentConfig(command, folders.flatMap((folder) => [basename(folder), basename(dirname(folder))]))
}
