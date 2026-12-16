import { describe, expect, it } from 'vitest'
import type { PermissionRequest } from '../../../../shared/core/transcript'
import { permissionDetail } from './permissions'

describe('permissionDetail of a routine tool', () => {
  it('is its title and rows, on one line too', () => {
    const input = {
      routineAsk: true,
      title: 'Change “Tickets”?',
      confirm: 'Change',
      rows: [
        { label: 'When', value: 'Weekdays at 08:00', before: 'Weekdays at 09:00' },
        { label: 'Message', value: 'One.\nTwo.' }
      ]
    }
    expect(permissionDetail({ toolName: 'mcp__settings__change_routine', input } as PermissionRequest)).toEqual({
      tool: 'Change a routine',
      summary: 'change a routine',
      args: 'Change “Tickets”?\nWhen: Weekdays at 09:00 → Weekdays at 08:00\nMessage: One.\nTwo.',
      argsLine: 'Change “Tickets”? When: Weekdays at 09:00 → Weekdays at 08:00 Message: One. Two.'
    })
  })
})
