import { StateEffect, type Extension, type Line, type Range, type Text } from '@codemirror/state'
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view'
import { HIGHLIGHT_LIMIT } from '@/components/CodeLines'
import { TOKEN_CLASS, sameGrammarState, type CodeHighlighter } from '@/lib/highlighter'
import { LineStates } from './line-states'

/*
 * The app's Shiki highlighting in the editor, a line at a time. An edited line is coloured in the same update; what it
 * changes further down, and the rest of a file just opened, in short pieces behind input and drawing. Until a line's turn
 * comes it keeps the colours it had, moved with its text.
 */

type GrammarState = NonNullable<ReturnType<CodeHighlighter['tokenizeLine']>['state']>

/** What an update may take for colours (a key press is one), and one piece in the background. */
const UPDATE_MS = 4
const PIECE_MS = 8
/** A minified line costs more than its colours are worth (VS Code's limit). */
const LINE_LIMIT = 20_000
/** Lines on screen this far past the last one coloured are not kept waiting: they are coloured from a guess first. */
const GUESS_AFTER = 200
/** How far up to look for a line to start the guess at. */
const GUESS_FROM = 100

/** A piece was coloured on screen: redraw. */
const coloured = StateEffect.define<null>()

const decorations = new Map<string, Decoration>()
function decorationFor(style: Record<string, string>): Decoration {
  const css = Object.entries(style).map(([name, value]) => `${name}:${value}`).join(';')
  let decoration = decorations.get(css)
  // What is typed at the end of a piece is part of it until the line is coloured again.
  if (!decoration) decorations.set(css, (decoration = Decoration.mark({ class: TOKEN_CLASS, attributes: { style: css }, inclusiveEnd: true })))
  return decoration
}

type Colour = Range<Decoration>

/** Lines from 0, `to` excluded. */
interface Lines {
  from: number
  to: number
}

class Highlighting {
  decorations: DecorationSet = Decoration.none
  private states: LineStates<GrammarState> | null = null
  private planned: AbortController | null = null

  constructor(
    private readonly view: EditorView,
    private readonly highlighter: CodeHighlighter
  ) {
    this.start(view.state.doc)
  }

  private start(doc: Text) {
    this.decorations = Decoration.none
    this.states = doc.length > HIGHLIGHT_LIMIT ? null : new LineStates<GrammarState>(doc.lines, sameGrammarState)
    this.work(doc, performance.now() + UPDATE_MS, this.linesOnScreen(doc).to)
    this.plan()
  }

  update(update: ViewUpdate) {
    const { doc } = update.state
    if (update.docChanged) {
      const small = doc.length <= HIGHLIGHT_LIMIT
      if (small !== !!this.states) return this.start(doc)
      if (!this.states) return
      this.edited(update, this.states)
      this.plan()
    } else if (update.viewportChanged) this.plan()
  }

  destroy() {
    this.planned?.abort()
  }

  /** The lines drawn, from 0, the last one excluded. */
  private linesOnScreen(doc: Text): Lines {
    const { from, to } = this.view.viewport
    return { from: doc.lineAt(Math.min(from, doc.length)).number - 1, to: doc.lineAt(Math.min(to, doc.length)).number }
  }

