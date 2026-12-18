/**
 * The captures feature's Electron side for pictures: PNGs read and thumbnailed with `nativeImage`. The rest of main/
 * takes a `PngCodec`, so it runs in plain Node. (The tab's page, its CDP session and its pictures come from the browser
 * through `CaptureTabHost`.)
 */
import { nativeImage } from 'electron'
import type { PngCodec } from './write'

export const electronPngs: PngCodec = {
  decode(png) {
    const picture = nativeImage.createFromBuffer(png)
    if (picture.isEmpty()) return null
    const { width, height } = picture.getSize()
    return {
      width,
      height,
      thumbnail(maxWidth, maxHeight) {
        const small = width > maxWidth ? picture.resize({ width: maxWidth, quality: 'good' }) : picture
        const s = small.getSize()
        const top = s.height > maxHeight ? small.crop({ x: 0, y: 0, width: s.width, height: maxHeight }) : small
        return top.toJPEG(80)
      },
      png: () => picture.toPNG()
    }
  }
}
