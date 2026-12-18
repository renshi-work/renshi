import { LIMITS } from '../shared'

/**
 * Whether the user just pressed in one page's frame, and what that press still allows: one link or draft, once, within
 * a second. The page's word is never asked: main saw the button or key go down before any page did (`main/watch.ts`),
 * and the window's own hit test says which frame was under it.
 */
export class Presses {
  /** When the press that nothing used yet happened. */
  private at = -Infinity
  /** The button went down in the frame and is not up yet. */
  private down = false
  private waiting: ((pressed: boolean) => void)[] = []

  constructor(private now: () => number = () => performance.now()) {}

  /** The button went down in the frame, or Enter or Space in its page. */
  press(button = false) {
    this.down = button
    this.at = this.now()
    if (this.waiting.length) {
      this.at = -Infinity
      this.waiting.shift()?.(true)
    }
  }

  /** The button came up in the frame: the same press, whose click comes now. */
  release() {
    if (this.down && this.at !== -Infinity) this.at = this.now()
    this.down = false
  }

  /** Uses the press up. The page's request can arrive just before main's word of it: waited for a moment. */
  take(): Promise<boolean> {
    const fresh = this.now() - this.at <= LIMITS.pressMs
    this.at = -Infinity
    if (fresh) return Promise.resolve(true)
    return new Promise((resolve) => {
      this.waiting.push(resolve)
      setTimeout(() => {
        this.waiting = this.waiting.filter((waiter) => waiter !== resolve)
        resolve(false)
      }, LIMITS.pressWaitMs)
    })
  }
}
