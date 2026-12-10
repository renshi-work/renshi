import { linkAppStyles } from './css'
import { appAsset, hostRequire, loadHostCode, type AppBundle, type HostCode, type OPTIONAL_MODULES } from './modules'

/** A build's code in this frame: the host modules it imports, its `app.js` module and its `app.css`, linked and pruned. */
export interface BuildCode {
  build: string
  host: HostCode
  bundle: AppBundle
  /** Unlinks its CSS (the next build links its own). */
  unlink(): void
}

let latest: { key: string; code: Promise<BuildCode>; ready?: BuildCode } | undefined

/**
 * Loads a build's code once: ahead in a spare frame (`prepare`), so that `start` only renders, else on `start`. Main
 * serves `app.js` and `app.css` on the page's own origin, one address per build (`appAsset`).
 */
export function loadBuild(build: string, uses: readonly string[]): Promise<BuildCode> {
  const key = JSON.stringify([build, uses])
  if (latest?.key === key) return latest.code
  const page = document.baseURI
  const code = Promise.all([
    loadHostCode((id: (typeof OPTIONAL_MODULES)[number]) => uses.includes(id)),
    import(/* @vite-ignore */ appAsset('app.js', build, page)) as Promise<AppBundle>,
    linkAppStyles(document, appAsset('app.css', build, page))
  ]).then(([host, bundle, unlink]) => ({ build, host, bundle, unlink }))
  const entry: NonNullable<typeof latest> = { key, code }
  latest = entry
  code.then(
    (ready) => (entry.ready = ready),
    () => undefined
  )
  return code
}

/** The build's code if it is loaded already (a spare's): the page renders with it at once. */
export function loadedBuild(build: string, uses: readonly string[]): BuildCode | undefined {
  return latest?.key === JSON.stringify([build, uses]) ? latest.ready : undefined
}

/** The kit's chunks, loaded while the frame waits for Renshi (they do not depend on the app). */
export function warmKit(): Promise<unknown> {
  return loadHostCode(() => false)
}

export { hostRequire }
