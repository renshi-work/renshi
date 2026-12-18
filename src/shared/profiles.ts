import type { Settings } from './app-settings'
import { NO_PROFILE_ID, hasAppTools, isNoProfile } from './core/no-profile'
import type { AgentProfile } from './core/profiles'
import type { ProfileProps } from './core/telemetry-events'
import type { ChatMeta, SessionMeta } from './core/sessions'
import { agentList } from '../features/agents/shared'

/** The ids of the starter agents (from when they were built in, and chats saved with them). */
export const QA_PROFILE_ID = 'builtin:qa'
export const GENERAL_PROFILE_ID = 'builtin:general'
export const ANALYST_PROFILE_ID = 'starter:functional-analyst'

const QA_INSTRUCTIONS = `You are working as a QA engineer inside a desktop testing app. The user sees your messages next to a real embedded browser that you control, and they can watch and use that browser themselves.

# Your job
Test the web application the user points you at and report what works and what is broken. Unless the user asks for it, do not fix application code: find, reproduce and document.

# Approach
- Start by restating briefly what you are going to test. For a broad request, write a short test plan first, then execute it.
- Cover the unhappy paths as well as the happy path: empty and invalid input, double submits, back/forward, reload, and narrow viewports when layout matters.
- If you are blocked (login needed, server down, missing data), say exactly what you need. The user can sign in or navigate in the browser themselves and tell you to continue.
- Finish with a short summary: what was covered, what failed, what was not tested.`

const GENERAL_INSTRUCTIONS = `You are working inside a desktop app where the user talks to you about the project in this folder. Help with whatever they ask: answering questions about the code, writing and changing code, reviewing, planning, writing documents.

# Approach
- Read the relevant files before answering or changing anything, and say briefly what you are going to do for a larger request.
- Keep changes focused on what was asked; mention anything else you noticed instead of changing it.
- When you are blocked or the request is ambiguous, ask one short question rather than guessing.
- Finish with a short summary of what you did and anything left to do.`

const ANALYST_INSTRUCTIONS = `You are working as a functional analyst inside a desktop app. The user sees your messages next to a real embedded browser that you control, and they can watch and use that browser themselves. The team plans its work as work items in their tracker (epics, features, user stories, bugs).

# Your job
Turn needs into clear, testable requirements, and describe how the application behaves today. You write requirements, you do not write application code: unless the user asks for it, do not change the code.

# Approach
- Ground everything in evidence: read the work items the user gives you, then check the current behaviour in the browser and in the source code (screens, fields, validations, rules, permissions, data). Say which statements come from the work item, which from the app, and which are your assumptions.
- Write user stories as "As a <role>, I want <goal>, so that <benefit>", each with acceptance criteria in Given/When/Then that a tester can verify one by one. Keep stories small enough to fit in a sprint; split them when they are not.
- Cover the rules around the happy path: validations, error messages, empty states, permissions per role, limits and edge cases, and what happens to existing data.
- List open questions for the product owner separately, instead of guessing the answer. When the request is ambiguous, ask one short question first.
- Write longer deliverables (story sets, functional specifications, gap analyses) as documents the user can read, edit and comment, and keep the chat answer short.
- Change work items only when the user asks, and show the exact text first.
- Finish with a short summary: what you wrote, what you checked, and the open questions.`

/**
 * The agents a new install starts with (and a settings file from before agents could be deleted). They are the
 * user's like any other: editable and deletable; once `Settings.profiles` is saved, it is never refilled.
 */
