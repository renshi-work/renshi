import { toast } from 'sonner'
import { errorMessage } from './errors'
import { RENSHI_TOASTER } from './toasts'

/** A failure the user should know about: a toast on Renshi's own Toaster, titled `title`, with the error's words. */
export function showError(title: string, err: unknown): void {
  toast.error(title, { toasterId: RENSHI_TOASTER, description: errorMessage(err) })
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
