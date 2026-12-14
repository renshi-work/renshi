import { describe, expect, it } from 'vitest'
import { drawPointer, fitImage, pointerOnCanvas } from './pointer'

describe('the pointer on the video', () => {
  it('letterboxes a page picture of another shape than the video', () => {
    expect(fitImage({ width: 1000, height: 500 }, { width: 500, height: 500 })).toEqual({ x: 250, y: 0, width: 500, height: 500 })
    expect(fitImage({ width: 1000, height: 1000 }, { width: 2000, height: 1000 })).toEqual({ x: 0, y: 250, width: 1000, height: 500 })
  })

  it('places the tip on the page picture, sized with it, and hides it off the page', () => {
    const page = { x: 250, y: 0, width: 500, height: 500 }
    expect(pointerOnCanvas({ x: 0.5, y: 0.2, size: 0.04 }, page)).toEqual({ x: 500, y: 100, height: 20 })
    expect(pointerOnCanvas({ x: 0, y: 1, size: 0.04 }, page)).toEqual({ x: 250, y: 500, height: 20 })
    expect(pointerOnCanvas(null, page)).toBeNull()
  })

  it('draws a black arrow outlined in white with its tip at the place, scaled to its height', () => {
    const calls: string[] = []
    const ctx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      lineJoin: 'miter' as CanvasLineJoin,
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      translate: (x: number, y: number) => calls.push(`translate ${x} ${y}`),
      scale: (x: number, y: number) => calls.push(`scale ${x} ${y}`),
      beginPath: () => calls.push('beginPath'),
      moveTo: (x: number, y: number) => calls.push(`moveTo ${x} ${y}`),
      lineTo: () => calls.push('lineTo'),
      closePath: () => calls.push('closePath'),
      stroke: () => calls.push(`stroke ${ctx.strokeStyle}`),
      fill: () => calls.push(`fill ${ctx.fillStyle}`)
    }
    drawPointer(ctx, { x: 40, y: 30, height: 38 })
    expect(calls).toEqual([
      'save',
      'translate 40 30',
      'scale 2 2',
      'beginPath',
      'moveTo 0 0',
      ...Array(6).fill('lineTo'),
      'closePath',
      'stroke white',
      'fill black',
      'restore'
    ])

    calls.length = 0
    drawPointer(ctx, { x: 40, y: 30, height: 0 })
    expect(calls).toEqual([])
  })
})
