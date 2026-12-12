import type { WindowCapture } from '../shared'

const png = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: 'image/png' })

/**
 * One PNG of the window as the user saw it: main's picture of the page with each native view's own (a browser's page,
 * its DevTools) laid where it sits. The page's picture is in device pixels; the views' places are in window points.
 */
export async function composeCapture(capture: WindowCapture): Promise<Uint8Array> {
  const base = await createImageBitmap(png(capture.base))
  if (!capture.layers.length) {
    base.close()
    return capture.base
  }
  const scale = base.width / Math.max(1, capture.width)
  const canvas = new OffscreenCanvas(base.width, base.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The screenshot could not be drawn.')
  ctx.drawImage(base, 0, 0)
  base.close()
  for (const layer of capture.layers) {
    const image = await createImageBitmap(png(layer.png))
    ctx.drawImage(image, layer.x * scale, layer.y * scale, layer.width * scale, layer.height * scale)
    image.close()
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

/** PNG bytes as a data URL (the window's CSP allows data: pictures, not blob: ones). */
export function pngDataUrl(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return `data:image/png;base64,${btoa(binary)}`
}
