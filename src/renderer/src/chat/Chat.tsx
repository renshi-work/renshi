import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Editor, JSONContent } from '@tiptap/react'
import { AppWindowIcon, ArrowUpIcon, InfoIcon, ListEndIcon, SquareIcon, XIcon } from 'lucide-react'
import { BACKGROUND_STOP, connectionModel, MODELS_FROM_CHATS, resolvedDefaults, SUBAGENT_STOP, type ModelValue } from '../../../features/agents/shared'
import type { AgentArtifact, ArtifactComment } from '../../../features/agent-artifacts/shared'
import type { ProjectFileComment } from '../../../features/project-files/shared'
import type { Attachable } from '../../../shared/attachables'
import type { BrowserId } from '../../../shared/core/ids'
import type { ChatMeta, ChatOptionsPatch, SessionMeta } from '../../../shared/core/sessions'
import type { ChatId } from '../../../shared/core/ids'
import type { MessagePart, PermissionRequest } from '../../../shared/core/transcript'
import type { UploadItem } from '../../../features/uploads/shared'
import { itemTitle, uploadsClient, useLeftOutNotice } from '../../../features/uploads/renderer'
import { isFileRef } from '../../../features/project-files/shared'
import { projectFilesClient } from '../../../features/project-files/renderer'
import { codexPluginsClient, pluginPillIn, pluginsElsewhereLine, pluginsInMessage, useCodexPlugins } from '../../../features/codex-plugins/renderer'
import { mentionQuery } from '../../../shared/core/mentions'
import { Button } from '@renshi/design/components/button'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller
} from '@renshi/design/components/message-scroller'
import { Spinner } from '@renshi/design/components/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { AnswerVariablesDialog } from '@/chat/AnswerVariablesDialog'
import { AskVariablesContext, type AskVariables } from '@/settings/ask-variables-context'
import type { VariableLink } from '@/settings/asked-variables'
import type { VariableAt } from '../../../shared/variables'
import { fileType } from '@/lib/file-formats'
import { AskCard } from '@/chat/composer/AskCard'
import { isPermission, permissionKey, type PermissionDecision } from '@/chat/composer/ask-keys'
import { composerButtons } from '@/chat/composer/composer-buttons'
import { focusesComposer } from '@/chat/composer/composer-focus'
import { AttachableIcon } from '@/chat/composer/AttachableIcon'
import { BackgroundStrip } from '@/chat/composer/BackgroundStrip'
import { MentionMenu } from '@/chat/composer/MentionMenu'
import { QueueTray } from '@/chat/composer/QueueTray'
import { SendWaitRow } from '@/chat/composer/SendWaitRow'
import { sendWait } from '@/chat/composer/send-wait'
import { useMentions, type MentionCandidate, type MentionItem } from '@/chat/composer/use-mentions'
import { AttachmentPillContext, type AttachmentPillContextValue } from '@/chat/composer/AttachmentPill'
import { MessageEditor, type FieldState, type PillChange } from '@/chat/composer/MessageEditor'
import { ArtifactPicker } from '@/chat/composer/ArtifactPicker'
import { ContextUsage } from '@/chat/composer/ContextUsage'
import { SlashCommandMenu } from '@/chat/composer/SlashCommandMenu'
import { agentCatalogs, AgentPicker, ModelPicker, OutdatedAgentCard, PermissionsMenu, pickAgent, tellDropped, useCatalogs, useOutdatedAgent } from '../../../features/agents/renderer'
import { appItemTitle } from '../../../shared/core/messages'
import { hasAppTools } from '../../../shared/core/no-profile'
import { HandOffCard, useSessionLinkBrowsers } from '../../../features/browsers/renderer'
import { browserName } from '../../../features/browsers/shared'
import { isNoProject } from '../../../shared/core/no-project'
import { appsClient, ScreenContextChip } from '../../../features/apps/renderer'
import { useFileAttach, type DropPoint } from '@/chat/composer/use-file-attach'
import { useProjects } from '@/hooks/use-projects'
import { useSettings } from '@/hooks/use-settings'
import { useSlashCommands } from '@/chat/composer/use-slash-commands'
import { TranscriptView, type TranscriptAction } from '@/chat/transcript/TranscriptView'
import { TranscriptQuoteMenu } from '@/chat/transcript/TranscriptQuoteMenu'
import { RevealContext } from '@/chat/transcript/transcript-quote'
import { LinkBrowsersContext } from '@/lib/link-browsers'
import type { DictateCommand, TurnCommand } from '@/lib/workspace'
import { TurnRail } from '@/chat/transcript/TurnRail'
import { useTranscriptQuotes, type MessageScrollerApi } from '@/chat/transcript/use-transcript-quotes'
import { QuoteEditPopover } from '@/chat/composer/QuoteEditPopover'
import { isQuote } from '../../../features/quotes/shared'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { drafts, onDraftPut, onPageDraft, putDraft } from '@/chat/chats'
import { agentArtifactsClient } from '../../../features/agent-artifacts/renderer'
import { errorMessage } from '@/lib/errors'
import { runningSubagentsKeeper } from '@/chat/transcript/transcript'
import { stopRecording } from '../../../features/captures/renderer'
import { McpServersButton } from '../../../features/mcp-servers/renderer'
import { DictationPill, dictationClient, MicButton, useDictation, VOICE_SETTINGS_PAGE } from '../../../features/dictation/renderer'
import { useRoutine } from '../../../features/routines/renderer'
import type { SettingsPageId } from '@/settings/page-ids'
import { recordMessageSent } from '../../../features/star-prompt/renderer'
import { shortcutLabel } from '@/lib/shortcuts'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import { Kbd } from '@renshi/design/components/kbd'
import {
  attachableKindLabel,
  attachableTitle,
  isChatBound,
  isSingleUse,
  mentionGroup,
  openAction,
  paperclipGroup,
  paperclipGroups,
  pendingComments,
  readInlineText,
  refersTo,
  rendererKind,
  wholeRefs
} from '@/attachables'
import {
  ATTACHMENT_NODE,
  cutBeforeCaret,
  docToParts,
  foldPastedText,
  hasText,
  insertPills,
  jsonPillIds,
  pillIds,
  removePills,
  replaceLeading,
  replaceBeforeCaret,
  replacePillWithText,
  partsToDoc,
  pillBeforeCaret,
  pillsToText,
  prependText,
  replaceText,
  resetDraft,
  settleFolded,
  settlePill,
  textDoc,
  unfoldPill
} from '@/chat/composer/message-editor'
import { changeRequests, reconcilePlan, type DraftPill } from '@/chat/composer/draft-sync'
import { baseName } from '@/workspace/list-tab'
import { cn } from '@/lib/utils'
import { ProfilePicker } from '@/chat/composer/ProfilePicker'
import type { PlacePicking, SessionPlacePending } from '@/chat/composer/PlaceLine'
import { useChatProfile } from '@/chat/use-chat-profile'
import { readOpenSession, useAgentArtifacts, useArtifactComments, useChatLoaded, useChatPart, useFileComments, useFromChatItems, useSessionArtifacts } from '@/store/sessions/hooks'
import { attachablesClient, chatsClient, sessionsClient, systemClient } from '@/lib/clients'
import { ignore, report } from '@/lib/report'
import { unsent } from '@/sessions/unsent'
import { placeName } from '@/lib/sessions'


