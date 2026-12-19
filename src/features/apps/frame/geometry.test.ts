import { describe, expect, it } from 'vitest'
import { attachedGeometry, attachedStyle, clipPath, edgesOf, fits, intersect, liftedGeometry, liftedStyle, pageBoxStyle, sizedFrame } from './geometry'

const win = { width: 1480, height: 920 }
// A sidebar view: P right of the 256 px sidebar, under the 44 px row, 400 px from the right (the chat pane).
const place = { x: 256, y: 44, width: 824, height: 876 }

describe('G1 geometry', () => {
  it('pulls the iframe out of P to the window, and puts the page box back on P', () => {
    const e = edgesOf(place, win)
    expect(e).toEqual({ top: 44, right: 400, bottom: 0, left: 256 })
    expect(attachedStyle(e, 0)).toMatchObject({ position: 'absolute', left: '-256px', top: '-44px', width: 'calc(100% + 656px)', height: 'calc(100% + 44px)' })
    // The viewport (P + the margins) is the window: the page box's insets are P's distances.
    expect(attachedGeometry(e, win, 0)).toEqual({ page: [44, 400, 0, 256], size: [1480, 920], clip: null })
  })

  it('changes the frame size on every re-sync (parity), the page box staying on P', () => {
    const e = edgesOf(place, win)
    expect(attachedStyle(e, 1).height).toBe('calc(100% + 45px)')
    expect(attachedGeometry(e, win, 1)).toEqual({ page: [44, 400, 1, 256], size: [1480, 921], clip: null })
  })

  it('in a Renshi scroller: window-wide, as tall as the content, the page box as tall as its content', () => {
    const e = edgesOf({ ...place, height: 600 }, win)
    expect(attachedStyle(e, 0, 600)).toMatchObject({ top: '0px', width: 'calc(100% + 656px)', height: '600px' })
    expect(attachedGeometry(e, win, 0, 600)).toEqual({ page: [0, 400, null, 256], size: [1480, 600], clip: null })
  })

  it('lifted: the iframe covers the window, the page box stays on P, clipped to what Renshi shows of it', () => {
    expect(liftedStyle(win, 0, 'none')).toMatchObject({ position: 'fixed', left: '0px', top: '0px', width: '1480px', height: '920px', zIndex: '49' })
    // Inside a box that contains fixed ones (a chat result's @container card at 463, 305): pulled back to the window's corner.
    expect(liftedStyle(win, 1, 'none', { x: 463.5, y: 305 })).toMatchObject({ position: 'fixed', left: '-463.5px', top: '-305px', width: '1480px', height: '921px' })
    expect(liftedGeometry(place, place, win, 0, false)).toEqual({ page: [44, 400, 0, 256], size: [1480, 920], clip: null })
    // Scrolled 100 px up under a scroller starting at y 44: its top 100 px are hidden.
    const scrolled = { x: 256, y: -56, width: 824, height: 1200 }
    const shown = intersect(scrolled, [{ x: 256, y: 44, width: 824, height: 876 }])
    expect(shown).toEqual({ x: 256, y: 44, width: 824, height: 876 })
    expect(liftedGeometry(scrolled, shown, win, 1, true)).toEqual({ page: [-56, 400, null, 256], size: [1480, 921], clip: [100, 0, 224, 0] })
  })
})

describe('a page at a width of its own (check_app)', () => {
  it('keeps the window for the frame, as a pane does: only the page box is narrow', () => {
    const { style, geometry } = sizedFrame(place, win, 600, 0)
    expect(style).toMatchObject({ left: '0px', top: '0px', width: '1480px', height: '876px', transform: '' })
    expect(geometry).toEqual({ page: [0, 880, 0, 0], size: [1480, 876], clip: null })
  })

  it('is shrunk to fit a narrower place, as tall as a window is', () => {
    const { style, geometry } = sizedFrame({ x: 0, y: 0, width: 800, height: 600 }, win, 1600, 1)
    expect(style).toMatchObject({ width: '1600px', height: '999px', transform: 'scale(0.5)', transformOrigin: '0 0' })
    expect(geometry.size).toEqual([1600, 999])
  })

  it('never leaves its shrinking behind', () => {
    const e = edgesOf(place, win)
    expect(attachedStyle(e, 0).transform).toBe('')
    expect(liftedStyle(win, 0, 'none').transform).toBe('')
  })
})

describe('the overlay clip', () => {
  it('keeps the page and each overlay (grown by the pad), nothing else', () => {
    expect(clipPath([{ x: 10.5, y: 20, width: 100, height: 50 }])).toBe("path('M10 20h100v50h-100Z')")
    expect(clipPath([{ x: 0, y: 0, width: 10, height: 10 }, { x: 100, y: 100, width: 20, height: 20 }], 4)).toBe("path('M-4 -4h18v18h-18ZM96 96h28v28h-28Z')")
    expect(clipPath([{ x: 0, y: 0, width: 0, height: 10 }])).toBe('inset(50%)')
  })
})

describe('the page box in the frame', () => {
  it('waits for the viewport the insets are for, a pixel either way', () => {
    const g = attachedGeometry(edgesOf(place, win), win, 1)
    expect(fits(g, { width: 1480, height: 921 })).toBe(true)
    expect(fits(g, { width: 1479.5, height: 920 })).toBe(true)
    expect(fits(g, { width: 1400, height: 921 })).toBe(false)
  })

  it('writes its insets and clip as CSS variables', () => {
    expect(pageBoxStyle({ page: [44, 400, null, 256], size: [1, 1], clip: [100, 0, 224, 0] })).toEqual({
      '--renshi-page-top': '44px',
      '--renshi-page-right': '400px',
      '--renshi-page-bottom': 'auto',
      '--renshi-page-left': '256px',
      '--renshi-page-clip': 'inset(100px 0px 224px 0px)'
    })
  })
})
