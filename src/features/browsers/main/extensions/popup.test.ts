import { describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import { anchorInWindow, FIXED_POPUP_SIZE, Popups, PREFERRED_SIZE_WAIT_MS, showAtFixedSize, TOGGLE_CLOSE_MS, type PopupLike } from './popup'

/** The library's PopupView as far as Renshi uses it: `visible` once a preferred size came. */
function fakePopup(extensionId = 'vault', visible = false) {
  const closed: (() => void)[] = []
  const popup = {
    extensionId,
    destroyed: false,
    visible,
    browserWindow: {
      isDestroyed: () => popup.destroyed,
      isVisible: () => popup.visible,
      show: vi.fn(() => void (popup.visible = true)),
      once: (_event: 'closed', listener: () => void) => void closed.push(listener)
    },
    whenReady: vi.fn(async () => {}),
    isDestroyed: () => popup.destroyed,
    setSize: vi.fn(),
    updatePosition: vi.fn(),
    destroy: vi.fn(() => {
      popup.destroyed = true
      for (const listener of closed) listener()
    })
  }
  return popup
}

const tab = (id: number) => ({ id }) as unknown as WebContents

describe('the macOS popup workaround', () => {
  it('shows a popup that got no preferred size at the fixed size, placed again under its icon', () => {
    const popup = fakePopup()
    expect(showAtFixedSize(popup as PopupLike)).toBe(true)
    expect(popup.setSize).toHaveBeenCalledWith(FIXED_POPUP_SIZE)
    expect(popup.updatePosition).toHaveBeenCalled()
    expect(popup.browserWindow.show).toHaveBeenCalled()
    expect(FIXED_POPUP_SIZE).toEqual({ width: 380, height: 560 })
  })

  it('leaves one that sized itself, or closed, alone', () => {
    const shown = fakePopup('vault', true)
    expect(showAtFixedSize(shown as PopupLike)).toBe(false)
    expect(shown.setSize).not.toHaveBeenCalled()
    const closed = fakePopup()
    closed.destroyed = true
    expect(showAtFixedSize(closed as PopupLike)).toBe(false)
  })

  it('runs after the page loaded and a wait, only where asked', async () => {
    const waits: number[] = []
    const popups = new Popups(() => {}, { fixedSizeFallback: true, wait: async (ms) => void waits.push(ms) })
    const popup = fakePopup()
    popups.opening('work', tab(1), () => popups.created(popup as PopupLike, 'work'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(popup.whenReady).toHaveBeenCalled()
    expect(waits).toEqual([PREFERRED_SIZE_WAIT_MS])
    expect(popup.setSize).toHaveBeenCalledWith(FIXED_POPUP_SIZE)

    const elsewhere = new Popups(() => {}, { fixedSizeFallback: false })
    const other = fakePopup()
    elsewhere.created(other as PopupLike, 'work')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(other.setSize).not.toHaveBeenCalled()
  })
})

describe('Popups', () => {
  it('places the anchor in window points', () => {
    expect(anchorInWindow({ x: 10, y: 5, width: 20, height: 20 }, 1.25)).toEqual({ x: 12.5, y: 6.25, width: 25, height: 25 })
  })

  it('keeps one popup at a time, with the tab and identity it was opened for', () => {
    const changed = vi.fn()
    const popups = new Popups(changed, { fixedSizeFallback: false })
    const first = fakePopup('vault')
    const t1 = tab(1)
    popups.opening('work', t1, () => popups.created(first as PopupLike, 'work'))
    expect(popups.isOpen(t1, 'vault')).toBe(true)
    expect(popups.open).toMatchObject({ identity: 'work', id: 'vault' })
    expect(changed).toHaveBeenCalledWith('work')
    const second = fakePopup('reader')
    const t2 = tab(2)
    popups.opening('home', t2, () => popups.created(second as PopupLike, 'home'))
    expect(first.destroy).toHaveBeenCalled()
    expect(popups.isOpen(t2, 'reader')).toBe(true)
    expect(popups.openOver(t2)).toBe('reader')
    expect(popups.openOver(t1)).toBeUndefined()
    expect(changed).toHaveBeenCalledWith('home')
  })

  it('forgets a popup that closed by itself (it lost focus) and says so', () => {
    const changed = vi.fn()
    const popups = new Popups(changed, { fixedSizeFallback: false })
    const popup = fakePopup()
    const t = tab(1)
    popups.opening('work', t, () => popups.created(popup as PopupLike, 'work'))
    changed.mockClear()
    popup.destroy()
    expect(popups.open).toBeNull()
    expect(changed).toHaveBeenCalledWith('work')
  })

  it('keeps a popup the extension opened itself, over no tab, until closed', () => {
    const popups = new Popups(() => {}, { fixedSizeFallback: false })
    const popup = fakePopup()
    popups.created(popup as PopupLike, 'work')
    expect(popups.open).toMatchObject({ identity: 'work', tab: null })
    popups.close()
    expect(popup.destroy).toHaveBeenCalled()
    expect(popups.open).toBeNull()
  })

  it('takes a press on the icon right after its popup closed by itself (the press took its focus) as a close, once', () => {
    let now = 1000
    const popups = new Popups(() => {}, { fixedSizeFallback: false, now: () => now })
    const t = tab(1)
    const popup = fakePopup('vault')
    popups.opening('work', t, () => popups.created(popup as PopupLike, 'work'))
    // The library closes it on blur (mousedown); the click arrives after.
    popup.destroy()
    now += 120
    expect(popups.closedJustNow(tab(2), 'vault')).toBe(false)
    expect(popups.closedJustNow(t, 'reader')).toBe(false)
    expect(popups.closedJustNow(t, 'vault')).toBe(true)
    expect(popups.closedJustNow(t, 'vault')).toBe(false)
  })

  it('opens again on a press long after, and never counts a popup Renshi closed', () => {
    let now = 1000
    const popups = new Popups(() => {}, { fixedSizeFallback: false, now: () => now })
    const t = tab(1)
    const first = fakePopup('vault')
    popups.opening('work', t, () => popups.created(first as PopupLike, 'work'))
    first.destroy()
    now += TOGGLE_CLOSE_MS + 1
    expect(popups.closedJustNow(t, 'vault')).toBe(false)
    const second = fakePopup('vault')
    popups.opening('work', t, () => popups.created(second as PopupLike, 'work'))
    popups.close()
    expect(popups.closedJustNow(t, 'vault')).toBe(false)
  })
})
