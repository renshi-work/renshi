/** One line out of what an agent wrote, for a banner and the list of runs. */

const LONGEST = 140

/** Cut at a word. */
function cut(text: string, longest: number): string {
  if (text.length <= longest) return text
  const head = text.slice(0, longest - 1)
  const word = text[longest - 1] === ' ' ? head.length : head.lastIndexOf(' ')
  // One endless word (a path, an address) is cut where it is.
  return `${(word > longest / 2 ? head.slice(0, word) : head).replace(/[\s,;:.]+$/, '')}…`
}

/** The text on one line, as it is. */
export const oneLine = (text: string, longest = LONGEST): string => cut(text.replace(/\s+/g, ' ').trim(), longest)

/** The first line of an error that says something. */
export const errorLine = (text: string): string => oneLine(text.split(/\r?\n/).find((line) => line.trim()) ?? '') || 'It stopped without saying why.'

/** A line of Markdown as a reader sees it: no marks, links by their words. */
function plain(line: string): string {
  let text = line.trim()
  // Marks that start a line can follow one another ("> - **Done**").
  for (let before = ''; before !== text; ) {
    before = text
    text = text.replace(/^(?:>|#{1,6}(?=\s)|[-*+](?=\s)|\d{1,3}[.)](?=\s)|\[[ xX]\](?=\s))\s*/, '')
  }
  return text
    .replace(/!?\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, '$1')
    .replace(/<((?:https?|mailto):[^>\s]+)>/g, '$1')
    .replace(/<\/?[a-zA-Z][^<>]*>/g, '')
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/\*(?=\S)([^*]+?)(?<=\S)\*/g, '$1')
    .replace(/(?<!\w)_(?=\S)([^_]+?)(?<=\S)_(?!\w)/g, '$1')
    .replace(/`+([^`]+)`+/g, '$1')
    .replace(/\\([\\`*_[\]#>~-])/g, '$1')
    .replace(/\s+#+$/, '')
    .trim()
}

/** The first line of a message that holds words, as plain text. */
export function resultLine(message: string | undefined): string | undefined {
  for (const line of (message ?? '').split(/\r?\n/)) {
    // Fences, rules and a table's line under its head say nothing.
    if (/^\s*(?:```|~~~)/.test(line) || /^[\s|:=*_-]*$/.test(line)) continue
    const text = oneLine(plain(line))
    if (text) return text
  }
  return undefined
}

/** How a run says that nothing is worth the user's attention (launch-note.ts asks for these words). */
export const NOTHING = 'Nothing to report'
export const saysNothing = (result: string | undefined): boolean => !!result?.toLowerCase().startsWith(NOTHING.toLowerCase())
