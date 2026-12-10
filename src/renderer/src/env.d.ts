import type { DevFeedbackApi } from '../../features/dev-feedback/shared'
import type { Api } from '../../shared/api'

declare global {
  interface Window {
    api: Api
    /** Only in `pnpm dev`: the IPC of the UI feedback widget (features/dev-feedback). */
    devFeedback?: DevFeedbackApi
  }

  // The part of Vite's `import.meta.env` the renderer uses; replaced by constants at build time.
  interface ImportMetaEnv {
    readonly DEV: boolean
    readonly PROD: boolean
    readonly MODE: string
    /** Set by the release workflow; renderer crashes go to Sentry through the main process. */
    readonly VITE_SENTRY_DSN?: string
  }
  interface ImportMeta {
    readonly env: ImportMetaEnv
  }
}