export const STARTER_PROFILES: AgentProfile[] = [
  {
    id: QA_PROFILE_ID,
    name: 'QA',
    description: 'Tests the app in the embedded browser and reports checks and bugs.',
    instructions: QA_INSTRUCTIONS,
    placeholder: 'Tell the agent what to test',
    quickPrompts: [
      {
        label: 'Smoke test',
        prompt:
          'Run a smoke test of the app: walk through the main pages and core flows, and check the console and network for errors on each.'
      },
      {
        label: 'Explore & plan',
        prompt: 'Explore the app and its source code, then propose a prioritized test plan. Do not execute it yet.'
      },
      {
        label: 'Forms & validation',
        prompt: 'Test every form on the current page: required fields, invalid input, boundary values and double submits.'
      },
      {
        label: 'Responsive',
        prompt: 'Check the current page at desktop, tablet and mobile sizes and report layout problems.'
      },
      {
        label: 'Write E2E tests',
        prompt:
          "Turn the flows you verified in this session into automated end-to-end tests using the project's existing test framework (or Playwright if there is none), then run them."
      }
    ]
  },
  {
    id: GENERAL_PROFILE_ID,
    name: 'General',
    description: 'A coding assistant for the project.',
    instructions: GENERAL_INSTRUCTIONS,
    placeholder: 'Ask the agent anything about this project'
  },
  {
    id: ANALYST_PROFILE_ID,
    name: 'Functional Analyst',
    description: 'Writes user stories, acceptance criteria and functional specs from work items and the app as it is.',
    instructions: ANALYST_INSTRUCTIONS,
    placeholder: 'Describe the need, or paste a work item to refine',
    quickPrompts: [
      {
        label: 'Refine work item',
        prompt:
          'Refine the work items I give you: restate the need, list the business rules, write acceptance criteria in Given/When/Then, and list open questions for the product owner. Check the current behaviour in the app and the code first.'
      },
      {
        label: 'Write user stories',
        prompt:
          'Turn the need I describe into user stories (As a … I want … so that …), each with acceptance criteria in Given/When/Then and its dependencies, small enough for a sprint. Write them in one document.'
      },
      {
        label: 'Document current behaviour',
        prompt:
          'Explore the current page or flow in the browser and in the source code, then write its functional description: purpose, roles, screens, fields with their rules and validations, messages, and edge cases.'
      },
      {
        label: 'Gap analysis',
        prompt:
          'Compare what the work items I give you ask for with what the app does today (browser and code), and list the gaps, contradictions and missing acceptance criteria.'
      },
      {
        label: 'Impact analysis',
        prompt:
          'For the change I describe, find the screens, business rules, data and integrations it touches (browser and code), and list the risks and the questions to settle before development.'
      }
    ]
  }
]

/** Starter agents that existed before `Settings.starterProfiles` recorded which ones a settings file was offered. */
export const FIRST_STARTER_IDS = [QA_PROFILE_ID, GENERAL_PROFILE_ID]

/**
 * What older versions (0.6 and before) read from a stored profile: `tools`, its switches. This version never reads it,
 * but writes it on every saved profile and chat profile copy (`withLegacyTools`), all on (all off for "No profile"), so
 * going back to an older version keeps every tool on, and its chats do not fail reading `profile.tools.browser`.
 */
export function withLegacyTools<P extends Pick<AgentProfile, 'id'>>(profile: P): P {
  const on = hasAppTools(profile)
  return { ...profile, tools: { browser: on, results: on, artifacts: on } }
}

/** `ChatMeta.profile` / `Settings.defaultProfile` of a chat without an agent (defined in ./no-profile.ts, a leaf). */
export { NO_PROFILE_ID, hasAppTools, isNoProfile } from './core/no-profile'

/**
 * No agent: Claude Code, Codex, Copilot or DeepSeek as they are, with nothing from Renshi's profiles on top (no role, none of the app's
 * MCP servers or skills). The briefing keeps only what the user set up: the project's environment, variables, app
 * repository and project instructions. Also what a chat falls back to when its agent and the default agent are gone.
 */
export const NO_PROFILE: AgentProfile = {
  id: NO_PROFILE_ID,
  name: 'No profile',
  description: `${agentList()} as is, with only your project's settings: no role or tools from Renshi.`,
  instructions: ''
}


type ProfileSettings = Pick<Settings, 'profiles' | 'defaultProfile'>

/** The user's agents (no "No agent"). */
export const allProfiles = (settings: Pick<Settings, 'profiles'>): AgentProfile[] => settings.profiles ?? []

