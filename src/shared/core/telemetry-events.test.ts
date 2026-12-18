import { describe, expect, it } from 'vitest'
import type { Track } from './telemetry-events'

/** What `pnpm typecheck` refuses: each `@ts-expect-error` fails the check the day the catalog lets the call through. */
describe('TelemetryEvents', () => {
  it('takes only its events, each with its properties and their values', () => {
    const sent: unknown[][] = []
    const track: Track = (event, ...properties) => void sent.push([event, ...properties])
    const ids = { cli: 'claude', session_id: 's1', chat_id: 'c1' } as const

    track('app_opened')
    track('project_added', { source: 'github' })
    track('message_retried', ids)
    // @ts-expect-error an event that is not in the catalog
    track('message_send', ids)
    // @ts-expect-error a value outside the property's list
    track('project_added', { source: 'gitlab' })
    // @ts-expect-error a property it does not have (the old name of `cli`)
    track('agent_stopped', { ...ids, agent: 'claude' })
    // @ts-expect-error a property it needs, left out
    track('agent_stopped', { session_id: 's1', chat_id: 'c1' })
    // @ts-expect-error an event with properties, sent without them
    track('files_attached')

    expect(sent.map(([event]) => event)).toEqual(['app_opened', 'project_added', 'message_retried', 'message_send', 'project_added', 'agent_stopped', 'agent_stopped', 'files_attached'])
  })
})
