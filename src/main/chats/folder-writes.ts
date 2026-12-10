/**
 * The agents' changes to one working folder that no run of the project's code was allowed after yet
 * (`Chat.approveProjectCode`). Every chat working in the folder shares it, in any session: a test file one chat's
 * agent wrote is run by another chat's `run_tests` too. In memory, until Renshi quits.
 */
export class FolderWrites {
  /** Numbers the changes in order. */
  private count = 0
  /** Each chat's latest change not yet covered by an Allow: chat id → its number. */
  private pending = new Map<string, number>()

  /** `chat`'s agent changed files here (an edit or shell call ended, its browser tools saved a file). */
  wrote(chat: string) {
    this.pending.set(chat, ++this.count)
  }

  /**
   * The latest change not yet allowed (its number, for `allowed`), or 0 when there is none. `except`: a chat whose own
   * changes need no asking (its user answered Allow for this chat).
   */
  unallowed(except?: string): number {
    let latest = 0
    for (const [chat, n] of this.pending) if (chat !== except && n > latest) latest = n
    return latest
  }

  /** The user allowed a run after the changes up to `upTo` (in any chat); a change made while they were asked is not covered. */
  allowed(upTo: number) {
    for (const [chat, n] of this.pending) if (n <= upTo) this.pending.delete(chat)
  }
}

/** The working folders' `FolderWrites`, by folder (one `SessionManager` holds it). */
export class FolderWritesByFolder {
  private folders = new Map<string, FolderWrites>()

  /** The record of `folder` (a session's `cwd`, compared as written, as `folderPeers` does). */
  of(folder: string): FolderWrites {
    let writes = this.folders.get(folder)
    if (!writes) this.folders.set(folder, (writes = new FolderWrites()))
    return writes
  }
}
