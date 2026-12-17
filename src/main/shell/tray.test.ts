import { beforeEach, expect, it, vi } from 'vitest'

interface FakeTray {
  destroyed: boolean
  menu: { label: string; click(): void }[]
  click(): void
}
const trays = vi.hoisted((): FakeTray[] => [])
vi.mock('electron', () => {
  const image = () => ({ resize: () => ({ toPNG: () => Buffer.from('') }), addRepresentation: () => {} })
  return {
    nativeImage: { createFromPath: image, createEmpty: image },
    Menu: { buildFromTemplate: (template: unknown) => template },
    Tray: class {
      destroyed = false
      menu: FakeTray['menu'] = []
      click = () => {}
      constructor() {
        trays.push(this)
      }
      setToolTip() {}
      setContextMenu(menu: FakeTray['menu']) {
        this.menu = menu
      }
      on(_: string, listener: () => void) {
        this.click = listener
      }
      destroy() {
        this.destroyed = true
      }
    }
  }
})
const { createTray } = await import('./tray')
beforeEach(() => void (trays.length = 0))

it('is there while it is wanted, one at a time; its click and menu open and quit Renshi', () => {
  let wanted = false
  const host = { wanted: () => wanted, icon: 'icon.png', open: vi.fn(), quit: vi.fn() }
  const tray = createTray(host)
  tray.sync()
  expect(trays).toEqual([])
  wanted = true
  tray.sync()
  tray.sync()
  expect(trays).toHaveLength(1)
  trays[0].click()
  for (const item of trays[0].menu) item.click()
  expect(trays[0].menu.map((i) => i.label)).toEqual(['Open Renshi', 'Quit Renshi'])
  expect([host.open.mock.calls.length, host.quit.mock.calls.length]).toEqual([2, 1])
  wanted = false
  tray.sync()
  expect(trays[0].destroyed).toBe(true)
  wanted = true
  tray.sync()
  expect(trays).toHaveLength(2)
})
