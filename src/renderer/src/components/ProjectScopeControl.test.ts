import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./ProjectAvatar', () => ({ ProjectAvatar: ({ path }: { path: string }) => createElement('i', { 'data-avatar': path }) }))

const { ProjectScopeControl } = await import('./ProjectScopeControl')

const projects = [
  { path: '/a', name: 'Alpha' },
  { path: '/b', name: 'Beta' }
]
type Props = Parameters<typeof ProjectScopeControl>[0]
const render = (over: Partial<Props> = {}) =>
  renderToStaticMarkup(createElement(ProjectScopeControl, { label: 'write-skill', projects, isOn: (p: string) => p === '/a', onToggle: () => {}, ...over }))

describe('ProjectScopeControl', () => {
  it('under All projects shows only the group', () => {
    const html = render({ all: true, onAll: () => {} })
    expect(html).toContain('All projects')
    expect(html).toContain('Selected projects')
    expect(html).not.toContain('role="switch"')
    // One joined button group, not two buttons apart.
    expect(html).toMatch(/data-slot="toggle-group"[^>]*data-spacing="0"|data-spacing="0"[^>]*data-slot="toggle-group"/)
  })

  it('under Selected shows a switch per project, named after the thing, removed ones last', () => {
    const html = render({ all: false, onAll: () => {}, extra: [{ path: '/gone', name: 'gone' }, { path: '/a', name: 'Alpha' }] })
    const names = [...html.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1])
    expect(names).toEqual(['write-skill in Alpha', 'write-skill in Beta', 'write-skill in gone'])
    const on = [...html.matchAll(/<button[^>]*role="switch"[^>]*>/g)].filter((m) => m[0].includes('aria-checked="true"'))
    expect(on.map((m) => /aria-label="([^"]+)"/.exec(m[0])?.[1])).toEqual(['write-skill in Alpha'])
  })

  it('without onAll is the card alone', () => {
    const html = render()
    expect(html).not.toContain('All projects')
    expect(html.match(/role="switch"/g)).toHaveLength(2)
  })

  it('shows nothing under the group without a project', () => {
    const html = render({ all: false, onAll: () => {}, projects: [] })
    expect(html).toContain('Selected projects')
    expect(html).not.toContain('role="switch"')
    expect(render({ projects: [] })).toBe('')
  })
})
