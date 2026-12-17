/**
 * Closing the window, quitting and restarting to update wait for the files with unsaved edits: the window is asked, and
 * shows which ones (Save all, Don't save, Cancel). Main knows whether there are any (`setUnsaved`), so nothing is asked
 * of a window that has none, nor of one whose page is gone. A page that does not even say it heard the question is
 * stuck: the user is asked by the OS's own dialog, and can always leave. Plain Node: the window is behind `LeavingHost`.
 */

/** How long the page has to say it heard. */
export const HEARD_MS = 3000

export interface LeavingHost {
  /** Puts question `id` to the window's page, which answers with `heard(id)` at once, then `answer(id, …)`. */
  ask(id: number): void
  /** The page does not answer: wait for it, or leave and lose the edits it did not keep? */
  stuck(): Promise<'wait' | 'leave'>
  /** Brings the window forward: the question is in it. */
  show(): void
  setTimeout(fn: () => void, ms: number): unknown
}

interface Question {
  id: number
  heard: boolean
  done: Promise<boolean>
  settle: (may: boolean) => void
}

export class Leaving {
  private unsaved = false
  /** The answer was to leave (or the page was stuck): not asked again as the window closes, until it has new unsaved edits. */
  private left = false
  private question: Question | null = null
  private ids = 0

  constructor(private host: LeavingHost) {}

  /** Nothing to ask: the window may close now. */
  get free(): boolean {
    return this.left || !this.unsaved
  }

  /** The page has files with unsaved edits, or no longer. */
  setUnsaved(unsaved: boolean) {
    if (unsaved && !this.unsaved) this.left = false
    this.unsaved = unsaved
  }

  /** The page is gone (it crashed, or was replaced by a reload): its edits are in the copies it kept, there is nobody to ask. */
  pageGone() {
    this.unsaved = false
    this.question?.settle(true)
  }

  /** Whether the window may go, once the user said so if need be. Asked again meanwhile, it is the same question. */
  mayLeave(): Promise<boolean> {
    if (this.free) return Promise.resolve(true)
    if (this.question) {
      // Asked again: a page that stopped answering since is found out.
      this.host.show()
      if (this.question.heard) {
        this.question.heard = false
        this.host.ask(this.question.id)
        this.listen(this.question)
      }
      return this.question.done
    }
    let resolve!: (may: boolean) => void
    const promise = new Promise<boolean>((done) => (resolve = done))
    const question: Question = {
      id: ++this.ids,
      heard: false,
      done: promise,
      settle: (may) => {
        if (this.question === question) this.question = null
        resolve(may)
      }
    }
    this.question = question
    this.host.show()
    this.host.ask(question.id)
    this.listen(question)
    return promise
  }

  private listen(question: Question) {
    this.host.setTimeout(() => {
      if (question.heard || this.question !== question) return
      void this.host.stuck().then(
        (choice) => {
          if (question.heard || this.question !== question) return
          if (choice === 'wait') return this.listen(question)
          this.left = true
          question.settle(true)
        },
        // Not even the OS's dialog: the window must still close.
        () => {
          this.left = true
          question.settle(true)
        }
      )
    }, HEARD_MS)
  }

  heard(id: number) {
    if (this.question?.id === id) this.question.heard = true
  }

  answer(id: number, may: boolean) {
    if (this.question?.id !== id) return
    this.left = may
    this.question.settle(may)
  }
}

/** The window's `close`, as Electron gives it. */
export interface ClosingWindow {
  on(event: 'close', listener: (event: { preventDefault(): void }) => void): unknown
  isDestroyed(): boolean
  close(): void
}

export interface ClosingApp {
  quitting(): boolean
  quit(): void
  stayed(): void
  /** Closing hides the window instead: a routine has a run to come. Never asked while the app quits. */
  hides?(): boolean
  hide?(): void
}

/**
 * Holds the window's close until `leaving` lets it go, then does what was asked: closes it, or quits. A window that only
 * hides loses no edits, so nothing is asked of it.
 */
export function guardClose(win: ClosingWindow, leaving: Leaving, app: ClosingApp) {
  win.on('close', (event) => {
    if (!app.quitting() && app.hides?.()) {
      event.preventDefault()
      return app.hide?.()
    }
    if (leaving.free) return
    event.preventDefault()
    const quitting = app.quitting()
    void leaving.mayLeave().then((may) => {
      if (!may) return app.stayed()
      if (quitting) app.quit()
      else if (!win.isDestroyed()) win.close()
    })
  })
}
