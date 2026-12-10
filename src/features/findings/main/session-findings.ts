import { randomUUID } from 'node:crypto'
import type { Emitter } from '../../../shared/ipc-contract'
import type { ProviderId } from '../../../shared/core/agents'
import type { ChatId } from '../../../shared/core/ids'
import type { Finding, FindingCounts, FindingsEvents } from '../shared'
import { countFindings, renderReport, type FindingsSessionMeta } from './report'

/** What a session's findings need from the session. */
export interface FindingsHost {
  /** The session's findings: the stored array itself (`StoredSession.findings`), added to in place. */
  readonly findings: Finding[]
  /** The session's meta itself: its `counts` and its chats' `counts` are kept here, and the report reads it. */
  readonly meta: FindingsSessionMeta
  /** "Claude Code", "Codex"…: an agent's name in the report. */
  agentName(provider: ProviderId): string
  /** The `findings` contract's events (`added`). */
  readonly events: Emitter<FindingsEvents>
  /** Something changed: save the session and send its meta (the sidebar's counts). */
  changed(): void
  /** Saves the session's file, nothing else (a migration at load). */
  save(): void
  /** Writes a bug's screenshot beside the session (`userData/sessions/<id>/findings/`); returns its file name. */
  saveScreenshot(findingId: string, jpeg: Buffer): string
  /** A screenshot written by `saveScreenshot`; undefined when it is gone. */
  readScreenshot(name: string): Buffer | undefined
}

/** A finding as a tool records it: what the agent said, without what the session adds; a bug's screenshot as a JPEG. */
export type NewFinding = Omit<Finding, 'id' | 'ts' | 'chatId' | 'screenshotFile'> & { screenshot?: Buffer }

/** How sessions saved before the screenshots moved to files kept them: a data URL in the session file. */
type LegacyFinding = Finding & { screenshot?: string }

/**
 * A session's findings (`session.findings`): the checks and bugs its chats' agents recorded with record_check and
 * report_bug, the counts the sidebar and the end-of-turn notification show, and the exported report. Kept in the
 * session's file (`findings`), never deleted while the session lives (a closed or deleted chat's stay).
 */
export class SessionFindings {
  /** Counts the session's findings (`meta.counts`) at load; screenshots older sessions kept in their file move to files. */
  constructor(private host: FindingsHost) {
    host.meta.counts = countFindings(host.findings)
    let moved = false
    for (const finding of host.findings as LegacyFinding[]) {
      const legacy = finding.screenshot
      if (!legacy?.startsWith('data:')) continue
      const file = this.keepScreenshot(finding.id, Buffer.from(legacy.slice(legacy.indexOf(',') + 1), 'base64'))
      if (!file) continue
      finding.screenshotFile = file
      delete finding.screenshot
      moved = true
    }
    if (moved) host.save()
  }

  private keepScreenshot(id: string, jpeg: Buffer): string | undefined {
    try {
      return this.host.saveScreenshot(id, jpeg)
    } catch (err) {
      console.error(`Could not save the screenshot of finding ${id}:`, err)
      return undefined
    }
  }

  /** Oldest first. */
  list(): Finding[] {
    return this.host.findings
  }

  /** The findings one chat's agent recorded, counted. */
  counts(chatId: ChatId): FindingCounts {
    return countFindings(this.host.findings.filter((f) => f.chatId === chatId))
  }

  /** Records one for `chatId`'s agent: the session's and that chat's counts follow, the renderer hears it. */
  add({ screenshot, ...input }: NewFinding, chatId: ChatId): Finding {
    const id = randomUUID()
    const screenshotFile = screenshot && this.keepScreenshot(id, screenshot)
    const finding: Finding = { ...input, ...(screenshotFile && { screenshotFile }), chatId, id, ts: Date.now() }
    this.host.findings.push(finding)
    this.host.meta.counts = countFindings(this.host.findings)
    const chat = this.host.meta.chats.find((c) => c.id === chatId)
    if (chat) chat.counts = this.counts(chatId)
    this.host.events.added({ sessionId: this.host.meta.id, finding })
    this.host.changed()
    return finding
  }

  /** The Markdown report of every finding ("Export report…"). */
  report(): string {
    // One self-contained file: each screenshot goes in as a data URL.
    const picture = (f: Finding) => {
      const jpeg = f.screenshotFile && this.host.readScreenshot(f.screenshotFile)
      return jpeg ? `data:image/jpeg;base64,${jpeg.toString('base64')}` : undefined
    }
    return renderReport(this.host.meta, this.host.findings, (p) => this.host.agentName(p), picture)
  }
}
