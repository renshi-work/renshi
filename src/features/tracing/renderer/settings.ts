import { ChartGanttIcon } from 'lucide-react'
import { createElement } from 'react'
import { Badge } from '@renshi/design/components/badge'
import type { SettingEntry, SettingsPageEntry } from '@/settings/page-entry'
import { TracingSettingsPage } from './TracingSettingsPage'

/** The pill after its name in the sidebar: the one the agents in beta carry. */
const BetaPill = () => createElement(Badge, { variant: 'secondary' }, 'Beta')

/** Settings → Tracing: the user's own tracing tool, its connection, what is sent and from which projects. */
export const tracingSettingsPage: SettingsPageEntry<'tracing'> = {
  id: 'tracing',
  label: 'Tracing',
  icon: ChartGanttIcon,
  group: 'Agents & environment',
  Page: TracingSettingsPage,
  Badge: BetaPill
}

const KEYWORDS = 'tracing traces langfuse langsmith phoenix otel otlp observability'

/** Settings → Tracing's searchable rows. A project's own switch is the project page's (`project-tracing`). */
export const tracingSettingRows: SettingEntry[] = [
  { id: 'tracing-enabled', page: 'tracing', label: 'Send traces', keywords: KEYWORDS },
  { id: 'tracing-tool', page: 'tracing', label: 'Tracing tool', keywords: `${KEYWORDS} opentelemetry braintrust weave posthog arize` },
  { id: 'tracing-connection', page: 'tracing', label: 'Tracing connection', keywords: `${KEYWORDS} address key api header test` },
  { id: 'tracing-contents', page: 'tracing', label: 'Include prompts and tool contents', keywords: `${KEYWORDS} content messages prompts` },
  { id: 'tracing-projects', page: 'tracing', label: 'Traced projects', keywords: `${KEYWORDS} projects selected all` }
]
