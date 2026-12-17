import { LIMITS } from '../shared'

/** A page not there yet, whose last height is not known. */
export const LOADING_HEIGHT = 240

/** The frame's height for the one a page asks, or undefined for none (a page with nothing in it yet). */
export const frameHeight = (asked: number): number | undefined => (asked >= 1 ? Math.min(Math.ceil(asked), LIMITS.height) : undefined)
