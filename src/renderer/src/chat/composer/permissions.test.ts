import { describe, expect, it } from 'vitest'
import type { ChatId } from '../../../../shared/core/ids'
import type { PermissionRequest } from '../../../../shared/core/transcript'
import { permissionDetail } from './permissions'

const request = (more: Partial<PermissionRequest>): PermissionRequest => ({ id: 'r', sessionId: 's', chatId: 'c' as ChatId, toolName: 'mcp__testing__run_tests', input: undefined, canAlwaysAllow: true, ...more })

describe('permissionDetail of a command run for the session', () => {
  it('names the other environment it runs on', () => {
    expect(permissionDetail(request({ job: { title: 'Run 3 tests', environment: 'Production' } }))).toMatchObject({
      summary: 'run the project’s code on Production',
      args: 'Run 3 tests on Production',
      argsLine: 'Run 3 tests on Production'
    })
  })

  it('reads as the project’s code on the session’s own, the words of the agent’s input left out', () => {
    expect(permissionDetail(request({ job: { title: 'Run 3 tests' }, input: { command: 'harmless' } }))).toMatchObject({
      summary: 'run the project’s code after its changes',
      args: 'Run the project’s code (tests or setup) after an agent’s changes\nRun 3 tests'
    })
  })
})
