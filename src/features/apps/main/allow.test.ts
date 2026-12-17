import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PermissionMode } from '../../../shared/core/agents'

const state = vi.hoisted(() => ({ needs: [] as string[], allowed: [] as string[], declined: {} as Record<string, string[]> }))
vi.mock('./apps', () => ({
  previewNeeds: async () => (state.allowed.length ? [] : state.needs),
  allowPreview: async (source: { artifactId: string }) => void state.allowed.push(source.artifactId),
  // Kept with the preview in the settings.
  declinedNeeds: (source: { artifactId: string }) => state.declined[source.artifactId] ?? [],
  declineNeeds: (source: { artifactId: string }, kinds: string[]) => void (state.declined[source.artifactId] = kinds)
}))

let { askToAllow } = await import('./allow')

const signal = new AbortController().signal
let n = 0

function chat(mode: PermissionMode, answer = true) {
  const asked: unknown[] = []
  return {
    asked,
    ctx: {
      permissionMode: () => mode,
      approve: async (tool: string, details: unknown) => {
        asked.push([tool, details])
        return answer
      }
    }
  }
}

describe("check_app's one question about a preview's server.ts (E1)", () => {
  let source: { kind: 'artifact'; sessionId: string; artifactId: string }
  beforeEach(() => {
    source = { kind: 'artifact', sessionId: 's', artifactId: `a${++n}` }
    state.needs = []
    state.allowed = []
    state.declined = {}
  })

  it('never asks about an app that stayed in its folders (fetch, its database, notifications)', async () => {
    const { ctx, asked } = chat('acceptEdits')
    expect(await askToAllow(ctx, source, 'Sprint bugs', signal)).toEqual({ lines: [], allowed: false })
    expect(asked).toEqual([])
  })

  it('asks once with the card call_app_api uses, and an Allow sticks', async () => {
    state.needs = ['run commands (git branch --format=%(refname:short))']
    const { ctx, asked } = chat('acceptEdits')
    const first = await askToAllow(ctx, source, 'Branches', signal)
    expect(asked).toEqual([
      ['mcp__qa__check_app', { change: 'Let “Branches” run with all of Node', detail: 'Its server.ts needs to run commands (git branch --format=%(refname:short)).' }]
    ])
    expect(first.allowed).toBe(true)
    expect(state.allowed).toEqual([source.artifactId])
    expect(await askToAllow(ctx, source, 'Branches', signal)).toEqual({ lines: [], allowed: false })
    expect(asked).toHaveLength(1)
  })

  it('says that a program runs, not only its server.ts, and asks again when one is added', async () => {
    state.needs = ['load native code']
    const { ctx, asked } = chat('acceptEdits', false)
    await askToAllow(ctx, source, 'Release desk', signal)
    state.needs = ['run a program on this computer (pg-mcp)', 'load native code']
    const { lines } = await askToAllow(ctx, source, 'Release desk', signal)
    expect(asked[1]).toEqual([
      'mcp__qa__check_app',
      {
        change: 'Let “Release desk” run a program on this computer',
        detail: "It needs to run a program on this computer (pg-mcp); load native code. A program can read and change what you can, and the app's own code then runs with all of Node."
      }
    ])
    expect(lines[0]).toContain('its package servers do not start')
  })

  it('does not ask in Full access: allowed as the agent’s own commands are', async () => {
    state.needs = ["run its packages' install scripts (sharp)"]
    const { ctx, asked } = chat('bypass')
    const result = await askToAllow(ctx, source, 'Images', signal)
    expect(asked).toEqual([])
    expect(result.allowed).toBe(true)
    expect(state.allowed).toEqual([source.artifactId])
  })

  it('asks in Ask first and Auto too', async () => {
    state.needs = ['read files outside its folder (~/Downloads/a.txt)']
    for (const mode of ['ask', 'auto'] as const) {
      state.allowed = []
      const { ctx, asked } = chat(mode)
      await askToAllow(ctx, { ...source, artifactId: `${source.artifactId}-${mode}` }, 'Files', signal)
      expect(asked).toHaveLength(1)
    }
  })

  it('on Deny keeps it confined, tells the agent, and asks again only for something new', async () => {
    state.needs = ['run commands (git status)']
    const { ctx, asked } = chat('acceptEdits', false)
    const denied = await askToAllow(ctx, source, 'Branches', signal)
    expect(denied.allowed).toBe(false)
    expect(denied.lines[0]).toMatch(/^Its server.ts runs confined: the user did not let it run commands \(git status\)/)
    expect(state.allowed).toEqual([])
    state.needs = ['run commands (git log)']
    await askToAllow(ctx, source, 'Branches', signal)
    expect(asked).toHaveLength(1)
    state.needs = ['run commands (git log)', 'load native code']
    await askToAllow(ctx, source, 'Branches', signal)
    expect(asked).toHaveLength(2)
  })

  it('keeps a Deny with the preview: not asked again after Renshi restarts, and nothing allowed (Install stays confined)', async () => {
    state.needs = ['run commands (git status)']
    const { ctx, asked } = chat('acceptEdits', false)
    await askToAllow(ctx, source, 'Branches', signal)
    expect(state.declined[source.artifactId]).toEqual(['run commands'])
    vi.resetModules()
    ;({ askToAllow } = await import('./allow'))
    const again = await askToAllow(ctx, source, 'Branches', signal)
    expect(asked).toHaveLength(1)
    expect(again.allowed).toBe(false)
    expect(state.allowed).toEqual([])
  })
})
