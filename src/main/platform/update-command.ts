/** How an installed agent was installed, read from where its executable really is: what updates that copy, not another one. */

/** The npm package of each agent's CLI. */
export const AGENT_PACKAGES = { claude: '@anthropic-ai/claude-code', codex: '@openai/codex', copilot: '@github/copilot', deepseek: '@deepseek-ai/dsh' } as const

/**
 * The command (program and arguments) that updates the copy of `pkg` at `file`, its real path (links followed, a Windows
 * shim's target). Undefined for a copy nothing known manages (the vendor's own installer, a binary put there by hand).
 */
export function updateArgs(file: string, pkg: string): string[] | undefined {
  const path = file.replace(/\\/g, '/')
  // Homebrew first: a formula may hold a node_modules of its own.
  const cask = /\/Caskroom\/([^/]+)\//.exec(path)?.[1]
  if (cask) return ['brew', 'upgrade', '--cask', cask]
  const formula = /\/Cellar\/([^/]+)\//.exec(path)?.[1]
  if (formula) return ['brew', 'upgrade', formula]
  // Packages\\Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe\\claude.exe
  const winget = /\/WinGet\/Packages\/([^/_]+)_/i.exec(path)?.[1]
  if (winget) return ['winget', 'upgrade', '--id', winget, '-e']
  if (/\/\.bun\//.test(path)) return ['bun', 'add', '-g', `${pkg}@latest`]
  if (/\/\.?pnpm\//.test(path)) return ['pnpm', 'add', '-g', `${pkg}@latest`]
  // The npm that holds it (nvm has one per Node.js), whichever npm is first on the PATH.
  const at = path.indexOf(`/node_modules/${pkg}/`)
  if (at <= 0) return undefined
  return ['npm', 'install', '-g', '--prefix', file.slice(0, at).replace(/[\\/]lib$/, ''), `${pkg}@latest`]
}
