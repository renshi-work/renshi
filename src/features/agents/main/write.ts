import type { WriteErrorCode, WriteRequest } from '@renshi/app-sdk'
import type { ProviderId } from '../../../shared/core/agents'
import type { TelemetryEvents } from '../../../shared/core/telemetry-events'
import { UNTRUSTED_RULE, untrusted } from '../../../shared/core/untrusted'
import { AGENT_NAMES, WRITE_AGENTS, providerUsable, sessionDefaults, writingAgents, type AgentSettings, type ProviderStatus } from '../shared'
import { agentsHost } from './host'
import { QUIET_ASKERS, type QuietAsker } from './quiet-turn'
import { providerStatuses } from './status'

/**
 * The writing help of apps (`write` of `@renshi/app`, SDK 1.6): one quiet turn (`quiet-turn.ts`) of Claude Code or
 * Copilot (`WRITE_AGENTS`), the user's instruction as theirs, the text and its context fenced as others' words, the
 * answer cleaned to the few tags an email editor takes (`cleanAnswer`).
 */

/** How long the agent may write. */
export const WRITE_TIMEOUT_MS = 60_000
/** The longest answer kept (an email, not a book). */
export const WRITE_ANSWER_MAX = 60_000

/** What `writeText` gives: the text written and the agent's name, or why not. */
export type WriteTextOutcome = { ok: true; html: string; agent: string } | { ok: false; code: WriteErrorCode; message: string }

export interface WriteTextOptions {
  /** The agent the app's setting names (`renshi.writingAgent`); none: the first usable of `writingAgents`. */
  provider?: ProviderId
  /** Who asks, as the fences name it: the app's name ("Mail"). */
  source: string
  signal?: AbortSignal
  /** The answer so far, cleaned, as it comes. */
  onText?: (html: string) => void
  // ---- seams, for tests
  askers?: Record<ProviderId, QuietAsker | null>
  statuses?: () => Promise<ProviderStatus[]>
  settings?: () => Pick<AgentSettings, 'agents' | 'connections' | 'loadout'>
  track?: (event: 'app_write', properties: TelemetryEvents['app_write']) => void
  timeoutMs?: number
}

const WRITE_SYSTEM = [
  'You write text for the user inside an app, such as a reply in an email editor. Do what the user’s instruction asks, nothing else.',
  'Reply with only the text written, as HTML using only these tags: p, br, strong, em, u, s, a (with href), ul, ol, li, blockquote.',
  'No other tags, no Markdown, no code fences, no greeting to the user, no explanation before or after.',
  'Given a text to work on, return the whole new version of it, in its language unless the instruction says otherwise, keeping its links and formatting where they still fit.',
  'Given no text, write what the instruction asks, to go where the user’s cursor is.',
  UNTRUSTED_RULE
].join('\n')

/** What each preset of the editor means, beside the user's words (which are the preset's label). */
const PRESET_HINTS: Record<NonNullable<WriteRequest['preset']>, string> = {
  shorter: 'Make it clearly shorter, keeping what matters and its tone.',
  clearer: 'Make it easier to read: plain words, short sentences, the point first.',
  friendlier: 'Make it warmer and friendlier, still professional.',
  fix: 'Fix spelling, grammar and punctuation only; change nothing else.',
  translate: 'Translate it as the instruction says, keeping its formatting.'
}

/** The prompt of one write: the instruction (the user's own words), then the text and its context, fenced. */
export function writePrompt(request: Pick<WriteRequest, 'instruction' | 'text' | 'context' | 'preset'>, source: string): string {
  const parts = [`The user's instruction:\n${request.instruction.trim()}`]
  if (request.preset) parts.push(PRESET_HINTS[request.preset])
  parts.push(request.text?.trim() ? `The text to work on (HTML):\n${untrusted(`${source}, the text`, request.text)}` : 'There is no text to work on: write new text.')
  for (const part of request.context ?? []) if (part.text.trim()) parts.push(`${part.label}:\n${untrusted(source, part.text)}`)
  return parts.join('\n\n')
}

// ---- the answer, cleaned

/** The tags kept, by the name written; others become one of them (`b` → `strong`) or go, their text kept. */
const TAGS: Record<string, string> = {
  p: 'p',
  br: 'br',
  strong: 'strong',
  b: 'strong',
  em: 'em',
  i: 'em',
  u: 'u',
  s: 's',
  strike: 's',
  del: 's',
  a: 'a',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  blockquote: 'blockquote',
  span: 'span',
  div: 'p',
  h1: 'p',
  h2: 'p',
  h3: 'p',
  h4: 'p',
  h5: 'p',
  h6: 'p'
}
/** Gone with everything inside. */
const DROPPED = /<(script|style|head|title|iframe|object|embed|template|svg|math|textarea|select|noscript)\b[^>]*>[\s\S]*?(<\/\1\s*>|$)/gi
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g
const SAFE_HREF = /^(https?:|mailto:)/i
/** A span keeps only a colour and a size, written plainly. */
const STYLE_PART = /^\s*(color|font-size)\s*:\s*(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+|\d+(?:\.\d+)?(?:px|pt|em|rem|%))\s*$/i

