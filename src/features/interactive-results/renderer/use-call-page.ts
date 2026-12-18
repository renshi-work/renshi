import { useEffect, useState } from 'react'
import type { ChatId } from '../../../shared/core/ids'
import type { OpenedAppCall, OpenedCall, ResultContent, ResultFailure, ResultOutcome } from '../shared'
import type { ResultActions } from './requests'
import { interactiveResultsClient } from './client'

/** A call's page as the window has it: being opened, open (its address answers until it unmounts), or not to be shown. */
export type CallPage =
  | { state: 'opening' }
  | { state: 'open'; opened: Extract<OpenedCall, { page: unknown }> }
  /** SDK 1.6: an app's own tool's call, which the app's own page shows (features/apps' `AppResult`). */
  | { state: 'app'; opened: OpenedAppCall }
  | { state: 'failed'; reason: ResultFailure | 'missing' }

/** What `open` answered, as the window keeps it. */
const pageOf = (opened: OpenedCall): CallPage =>
  'page' in opened ? { state: 'open', opened } : 'app' in opened ? { state: 'app', opened } : { state: 'failed', reason: opened.failed }

/** How the call stands, as its row says. */
export interface CallState {
  status: 'running' | 'done' | 'error'
  stopped?: boolean
}

/**
 * Opens a call's kept page while mounted (main registers it; the address is closed again on unmount) and fetches its
 * result once the call ended. `attempt`: a new one opens it again ("Try again").
 */
export function useCallPage(chatId: ChatId, callId: string, call: CallState, attempt = 0): { page: CallPage; outcome?: ResultOutcome } {
  // What was opened, for which call and attempt: another one is being opened until it says.
  const key = `${chatId}:${callId}:${attempt}`
  const [opened, setOpened] = useState<{ key: string; page: CallPage }>()
  const page: CallPage = opened?.key === key ? opened.page : { state: 'opening' }
  const [result, setResult] = useState<{ callId: string; result: ResultContent }>()
  useEffect(() => {
    let gone = false
    let url: string | undefined
    interactiveResultsClient
      .open({ chatId, callId })
      .then((opened) => {
        if ('page' in opened) url = opened.page.url
        if (gone) return url && interactiveResultsClient.close(url)
        setOpened({ key, page: pageOf(opened) })
        if ('page' in opened && opened.result) setResult({ callId, result: opened.result })
      })
      .catch(() => !gone && setOpened({ key, page: { state: 'failed', reason: 'missing' } }))
    return () => {
      gone = true
      if (url) interactiveResultsClient.close(url)
    }
  }, [chatId, callId, key])

  const ended = call.status !== 'running'
  const known = result?.callId === callId
  useEffect(() => {
    if (!ended || known || call.stopped || page.state !== 'open') return
    let gone = false
    // Saved just after the row ended: asked again a moment later when it is not there yet.
    const ask = (left: number) =>
      interactiveResultsClient
        .result({ chatId, callId })
        .then((found) => {
          if (gone) return
          if (found) setResult({ callId, result: found })
          else if (left > 0) setTimeout(() => ask(left - 1), 250)
        })
        .catch(() => {})
    ask(8)
    return () => {
      gone = true
    }
  }, [chatId, callId, ended, known, call.stopped, page.state])

  // An app's call: opened again once its row ended, until main kept its end (what `run` gave comes with it).
  const appWaiting = page.state === 'app' && ended && !page.opened.ended && !call.stopped
  useEffect(() => {
    if (!appWaiting) return
    let gone = false
    const ask = (left: number) =>
      interactiveResultsClient
        .open({ chatId, callId })
        .then((found) => {
          if (gone) return
          if ('app' in found && found.ended) setOpened({ key, page: pageOf(found) })
          else if (left > 0) setTimeout(() => ask(left - 1), 250)
        })
        .catch(() => {})
    ask(8)
    return () => {
      gone = true
    }
  }, [chatId, callId, key, appWaiting])

  const outcome: ResultOutcome | undefined = call.stopped ? { cancelled: 'The call was stopped.' } : result && known ? { result: result.result } : undefined
  return { page, outcome }
}

/** What a call's page asks of main: its server's tools and `ui://` resources (main finds the server), its height, its failure. */
export function callRequests(chatId: ChatId, callId: string): Required<Pick<ResultActions, 'onCallTool' | 'onReadResource'>> & {
  onHeight(height: number): void
  onFailed(reason: ResultFailure): void
} {
  return {
    onCallTool: (call) => interactiveResultsClient.callTool({ chatId, callId, ...call }),
    onReadResource: (uri) => interactiveResultsClient.readResource({ chatId, callId, uri }),
    onHeight: (height) => interactiveResultsClient.height({ chatId, callId, height }),
    onFailed: (reason) => interactiveResultsClient.failed({ chatId, callId, reason })
  }
}
