import { describe, expect, it, vi } from 'vitest'

type Item = { id?: string; label?: string; accelerator?: string; visible?: boolean; enabled?: boolean; acceleratorWorksWhenHidden?: boolean; submenu?: Item[] }

const { built } = vi.hoisted(() => ({ built: { items: [] as Item[] } }))
vi.mock('electron', () => {
  const flat = (items: Item[]): Item[] => items.flatMap((i) => [i, ...flat(Array.isArray(i.submenu) ? i.submenu : [])])
  const menu = { getMenuItemById: (id: string) => flat(built.items).find((i) => i.id === id) ?? null }
  return {
    Menu: {
      buildFromTemplate: (template: Item[]) => {
        built.items = template
        return menu
      },
      setApplicationMenu: () => {},
      getApplicationMenu: () => menu
    }
  }
})
vi.mock('../platform', () => ({ isMac: true }))

const { installMenu, updateMenu } = await import('./menu')

const STATE = { browser: true, page: false, find: false, save: false, report: false, reopen: false, fullScreen: false }
const byLabel = (label: string) => {
  const flat = (items: Item[]): Item[] => items.flatMap((i) => [i, ...flat(Array.isArray(i.submenu) ? i.submenu : [])])
  return flat(built.items).find((i) => i.label === label)!
}

describe('the menu keys an app page claims', () => {
  installMenu(
    () => {},
    () => {},
    () => {}
  )

  it('hides Toggle Sidebar and Toggle Terminal while claimed, leaving their keys to the page', () => {
    const sidebar = byLabel('Toggle Sidebar')
    const terminal = byLabel('Toggle Terminal')
    expect(sidebar.acceleratorWorksWhenHidden).toBe(false)
    expect(terminal.acceleratorWorksWhenHidden).toBe(false)

    updateMenu({ ...STATE, editorKeys: ['bold'] })
    expect(sidebar).toMatchObject({ visible: false, enabled: false })
    expect(terminal).toMatchObject({ visible: true, enabled: true })

    updateMenu({ ...STATE, editorKeys: ['bold', 'ask'] })
    expect(terminal).toMatchObject({ visible: false, enabled: false })

    updateMenu({ ...STATE, editorKeys: [] })
    expect(sidebar).toMatchObject({ visible: true, enabled: true })
    expect(terminal).toMatchObject({ visible: true, enabled: true })
  })
})
