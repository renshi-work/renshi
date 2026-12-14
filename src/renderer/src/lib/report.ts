import { toast } from 'sonner'
import { errorMessage } from './errors'
import { RENSHI_TOASTER } from './toasts'

/** Opens Send feedback about an error (App sets it while this build can send feedback: features/feedback). */
let reportAction: ((error: string) => void) | null = null
export function setErrorReport(action: ((error: string) => void) | null): void {
  reportAction = action
}

/**
 * A failure the user should know about: a toast on Renshi's own Toaster, titled `title`, with the error's words, and
 * "Report this…" when feedback can be sent.
 */
export function showError(title: string, err: unknown): void {
  const description = errorMessage(err)
  const send = reportAction
  toast.error(title, {
    toasterId: RENSHI_TOASTER,
    description,
    ...(send ? { action: { label: 'Report this…', onClick: () => send(`${title}: ${description}`) } } : {})
  })
}

/**
 * A user action's promise (Stop, rename, reveal…): a rejection becomes a toast instead of an unhandled rejection. The
 * syntactic lint rule against `void xClient.y()` (eslint.config.js) points here.
 */
export function report(promise: Promise<unknown>, title: string): void {
  promise.catch((err: unknown) => showError(title, err))
}

/** For background reads the user cannot act on (paths, branches, a count): `.catch(ignore)` says it is on purpose. */
export function ignore(): void {}