  /** The old colours move with the text, and the edited lines get theirs at once. */
  private edited(update: ViewUpdate, states: LineStates<GrammarState>) {
    const { doc } = update.state
    const before = update.startState.doc
    const until = performance.now() + UPDATE_MS
    const screen = this.linesOnScreen(doc)
    const edits: Lines[] = []
    this.decorations = this.decorations.map(update.changes)
    update.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      const from = doc.lineAt(fromB).number - 1
      const to = doc.lineAt(toB).number
      states.replace(from, before.lineAt(toA).number - before.lineAt(fromA).number + 1, to - from)
      edits.push({ from, to })
    })
    if (states.next() >= screen.from) this.work(doc, until, screen.to)
    // Lines further up still wait: these go from the colours there are.
    for (const { from, to } of edits) if (states.isWaiting(from) && (from === 0 || states.wasColoured(from - 1))) this.guess(doc, until, from, Math.min(to, screen.to))
  }

  /** The next piece, when the window has nothing better to do: input and drawing go first. */
  private plan() {
    if (this.planned || !this.states || this.states.next() < 0) return
    const planned = (this.planned = new AbortController())
    scheduler
      .postTask(
        () => {
          this.planned = null
          const { doc } = this.view.state
          const until = performance.now() + PIECE_MS
          const screen = this.linesOnScreen(doc)
          const shown = this.guessScreen(doc, until, screen)
          const done = performance.now() < until ? this.work(doc, until, doc.lines) : null
          if (shown || (done && done.from < screen.to && done.to > screen.from)) this.view.dispatch({ effects: coloured.of(null) })
          this.plan()
        },
        { priority: 'background', signal: planned.signal }
      )
      // Aborted with the editor, or a line that cannot be coloured: it keeps the colours it has.
      .catch(() => {})
  }

  /** Colours the waiting lines in order, up to line `end`, until the time is over (one line at least). Returns what it went over. */
  private work(doc: Text, until: number, end: number): Lines | null {
    const { states } = this
    if (!states) return null
    const colours: Colour[] = []
    const lines: Line[] = []
    let next = states.next()
    while (next >= 0 && next < end) {
      const line = doc.line(next + 1)
      states.done(next, this.colour(line, states.start(next), colours))
      lines.push(line)
      if (performance.now() >= until) break
      next = states.next()
    }
    this.draw(lines, colours)
    return lines.length > 0 ? { from: lines[0].number - 1, to: lines.at(-1)!.number } : null
  }

  /**
   * Scrolled far past what is coloured: the lines on screen first, from the nearest line above that looks like the
   * start of something. Nearly always right, and the work in order comes by later. Says whether it coloured any.
   */
  private guessScreen(doc: Text, until: number, screen: Lines): boolean {
    const { states } = this
    const next = states?.next() ?? -1
    if (!states || next < 0 || next > screen.from - GUESS_AFTER) return false
    let first = screen.from
    while (first < screen.to && (states.wasColoured(first) || !states.isWaiting(first))) first++
    if (first === screen.to) return false
    let from = first
    const opens = (n: number) => n === 0 || states.wasColoured(n - 1) || /^[^\s})\]]/.test(doc.line(n + 1).text)
    while (from > first - GUESS_FROM && !opens(from)) from--
    return this.guess(doc, until, from, screen.to)
  }

  /** Colours lines that still wait for their turn, from what is known of the line before. */
  private guess(doc: Text, until: number, from: number, to: number): boolean {
    const states = this.states!
    const colours: Colour[] = []
    const lines: Line[] = []
    let state = states.start(from)
    for (let n = from; n < to; n++) {
      if (!states.isWaiting(n)) {
        state = states.start(n + 1)
        continue
      }
      const line = doc.line(n + 1)
      state = this.colour(line, state, colours)
      states.guessed(n, state)
      lines.push(line)
      if (performance.now() >= until) break
    }
    this.draw(lines, colours)
    return lines.length > 0
  }

  /** Adds a line's colours to `out` and returns the state it ends in. */
  private colour(line: Line, start: GrammarState | undefined, out: Colour[]): GrammarState | undefined {
    if (line.length > LINE_LIMIT) return start
    const { pieces, state } = this.highlighter.tokenizeLine(line.text, start)
    let at = line.from
    for (const { length, style } of pieces) {
      if (length > 0 && /\S/.test(line.text.slice(at - line.from, at - line.from + length))) out.push(decorationFor(style).range(at, at + length))
      at += length
    }
    return state
  }

  /** Puts new colours in place of the old ones of these lines (in order). */
  private draw(lines: Line[], colours: Colour[]) {
    let next = 0
    for (let i = 0; i < lines.length; i++) {
      // A run of lines at a time.
      const first = lines[i]
      while (i + 1 < lines.length && lines[i + 1].number === lines[i].number + 1) i++
      const last = lines[i]
      const from = next
      while (next < colours.length && colours[next].from <= last.to) next++
      this.decorations = this.decorations.update({
        filterFrom: first.from,
        filterTo: last.to,
        filter: () => false,
        add: colours.slice(from, next)
      })
    }
  }
}

/** Colours the text with a language's highlighter (`loadHighlighter`). */
export const highlighting = (highlighter: CodeHighlighter): Extension =>
  ViewPlugin.define((view) => new Highlighting(view, highlighter), { decorations: (plugin) => plugin.decorations })