/** No quick prompts (a stable empty list for the memoized transcript). */
const NO_PROMPTS: Array<{ label: string; prompt: string }> = []
/** Stable empty parts until a chat's state is loaded. */
const NONE: never[] = []

/** The transcript stays mounted while the browser is shown; coming back, it is scrolled to the end. */
/** Hands the scroller's own controls to the chat (it lives inside the scroller's provider): a jump made with them stops it following the end. */
function ScrollerBridge({ onReady }: { onReady: (api: MessageScrollerApi) => void }) {
  const api = useMessageScroller()
  useEffect(() => onReady(api), [api, onReady])
  return null
}

function ScrollOnReveal({ hidden }: { hidden: boolean }) {
  const { scrollToEnd } = useMessageScroller()
  const wasHidden = useRef(hidden)
  useEffect(() => {
    if (wasHidden.current && !hidden) {
      const frame = requestAnimationFrame(() => scrollToEnd({ behavior: 'instant' }))
      wasHidden.current = hidden
      return () => cancelAnimationFrame(frame)
    }
    wasHidden.current = hidden
  }, [hidden, scrollToEnd])
  return null
}

/**
 * One chat of the session on screen: its conversation and composer. Its state, and what the session holds that the
 * composer attaches, come from the session store; nothing shows until the chat's state is loaded. The composer reads
 * the chat's parts that a streamed item leaves as they were (`useChatPart`), never its items: an item re-renders the
 * transcript (`TranscriptView` reads them) and nothing else here.
 */
export function Chat(props: Omit<ChatViewProps, 'artifacts' | 'agentArtifacts' | 'comments' | 'fileComments'>) {
  const loaded = useChatLoaded(props.chat.id)
  const artifacts = useSessionArtifacts()
  const agentArtifacts = useAgentArtifacts()
  const comments = useArtifactComments()
  const fileComments = useFileComments()
  return loaded ? <ChatView {...props} artifacts={artifacts} agentArtifacts={agentArtifacts} comments={comments} fileComments={fileComments} /> : null
}

type ChatViewProps = Parameters<typeof ChatView>[0]

