import { join } from 'node:path'
import { BROWSER_NAME, untrusted, WEB_PAGE } from '../../../shared/core/untrusted'
import type { Annotation, Clip, Recording, Screenshot, ScreenshotMarks } from '../shared'

/** A Markdown code fence longer than any run of backticks in `code`, so the code cannot close it. */
const codeFence = (code: string) => '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)))

/** The recording as the agent sees it, appended to the user's message. */
export function recordingPrompt(r: Recording): string {
  const time = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`
  const lines = [
    `# Browser recording (${time(r.durationMs)})`,
    `The user recorded what they did in the embedded browser, starting on ${r.startUrl ? untrusted(WEB_PAGE, r.startUrl) : 'a blank page'}.`,
    `Files are in ${r.dir}:`,
    ...(r.video ? [`- ${r.video}: screen recording of the browser. Attach this file when you file a ticket in a tracker that accepts uploads.`] : []),
    '- frames/: a screenshot taken just after each step (named in the list below). Look at them to see what the user saw.',
    '- recording.json: the same steps and errors, machine-readable.',
    ''
  ]
  // The steps name the page's elements by their text, and the errors are the page's own: fenced.
  const page = ['## Steps']
  if (!r.steps.length) page.push('No interactions were captured.')
  r.steps.forEach((s, i) => page.push(`${i + 1}. [${time(s.at)}] ${s.text}${s.frame ? ` (${s.frame})` : ''}`))
  if (r.issues.length) {
    page.push('', '## Errors captured in the page')
    for (const issue of r.issues) page.push(`- [${time(issue.at)}] ${issue.text}`)
  } else {
    page.push('', 'No console errors, uncaught exceptions or failed requests were captured.')
  }
  return [...lines, untrusted(WEB_PAGE, page.join('\n'))].join('\n')
}

