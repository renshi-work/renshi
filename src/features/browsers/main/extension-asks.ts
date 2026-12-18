import type { AgentQuestion } from '../../../shared/core/agents'
import { EXTENSION_NAME, untrusted } from '../../../shared/core/untrusted'
import type { Track } from '../../../shared/core/telemetry-events'
import {
  agentAccessWarning,
  EXTENSION_ASK_ANSWERS,
  storeExtensionId,
  type ExtensionAsk,
  type ExtensionFrom,
  type ExtensionId,
  type IdentityExtension,
  type PreparedExtension
} from '../shared'
import type { BrowserExtensions, ExtensionSettingsAction } from './extensions'
import { identityGiven, projectIdentities } from './identities/settings'
import type { BrowserSettings } from './identities/types'

/** What `request_browser_extension` needs of the window's extensions (`extensionAsksOf` narrows `BrowserExtensions`). */
export interface ExtensionAsksDeps {
  /** Reads a store extension before anything is added (downloaded and checked: the installer's `prepare`). */
  prepare(identity: string, from: ExtensionFrom): Promise<PreparedExtension | null>
  /** Adds the prepared extension: the user said yes. */
  install(token: string, options: { agents?: boolean }): Promise<void>
  /** Drops the prepared extension: the user said no, or did not answer. */
  cancel(token: string): Promise<void>
  /** `applySettingsAction`, from main: the user's own answer turns "Agents can use it" on. */
  apply(action: ExtensionSettingsAction): void
  /** The names of the projects the identity is given to (the warning's "in harbour-ops and …"). */
  projectNames(identity: string): string[]
  /** The icon of an extension the identity has (5g's card), from its manifest. */
  icon?(identity: string, id: ExtensionId): Promise<string | undefined>
  readonly track: Track
}

/** The parts of the window's extensions an agent's ask reaches: never the switches but through the user's answer. */
export function extensionAsksOf(extensions: BrowserExtensions): ExtensionAsksDeps {
  const { installer, host } = extensions
  return {
    prepare: (identity, from) => installer.prepare(identity, from),
    // `asked`: the telemetry's `extension_added` says an agent asked for it.
    install: (token, options) => installer.install(token, { ...options, asked: true }),
    // A token already gone (added, canceled, its identity deleted) is no error.
    cancel: (token) => installer.cancel(token).catch(() => {}),
    apply: (action) => host.apply(action),
    projectNames: (identity) => host.projectNames(identity),
    icon: (identity, id) => installer.icon(identity, id).catch(() => undefined),
    track: host.track
  }
}

/** What the ask needs from the chat (`ChatBrowsersHost`). */
export interface ExtensionAskHost {
  settings(): BrowserSettings
  project(): string
  /** The window's extensions; null while there is no window. */
  extensions(): ExtensionAsksDeps | null
  /**
   * Shows the card (`input`, one question whose option labels are `EXTENSION_ASK_ANSWERS`) in the chat's composer and
   * waits: the label picked, null when skipped, denied or aborted. Never answered by Renshi itself, Full access included.
   */
  askCard(input: ExtensionAsk, question: AgentQuestion, signal: AbortSignal): Promise<string | null>
}

export interface ExtensionRequest {
  /** The identity's name (or id), one given to the project. */
  identity: string
  /** A Chrome Web Store link, or the extension's id. */
  extension: string
  /** The agent would also use it: "Add and let agents use it" is then the card’s main answer (else "Add for me only"). */
  agents?: boolean
}

/** The identity given to the project that the agent names, by name (any case) or id; else a refusal it can act on. */
function givenIdentity(host: ExtensionAskHost, which: string) {
  const settings = host.settings()
  const wanted = which.trim().toLowerCase()
  const identity = settings.browserIdentities.find((i) => i.id === which.trim() || i.name.toLowerCase() === wanted)
  if (!identity || !identityGiven(settings, host.project(), identity.id)) {
    const names = projectIdentities(settings, host.project()).map((i) => i.name)
    throw new Error(
      `No identity "${which}" in this project. ${names.length ? `Its identities: ${names.join(', ')}.` : 'The project has no identity: extensions live on one, and only the user gives identities to a project.'} A Private browser has no extensions.`
    )
  }
  return identity
}

/**
 * request_browser_extension: the agent asks the user to add a store extension to an identity of the project (5f), or
 * to let agents use one already there (5g). Only the user answers, in the chat's card; nothing changes on no answer.
 * The agent never adds, pins, turns off or removes one itself, nor asks for an unpacked folder.
 */
export async function requestBrowserExtension(host: ExtensionAskHost, request: ExtensionRequest, signal: AbortSignal): Promise<string> {
  const identity = givenIdentity(host, request.identity)
  const id = storeExtensionId(request.extension)
  if (!id) throw new Error(`"${request.extension}" is not a Chrome Web Store link or extension id. Ask only for an extension from the Chrome Web Store, by its link (chromewebstore.google.com/detail/…) or its 32-letter id.`)
  const deps = host.extensions()
  if (!deps) throw new Error('Extensions are not available now. Tell the user what you need instead.')
  const existing = identity.extensions?.find((e) => e.id === id)
  if (existing) return askAgents(host, deps, identity, existing, signal)
  return askAdd(host, deps, identity, id, !!request.agents, signal)
}