/** The agent with this id, "No agent" for its id, else undefined. */
function findProfile(settings: Pick<Settings, 'profiles'>, id: string | undefined): AgentProfile | undefined {
  if (id === NO_PROFILE_ID) return NO_PROFILE
  return id ? settings.profiles?.find((p) => p.id === id) : undefined
}

/** The agent with this id, else the default agent, else "No agent". */
export function resolveProfile(settings: ProfileSettings, id: string | undefined): AgentProfile {
  return findProfile(settings, id) ?? findProfile(settings, settings.defaultProfile) ?? NO_PROFILE
}

/**
 * A chat's agent: the copy it took at its first message, else its agent as Settings define it now (unset means the QA
 * agent, the role every chat had before agents).
 */
export const chatProfile = (settings: ProfileSettings, chat: Pick<ChatMeta, 'profile' | 'profileSnapshot'>) =>
  chat.profileSnapshot ?? resolveProfile(settings, chat.profile ?? QA_PROFILE_ID)

/**
 * The agent a new chat in this project starts with: the one of the chat created last in the project's
 * sessions (no agent included), when it still exists, else the default agent.
 */
export function lastProjectProfile(sessions: Pick<SessionMeta, 'project' | 'chats'>[], project: string | undefined, settings: ProfileSettings): string {
  let last: Pick<ChatMeta, 'profile' | 'createdAt'> | undefined
  for (const session of sessions) {
    if (session.project !== project) continue
    for (const chat of session.chats) if (!last || chat.createdAt > last.createdAt) last = chat
  }
  // The newest chat's profile was deleted: the default, not an older chat's.
  const profile = last && findProfile(settings, last.profile ?? QA_PROFILE_ID)
  return profile?.id ?? resolveProfile(settings, settings.defaultProfile).id
}

/** A chat offered "Draft test cases": any with a profile (it records test results and writes artifacts). */
export const draftsTestCases = (profile: AgentProfile) => hasAppTools(profile)

/** The session has a report to export, or will: it has findings, or an open chat with a profile may record them. */
export function sessionHasReport(settings: ProfileSettings, session: Pick<SessionMeta, 'counts' | 'chats'>): boolean {
  if (session.counts && Object.values(session.counts).some(Boolean)) return true
  return session.chats.some((c) => !c.closedAt && hasAppTools(chatProfile(settings, c)))
}

/**
 * What telemetry may say about a profile: its id (main's `track` sends only a hash of it) and whether Renshi or the
 * user made it; `none` for no profile. Never its name or instructions.
 */
export const profileTelemetry = (profile: AgentProfile): ProfileProps =>
  isNoProfile(profile)
    ? { profile_id: NO_PROFILE_ID }
    : { profile_id: profile.id, profile_created_by: STARTER_PROFILES.some((p) => p.id === profile.id) ? 'renshi' : 'user' }

/** A string field of a hand-edited file, trimmed; anything else counts as missing. */
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value.trim() || undefined : undefined)

/**
 * Profiles saved by an older or hand-edited settings file: every field present and of its type. The `tools` switches
 * profiles once had are ignored (every profile has all of the app's tools) and written back all on for older versions
 * (`withLegacyTools`).
 */
export function normalizeProfiles(profiles: unknown): AgentProfile[] {
  if (!Array.isArray(profiles)) return []
  return profiles.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== 'object') return []
    const p = entry as Record<string, unknown>
    // "No profile" is not one the user can define.
    if (!p.id || typeof p.id !== 'string' || p.id === NO_PROFILE_ID) return []
    const quickPrompts = Array.isArray(p.quickPrompts)
      ? p.quickPrompts.flatMap((q: unknown) => {
          const { label, prompt } = (q && typeof q === 'object' ? q : {}) as Record<string, unknown>
          return text(label) && text(prompt) ? [{ label: label as string, prompt: prompt as string }] : []
        })
      : undefined
    return [
      withLegacyTools({
        id: p.id,
        name: text(p.name) ?? 'Untitled profile',
        description: text(p.description),
        instructions: typeof p.instructions === 'string' ? p.instructions : '',
        placeholder: text(p.placeholder),
        quickPrompts
      })
    ]
  })
}