const escapeText = (text: string) => text.replace(/&(?!(?:[a-z][a-z0-9]{1,31}|#\d{1,7}|#x[0-9a-f]{1,6});)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeAttr = (text: string) => escapeText(text).replace(/"/g, '&quot;')

function attribute(attrs: string, name: string): string | undefined {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs)
  return found ? (found[1] ?? found[2] ?? found[3]) : undefined
}

function openTag(tag: string, attrs: string): string {
  if (tag === 'a') {
    const href = attribute(attrs, 'href')?.trim().replace(/&amp;/g, '&')
    return href && SAFE_HREF.test(href) ? `<a href="${escapeAttr(href)}">` : '<a>'
  }
  if (tag === 'span') {
    const style = (attribute(attrs, 'style') ?? '').split(';').filter((part) => STYLE_PART.test(part)).map((part) => part.trim().replace(/\s*:\s*/, ': '))
    return style.length ? `<span style="${escapeAttr(style.join('; '))}">` : '<span>'
  }
  return `<${tag}>`
}

/** Plain text as paragraphs: a blank line between two, a single line break kept. */
const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeText(p).replace(/\n/g, '<br>')}</p>`)
    .join('')

/**
 * The agent's answer as the editor takes it: a code fence around it dropped; HTML with only `p br strong em u s a[href]
 * ul ol li blockquote span[style]` (links only to web or mail addresses, a span's style only a colour and a size), any
 * other tag gone and its text kept, scripts and styles gone whole; plain text made paragraphs. '' when nothing is left.
 */
export function cleanAnswer(raw: string): string {
  let text = raw.trim()
  const fenced = /^```[\w-]*[ \t]*\r?\n([\s\S]*?)(?:\r?\n)?```\s*$/.exec(text)
  if (fenced) text = fenced[1].trim()
  text = text.replace(/<!--[\s\S]*?(-->|$)/g, '').replace(DROPPED, '')
  if (!/<\/?(p|br|strong|b|em|i|u|s|a|ul|ol|li|blockquote|span|div|h[1-6])\b/i.test(text)) return paragraphs(text)
  let out = ''
  let at = 0
  for (const match of text.matchAll(TAG)) {
    out += escapeText(text.slice(at, match.index))
    at = match.index + match[0].length
    const [, closing, name, attrs] = match
    const tag = TAGS[name.toLowerCase()]
    if (!tag) continue
    if (tag === 'br') out += closing ? '' : '<br>'
    else out += closing ? `</${tag}>` : openTag(tag, attrs)
  }
  out += escapeText(text.slice(at))
  // Whitespace around blocks is not text; an answer of empty tags is nothing.
  const html = out.replace(/\s*(<\/?(?:p|ul|ol|li|blockquote)>|<br>)\s*/g, '$1').trim()
  return html.replace(/<[^>]*>/g, '').trim() ? html : ''
}

/** A stream's text so far, cleaned: a tag still being written is left for the next piece. */
export const cleanPartial = (sofar: string) => cleanAnswer(sofar.replace(/<[^>]*$/, '').replace(/^```[\w-]*\s*/, '').replace(/`{1,3}$/, ''))

// ---- the agent

const AGENTS_PAGE = 'Settings → Agents'

/** Why an agent cannot write now, from its status; undefined when it can. */
function notReady(status: ProviderStatus | undefined, id: ProviderId): { code: WriteErrorCode; message: string } | undefined {
  const name = AGENT_NAMES[id]
  if (!status?.installed) return { code: 'not-installed', message: `${name} is not installed. Install it in ${AGENTS_PAGE}.` }
  if (status.outdated) return { code: 'outdated', message: `${name} needs an update. See ${AGENTS_PAGE}.` }
  if (status.loggedIn === false) return { code: 'signed-out', message: `${name} is not signed in. Sign in in ${AGENTS_PAGE}.` }
  return undefined
}

const NO_AGENT = `Writing help runs on ${(Object.keys(WRITE_AGENTS) as ProviderId[])
  .filter((id) => WRITE_AGENTS[id])
  .map((id) => AGENT_NAMES[id])
  .join(' or ')}: set one up in ${AGENTS_PAGE}.`

/** The agent that writes: the one the app's setting names, else the first usable of `writingAgents`; or why none. */
export function writingAgent(
  chosen: ProviderId | undefined,
  loadout: readonly { provider: ProviderId }[],
  statuses: ProviderStatus[],
  askers: Record<ProviderId, QuietAsker | null>
): { ok: true; provider: ProviderId } | { ok: false; code: WriteErrorCode; message: string } {
  const can = (id: ProviderId) => WRITE_AGENTS[id] && !!askers[id]
  const status = (id: ProviderId) => statuses.find((s) => s.id === id)
  if (chosen) {
    if (!can(chosen)) return { ok: false, code: 'no-agent', message: NO_AGENT }
    const problem = notReady(status(chosen), chosen)
    return problem ? { ok: false, ...problem } : { ok: true, provider: chosen }
  }
  const order = writingAgents(loadout).filter(can)
  const ready = order.find((id) => providerUsable(statuses, id))
  if (ready) return { ok: true, provider: ready }
  // One installed says what it lacks; none installed: which ones write.
  const installed = order.find((id) => status(id)?.installed)
  const problem = installed && notReady(status(installed), installed)
  return problem ? { ok: false, ...problem } : { ok: false, code: 'no-agent', message: NO_AGENT }
}

/**
 * Writes what `request` asks, with the user's agent (one quiet turn, low effort, its default model, in the temporary
 * folder, `WRITE_TIMEOUT_MS`). Never throws: a failure is an outcome with its code. Usage event `app_write` (counts and
 * ids, never the text).
 */
export async function writeText(request: WriteRequest, options: WriteTextOptions): Promise<WriteTextOutcome> {
  const started = Date.now()
  const { askers = QUIET_ASKERS, timeoutMs = WRITE_TIMEOUT_MS } = options
  const track = options.track ?? ((event, properties) => agentsHost().track(event, properties))
  const settings = (options.settings ?? (() => agentsHost().settings()))()
  const inputChars = request.instruction.length + (request.text?.length ?? 0) + (request.context ?? []).reduce((sum, p) => sum + p.label.length + p.text.length, 0)
  /** What the usage event says: the agent and model once known, the answer's length once given. */
  const used: { provider?: ProviderId; model?: string; outputChars: number } = { outputChars: 0 }
  const done = (outcome: WriteTextOutcome): WriteTextOutcome => {
    track('app_write', {
      cli: used.provider ?? 'none',
      model: used.model || 'none',
      kind: request.text?.trim() ? 'selection' : 'caret',
      preset: request.preset ?? 'none',
      result: outcome.ok ? 'ok' : outcome.code,
      ms: Date.now() - started,
      input_chars: inputChars,
      output_chars: used.outputChars
    })
    return outcome
  }
  const fail = (code: WriteErrorCode, message: string) => done({ ok: false, code, message })

  if (options.signal?.aborted) return fail('canceled', 'Stopped.')
  if (!request.instruction.trim()) return fail('failed', 'Say what to write.')
  const agent = writingAgent(options.provider, settings.loadout, await (options.statuses ?? providerStatuses)(), askers)
  if (!agent.ok) return fail(agent.code, agent.message)
  const { provider } = agent
  const name = AGENT_NAMES[provider]
  const model = sessionDefaults(settings, provider).model
  Object.assign(used, { provider, model })

  const abort = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    abort.abort()
  }, timeoutMs)
  const stop = () => abort.abort()
  options.signal?.addEventListener('abort', stop, { once: true })
  const onText = options.onText
  try {
    const answer = await Promise.race([
      askers[provider]!.ask({
        system: WRITE_SYSTEM,
        prompt: writePrompt(request, options.source),
        model,
        effort: 'low',
        signal: abort.signal,
        ...(onText && { onText: (sofar: string) => !abort.signal.aborted && onText(cleanPartial(sofar)) })
      }),
      new Promise<never>((_, reject) => abort.signal.addEventListener('abort', () => reject(new Error('Stopped')), { once: true }))
    ])
    used.outputChars = answer.length
    if (answer.length > WRITE_ANSWER_MAX) return fail('too-long', `${name}'s answer is too long to use.`)
    const html = cleanAnswer(answer)
    if (!html) return fail('empty', `${name} wrote nothing.`)
    return done({ ok: true, html, agent: name })
  } catch (err) {
    if (timedOut) return fail('timeout', `${name} took more than ${Math.round(timeoutMs / 1000)} seconds.`)
    if (abort.signal.aborted) return fail('canceled', 'Stopped.')
    const reason = err instanceof Error ? err.message : String(err)
    console.warn(`Writing help: ${name} could not write:`, reason)
    return fail('failed', `${name} could not write: ${reason}`)
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', stop)
  }
}
