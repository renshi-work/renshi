import type { ReactNode } from 'react'
import { AppMark } from '@/components/AppMark'

/** The agent speaking in onboarding: the app mark on its first line, then its words. What follows it is indented by `AGENT_GREETING_INDENT`. */
export function AgentGreeting({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      {/* 24 px, centred on the first 26 px line of text. */}
      <AppMark className="mt-px size-6" />
      <div className="flex flex-col gap-1.5 text-base/relaxed">{children}</div>
    </div>
  )
}

/** Lines up an answer or the content under the greeting with its words (mark 24 px + gap 10 px). */
export const AGENT_GREETING_INDENT = 'pl-8.5'
