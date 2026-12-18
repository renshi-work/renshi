/** The app's `imageSrc`: where a picture of its text loads from, by its address as written. */
export type AppImageSrc = (src: string) => string | Promise<string>

/**
 * Where RichTextEditor's pictures load from, asked of the app's `imageSrc` once per address: those of `value` before the
 * editor shows, any other once it appears (a picture added, a text inserted), the editor waiting meanwhile. An address
 * the app could not answer for loads from itself. Without `imageSrc`, every one loads from itself.
 */
export class PictureSources {
  private readonly shown = new Map<string, string>()
  private readonly asking = new Map<string, Promise<string>>()
  private readonly listeners = new Set<() => void>()

  constructor(private imageSrc: AppImageSrc | undefined) {}

  /** The app's latest `imageSrc`, for the addresses asked from now on. Given or not stays as it was at first. */
  follow(imageSrc: AppImageSrc) {
    if (this.imageSrc) this.imageSrc = imageSrc
  }

  /** The address to load, once the app has said it; undefined while it has not. */
  known(src: string): string | undefined {
    return this.imageSrc ? this.shown.get(src) : src
  }

  /** The address to load, asked of the app once. Never rejects. */
  ask = (src: string): Promise<string> => {
    const known = this.known(src)
    if (known !== undefined) return Promise.resolve(known)
    const asked = this.asking.get(src)
    if (asked) return asked
    let answer: string | Promise<string>
    try {
      answer = this.imageSrc!(src)
    } catch {
      answer = src
    }
    // A plain answer is known at once: nothing waits for it.
    if (typeof answer === 'string') {
      this.shown.set(src, answer)
      return Promise.resolve(answer)
    }
    const found = (url: unknown) => {
      const shown = typeof url === 'string' ? url : src
      this.shown.set(src, shown)
      this.asking.delete(src)
      for (const listener of [...this.listeners]) listener()
      return shown
    }
    const asking = Promise.resolve(answer).then(found, () => found(src))
    this.asking.set(src, asking)
    return asking
  }

  /** Called each time an address the editor waited for is known. Returns the way to stop. */
  listen(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
}