function ChatView({
  session,
  chat,
  recordingIn = [],
  artifacts,
  agentArtifacts,
  comments,
  fileComments,
  compose,
  turnCommand = null,
  dictateCommand = null,
  hidden = false,
  focusKey = 0,
  askFocusKey = 0,
  launcherGap = null,
  banner,
  onOpenInApp,
  onOpenArtifact,
  onAddAgent,
  onEditDefaults,
  onManageProfiles,
  onSettings,
  onOpenFile,
  placeLine,
  onBranch,
  onShowChat
}: {
  session: SessionMeta
  chat: ChatMeta
  /** Browsers this chat drives that are being recorded: sending stops those recordings first (a draft's: every one of its browsers). */
  recordingIn?: BrowserId[]
  /** Everything captured in the session, and the refs of agent artifacts going out. */
  artifacts: Attachable[]
  /** The agent's documents and folders (the paperclip lists them first). */
  agentArtifacts: AgentArtifact[]
  /** The user's comments on them: unsent ones are counted on the chips. */
  comments: ArtifactComment[]
  /** The user's comments on the project's files, counted the same. */
  fileComments: ProjectFileComment[]
  /** Text to put in the composer (and focus it); `n` repeats the same text. */
  compose?: { text: string; append?: true; before?: true; n: number } | null
  /** Go to Turn, Previous / Next Turn for the turn rail; `n` repeats the same command. */
  turnCommand?: { command: TurnCommand; n: number } | null
  /** The dictate key, for this chat while it is on screen (features/dictation); `n` repeats it. */
  dictateCommand?: { command: DictateCommand; n: number } | null
  /** The pane shows the browser instead; the chat keeps its draft and scroll position. */
  hidden?: boolean
  /** Bumped to put the caret at the end of the composer (after a capture in the browser). */
  focusKey?: number
  /** Bumped to give its question or approval the keyboard (Review from the browser's full screen). */
  askFocusKey?: number
  /** The workspace's launcher over a narrow pane: the transcript leaves it 48 px on the right (its rail), or 192 (its list). */
  launcherGap?: 'rail' | 'list' | null
  /** Shown above the composer, in its column (another chat's pending approval). */
  banner?: ReactNode
  /** Opens a link of the thread in Renshi's browser at hand (⌘/Ctrl-click while links open in the main browser). */
  onOpenInApp: (href: string) => void
  /** Shows an artifact in its workspace tab. */
  onOpenArtifact: (artifactId: string) => void
  /** Opens Settings → Agents ("Add agent…" in the agent picker). */
  onAddAgent?: () => void
  /** Opens Settings → Default models ("Edit defaults" in the model picker). */
  onEditDefaults?: () => void
  /** Opens Settings → Profiles. */
  onManageProfiles?: () => void
  /** Opens a page of Settings on a target (where an MCP server is set up). */
  onSettings: (page: SettingsPageId, target: string) => void
  /** Shows a file of the session's folder in the Files tab. */
  onOpenFile: (path: string) => void
  /** The line under the message box (`PlaceLine`), built once by the session; this chat gives its pickers its state. */
  placeLine: (picking: PlacePicking) => ReactNode
  /** Starts a chat made from this one (New chat from here, Edit): the session shows it once `run` gives it. */
  onBranch: (run: () => Promise<ChatMeta>) => void
  /** Shows another chat of the session (a branch's marker). */
  onShowChat: (chatId: ChatId) => void
}) {
  // The chat's state but its transcript: each keeps its object while a streamed item arrives.
  const permissions = useChatPart(chat.id, 'permissions', NONE)
  const queue = useChatPart(chat.id, 'queue', NONE)
  const queuePaused = useChatPart(chat.id, 'queuePaused', false)
  const background = useChatPart(chat.id, 'background', NONE)
  const attachedIds = useChatPart(chat.id, 'attached', NONE)
  // The queued message being edited in place (↑ in an empty message box asks for the last one).
  const [editingQueued, setEditingQueued] = useState<string | null>(null)
  const [draft] = useState(() => drafts.get(chat.id))
  /** What a server's page wrote in the message box, until it is sent, emptied or dismissed: its label says so. */
  const [pageDraft, setPageDraft] = useState<{ server: string; text: string } | null>(null)
  const editorRef = useRef<Editor | null>(null)
  const paneRef = useRef<HTMLDivElement>(null)
  // What the "/" menu and the Send button follow.
  const [field, setField] = useState<FieldState>({ text: '', caret: 0, focused: false })
  const [pillOrder, setPillOrder] = useState(() => jsonPillIds(draft))
  const [error, setError] = useState('')
  const [placePending, setPlacePending] = useState<SessionPlacePending>(null)
  // The one this session is a run of; none once it is deleted: nothing can be allowed for it any more.
  const routine = useRoutine(session.routine?.id ?? '')
  const settings = useSettings()
  const { sendWith } = settings
  const projects = useProjects()
  // Chats without a model or effort run with the agent's defaults: those picked, else the CLI's once its list is read
  // (as main launches them).
  const catalogs = useCatalogs()
  const defaults = resolvedDefaults(settings, chat.provider, catalogs)
  const profile = useChatProfile(chat)
  // Dictation into this box (features/dictation): the mic, its widget above the box, the tentative words at the caret.
  const dictation = useDictation({
    client: dictationClient,
    view: () => (editorRef.current && !editorRef.current.isDestroyed ? editorRef.current.view : undefined),
    hidden,
    command: dictateCommand,
    // The Voice page's id comes with its page (Settings' registry).
    onVoiceSettings: () => onSettings(VOICE_SETTINGS_PAGE as SettingsPageId, '')
  })
  const dictating = dictation.controller?.active ?? false
  // A draft's project can change: its files and commands are asked again.
  const scope = `${chat.id}:${session.project}`
  const slash = useSlashCommands({
    scope,
    load: () => chatsClient.commands(chat.id),
    provider: chat.provider,
    text: field.text,
    caret: field.caret,
    focused: field.focused,
    replaceLeading: (length, insert) => editorRef.current && replaceLeading(editorRef.current, length, insert)
  })
  const running = chat.status === 'running'
  // A draft's first message went out and its session is being made: nothing to stop yet, and no second message.
  const creating = running && !!session.draft
  // Main makes the draft's session once its browsers' downloads are in: the box says what it waits for.
  const waiting = creating
    ? sendWait(artifacts, (id) => {
        const browser = session.browsers?.find((b) => b.id === id)
        return browser && browserName(browser, settings)
      })
    : null
  const quickPrompts = profile.quickPrompts ?? NO_PROMPTS
  // Also while a permission or question waits (the turn is not over: its end marks unfinished calls as ended). The same
  // list while no subagent starts or returns.
  const [keepSubagents] = useState(runningSubagentsKeeper)
  const subagents = useFromChatItems(chat.id, keepSubagents)
  // ---- the draft's pills and what main attaches --------------------------------
  // Main keeps which items go with the next message (`attachedIds`); the draft keeps where
  // they are. `reconcile` brings the pills in line with main, history-free: a new item (a capture,
  // a download, "Attach" in a tab) gets a pill at the end, a pill whose item left goes, a
  // duplicate goes. The user's own edits go the other way (`onDraftChange`): a pill taken out
  // detaches its item, one brought back (undo) attaches it again.
  const attachedRef = useRef(attachedIds)
  const artifactsRef = useRef(artifacts)
  /** Attach (true) or detach (false) requests in flight, by id, until main's list agrees. */
  const intents = useRef(new Map<string, boolean>())
  /** Uploads (and agent artifact chips) this composer is adding: they place their own pills. */
  const placing = useRef(new Set<string>())
  /**
   * The last long paste, folded into a pill (`foldPastedText`): pasting the same text again while its pill is right
   * before the caret unfolds it into the text (one undo right after the paste does the same).
   */
  const lastFold = useRef<{ text: string; key: string; id?: string } | null>(null)
  /** The folded pastes whose upload is in, by their pending key: what a pill redo brings back settles to. */
  const folds = useRef(new Map<string, { id: string; title: string; text: string }>())
  /** While a message goes out: its items are still attached, but the draft is already empty. */
  const sending = useRef(false)
  const reconcile = () => {
    const editor = editorRef.current
    if (!editor || editor.isDestroyed) return
    const pills: DraftPill[] = []
    editor.state.doc.descendants((node) => {
      if (node.type.name === ATTACHMENT_NODE) pills.push({ id: node.attrs.id, pending: node.attrs.pending })
    })
    const plan = reconcilePlan({
      pills,
      attached: attachedRef.current,
      intents: intents.current,
      placing: placing.current,
      sending: sending.current,
      titleOf: (id) => {
        const artifact = artifactsRef.current.find((a) => a.id === id)
        return artifact && attachableTitle(artifact)
      }
    })
    for (const id of plan.settled) intents.current.delete(id)
    let index = 0
    const remove = new Set(plan.remove)
    removePills(editor, () => remove.has(index++))
    if (plan.add.length) insertPills(editor, plan.add, editor.state.doc.content.size - 1, false)
  }
  useEffect(() => {
    attachedRef.current = attachedIds
    artifactsRef.current = artifacts
    reconcile()
  }, [attachedIds, artifacts])

  const request = (artifactId: string, value: boolean) => {
    intents.current.set(artifactId, value)
    void attachablesClient.attach(chat.id, artifactId, value).catch(() => {
      // It is gone: its pill goes quietly.
      intents.current.delete(artifactId)
      reconcile()
    })
  }
  const onDraftChange = (doc: JSONContent, change: PillChange) => {
    if (editorRef.current?.isEmpty) {
      drafts.delete(chat.id)
      setPageDraft(null)
    } else drafts.set(chat.id, doc)
    if (session.draft && !change.sync) unsent.clearError(session.id)
    setPillOrder(change.ids)
    for (const { id, attach } of changeRequests(change, attachedRef.current, intents.current)) request(id, attach)
    // A pill copied with its text (alt-drag): one goes.
    if (new Set(change.ids).size !== change.ids.length) queueMicrotask(reconcile)
    // Redo brought back a folded paste's pill as it was first put in (pending): it is its upload's again.
    const revived = [...folds.current].filter(([key]) => !placing.current.has(key) && JSON.stringify(doc).includes(key))
    if (revived.length) {
      queueMicrotask(() => {
        const editor = editorRef.current
        if (!editor) return
        for (const [key, fold] of revived) if (settleFolded(editor, key, fold, fold.text)) request(fold.id, true)
      })
    }
  }

  /** Where a drop lands in the text; the end when it was not over the text. */
  const dropPosition = (at?: DropPoint) => {
    const editor = editorRef.current
    if (!editor || !at) return undefined
    return editor.view.posAtCoords({ left: at.x, top: at.y })?.pos ?? editor.state.doc.content.size - 1
  }
  /** An item already in the session: its pill at the caret (or drop point); the edit attaches it. */
  const placeArtifact = (artifactId: string, at?: number) => {
    const editor = editorRef.current
    const artifact = artifacts.find((a) => a.id === artifactId)
    if (!editor || !artifact || pillIds(editor.state.doc).includes(artifactId)) return
    insertPills(editor, [{ id: artifactId, title: attachableTitle(artifact) }], at)
    editor.commands.focus()
  }
  /** Something main creates (uploads, a screenshot, an agent artifact chip): a pending pill until its ids come back. */
  const place = async (titles: string[], create: () => Promise<string[]>, at?: number) => {
    const editor = editorRef.current
    if (!editor || !titles.length) return
    const keys = titles.map(() => crypto.randomUUID())
    for (const key of keys) placing.current.add(key)
    insertPills(
      editor,
      keys.map((pending, i) => ({ pending, title: titles[i] })),
      at,
      false
    )
    try {
      const ids = await create()
      keys.forEach((key, i) => {
        const id = ids[i]
        if (id) intents.current.set(id, true)
        // Already in the message (an agent artifact attached before): no second pill.
        settlePill(editor, key, id && !pillIds(editor.state.doc).includes(id) ? { id, title: titles[i] } : null)
      })
    } catch (err) {
      setError(errorMessage(err))
      for (const key of keys) settlePill(editor, key, null)
    } finally {
      for (const key of keys) placing.current.delete(key)
      reconcile()
    }
  }
  // Uploads added from this composer: a folder whose copy left something out says so once.
  const leftOutNotice = useLeftOutNotice(artifacts)
  // Files, images and long texts are copied into the session and attached, also while the agent works.
  const addUploads = (uploads: UploadItem[], at?: number) =>
    void place(
      uploads.map(itemTitle),
      () =>
        uploadsClient.add(chat.id, uploads).then((ids) => {
          leftOutNotice.uploaded(ids)
          return ids
        }),
      at
    )
  const pasteLongText = (text: string) => {
    const editor = editorRef.current
    if (!editor) return
    const last = lastFold.current
    const again = last?.text === text ? pillBeforeCaret(editor, (a) => a.pending === last.key || (!!last.id && a.id === last.id)) : -1
    if (again !== -1) {
      // Its upload is detached by the edit (or, still being copied, once it is in: `settleFolded` finds no pill).
      unfoldPill(editor, again, text)
      lastFold.current = null
      return
    }
    const key = crypto.randomUUID()
    const title = itemTitle({ text })
    const fold = { text, key } as { text: string; key: string; id?: string }
    lastFold.current = fold
    placing.current.add(key)
    foldPastedText(editor, text, { pending: key, title })
    uploadsClient
      .add(chat.id, [{ text }])
      .then(([id]) => {
        if (!id) throw new Error('The text could not be kept.')
        fold.id = id
        folds.current.set(key, { id, title, text })
        intents.current.set(id, true)
        // Undone or unfolded meanwhile: the upload does not go with the message.
        if (!settleFolded(editor, key, { id, title }, text)) request(id, false)
      })
      .catch((err: unknown) => {
        setError(errorMessage(err))
        settleFolded(editor, key, null, text)
      })
      .finally(() => {
        placing.current.delete(key)
        reconcile()
      })
  }
  const attachAgent = (artifactId: string, value = true, at?: number) => {
    // The whole artifact's chip only: a file of a folder artifact has its own.
    const ref = artifacts.find((a) => refersTo(a) === artifactId && attachedIds.includes(a.id))
    if (value && !ref) {
      const title = agentArtifacts.find((a) => a.id === artifactId)?.title ?? 'Artifact'
      void place([title], async () => [await agentArtifactsClient.attach(chat.id, artifactId)], at)
    } else if (!value && ref) request(ref.id, false)
  }
  /** A file or sub-folder of a folder artifact, dropped from the Artifacts tab. */
  const attachAgentPart = (artifactId: string, file: string, at?: number) =>
    void place([baseName(file)], async () => [await agentArtifactsClient.attach(chat.id, artifactId, file)], at)
  /** A file or folder of an uploaded folder, dropped from the Uploads tab. */
  const attachUploadPart = (uploadId: string, file: string, at?: number) =>
    void place([baseName(file)], async () => [await uploadsClient.attachPart(chat.id, uploadId, file)], at)
  const files = useFileAttach({
    focus: () => editorRef.current?.commands.focus(),
    onItems: (uploads, at) => addUploads(uploads, dropPosition(at)),
    onArtifact: (artifactId, at) => placeArtifact(artifactId, dropPosition(at)),
    onAgentArtifact: (artifactId, at) => attachAgent(artifactId, true, dropPosition(at)),
    onAgentArtifactPart: (artifactId, file, at) => attachAgentPart(artifactId, file, dropPosition(at)),
    onUploadPart: (uploadId, file, at) => attachUploadPart(uploadId, file, dropPosition(at)),
    onProjectFile: (file, at) => {
      const sep = session.cwd.includes('\\') ? '\\' : '/'
      const path = `${session.cwd.replace(/[\\/]+$/, '')}${sep}${file.split('/').join(sep)}`
      void place([baseName(file)], async () => [await projectFilesClient.attach(chat.id, path)], dropPosition(at))
    },
    // An app's item: its pill where it was dropped.
    onAppObject: (object, at) => void place([appItemTitle(object)], async () => [await appsClient.attachItem(chat.id, object)], dropPosition(at))
  })

  /** What is on screen in an app page of the workspace (the chip's click): its pill at the message's end, its id once kept. */
  const addScreenItem = (object: Parameters<typeof appsClient.attachItem>[1]) =>
    new Promise<string | undefined>((resolve) => {
      void place([appItemTitle(object)], async () => {
        try {
          const id = await appsClient.attachItem(chat.id, object)
          resolve(id)
          return [id]
        } catch (err) {
          resolve(undefined)
          throw err
        }
      })
    })

  // A changed `focusKey` puts the caret at the end of the draft; the value it mounted with does not.
  const focusedFor = useRef(focusKey)
  useEffect(() => {
    if (focusKey === focusedFor.current) return
    focusedFor.current = focusKey
    editorRef.current?.commands.focus('end')
  }, [focusKey])
  // The workspace or the palette put text here: it replaces the words, the pills stay.
  const composed = useRef(compose)
  useEffect(() => {
    if (compose === composed.current) return
    composed.current = compose
    const editor = editorRef.current
    if (!compose || !editor) return
    if (compose.append && !editor.isEmpty) editor.commands.insertContentAt(editor.state.doc.content.size, textDoc(compose.text).content ?? [])
    else if (compose.before) prependText(editor, compose.text)
    else replaceText(editor, compose.text)
    editor.commands.focus('end')
  }, [compose])
  const putText = useStableCallback((text: string) => {
    const editor = editorRef.current
    if (!editor) return
    replaceText(editor, text)
    editor.commands.focus('end')
  })
  // The transcript's callbacks keep their identity (it is memoized) and still call the latest props.
  const focusComposer = useStableCallback(() => editorRef.current?.commands.focus())
  // "No profile" has no Renshi's browser: its links open in the main one.
  const linkBrowsers = useSessionLinkBrowsers({ sessionId: session.id, open: hasAppTools(profile) ? onOpenInApp : undefined, onSettings })
  const showChat = useStableCallback((chatId: ChatId) => onShowChat(chatId))
  // A page in the thread writes a message: in an empty box it is the box's text, else it goes after it. Never sent.
  useEffect(
    () =>
      onPageDraft((chatId, text, server) => {
        const editor = editorRef.current
        if (chatId !== chat.id || !editor) return
        if (editor.isEmpty) replaceText(editor, text)
        else editor.commands.insertContentAt(editor.state.doc.content.size, textDoc(`\n${text}`).content ?? [])
        editor.commands.focus('end')
        setPageDraft({ server, text })
      }),
    [chat.id]
  )
  const dismissPageDraft = () => {
    const editor = editorRef.current
    // Only its own words go with it: what the user wrote stays.
    if (editor && pageDraft && editor.getText().trim() === pageDraft.text.trim()) resetDraft(editor, textDoc())
    setPageDraft(null)
    editor?.commands.focus('end')
  }
  // Edit's new chat gets its draft from here, mounted or not.
  useEffect(
    () =>
      onDraftPut((chatId, doc) => {
        const editor = editorRef.current
        if (chatId !== chat.id || !editor) return
        resetDraft(editor, doc)
        editor.commands.focus('end')
      }),
    [chat.id]
  )
  /**
   * Edit: a new chat holding the conversation before this message, the message back in its composer. Its attachments
   * still in the session go with it as pills; one bound to this chat (a sent test case selection, an app item…) becomes
   * its `[title]`.
   */
  const editInNewChat = async (item: Extract<TranscriptAction, { kind: 'edit' }>['item']): Promise<ChatMeta> => {
    const created = await chatsClient.branch(chat.id, item.id, 'before')
    const inline = new Set((item.parts ?? []).flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))
    const parts: MessagePart[] = [
      ...(item.parts ?? [{ text: item.text }]),
      ...(item.artifacts ?? []).filter((a) => !inline.has(a.id)).map((a) => ({ artifactId: a.id }))
    ]
    const titleOf = (id: string) => {
      const a = item.artifacts?.find((x) => x.id === id) ?? artifacts.find((x) => x.id === id)
      return a ? attachableTitle(a) : ''
    }
    const kept = new Set<string>()
    for (const p of parts) {
      if (!('artifactId' in p) || kept.has(p.artifactId)) continue
      const live = artifacts.find((a) => a.id === p.artifactId)
      if (!live || isChatBound(live)) continue
      await attachablesClient.attach(created.id, p.artifactId, true).then(() => kept.add(p.artifactId), ignore)
    }
    const draftParts = parts.flatMap((p): MessagePart[] => {
      if (!('artifactId' in p) || kept.has(p.artifactId)) return [p]
      const title = titleOf(p.artifactId)
      return title ? [{ text: `[${title}]` }] : []
    })
    putDraft(created.id, partsToDoc(draftParts, titleOf))
    return created
  }
  const onTranscriptAction = useStableCallback((action: TranscriptAction) => {
    switch (action.kind) {
      case 'retry':
        return report(chatsClient.retry(chat.id, action.itemId), 'Could not send the message again')
      case 'branch':
        return onBranch(() => chatsClient.branch(chat.id, action.itemId, 'after'))
      case 'edit':
        return onBranch(() => editInNewChat(action.item))
    }
  })

  // What a pill opens: its kind's preview here (an upload), its kind's own place (an app item in its app), else its
  // workspace tab. The preview stays mounted once closed (`open` false) so it can animate out.
  const [preview, setPreview] = useState<{ attachable: Attachable; open: boolean } | null>(null)
  // Destructured: `setTranscript` goes to a `ref` prop, which would make the whole object read as a ref.
  const { setTranscript, ...quotes } = useTranscriptQuotes({
    chatId: chat.id,
    artifacts,
    attached: attachedIds,
    queue,
    editor: () => editorRef.current,
    place,
    onError: setError
  })
  const openArtifact = useStableCallback((artifactId: string, element?: HTMLElement) => {
    // The transcript as it is now (read at call time: the composer does not follow items).
    const items = readOpenSession()?.chats[chat.id]?.items ?? []
    const sent = items.flatMap((i) => (i.kind === 'user' ? (i.artifacts ?? []) : []))
    const live = artifacts.find((a) => a.id === artifactId)
    const artifact = live ?? sent.find((a) => a.id === artifactId)
    // A reply: its comment is edited beside its pill while in the message box; once sent, its passage is shown.
    if (artifact && isQuote(artifact)) return quotes.open(artifact, element)
    const action = artifact
      ? openAction(artifact, { sent: !!live && isSingleUse(live) && !!live.sent, sessionId: session.id, project: session.project, openExternal: (url) => report(systemClient.openExternal(url), 'Could not open the link') })
      : 'reveal'
    if (typeof action === 'function') action()
    // Deleted since it was sent: its files are gone, so there is nothing to preview or show (the sent copy only names it).
    else if (!live) setError('That artifact was deleted from Artifacts.')
    else if (action === 'preview') setPreview({ attachable: live, open: true })
    else onOpenArtifact(artifactId)
  })
  const closePreview = () => setPreview((p) => p && { ...p, open: false })
  const Preview = preview && rendererKind(preview.attachable).pill.Preview
  const attached = attachedIds.map((id) => artifacts.find((a) => a.id === id)).filter((a): a is Attachable => !!a)
  // The paperclip ticks (and attaches) whole artifacts: a file of a folder artifact attached on its own does not tick its folder.
  const attachedAgent = wholeRefs(attached)
  /** "Insert as text": the pasted text goes back into the message where its pill was; the pill goes (undo brings it back). */
  const insertText = async (id: string) => {
    try {
      const artifact = artifacts.find((a) => a.id === id)
      if (!artifact) throw new Error('This text could not be read back.')
      const text = await readInlineText(artifact, session.id)
      closePreview()
      const editor = editorRef.current
      if (!editor) return
      const hadPill = pillIds(editor.state.doc).includes(id)
      replacePillWithText(editor, id, text)
      if (!hadPill) request(id, false)
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  /** The message goes to another project: the files of this one are only their paths there. */
  const filesToText = useStableCallback(() => {
    if (editorRef.current) pillsToText(editorRef.current, new Map(attached.filter(isFileRef).map((a) => [a.id, a.file])))
  })
  // The paperclip offers what each kind says (`paperclip`); the one-message references are not offered.
  const pickable = artifacts.filter((a) => paperclipGroup(a, attachedIds) !== null)
  // What the @ menu offers from the session: the agent's artifacts, captures, sent uploads, downloads, test batches.
  const inMessage = new Set(pillOrder)
  const mentionCandidates: MentionCandidate[] = [
    ...agentArtifacts.filter((a) => !a.gone).map((a) => ({
      key: `agent:${a.id}`,
      group: 'Artifacts' as const,
      title: a.title,
      fact: a.type === 'folder' ? 'Folder' : a.type === 'document' ? 'Document' : fileType(a.path),
      at: a.updatedAt,
      attached: attachedAgent.has(a.id)
    })),
    ...pickable.flatMap((a): MentionCandidate[] => {
      const group = mentionGroup(a)
      return group ? [{ key: `artifact:${a.id}`, group, title: attachableTitle(a), fact: attachableKindLabel(a.kind), at: a.createdAt, attached: inMessage.has(a.id) }] : []
    })
  ]
  // ---- @ mentions ----------------------------------------------------------------
  const pickMention = (item: MentionItem, length: number) => {
    const editor = editorRef.current
    if (!editor) return
    const at = cutBeforeCaret(editor, length)
    // The pill goes where the "@word" was, and the caret after it and a space, ready for the next word.
    const next = editor.state.doc.resolve(at).nodeAfter
    if (!(next?.isText && /^\s/.test(next.text ?? ''))) editor.view.dispatch(editor.state.tr.insertText(' ', at))
    if (item.kind === 'file') {
      const { file } = item
      void place([item.title], async () => [await projectFilesClient.attach(chat.id, file.path)], at)
      return
    }
    if (item.kind === 'plugin') {
      const { plugin } = item
      // Already in the message: no second pill, as for a session item.
      const pill = pluginPillIn(attached, plugin.id)
      if (pill && pillIds(editor.state.doc).includes(pill)) editor.commands.focus()
      else void place([item.title], async () => [await codexPluginsClient.attach(chat.id, plugin.id)], at)
      return
    }
    const [type, id] = [item.key.slice(0, item.key.indexOf(':')), item.key.slice(item.key.indexOf(':') + 1)]
    if (type === 'agent') attachAgent(id, true, at)
    else if (pillIds(editor.state.doc).includes(id)) editor.commands.focus()
    else placeArtifact(id, at)
  }
  // The chat's Codex plugins (Codex chats only), read again as the "@" menu opens.
  const atQuery = field.focused && !slash.open ? mentionQuery(field.text, field.caret) : null
  const codexPlugins = useCodexPlugins(chat.id, chat.provider, !!atQuery)
  const mentions = useMentions({
    scope,
    text: field.text,
    caret: field.caret,
    focused: field.focused && !slash.open,
    candidates: mentionCandidates,
    plugins: codexPlugins?.status === 'ready' ? codexPlugins.plugins : undefined,
    pluginsInMessage: pluginsInMessage(attached),
    search: (query) => projectFilesClient.search(chat.id, query),
    onPick: pickMention,
    onQuery: (query, length) => editorRef.current && replaceBeforeCaret(editorRef.current, length, `@${query}`)
  })
  // Reading Codex's plugins, or they could not be read: one line in the group, not for a folder's list ("@src/").
  const pluginsNote = codexPlugins && codexPlugins.status !== 'ready' && !atQuery?.query.trim().endsWith('/') ? codexPlugins.status : null
  const elsewhereLine = pluginsElsewhereLine(chat.provider, attached)

  const pills: AttachmentPillContextValue = {
    sessionId: session.id,
    chatId: chat.id,
    find: (id) => {
      const artifact = artifacts.find((a) => a.id === id)
      return artifact ? { artifact } : undefined
    },
    // Chat-bound kinds (test case selections, agent artifact and upload refs, app items) go with one message of the chat they were made in: once sent, a pasted copy is only words.
    pastable: (id) => {
      const artifact = artifacts.find((a) => a.id === id)
      if (!artifact) return false
      return !isChatBound(artifact) || (!artifact.sent && artifact.capturedIn === chat.id)
    },
    open: openArtifact,
    editing: quotes.editing?.quote.id,
    insertText: (id) => void insertText(id),
    pendingComments: (a) => pendingComments(a, { meta: session, comments, fileComments })
  }

  /** `dropped`: what the model or agent picked cannot keep, told once main has it. */
  const configure = (options: ChatOptionsPatch, dropped?: string) =>
    void chatsClient
      .configure(chat.id, options)
      .then(() => tellDropped(dropped))
      .catch((err) => setError(errorMessage(err)))
  const modelValue: ModelValue = {
    provider: chat.provider,
    // The model main launches: fitted to the agent's connection (Settings → Agents).
    model: connectionModel(settings.connections, chat.provider, chat.model || defaults.model),
    effort: chat.effort || defaults.effort,
    fast: !!chat.fast
  }
  const chosenPermission = chat.chosenPermission ?? chat.permissionMode

  const hasWords = /[^\s\uFFFC]/.test(field.text)
  const hasContent = hasWords || pillOrder.length > 0
  // While a blank session's environment or branch changes, the session may be made again elsewhere: a message sent
  // meanwhile would go to the one being deleted. While the agent works, sending queues the message.
  // An agent too old for Renshi could not answer: the draft waits for its update (the card above the composer).
  const outdated = useOutdatedAgent(chat.provider)
  // On the CLI's default model, not read yet: the draft waits for the list (DeepSeek picks its own).
  const awaitsModel = !modelValue.model && !MODELS_FROM_CHATS[chat.provider] && !running
  const canSend = !placePending && !outdated && hasContent && !creating && !awaitsModel
  // While dictating, Send (or Add to queue) is there for the words to come.
  const buttons = composerButtons({ running: running && !creating, hasContent: hasContent || dictating })
  const send = async () => {
    const editor = editorRef.current
    // Enter or Send while dictating: held until the words land (`sendRequest` below).
    if (dictation.controller?.submit()) return
    if (!editor || !canSend) return
    // Files still being copied in go with this message once they are in.
    if (placing.current.size) return setError('Wait for the attachments to finish copying.')
    const doc = editor.getJSON()
    const parts = docToParts(doc)
    if (!hasText(editor.state.doc) && !parts.length) return
    setError('')
    sending.current = true
    resetDraft(editor, textDoc())
    try {
      if (session.draft) {
        // It stops the draft's recordings first (they go with the message), says itself what went wrong, and gives the
        // message back wherever the user is by then.
        if (await unsent.send({ id: session.id, chatId: chat.id, name: isNoProject(session.project) ? undefined : placeName(session.project, projects) }, doc, parts, 'message_box'))
          recordMessageSent()
        return
      }
      // Sending ends a recording in progress in a browser this chat's agent drives, before the agent touches the page.
      for (const browserId of recordingIn) await stopRecording(browserId)
      await chatsClient.send(chat.id, parts, 'message_box')
      recordMessageSent()
    } catch (err) {
      setError(errorMessage(err))
      resetDraft(editor, doc)
    } finally {
      // Main's new list (nothing attached) reaches `reconcile` through the effect; the one read here may be stale.
      sending.current = false
    }
  }

  // A send the dictation held, once its words are in the box (this render has them).
  const heldSends = useRef(dictation.sendRequest)
  useEffect(() => {
    if (dictation.sendRequest === heldSends.current) return
    heldSends.current = dictation.sendRequest
    void send()
  })

  // The variables an answer asks for: one dialog for the chat, `n` a new one at each opening (what was typed is gone).
  const [asked, setAsked] = useState<{ itemId: string | null; link: VariableLink; open: boolean; n: number } | null>(null)
  const askVariables = useMemo<AskVariables>(
    () => ({ open: (itemId, link) => setAsked((before) => ({ itemId, link, open: true, n: (before?.n ?? 0) + 1 })) }),
    []
  )
  // Another chat is shown: an open dialog would still block the window.
  if (hidden && asked?.open) setAsked({ ...asked, open: false })
  const continueWithVariables = async (entered: VariableAt[]) => {
    setError('')
    try {
      // As a message does: the agent is about to touch the page.
      for (const browserId of recordingIn) await stopRecording(browserId)
      await chatsClient.continueWithVariables(chat.id, entered)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const sendKey = sendWith === 'enter' ? 'Enter' : shortcutLabel('mod+enter')
  const sendLabel = buttons.queue ? 'Add to queue' : 'Send'
  const held = dictation.snapshot.heldSend
  const userName = settings.userName?.trim()
  const greeting = userName ? `Let’s get things done, ${userName}.` : 'Let’s get things done.'
  const placeholder = profile.placeholder ?? 'Tell the agent what to do'
  const ask = (permission: PermissionRequest, decision: PermissionDecision) =>
    void sessionsClient.respondPermission(permission.id, decision).catch((err) => setError(errorMessage(err)))
  // ↑ in an empty message box edits the last queued message; the menus get their keys first.
  const onKeyDown = (e: KeyboardEvent) => {
    if (slash.onKeyDown(e) || mentions.onKeyDown(e)) return true
    // Esc cancels a dictation (and a send it holds); any key closes its passing popover.
    if (dictation.controller?.key(e)) {
      e.preventDefault()
      return true
    }
    // A permission waits and the box is empty: its keys answer it (Enter allows once, Esc denies, mod+Enter for this
    // chat). With words in the box, Enter sends or queues them as always.
    const [request] = permissions
    if (isPermission(request) && editorRef.current?.isEmpty) {
      const decision = permissionKey(e, request)
      if (decision) {
        e.preventDefault()
        ask(request, decision)
        return true
      }
    }
    if (e.key === 'ArrowUp' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && queue.length && editorRef.current?.isEmpty) {
      e.preventDefault()
      setEditingQueued(queue[queue.length - 1].id)
      return true
    }
    return false
  }
  const answer = (request: PermissionRequest, answers: string[][] | null) =>
    void sessionsClient.answerQuestions(request.id, answers).catch((err) => setError(errorMessage(err)))
  const queueAction = (action: Promise<unknown>) => void action.catch((err) => setError(errorMessage(err)))

  return (
    <div ref={paneRef} className={cn('flex min-h-0 flex-1 flex-col', hidden && 'hidden')}>
      <AskVariablesContext.Provider value={askVariables}>
      <RevealContext.Provider value={quotes.revealer}>
      <LinkBrowsersContext.Provider value={linkBrowsers}>
      <MessageScrollerProvider autoScroll>
        <ScrollOnReveal hidden={hidden} />
        <ScrollerBridge onReady={quotes.setScroller} />
        <MessageScroller className="flex-1">
          <MessageScrollerViewport className={cn('scrollbar-none px-5 pt-4 pb-3', launcherGap === 'rail' && 'pr-12', launcherGap === 'list' && 'pr-48')}>
            <MessageScrollerContent ref={setTranscript} className="mx-auto w-full max-w-3xl gap-5">
              <TranscriptView
                chatId={chat.id}
                sessionId={session.id}
                cwd={session.cwd}
                running={running}
                waiting={permissions.length > 0}
                onOpenArtifact={openArtifact}
                greeting={greeting}
                quickPrompts={quickPrompts}
                browserHint={hasAppTools(profile) && !session.draft}
                onQuickPrompt={putText}
                onAction={onTranscriptAction}
                branch={chat.branch}
                onShowChat={showChat}
                routine={session.chats[0]?.id === chat.id ? session.routine : undefined}
              />
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <TurnRail chatId={chat.id} branch={chat.branch} active={!hidden} command={turnCommand} onEscape={focusComposer} />
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      </LinkBrowsersContext.Provider>
      </RevealContext.Provider>
      </AskVariablesContext.Provider>
      {asked && (
        <AnswerVariablesDialog
          key={asked.n}
          chat={chat}
          itemId={asked.itemId}
          clicked={asked.link}
          open={asked.open}
          onClose={() => setAsked((before) => before && { ...before, open: false })}
          onContinue={(entered) => void continueWithVariables(entered)}
        />
      )}
      <TranscriptQuoteMenu container={quotes.transcript} disabled={hidden} onAdd={quotes.add} />
      {quotes.editing && (
        <QuoteEditPopover
          key={quotes.editing.quote.id}
          quote={quotes.editing.quote}
          pill={quotes.editing.pill}
          hidden={hidden}
          onSave={quotes.save}
          onClose={quotes.endEdit}
        />
      )}

      {/* The composer: a floating card over the transcript, in the same column as the messages. */}
      <div {...files.dropProps} className="px-5 pt-1 pb-2">
        <div className="relative mx-auto flex w-full max-w-3xl flex-col gap-2">
          {files.over && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-0.5 rounded-2xl border-2 border-dashed border-ring bg-background/90 text-sm text-muted-foreground">
              {files.over.label ?? 'Drop to attach to the next message'}
              {files.over.files > 0 && (
                <span className="text-xs">
                  {files.over.files} file{files.over.files === 1 ? '' : 's'}
                </span>
              )}
            </div>
          )}
          {banner}
          <BackgroundStrip
            subagents={subagents}
            tasks={background}
            canStopTask={BACKGROUND_STOP[chat.provider]}
            canStopSubagent={SUBAGENT_STOP[chat.provider]}
            onStopTask={(taskId) => queueAction(chatsClient.stopBackgroundTask(chat.id, taskId))}
            onStopSubagent={(toolUseId) => queueAction(chatsClient.stopSubagent(chat.id, toolUseId))}
          />
          <AskCard
            requests={permissions}
            takeFocus={!hasContent}
            active={!hidden}
            scope={paneRef}
            onRespond={ask}
            onAnswer={answer}
            onLeave={() => editorRef.current?.commands.focus()}
            focusKey={askFocusKey}
            ofRoutine={!!routine}
          />
          <HandOffCard browsers={session.browsers} chatId={chat.id} />
          {waiting && <SendWaitRow sessionId={session.id} wait={waiting} />}
          {outdated && <OutdatedAgentCard status={outdated} active={!hidden} />}
          {error && <p className="px-1 text-sm text-destructive">{error}</p>}
          {/* A container for the dictation widget, which hangs over the chat's end at the box's right. */}
          <div className="@container/composer relative">
            <DictationPill controller={dictation.controller} snapshot={dictation.snapshot} />
            {mentions.open && (mentions.items.length > 0 || mentions.loading || !!pluginsNote) && (
              <MentionMenu
                items={mentions.items}
                active={mentions.active}
                loading={mentions.loading}
                pluginsNote={pluginsNote}
                icon={(item) =>
                  item.key.startsWith('agent:') ? (
                    <AttachableIcon kind="artifact-ref" className="text-muted-foreground" />
                  ) : (
                    <AttachableIcon kind={artifacts.find((a) => `artifact:${a.id}` === item.key)?.kind ?? 'upload'} className="text-muted-foreground" />
                  )
                }
                onActiveChange={mentions.setActive}
                onSelect={mentions.pick}
                onDrill={mentions.drill}
              />
            )}
            {slash.open && (
              <SlashCommandMenu
                provider={chat.provider}
                items={slash.items}
                active={slash.active}
                loading={slash.loading}
                onActiveChange={slash.setActive}
                onSelect={slash.select}
              />
            )}
            <div
              className={cn(
                // A container: in a narrow box the pickers shrink to icons (`@lg:`) and effort hides (`@sm:`).
                '@container flex flex-col gap-1 overflow-hidden rounded-2xl border bg-card shadow-xs transition-[border-color] duration-200',
                'focus-within:border-ring/60'
              )}
              onMouseDown={(e) => {
                // A press anywhere on the card but its controls puts the caret in the box, like a real input would.
                // Held from the browser so the box never blurs in between (its border would flicker).
                if (e.button !== 0 || !focusesComposer<Element>(e.target as Element, e.currentTarget)) return
                e.preventDefault()
                editorRef.current?.commands.focus()
              }}
            >
              <AttachmentPillContext.Provider value={pills}>
                <QueueTray
                  queue={queue}
                  paused={queuePaused}
                  running={running}
                  folded={permissions.length > 0}
                  editing={editingQueued}
                  onEditingChange={(id) => {
                    setEditingQueued(id)
                    if (!id) editorRef.current?.commands.focus()
                  }}
                  onSendNow={(id) => queueAction(chatsClient.sendQueuedNow(chat.id, id))}
                  onRemove={(id) => queueAction(chatsClient.removeQueued(chat.id, id))}
                  onEdit={(id, parts) => queueAction(chatsClient.editQueued(chat.id, id, parts))}
                  onResume={() => queueAction(chatsClient.resumeQueue(chat.id))}
                />
                {pageDraft && (
                  <div className="flex min-w-0 px-3 pt-2.5">
                    <span className="flex min-w-0 items-center gap-1.5 rounded-md border bg-muted/60 py-0.5 pr-1 pl-2 text-xs text-muted-foreground">
                      <AppWindowIcon aria-hidden className="size-3.5 shrink-0" />
                      <span className="truncate">{`Written by ${pageDraft.server}’s page · not sent`}</span>
                      <button
                        type="button"
                        aria-label="Discard what the page wrote"
                        onClick={dismissPageDraft}
                        className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        <XIcon className="size-3" />
                      </button>
                    </span>
                  </div>
                )}
                {/* What an app page of this session's workspace shows: offered, never added by itself. */}
                <ScreenContextChip sessionId={session.id} chatId={chat.id} shown={!hidden} attached={attachedIds} onAdd={addScreenItem} onError={setError} />
                <MessageEditor
                  content={draft}
                  // Opening a session (a new one included) puts the caret here.
                  autofocus
                  placeholder={placeholder}
                  className="max-h-64 min-h-12 px-4 pt-3 pb-1"
                  commandMenuOpen={slash.open || mentions.open}
                  onChange={onDraftChange}
                  onFieldState={setField}
                  onKeyDown={onKeyDown}
                  onSubmit={() => void send()}
                  onUploads={(uploads) => {
                    const [only] = uploads
                    if (uploads.length === 1 && 'text' in only) pasteLongText(only.text)
                    else addUploads(uploads)
                  }}
                  onCopy={(ids) => void attachablesClient.hold(chat.id, ids).catch(ignore)}
                  onReady={(editor) => {
                    editorRef.current = editor
                    reconcile()
                  }}
                />
              </AttachmentPillContext.Provider>
              {/* Two groups: what is picked for the message on the left; the agent, model, permissions and Send stay
                  together at the right, in the same place before and after the first message. One row at any width: the left
                  takes what the right leaves (flex-1), so its profile label gives way first, the model's name only once the
                  left is down to its icons, and Stop and Send never leave the card. */}
              <div className="flex items-end gap-2 px-2 pb-2">
                {/* Never under attach and the profile picker's icon (and chevron); a started chat's label may go entirely. */}
                <div className={cn('flex flex-1 items-center gap-0.5', chat.profileSnapshot ? 'min-w-6' : 'min-w-12.5 @lg:min-w-16')}>
                  <ArtifactPicker
                    sessionId={session.id}
                    groups={paperclipGroups(artifacts, attachedIds)}
                    agentArtifacts={agentArtifacts}
                    attached={attachedIds}
                    attachedAgent={attachedAgent}
                    onToggle={(artifactId, value) => (value ? placeArtifact(artifactId) : request(artifactId, false))}
                    onToggleAgent={(artifactId, value) => attachAgent(artifactId, value)}
                    onUpload={() => report(uploadsClient.pick().then((paths) => addUploads(paths.map((path) => ({ path })))), 'Could not add the files')}
                    onScreenshot={
                      hasAppTools(profile) && !session.draft ? () => void place(['Screenshot'], () => uploadsClient.screenshot(chat.id)) : undefined
                    }
                  />
                  <ProfilePicker
                    value={profile.id}
                    fixed={chat.profileSnapshot}
                    disabled={running}
                    onChange={(id) => configure({ profile: id })}
                    onManage={onManageProfiles}
                  />
                </div>
                <div className="ml-auto flex min-w-0 flex-nowrap items-center gap-0.5">
                  {/* Main resets model, effort and fast to the new agent's defaults; fixed once the conversation started. */}
                  <AgentPicker
                    narrow
                    value={chat.provider}
                    fixed={!!chat.providerSessionId}
                    disabled={running}
                    onChange={(provider) => configure({ provider }, pickAgent(agentCatalogs(), settings, modelValue, chosenPermission, provider).dropped)}
                    onAddAgent={onAddAgent}
                  />
                  <ModelPicker
                    narrow
                    value={modelValue}
                    permission={chosenPermission}
                    onChange={configure}
                    onEditDefaults={onEditDefaults}
                    onConfigure={() => onSettings('agents', `agent:${chat.provider}`)}
                  />
                  <PermissionsMenu
                    value={chat.permissionMode}
                    chosen={chat.chosenPermission}
                    provider={chat.provider}
                    model={modelValue.model}
                    fixed={!!chat.providerSessionId}
                    onChange={(permissionMode) => configure({ permissionMode })}
                  />
                  <McpServersButton chatId={chat.id} provider={chat.provider} profile={profile} onSettings={onSettings} onOpenFile={session.draft ? undefined : onOpenFile} />
                  <div className="ml-1 flex shrink-0 items-center gap-1.5">
                    <ContextUsage chatId={chat.id} />
                    <MicButton controller={dictation.controller} snapshot={dictation.snapshot} mode={settings.dictation.shortcutMode} />
                    {/* While the agent works Stop always shows; Add to queue joins it once the box holds something. */}
                    {buttons.stop && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button variant="destructive" size="icon-sm" shape="pill" aria-label="Stop the agent" onClick={() => report(chatsClient.interrupt(chat.id), 'Could not stop the agent')}>
                            <SquareIcon className="size-3 fill-current" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          Stop
                          <Kbd>{shortcutLabel(SHORTCUTS.stopAgent.keys)}</Kbd>
                        </TooltipContent>
                      </Tooltip>
                    )}
                    {buttons.send && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="icon-sm"
                            shape="pill"
                            aria-label={sendLabel}
                            disabled={!canSend && !dictating}
                            aria-busy={creating}
                            // Held while the dictated words are on their way: pressed, not spinning (the widget is the one busy signal).
                            aria-pressed={held || undefined}
                            className={cn(held && 'opacity-55')}
                            onClick={() => void send()}
                          >
                            {creating ? <Spinner /> : buttons.queue ? <ListEndIcon className="size-4" /> : <ArrowUpIcon className="size-4" />}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          {held ? (
                            buttons.queue ? 'Queued when the words land' : 'Sends when the words land'
                          ) : (
                            <>
                              {sendLabel}
                              <Kbd>{sendKey}</Kbd>
                            </>
                          )}
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </div>
              </div>
            </div>
            {/* A plugin's pill in a chat whose agent cannot call plugins: what that agent gets. */}
            {elsewhereLine && (
              <p className="mt-1.5 flex min-w-0 items-center gap-1.5 px-1 text-xs text-muted-foreground">
                <InfoIcon aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{elsewhereLine}</span>
              </p>
            )}
            {/* Under the card, at its width: the session's place and where its branch stands. */}
            {placeLine({ disabled: running, pending: placePending, onPendingChange: setPlacePending, filesToText, focusMessage: focusComposer })}
          </div>
        </div>
      </div>
      {leftOutNotice.dialog}
      {preview && Preview && (
        <Preview
          sessionId={session.id}
          attachable={preview.open ? preview.attachable : null}
          onClose={closePreview}
          onInsertText={preview.open && attachedIds.includes(preview.attachable.id) ? () => void insertText(preview.attachable.id) : undefined}
        />
      )}
    </div>
  )
}
