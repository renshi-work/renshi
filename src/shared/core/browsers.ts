/**
 * The two browser words other features name (a capture records the kind of browser and the viewport it was made in),
 * here so they need not reach the browsers feature for them; features/browsers/shared re-exports them.
 */

/** Private: blank, in memory, discarded on close. Identity: named sign-ins kept on this computer (Settings.browserIdentities). */
export type BrowserKind = 'private' | 'identity'

/** The size a browser shows its page at: the panel's own (fit) or a device's. */
export type ViewportPreset = 'fit' | 'desktop' | 'tablet' | 'mobile'
