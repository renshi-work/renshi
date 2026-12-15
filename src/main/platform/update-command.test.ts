import { describe, expect, it } from 'vitest'
import { AGENT_PACKAGES, updateArgs } from './update-command'

describe('updateArgs', () => {
  const claude = (file: string) => updateArgs(file, AGENT_PACKAGES.claude)?.join(' ')
  const codex = (file: string) => updateArgs(file, AGENT_PACKAGES.codex)?.join(' ')

  it('updates the copy in use with what installed it', () => {
    expect(claude('/opt/homebrew/Caskroom/claude-code/2.1.311/claude')).toBe('brew upgrade --cask claude-code')
    expect(claude('/opt/homebrew/Caskroom/claude-code@latest/2.1.311/claude')).toBe('brew upgrade --cask claude-code@latest')
    expect(codex('/opt/homebrew/Cellar/codex/0.170.0/bin/codex')).toBe('brew upgrade codex')
    expect(claude('C:\\Users\\a\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe\\claude.exe')).toBe(
      'winget upgrade --id Anthropic.ClaudeCode -e'
    )
    expect(codex('/Users/a/.bun/install/global/node_modules/@openai/codex/bin/codex.js')).toBe('bun add -g @openai/codex@latest')
    expect(codex('/Users/a/Library/pnpm/global/5/node_modules/@openai/codex/bin/codex.js')).toBe('pnpm add -g @openai/codex@latest')
  })

  it('asks npm for the folder that holds it, whichever npm runs', () => {
    expect(codex('/Users/a/.nvm/versions/node/v22.22.2/lib/node_modules/@openai/codex/bin/codex.js')).toBe(
      'npm install -g --prefix /Users/a/.nvm/versions/node/v22.22.2 @openai/codex@latest'
    )
    expect(codex('C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js')).toBe(
      'npm install -g --prefix C:\\Users\\a\\AppData\\Roaming\\npm @openai/codex@latest'
    )
  })

  it('knows nothing of a copy put there by its own installer', () => {
    expect(claude('/Users/a/.local/share/claude/versions/2.1.346')).toBeUndefined()
    expect(claude('/usr/local/bin/claude')).toBeUndefined()
  })
})
