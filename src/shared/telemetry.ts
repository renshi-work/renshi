import { BUILTIN_SKILLS, type AppSkill } from '../features/skills/shared'
import type { UiEvent } from './core/telemetry'

type Values<E> = { [K in Exclude<keyof E, 'event'>]-?: readonly NonNullable<E[K]>[] }

/** Every usage event the interface may send, with each property's allowed values: main drops anything else. */
export const UI_EVENTS: { [E in UiEvent as E['event']]: Values<E> } = {
  onboarding_step_completed: { step: ['name', 'computer', 'project'], returning: [true, false] },
  onboarding_setup_choice: { choice: ['start', 'skip'] },
  setup_blocked: { missing: ['git', 'agent', 'git_and_agent'] },
  star_prompt: { action: ['star', 'dismiss'] },
  app_write_outcome: { outcome: ['accepted', 'discarded', 'retried'] },
  dictation_started: { via: ['mic', 'key'], engine: ['apple', 'model'] },
  dictation_finished: { outcome: ['landed', 'no_speech', 'cancelled', 'failed'], sent: [true, false] }
}

/** The event as main sends it, or null when it is not one `UI_EVENTS` allows. */
export function checkUiEvent(value: unknown): { event: string; properties: Record<string, string | boolean> } | null {
  if (!value || typeof value !== 'object') return null
  const { event, ...rest } = value as Record<string, unknown>
  const allowed = typeof event === 'string' ? (UI_EVENTS as Record<string, Record<string, readonly unknown[]>>)[event] : undefined
  if (!allowed || !Object.hasOwn(UI_EVENTS, event as string)) return null
  const properties: Record<string, string | boolean> = {}
  for (const [key, v] of Object.entries(rest)) {
    if (v === undefined) continue
    if (!allowed[key]?.includes(v)) return null
    properties[key] = v as string | boolean
  }
  return { event: event as string, properties }
}

/**
 * The skill or command a message starts with, as usage events name it: a built-in skill by its name, the user's own
 * skills as `custom`, one an app brings as `app`, one of the ChatGPT account as `chatgpt`, anything else (the agent's own commands and skills) as `other`. Unset when it starts with none.
 */
export function skillTelemetry(
  text: string,
  prefix: '/' | '$',
  { skills, appSkills, chatgptSkills = [] }: Record<'skills' | 'appSkills', Pick<AppSkill, 'name'>[]> & { chatgptSkills?: Pick<AppSkill, 'name'>[] }
): string | undefined {
  // `vqa:`: legacy vQA plugin name, still typed out of habit.
  const name = new RegExp(`^\\${prefix}(?:renshi:|vqa:)?([\\w.-]+(?::[\\w.-]+)?)`).exec(text.trim())?.[1]
  if (!name) return undefined
  if (skills.some((s) => s.name === name)) return 'custom'
  if (BUILTIN_SKILLS.some((s) => s.name === name)) return name
  if (chatgptSkills.some((s) => s.name === name)) return 'chatgpt'
  return appSkills.some((s) => s.name === name) ? 'app' : 'other'
}

/** What a permission prompt was about, as usage events name it (never the command, path or page). */
export function toolTelemetry(toolName: string): string {
  const server = /^mcp__([^_]+(?:_[^_]+)*?)__(.+)$/.exec(toolName)
  if (server) {
    const [, name, tool] = server
    if (name === 'playwright' || (name === 'qa' && /browser/.test(tool))) return 'browser'
    if (name === 'settings') return name
    return name === 'qa' ? 'app' : 'other_mcp'
  }
  if (/^(Bash|Shell|BashOutput|KillShell)$/.test(toolName)) return 'shell'
  if (/^(Edit|Write|MultiEdit|NotebookEdit|Read|Glob|Grep)$/.test(toolName)) return 'file'
  if (/^Web(Fetch|Search)$/.test(toolName)) return 'web'
  return 'other'
}