/** An element comment as the agent sees it, appended to the user's message. */
export function annotationPrompt(a: Annotation): string {
  const { page, element: el } = a
  const { viewport: v, scroll } = page
  const r = el.rect
  const lines = [
    `# Comment on a page element`,
    'The user pointed at an element in the embedded browser and wrote:',
    '',
    ...a.feedback.split('\n').map((line) => `> ${line}`),
    '',
    `- Viewport: ${v.width}×${v.height} CSS px${v.preset === 'fit' ? '' : ` (${v.preset} preset)`}, device pixel ratio ${v.dpr}, scrolled to ${scroll.x},${scroll.y}`,
    `- Position in the viewport: x ${r.x}, y ${r.y}, ${r.width}×${r.height} CSS px`
  ]
  if (a.screenshot) lines.push(`- Screenshot with the element outlined: ${join(a.dir, a.screenshot)}`)
  lines.push(`- Machine-readable copy: ${join(a.dir, 'annotation.json')}`, '', 'The page and the element, as the page has them:')
  // Everything below comes from the page: its title, the element's names, text and HTML.
  const fromPage = [
    `- Page: ${page.url}${page.title ? ` ("${page.title}")` : ''}`,
    `- Element: ${el.description} (<${el.tag}>)${el.frameUrl ? ` inside the iframe ${el.frameUrl}` : ''}`,
    `- CSS selector: \`${el.selector}\``,
    `- Playwright locator: \`page.${el.locator}\``
  ]
  if (el.components?.length) fromPage.push(`- Rendered by: ${el.components.join(' < ')}${el.source ? ` (${el.source})` : ''}`)
  const fence = codeFence(el.html)
  fromPage.push('', 'Element HTML:', `${fence}html`, el.html, fence)
  lines.push(untrusted(WEB_PAGE, fromPage.join('\n')))
  return lines.join('\n')
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "1 box, 2 arrows": what the user drew, in words. */
function drawnMarks(marks: ScreenshotMarks): string[] {
  return [
    marks.boxes && plural(marks.boxes, 'box', 'boxes'),
    marks.arrows && plural(marks.arrows, 'arrow'),
    marks.pens && plural(marks.pens, 'freehand drawing'),
    marks.numbers && plural(marks.numbers, 'numbered marker'),
    marks.highlights && plural(marks.highlights, 'highlighted area'),
    marks.texts?.length && plural(marks.texts.length, 'note'),
    marks.blurs && plural(marks.blurs, 'blurred area')
  ].filter((m): m is string => !!m)
}

/** A screenshot as the agent sees it: where the image is and what it shows. */
export function screenshotPrompt(s: Screenshot): string {
  const { page, rect: r, marks } = s
  const drawn = drawnMarks(marks)
  const markedUp = drawn.length ? ` and marked it up (${drawn.join(', ')})` : ''
  const lines = page
    ? [
        '# Screenshot of the page',
        `The user took a screenshot in the embedded browser${markedUp}. Open the image to see it.`,
        '',
        `- Image: ${join(s.dir, s.image)} (${s.size.width}×${s.size.height} px)`,
        `- Page: ${untrusted(WEB_PAGE, page.title ? `${page.url}, titled ${page.title}` : page.url)}`,
        `- Shows: ${screenshotShows(s)}`,
        `- Viewport: ${page.viewport.width}×${page.viewport.height} CSS px${page.viewport.preset === 'fit' ? '' : ` (${page.viewport.preset} preset)`}, device pixel ratio ${page.viewport.dpr}, scrolled to ${page.scroll.x},${page.scroll.y}`
      ]
    : [
        '# Image from the user',
        `The user pasted an image into their message${s.name ? ` ("${s.name}")` : ''}${markedUp}. Open it to see it. It did not come from Renshi's browser: nothing is known about where it was taken.`,
        '',
        `- Image: ${join(s.dir, s.image)} (${s.size.width}×${s.size.height} px)`
      ]
  if (!page && s.scope === 'area') lines.push(`- Cropped to x ${r.x}, y ${r.y}, ${r.width}×${r.height} px of the original`)
  if (marks.texts?.length) lines.push(`- Written on it: ${marks.texts.map((t) => JSON.stringify(t)).join('; ')}`)
  if (marks.boxes || marks.arrows || marks.pens || marks.numbers || marks.highlights || marks.texts?.length) {
    lines.push("- The boxes, arrows, drawings, numbers, highlights and notes on it are the user's: they point at what the message is about.")
  }
  if (marks.blurs) lines.push('- The blurred areas are hidden on purpose: never ask what they contain.')
  lines.push(`- Machine-readable copy: ${join(s.dir, 'screenshot.json')}`)
  return lines.join('\n')
}

function screenshotShows(s: Screenshot): string {
  const r = s.rect
  if (s.scope === 'full') return `the whole page, ${r.width}×${r.height} CSS px, scrolled out of view too`
  if (s.scope === 'visible') return 'everything the browser showed'
  if (s.edit?.of === 'full') return `part of the whole page: x ${r.x}, y ${r.y}, ${r.width}×${r.height} CSS px from the top-left corner of the page`
  return `part of what the browser showed: x ${r.x}, y ${r.y}, ${r.width}×${r.height} CSS px from the top-left corner of the view`
}

/**
 * The browser a clip came from, in words: "‹Customer› (identity Work)", "‹Private 2› (Private, no identity)". Its name
 * fenced: a view's is its page's title.
 */
function clipBrowserWords(c: Clip): string {
  const { name, identity, identityName } = c.browser
  return `${untrusted(BROWSER_NAME, name)} (${identityName ? `identity ${identityName}` : identity ? 'an identity' : 'Private, no identity'})`
}

/**
 * A clip as the agent sees it: the page's words fenced (`untrusted`), its pictures (also sent as images when they fit,
 * `clipKind.images`; `inlineImages` false: paths only), then the browser and page it came from. Whether its browser went
 * with the message is the browsers' note, before the message.
 */
export function clipPrompt(c: Clip, inlineImages = true): string {
  const image = c.clip === 'image'
  const lines = [
    `# ${image ? 'Image' : 'Selection'} from a page`,
    image
      ? 'The user added this image from a page of the embedded browser.'
      : `The user selected this on a page of the embedded browser${c.text ? '' : ' (pictures only, no text)'}.`
  ]
  if (c.text) {
    lines.push('', untrusted(WEB_PAGE, c.text.value))
    if (c.text.cut) lines.push('The selection was longer: the rest of its text was cut.')
  }
  if (c.alt) lines.push(`Its alternative text: ${untrusted(WEB_PAGE, c.alt)}`)
  if (c.pictures.length) {
    const several = c.pictures.length > 1
    const open = inlineImages
      ? ` (also in this message as ${several ? 'images' : 'an image'}; open ${several ? 'the files' : 'the file'} if you do not see ${several ? 'them' : 'it'})`
      : ''
    lines.push('', `${several ? "Its pictures, in the page's order" : image ? 'The image' : 'Its picture'}${open}:`)
    for (const p of c.pictures) lines.push(`- ${join(c.dir, p.file)} (${p.width}×${p.height} px)`)
  }
  if (c.unread) lines.push(`${plural(c.unread, 'picture')} of the selection could not be read and ${c.unread === 1 ? 'is' : 'are'} left out.`)
  const title = c.page.title.trim()
  lines.push(
    '',
    `From the browser ${clipBrowserWords(c)}, page ${untrusted(WEB_PAGE, title ? `${title} ${c.page.url}` : c.page.url || 'a blank page')}.`,
    `Machine-readable copy: ${join(c.dir, 'clip.json')}`
  )
  return lines.join('\n')
}
