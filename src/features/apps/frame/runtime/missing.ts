import { isRouteErrorResponse } from 'react-router'

/**
 * Whether what a page threw says its item does not exist or is out of reach: a `Response` of status 404 (`throw new
 * Response(null, { status: 404 })`), as it comes from a render or, made an error response by React Router, from a loader.
 */
export const isMissingItem = (error: unknown): boolean => (error instanceof Response || isRouteErrorResponse(error)) && error.status === 404

/**
 * Whether the page shows that its item is missing, told to Renshi (the `missing` op) only when it changes. A page an
 * <Activity> hides runs its cleanups with the error still there: nothing is said while hidden, what holds is said when
 * it shows again.
 */
export class MissingItem {
  private shown = false
  private told = false

  constructor(
    private tell: (missing: boolean) => void,
    private hidden: () => boolean
  ) {}

  get now() {
    return this.shown
  }

  set(missing: boolean) {
    this.shown = missing
    if (!this.hidden()) this.say()
  }

  /** The page is on screen (again): Renshi hears what changed meanwhile. */
  say() {
    if (this.told === this.shown) return
    this.told = this.shown
    this.tell(this.shown)
  }
}
