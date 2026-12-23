import { describe, expect, it } from 'vitest'
import { formatOklch, hexToHsv, hexToOklch, hsvToHex, normalizeHex, oklchToHex, parseHex, parseOklch } from './color'

describe('hex', () => {
  it('reads six digits with or without #, any case', () => {
    expect(normalizeHex('0D9488')).toBe('#0d9488')
    expect(normalizeHex(' #FDE68A ')).toBe('#fde68a')
  })
  it.each(['#abc', 'teal', '#0d948', '#0d94889', ''])('refuses %j', (text) => {
    expect(parseHex(text)).toBeNull()
  })
})

describe('HSV', () => {
  it.each(['#0d9488', '#fde68a', '#ff0000', '#000000', '#ffffff', '#123456'])('round-trips %s', (hex) => {
    expect(hsvToHex(hexToHsv(hex)!)).toBe(hex)
  })
  it('knows primaries', () => {
    expect(hexToHsv('#ff0000')).toEqual({ h: 0, s: 1, v: 1 })
    expect(hexToHsv('#00ff00')!.h).toBe(120)
    expect(hsvToHex({ h: 240, s: 1, v: 1 })).toBe('#0000ff')
  })
  it('wraps hue 360 to red', () => {
    expect(hsvToHex({ h: 360, s: 1, v: 1 })).toBe('#ff0000')
    expect(hsvToHex({ h: -120, s: 1, v: 1 })).toBe('#0000ff')
  })
  it('draws grey at saturation 0 whatever the hue', () => {
    expect(hsvToHex({ h: 200, s: 0, v: 0.5 })).toBe('#808080')
    expect(hsvToHex({ h: 0, s: 0, v: 0.5 })).toBe('#808080')
  })
})

describe('OKLCH', () => {
  it('knows white, black and red', () => {
    expect(hexToOklch('#ffffff')!.l).toBeCloseTo(1, 3)
    expect(hexToOklch('#000000')!.l).toBeCloseTo(0, 3)
    const red = hexToOklch('#ff0000')!
    expect(red.l).toBeCloseTo(0.628, 2)
    expect(red.c).toBeCloseTo(0.258, 2)
    expect(red.h).toBeCloseTo(29.2, 0)
  })
  it.each(['#0d9488', '#fde68a', '#ff6b1a', '#123456'])('round-trips %s', (hex) => {
    expect(oklchToHex(hexToOklch(hex)!)).toBe(hex)
  })
  it('clips a colour outside sRGB', () => {
    expect(oklchToHex({ l: 0.7, c: 0.5, h: 150 })).toMatch(/^#[0-9a-f]{6}$/)
  })
  it('parses the tokens’ oklch()', () => {
    expect(parseOklch('oklch(0.7 0.19 44)')).toEqual({ l: 0.7, c: 0.19, h: 44 })
    expect(parseOklch(' oklch(55% 0.2 262deg / 0.5) ')).toEqual({ l: 0.55, c: 0.2, h: 262 })
    expect(parseOklch('var(--agent)')).toBeNull()
  })
  it('formats with a few digits', () => {
    expect(formatOklch({ l: 0.58123, c: 0.10456, h: 95.04 })).toBe('oklch(0.581 0.105 95)')
  })
})
