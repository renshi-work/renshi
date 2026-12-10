import type { Rect } from '../../../shared/core/workspace'

/**
 * The IPC behind the development-only UI feedback widget (features/dev-feedback). Its own channels, not a contract:
 * a contract is in `CONTRACTS`, so the preload would build it and main would have to implement it in production too.
 * Main registers them and the preload exposes them as `window.devFeedback` only in `pnpm dev`; production builds drop
 * both.
 */
export const DEV_FEEDBACK_CHANNELS = {
  capture: 'dev-feedback:capture',
  saveImage: 'dev-feedback:save-image',
  saveBatch: 'dev-feedback:save-batch',
  copy: 'dev-feedback:copy'
} as const

export interface DevFeedbackApi {
  /** A PNG of the app window, cropped to `rect` (CSS pixels of the window) when given. */
  capture(rect: Rect | null): Promise<Uint8Array>
  /** Writes `<repo>/.dev-feedback/<name>.png` and returns its absolute path. */
  saveImage(name: string, png: Uint8Array): Promise<string>
  /** Writes `<repo>/.dev-feedback/batch-<number>.md` and returns its absolute path. */
  saveBatch(number: number, markdown: string): Promise<string>
  /** Puts `text` on the system clipboard (works without the page having focus). */
  copy(text: string): Promise<void>
}
