import type { FileContent } from '../../files/shared'
import { HIGHLIGHT_LIMIT } from '@/components/CodeLines'
import { isMarkdownFile } from '@/workspace/list-tab/item-tree'

/** A Markdown file Files shows formatted: text, and small enough to parse on the interface's thread. */
export const canRenderMarkdown = (path: string, content: FileContent): boolean =>
  isMarkdownFile(path) && content.kind === 'text' && content.size <= HIGHLIGHT_LIMIT

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/

/**
 * The Markdown to render for a file: leading YAML front matter becomes a `yaml` code block (Markdown would read it
 * as a rule and a heading), fenced with more backticks than any run inside it. The rest is unchanged.
 */
export function markdownPage(text: string): string {
  const match = FRONT_MATTER.exec(text)
  if (!match) return text
  const yaml = match[1]
  const longest = Math.max(0, ...(yaml.match(/`+/g) ?? []).map((run) => run.length))
  const fence = '`'.repeat(Math.max(3, longest + 1))
  return `${fence}yaml\n${yaml}\n${fence}\n\n${text.slice(match[0].length)}`
}
