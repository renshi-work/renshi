import { describe, expect, it } from 'vitest'
import { NO_PROJECT } from '../../../../shared/core/no-project'
import type { ProjectSettings } from '../../../../shared/core/projects'
import { noteAppSession, notedSession, pageSession } from './frame-session'

const place = { id: 's1', title: 'Fix the cart', project: '/shop', cwd: '/w/s1', environment: 'local', draft: false }
const project = { environments: [{ id: 'local', name: 'Local' }, { id: 'staging', name: 'Staging' }] } as ProjectSettings
const read = (id = 's1') => pageSession(notedSession(id), project)

describe("useSession(): what a page reads of its tab's session", () => {
  it('moves `changed` on each new git status, not on the same one, and keeps it at 0 outside git', () => {
    noteAppSession(place, undefined, undefined)
    expect(read()).toEqual({ id: 's1', title: 'Fix the cart', project: '/shop', environments: [{ id: 'local', name: 'Local', session: true }, { id: 'staging', name: 'Staging' }], changed: 0 })
    const clean = { files: [] }
    noteAppSession(place, 'main', clean)
    expect(read()).toMatchObject({ branch: 'main', changed: 1 })
    const before = notedSession('s1')
    noteAppSession(place, 'main', clean)
    // Nothing new: the same object, so the page is told nothing.
    expect(notedSession('s1')).toBe(before)
    noteAppSession({ ...place, title: 'Fix the basket' }, 'main', clean)
    expect(read()).toMatchObject({ title: 'Fix the basket', changed: 1 })
    noteAppSession(place, 'main', { files: ['cart.ts'] })
    expect(read()).toMatchObject({ changed: 2 })
    // Before the next poll (a remount): the last status is kept.
    noteAppSession(place, 'main', undefined)
    expect(read()).toMatchObject({ changed: 2 })
    noteAppSession({ ...place, id: 's2' }, undefined, null)
    expect(read('s2')).toMatchObject({ changed: 0 })
  })

  it('gives none in a draft, and a No-project session its own folder for project', () => {
    noteAppSession({ ...place, id: 'd1', draft: true }, undefined, undefined)
    expect(read('d1')).toBeUndefined()
    expect(read('none')).toBeUndefined()
    noteAppSession({ ...place, id: 'n1', project: NO_PROJECT, cwd: '/np/n1' }, undefined, null)
    expect(pageSession(notedSession('n1'), undefined)).toMatchObject({ project: '/np/n1', environments: [] })
  })
})