/** 5g: an extension of the identity that agents can't use yet. */
async function askAgents(
  host: ExtensionAskHost,
  deps: ExtensionAsksDeps,
  identity: { id: string; name: string },
  extension: IdentityExtension,
  signal: AbortSignal
): Promise<string> {
  const { name } = extension
  // What the agent reads of the name is fenced: its publisher wrote it.
  const said = untrusted(EXTENSION_NAME, name)
  if (extension.pendingUpdate) {
    return `${said} is on ${identity.name}, but off: its update waits for the user to review what it asks for. Only the user can turn it on again (Settings → Browser → ${identity.name}).`
  }
  if (extension.off) return `${said} is on ${identity.name}, turned off by the user. Only the user can turn it on (Settings → Browser → ${identity.name}); ask them in words if you need it.`
  if (extension.agents) return `${said} is already on ${identity.name} and you can use it: it is in the ${identity.name} browsers you control.`
  const warning = agentAccessWarning(extension, identity.name, deps.projectNames(identity.id))
  const answers = EXTENSION_ASK_ANSWERS.agents
  const icon = await deps.icon?.(identity.id, extension.id)
  const input: ExtensionAsk = {
    extensionAsk: true,
    kind: 'agents',
    identity: { id: identity.id, name: identity.name },
    extension: { id: extension.id, name, version: extension.version, ...(icon && { icon }) },
    can: warning.lines,
    ...(warning.heading && { warning: { title: warning.heading, body: warning.lines.join(' ') } })
  }
  const question: AgentQuestion = { question: warning.title, header: name.slice(0, 12), options: [{ label: answers.no }, { label: answers.yes }], freeform: false }
  const answer = await host.askCard(input, question, signal)
  if (answer !== answers.yes) return `The user keeps ${said} hidden from agents on ${identity.name}: nothing changed. Go on without it (at a sign-in, call ask_user_to_sign_in).`
  // The yes is for what the card showed: the extension may have changed while it waited (updated, asking for more,
  // turned off, removed, the identity deleted). Then nothing changes and the agent is told to ask again.
  const now = host.settings().browserIdentities.find((i) => i.id === identity.id)?.extensions?.find((e) => e.id === extension.id)
  if (!now) return `${said} is no longer on ${identity.name}: nothing changed.`
  if (now.agents) return `${said} is already on ${identity.name} and you can use it: it is in the ${identity.name} browsers you control.`
  if (!sameAsShown(extension, now))
    return `${said} changed on ${identity.name} while the user was answering (${now.off || now.pendingUpdate ? 'it is off now' : 'another version'}): nothing changed. Ask again if you still need it.`
  // The user's own answer: main applies it, as the switch in Settings would (the agent's tools never reach `extension.set`).
  deps.apply({ type: 'extension.set', identity: identity.id, id: extension.id, change: { agents: true } })
  deps.track('extension_agents_changed', { on: true, asked: true })
  return `The user let agents use ${said} on ${identity.name}: it stays in the ${identity.name} browsers you control from now on (pages load it as they open; reload one that is open).`
}

/** The record still is the one the card showed: same version and access, on, no update waiting. */
function sameAsShown(shown: IdentityExtension, now: IdentityExtension): boolean {
  const granted = (e: IdentityExtension) => JSON.stringify([...(e.granted ?? [])].sort())
  return now.version === shown.version && granted(now) === granted(shown) && !now.off && !now.pendingUpdate
}

/** 5f: a store extension the identity does not have: read first (the card says what it can do), then added on a yes. */
async function askAdd(host: ExtensionAskHost, deps: ExtensionAsksDeps, identity: { id: string; name: string }, id: string, agents: boolean, signal: AbortSignal): Promise<string> {
  const prepared = await deps.prepare(identity.id, { kind: 'store', link: id })
  if (!prepared) return 'Nothing was added.'
  const { token, consent } = prepared
  const cancel = () => deps.cancel(token).catch(() => {})
  try {
    const { extension } = consent
    if (consent.refused) {
      await cancel()
      return `${untrusted(EXTENSION_NAME, extension.name)} can't be added: ${consent.refused}`
    }
    const answers = EXTENSION_ASK_ANSWERS.add
    const input: ExtensionAsk = {
      extensionAsk: true,
      kind: 'add',
      identity: { id: identity.id, name: identity.name },
      extension: { id: extension.id, name: extension.name, version: extension.version, ...(extension.icon && { icon: extension.icon }) },
      can: consent.can,
      ...(consent.gaps.length && { gaps: consent.gaps })
    }
    // What the agent asked for comes last, the card's main button.
    const options = agents ? [answers.no, answers.mine, answers.agents] : [answers.no, answers.agents, answers.mine]
    const question: AgentQuestion = {
      question: `Add ${extension.name} to ${identity.name}?`,
      header: extension.name.slice(0, 12),
      options: options.map((label) => ({ label })),
      freeform: false
    }
    const answer = await host.askCard(input, question, signal)
    if (answer !== answers.mine && answer !== answers.agents) {
      await cancel()
      return answer === answers.no ? `The user chose not to add ${untrusted(EXTENSION_NAME, extension.name)}: nothing changed.` : `No answer: ${untrusted(EXTENSION_NAME, extension.name)} was not added.`
    }
    const forAgents = answer === answers.agents
    await deps.install(token, { agents: forAgents })
    return forAgents
      ? `Added ${untrusted(EXTENSION_NAME, extension.name)} to ${identity.name}, and you can use it: it is in the ${identity.name} browsers you control (pages load it as they open; reload one that is open).`
      : `Added ${untrusted(EXTENSION_NAME, extension.name)} to ${identity.name} for the user only: it stays hidden in the browsers you control.`
  } catch (err) {
    await cancel()
    throw err
  }
}
