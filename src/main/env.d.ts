/// <reference types="electron-vite/node" />

// Set at build time: by the release workflow (.github/workflows/release.yml), or locally from `.env`
// (git-ignored; the list is in `.env.example`). MAIN_VITE_ ones reach the main process only.
interface ImportMetaEnv {
  /** Sentry DSN for crash reports (main and renderer). */
  readonly VITE_SENTRY_DSN?: string
  /** PostHog project API key for usage events. */
  readonly VITE_POSTHOG_KEY?: string
  /** PostHog ingestion host. Default: the EU cloud. */
  readonly VITE_POSTHOG_HOST?: string
  /** `1`: Sentry and PostHog also run in `pnpm dev` (always on in packaged builds). */
  readonly MAIN_VITE_TELEMETRY?: string
}
