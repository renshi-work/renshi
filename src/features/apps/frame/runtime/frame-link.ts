import { useSyncExternalStore } from 'react'
import type { AccountDialogOptions, AppAccountInfo, StartSessionOptions, WriteRequest } from '@renshi/app-sdk'
import { APP_OBJECT_DRAG_TYPE, type AppFetchRequest, type AppFetchResponse, type AppFile, type AppItemData, type AppReport, type AppSqlRequest, type WriteOutcome } from '../../shared'
import type { FrameAsked, FrameAttached, FrameState, FrameStart, LegacyApiEvent, SharedQueryState } from '../../shared/frame'
import { PageCommands } from '../commands'
import { dragItem } from '../drag'
import { PageScreen } from '../screen'
import { frameEditorKeys, type FrameEditorKeys } from '../kit/editor-keys'
import type { FramePort } from '../port'
import type { LegacyApiHost } from './legacy-api'
import type { PageLink, ViewDraft } from './page-link'
import { SharedQueryCache } from './shared-queries'
import { setWriteOutcomes, type WriteUse } from './writes'
import { chatPageLink } from './tool-call'
import { pressGrant } from '../press-grant'

const ignore = () => undefined
const NO_ACCOUNTS: AppAccountInfo[] = []

/** The frame's link, and Renshi's state as the page itself reads it (its theme, hidden). */
export interface FrameLink extends PageLink {
  current(): FrameState
  subscribe(listener: () => void): () => void
}

/**
 * The page's link to Renshi inside its own frame: every call an op over the port (the parent binds it to this frame's
 * app, renderer/host/frame-host.ts), Renshi's state as the parent pushes it. Nothing here names an app or reads
 * `window.api`.
 */
