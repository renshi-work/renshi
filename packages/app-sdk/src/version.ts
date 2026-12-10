/**
 * The SDK's version: what an app's `renshi.sdk` range (package.json) is checked against. A minor adds names to the
 * modules (listed in api/v<major>.json), a major may remove or change them.
 */
export const SDK_VERSION = '1.1.0'

/** What an app without `renshi.sdk` is taken to need: the first SDK, frozen as api/v1.json. */
export const DEFAULT_SDK_RANGE = '^1'

/**
 * The module ids Renshi gives an app instead of its own copy (a second React would break hooks): the bundler leaves them
 * out of the app, the app's packages are never installed for them, and the renderer's `require` hands Renshi's own.
 */
export const HOST_MODULES = [
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  'react-dom/client',
  // One router shared by the app and Renshi's row above it (React Router 7; react-router-dom is its old name).
  'react-router',
  'react-router-dom',
  '@renshi/ui',
  '@renshi/app',
  // The POC's name for @renshi/app.
  '@renshi/inbox',
  'lucide-react',
  // Renshi's own copies, loaded only for an app that imports them: recharts must be the one @renshi/ui's ChartContainer uses.
  'recharts',
  'date-fns'
] as const

export type HostModuleId = (typeof HOST_MODULES)[number]

/** Legacy vQA name, kept for data saved before the rename: apps written for vQA import `@vqa/ui`, `@vqa/app`, `@vqa/server`. */
const LEGACY_SCOPE = '@vqa/'

/** A module id as Renshi names it: a legacy `@vqa/…` import is read as `@renshi/…`, any other id as it is. */
export const hostModuleId = (id: string) => (id.startsWith(LEGACY_SCOPE) ? `@renshi/${id.slice(LEGACY_SCOPE.length)}` : id)
