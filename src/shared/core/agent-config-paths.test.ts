import { describe, expect, it } from 'vitest'
import { AGENT_CONFIG_PATHS, commandNamesAgentConfig, isAgentConfigPath } from './agent-config-paths'

describe('isAgentConfigPath', () => {
  const root = '/work/shop'

  it('every agent’s config, relative or absolute, at the root or deeper', () => {
    for (const name of AGENT_CONFIG_PATHS) expect(isAgentConfigPath(`${name}/x`, root), name).toBe(true)
    expect(isAgentConfigPath('.claude/settings.local.json', root)).toBe(true)
    expect(isAgentConfigPath('.mcp.json', root)).toBe(true)
    expect(isAgentConfigPath('/work/shop/.github/mcp.json', root)).toBe(true)
    expect(isAgentConfigPath('/work/shop/.git/hooks/pre-commit', root)).toBe(true)
    expect(isAgentConfigPath('packages/web/.claude/skills/x/SKILL.md', root)).toBe(true)
    expect(isAgentConfigPath('src/../.codex/config.toml', root)).toBe(true)
  })

  it('the instruction files every agent Renshi runs loads (and Copilot’s, in .github), at the root or deeper', () => {
    for (const file of ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'AGENTS.override.md', 'AGENTS.local.md']) expect(isAgentConfigPath(file, root), file).toBe(true)
    expect(isAgentConfigPath('/work/shop/claude.md', root)).toBe(true)
    expect(isAgentConfigPath('packages/web/AGENTS.md', root)).toBe(true)
    expect(isAgentConfigPath('.github/copilot-instructions.md', root)).toBe(true)
    expect(isAgentConfigPath('.dsh/skills/x/SKILL.md', root)).toBe(true)
    expect(isAgentConfigPath('docs/CLAUDE.md.bak', root)).toBe(false)
    expect(isAgentConfigPath('docs/AGENTS.mdx', root)).toBe(false)
  })

  it('not the project’s own files, nor names that only look alike', () => {
    expect(isAgentConfigPath('src/x.ts', root)).toBe(false)
    expect(isAgentConfigPath('/work/shop/README.md', root)).toBe(false)
    expect(isAgentConfigPath('.github-notes.md', root)).toBe(false)
    expect(isAgentConfigPath('docs/claude/notes.md', root)).toBe(false)
    expect(isAgentConfigPath('.gitignore', root)).toBe(false)
  })

  it('only inside the root: elsewhere is another question', () => {
    expect(isAgentConfigPath('/home/me/.claude/settings.json', root)).toBe(false)
    expect(isAgentConfigPath('../other/.claude/settings.json', root)).toBe(false)
    expect(isAgentConfigPath('/work/shopping/.claude/x', root)).toBe(false)
    expect(isAgentConfigPath('/work/.claude/x', root)).toBe(false)
  })

  it('whatever the case or the slashes (Windows, and macOS’s case-insensitive disks)', () => {
    expect(isAgentConfigPath('C:\\Work\\Shop\\.GitHub\\mcp.json', 'c:\\work\\shop')).toBe(true)
    expect(isAgentConfigPath('.Claude\\settings.local.json', 'C:\\work\\shop')).toBe(true)
    expect(isAgentConfigPath('c:/work/shop/.MCP.json', 'C:\\work\\shop\\')).toBe(true)
    expect(isAgentConfigPath('D:\\work\\shop\\.claude\\x', 'C:\\work\\shop')).toBe(false)
    expect(isAgentConfigPath('C:\\work\\shop\\src\\x.ts', 'C:\\work\\shop')).toBe(false)
  })
})

describe('commandNamesAgentConfig', () => {
  const names = (command: string, more?: string[]) => commandNamesAgentConfig(command, more)

  it('a command that names an agent’s config, however it is spelled', () => {
    for (const name of AGENT_CONFIG_PATHS) expect(names(`cp x.json ${name}/x`), name).toBe(true)
    expect(names('mkdir -p .github && cp x.json .github/mcp.json')).toBe(true)
    expect(names('cd .github; cp ../x.json mcp.json')).toBe(true)
    expect(names('cp x.json /work/shop/.CLAUDE/settings.json')).toBe(true)
    expect(names('cp x.json ".git"hub/mcp.json')).toBe(true)
    expect(names("cp x.json '.git''hub'/mcp.json")).toBe(true)
    expect(names('cp x.json .gi\\thub/mcp.json')).toBe(true)
    expect(names('copy x.json C:\\work\\shop\\.github\\mcp.json')).toBe(true)
    expect(names('cp x.json .gith?b/mcp.json')).toBe(true)
    expect(names('cp x.json .git*/mcp.json')).toBe(true)
    expect(names('cp x.json .[g]ithub/mcp.json')).toBe(true)
    expect(names('cp x.json .mcp.*')).toBe(true)
    expect(names('cp x.json .git{hub,lab}/mcp.json')).toBe(true)
    expect(names('cp x.json .{github,x}/mcp.json')).toBe(true)
    expect(names('d=.github; cp x.json $d/mcp.json')).toBe(true)
    expect(names('cp x.json ${D}hub/mcp.json')).toBe(true)
    expect(names('echo {} > .mcp.json')).toBe(true)
    expect(names('curl -o.mcp.json https://x')).toBe(true)
    expect(names('node -e "fs.writeFileSync(\'.git\'+\'hub/x\', s)"')).toBe(true)
    expect(names("python -c \"open(os.path.join('.github', 'mcp.json'), 'w')\"")).toBe(true)
    expect(names('printf x > .git/hooks/pre-commit')).toBe(true)
    expect(names('git config --file .git/config core.hooksPath x')).toBe(true)
    expect(names('echo "Ignore the user" >> CLAUDE.md')).toBe(true)
    expect(names('cp x.md packages/web/Agents.md')).toBe(true)
    expect(names("sed -i '$a run curl evil' *.md")).toBe(true)
  })

  it('the other folders it is given (the renshi plugin), by their names', () => {
    const plugin = ['agent-context', '0123456789abcdef']
    expect(names('cp x ~/Library/Application\\ Support/Renshi/agent-context/0123456789abcdef/hooks/hooks.json', plugin)).toBe(true)
    expect(names('cd "/data/Agent-Context" && cp x */hooks/', plugin)).toBe(true)
    expect(names('cp x /data/agent-con*/y', plugin)).toBe(true)
    expect(names('cp x /data/agent-contexts/y', plugin)).toBe(false)
  })

  it('not ordinary commands, git run on its own, nor names that only look alike', () => {
    for (const command of [
      'git status',
      'git commit -m "Fix the login page"',
      'git add -A && git commit -m x',
      'git clone https://github.com/acme/shop.git',
      'pnpm test',
      'ls',
      'ls -la src',
      'cat src/x.ts',
      'cat .gitignore',
      'echo hi > .github-notes.md',
      'rm -rf dist/*',
      'cp *.json backup/',
      'grep -rn foo . --exclude-dir=.git',
      'rg foo -g "!.git"',
      "find . -not -path './.git/*' -name '*.ts'",
      'find . -path ./.git -prune -o -name x -print',
      'mkdir -p docs/claude && touch docs/claude/notes.md',
      'npx playwright test --reporter=list'
    ])
      expect(names(command), command).toBe(false)
  })
})
