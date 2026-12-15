import { createStore, useStore } from '@/lib/store'

/*
 * The attachments that just landed in a message box (a recording at Stop): their chip is ringed for a moment, wherever
 * that box is (another chat's, a new chat's). Keyed by the attachable's id; a second mark starts the moment again.
 */

const arrived = createStore<ReadonlySet<string>>(new Set())
const timers = new Map<string, ReturnType<typeof setTimeout>>()

/** Marks an attachable as just arrived, for `ms`. */
export function markArrived(id: string, ms = 2000): void {
  clearTimeout(timers.get(id))
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id)
      arrived.set((s) => {
        const next = new Set(s)
        next.delete(id)
        return next
      })
    }, ms)
  )
  if (!arrived.get().has(id)) arrived.set((s) => new Set(s).add(id))
}

/** Whether this attachable just arrived (its chip is ringed). */
export const isArrived = (id: string): boolean => arrived.get().has(id)

export const useArrived = (id: string | undefined): boolean => useStore(arrived, (s) => !!id && s.has(id))
