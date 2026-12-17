/** A rate limit that lets a burst through: `burst` at once, then `rate` a second. */
export class Rate {
  private left: number
  private at: number

  constructor(private rate: number, private burst: number, private now: () => number) {
    this.left = burst
    this.at = now()
  }

  take(): boolean {
    const now = this.now()
    this.left = Math.min(this.burst, this.left + ((now - this.at) / 1000) * this.rate)
    this.at = now
    if (this.left < 1) return false
    this.left--
    return true
  }
}