export function frameLink(
  port: FramePort,
  start: FrameStart,
  commands = new PageCommands(
    (groups) => port.tell('commands', { groups }),
    () => port.tell('shortcuts', {})
  ),
  screen = new PageScreen(
    (context) => port.tell('screen', { context }),
    (answer) => port.tell('screenItem', answer),
    () => void port.ask('ask', {}).catch(ignore)
  ),
  /** The frame's claims on Renshi's menu keys (⌘B, ⌘J), shared with the kit's editors. */
  editorKeys: Pick<FrameEditorKeys, 'claimPage' | 'run'> = frameEditorKeys()
): FrameLink {
  let state = start.state
  const listeners = new Set<() => void>()
  const viewState = new Map(Object.entries(start.viewState))
  const storedPeers = new Set<(name: string, value: unknown) => void>()
  const dataListeners = new Set<() => void>()
  const caches = new Map<string, SharedQueryCache>()
  const legacyListeners = new Set<(event: LegacyApiEvent) => void>()
  let seed: FrameStart['queries'] | undefined = start.queries

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  const useField = <K extends keyof FrameState>(key: K): FrameState[K] => useSyncExternalStore(subscribe, () => state[key])

  port.on('state', ({ state: next }) => {
    state = { ...state, ...next }
    for (const l of [...listeners]) l()
  })
  port.on('viewState', ({ name, value }) => void viewState.set(name, value))
  port.on('stored', ({ name, value }) => {
    for (const peer of [...storedPeers]) peer(name, value)
  })
  port.on('data', () => {
    for (const l of [...dataListeners]) l()
  })
  port.on('query', ({ key, state: answer, at }) => {
    for (const cache of caches.values()) cache.put(key, answer, at)
  })
  port.on('stale', () => {
    for (const cache of caches.values()) cache.stale()
  })
  // ⌘K ran one of the page's commands.
  port.on('command', ({ id, group }) => void commands.run(id, group))
  // SDK 1.6: Renshi takes what is on screen (the chat's suggestion, Ask agent): the item is made now.
  port.on('screenItem', ({ request }) => void screen.answer(request))
  // A menu key the frame claimed, sent down (the menu took it anyway): the focused editor's claim first, else the page's.
  port.on('editorKey', ({ key }) => void editorKeys.run(key))
  // While the page has something on screen it claims ⌘J: Ask agent on it, when no editor with `ask` has the caret.
  let askClaim: (() => void) | undefined
  screen.subscribe(() => {
    askClaim?.()
    askClaim = screen.has() ? editorKeys.claimPage({ keys: ['ask'], run: () => screen.askKey() }) : undefined
  })
  port.on('legacyEvent', ({ event }) => {
    for (const l of [...legacyListeners]) l(event)
  })

  const read = <T>(name: string, ...args: unknown[]) => port.ask('legacyApi', { name, args }) as Promise<T>

  /** The latest write that answered with text: what the editor's report is about. */
  let lastWrite: number | undefined
  const writeOutcome = (outcome: WriteUse) => {
    if (lastWrite === undefined) return
    port.tell('writeOutcome', { write: lastWrite, outcome })
    lastWrite = undefined
  }
  setWriteOutcomes(writeOutcome)

  /** SDK 1.6's writing help: one asking op; the answer so far comes down under its id, a cancel names it. */
  const write = async (request: WriteRequest, { signal, onText }: { signal?: AbortSignal; onText?: (html: string) => void }): Promise<WriteOutcome> => {
    const { id, reply } = port.asked('write', { request, stream: !!onText })
    const off = onText && port.on('writeText', (m) => m.write === id && !signal?.aborted && onText(m.text))
    const cancel = () => port.tell('writeCancel', { write: id })
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      const outcome = (await reply) as WriteOutcome
      if (outcome.ok) lastWrite = id
      return outcome
    } finally {
      off?.()
      signal?.removeEventListener('abort', cancel)
    }
  }

  return {
    appKey: start.appKey,
    current: () => state,
    subscribe,

    // ---- Renshi's state
    useSessions: () => useField('sessions'),
    useProjects: () => useField('projects'),
    useViews: () => useField('views'),
    useChatOnScreen: () => useField('chatOnScreen'),
    useChats: () => useField('chats'),
    currentProject: () => state.currentProject,
    useSetting: (id: string) => useSyncExternalStore(subscribe, () => (Object.hasOwn(state.settings, id) ? state.settings[id] : undefined)),
    useSession: () => useField('session'),
    // SDK 1.6: none until Renshi pushes them (a preview without keys has none).
    useAccounts: () => useField('accounts') ?? NO_ACCOUNTS,

    // ---- calls
    fetch: (request: AppFetchRequest) => port.ask('fetch', { request }) as Promise<AppFetchResponse>,
    fetchDataUrl: (request: AppFetchRequest) => port.ask('fetchDataUrl', { url: request.url, headers: request.headers }) as Promise<string>,
    sql: (request: AppSqlRequest) => port.ask('sql', { request }),
    // A picture's grant, while the kit hands the app one (`../press-grant.ts`).
    call: (name: string, args: unknown[]) => port.ask('call', { name, args, ...pressGrant() }),
    tool: (server: string, name: string, input: unknown) => port.ask('tool', { server, name, input, ...pressGrant() }),
    report: (report: AppReport) => port.tell('report', { report }),
    startSession: (item: AppItemData | null, options: StartSessionOptions) =>
      port.ask('startSession', { item, options: { prompt: options.prompt, project: options.project, send: options.send } }) as Promise<string | undefined>,
    openSession: (session: string, chat?: string) => port.tell('openSession', { session, ...(chat !== undefined && { chat }) }),
    attach: (item: AppItemData, chat?: string) => port.ask('attach', { item, ...(chat !== undefined && { chat }) }) as Promise<FrameAttached | null>,
    composeSkill: (skill: string, text?: string) => port.ask('composeSkill', { skill, ...(text !== undefined && { text }) }) as Promise<'written' | 'off' | undefined>,
    addView: (view: ViewDraft) => port.tell('addView', { view }),
    renameView: async (view: string, name: string, path?: string) => void (await port.ask('renameView', { view, name, ...(path !== undefined && { path }) })),
    removeView: async (view: string) => void (await port.ask('removeView', { view })),
    openAppSettings: () => port.tell('openAppSettings', {}),
    write,
    writeOutcome,
    openAccount: (options: AccountDialogOptions) =>
      port.ask('openAccount', { ...(options.account !== undefined && { account: options.account }), ...(options.remove && { remove: true }) }) as Promise<string | null>,
    openVariables: (names: string[], environment?: string) => port.tell('openVariables', { names, ...(environment !== undefined && { environment }) }),
    openEnvironments: () => port.tell('openEnvironments', {}),
    openUrl: (url: string) => port.tell('openUrl', { url }),
    fileUrl: (path: string) => new URL(`/files/${start.files}/${encodeURIComponent(path)}`, window.location.href).href,
    readFile: (path: string) => port.ask('readFile', { path }) as Promise<string>,
    showInFiles: async (path: string, line?: number) => void (await port.ask('showInFiles', { path, ...(line !== undefined && { line }) })),
    showInFolder: async (path: string) => void (await port.ask('showInFolder', { path })),
    filePress: () => port.ask('filePress', {}) as Promise<string>,
    saveFile: (file: AppFile, grant?: string) => port.ask('saveFile', { file, ...(grant && { grant }) }) as Promise<boolean>,
    saveFiles: (files: AppFile[], grant?: string) => port.ask('saveFiles', { files, ...(grant && { grant }) }) as Promise<boolean>,
    openFile: async (file: AppFile, grant?: string) => void (await port.ask('openFile', { file, ...(grant && { grant }) })),
    setCount: (count: number | undefined) => port.tell('setCount', { count }),
    setTitle: (title: string | undefined) => port.tell('setTitle', { title }),
    // The drag relay (../drag.ts) hands the item to Renshi with the drag's start; Renshi names its app. In the page the drag
    // carries the item under Renshi's type, as in Renshi's window (without a source).
    dragStart: (item: AppItemData, data: DataTransfer) => {
      dragItem(item)
      // A file's bytes go up with the drag's start only, not into the page's own drop zones.
      const { file: _bytes, ...inPage } = item
      data.setData(APP_OBJECT_DRAG_TYPE, JSON.stringify(inPage))
      data.effectAllowed = 'copy'
    },
    dragEnd: ignore,
    commands,
    screen,
    ask: (item?: AppItemData, prompt?: string) =>
      port.ask('ask', { ...(item && { item }), ...(prompt !== undefined && { prompt }) }) as Promise<FrameAsked | null>,

    // ---- state kept with Renshi
    readViewState: (name: string) => (viewState.has(name) ? { value: viewState.get(name) } : undefined),
    writeViewState: (name: string, value: unknown) => {
      viewState.set(name, value)
      port.tell('viewState', { name, value })
    },
    hearStored: (listener: (name: string, value: unknown) => void) => {
      storedPeers.add(listener)
      return () => void storedPeers.delete(listener)
    },
    publishStored: (name: string, value: unknown, self: (name: string, value: unknown) => void) => {
      for (const peer of storedPeers.size ? [...storedPeers] : [self]) peer(name, value)
      port.tell('stored', { name, value })
    },
    onData: (listener: () => void) => {
      dataListeners.add(listener)
      return () => void dataListeners.delete(listener)
    },
    queries: (build: string) => {
      let cache = caches.get(build)
      if (cache) return cache
      // One build at a time: a new one starts empty (the data's shape may have changed with the code).
      caches.clear()
      cache = new SharedQueryCache(build, {
        lease: (key, force) =>
          port.ask('query', { step: 'lease', key, ...(force && { force }) }) as Promise<{ lease: number } | { answer: Omit<SharedQueryState, 'loading'> }>,
        // `query` is an asking op (its lease step answers): the answer step goes with an id too, its reply unread.
        answer: (key, lease, answer) => void port.ask('query', { step: 'answer', key, lease, ...answer }).catch(() => {})
      })
      for (const [key, answer, at] of seed ?? []) cache.put(key, answer, at)
      seed = undefined
      caches.set(build, cache)
      return cache
    },
    chatPage: chatPageLink(port, () => state, subscribe),
    legacy: (refused: (message: string) => void): LegacyApiHost => ({
      homeDir: start.homeDir,
      listProjects: () => read('listProjects'),
      listSessions: () => read('listSessions'),
      getSettings: () => read('getSettings'),
      gitStatus: (session) => read('gitStatus', session),
      defaultBase: (path, branch) => read('defaultBase', path, branch),
      checkedOut: (path) => read('checkedOutBranch', path),
      hasCommits: (path) => read('projectHasCommits', path),
      branches: (path) => read('branches', path),
      // Renshi sends `api.onEvent`'s events only while the page listens.
      on: (listener) => {
        legacyListeners.add(listener)
        if (legacyListeners.size === 1) port.tell('legacyEvents', { on: true })
        return () => {
          if (!legacyListeners.delete(listener) || legacyListeners.size) return
          port.tell('legacyEvents', { on: false })
        }
      },
      refused
    })
  }
}
