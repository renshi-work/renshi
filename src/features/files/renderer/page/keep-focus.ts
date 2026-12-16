import type { MouseEvent } from 'react'

/** A press on a button of the page leaves the focus in the text: what is typed next still goes there. */
export const keepFocus = (e: MouseEvent) => e.preventDefault()
