/** Colour maths for the colour picker and the item highlight: hex, HSV and OKLCH, in plain numbers (no dependency). */

export interface Rgb {
  /** 0–1 each, gamma-encoded sRGB. */
  r: number
  g: number
  b: number
}
/** Hue in degrees [0, 360), saturation and value 0–1. */
export interface Hsv {
  h: number
  s: number
  v: number
}
/** Lightness 0–1, chroma ≥ 0, hue in degrees [0, 360). */
export interface Oklch {
  l: number
  c: number
  h: number
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
const wrapHue = (h: number) => ((h % 360) + 360) % 360

/** `#rrggbb` or `rrggbb` (any case), else null. */
export function parseHex(text: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(text.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }
}

/** Lowercase `#rrggbb`. */
export function rgbToHex({ r, g, b }: Rgb): string {
  const part = (n: number) => Math.round(clamp01(n) * 255).toString(16).padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`
}

/** A hex as given (with or without `#`, any case) as lowercase `#rrggbb`, or null when it is not six hex digits. */
export function normalizeHex(text: string): string | null {
  const rgb = parseHex(text)
  return rgb && rgbToHex(rgb)
}

export function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
  }
  return { h: wrapHue(h * 60), s: max === 0 ? 0 : d / max, v: max }
}

export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const f = (n: number) => {
    const k = (n + wrapHue(h) / 60) % 6
    return v - v * clamp01(s) * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return { r: f(5), g: f(3), b: f(1) }
}

export const hexToHsv = (hex: string): Hsv | null => {
  const rgb = parseHex(hex)
  return rgb && rgbToHsv(rgb)
}
export const hsvToHex = (hsv: Hsv): string => rgbToHex(hsvToRgb(hsv))

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

export function rgbToOklch({ r, g, b }: Rgb): Oklch {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)]
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const c = Math.hypot(A, B)
  return { l: L, c, h: c < 1e-6 ? 0 : wrapHue((Math.atan2(B, A) * 180) / Math.PI) }
}

/** The colour in sRGB, each channel clipped to the gamut. */
export function oklchToRgb({ l: L, c, h }: Oklch): Rgb {
  const A = c * Math.cos((h * Math.PI) / 180)
  const B = c * Math.sin((h * Math.PI) / 180)
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  const lr = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  return { r: clamp01(toGamma(clamp01(lr))), g: clamp01(toGamma(clamp01(lg))), b: clamp01(toGamma(clamp01(lb))) }
}

export const hexToOklch = (hex: string): Oklch | null => {
  const rgb = parseHex(hex)
  return rgb && rgbToOklch(rgb)
}
export const oklchToHex = (color: Oklch): string => rgbToHex(oklchToRgb(color))

/** `oklch(0.7 0.19 44)` (lightness as a number or a percentage, an optional `/ alpha` dropped), else null. */
export function parseOklch(text: string): Oklch | null {
  const m = /^\s*oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*[\d.]+%?\s*)?\)\s*$/i.exec(text)
  if (!m) return null
  const l = Number(m[1]) / (m[2] ? 100 : 1)
  return { l, c: Number(m[3]), h: wrapHue(Number(m[4])) }
}

const round = (n: number, digits: number) => Number(n.toFixed(digits))
export const formatOklch = ({ l, c, h }: Oklch) => `oklch(${round(l, 3)} ${round(c, 3)} ${round(h, 1)})`
