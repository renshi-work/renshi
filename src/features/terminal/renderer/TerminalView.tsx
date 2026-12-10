import { useEffect, useRef } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { cn } from '@/lib/utils'
import { terminalClient } from './client'
import { ignore } from '@/lib/report'

/** A design token's color as #rrggbb (xterm does not read oklch). */
function tokenColor(name: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim()
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!ctx || !value) return '#000000'
  ctx.fillStyle = value
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`
}

function theme(): ITheme {
  return {
    background: tokenColor('background'),
    foreground: tokenColor('foreground'),
    cursor: tokenColor('foreground'),
    cursorAccent: tokenColor('background'),
    selectionBackground: tokenColor('muted')
  }
}

/** One shell of the Terminal drawer, drawn with xterm.js. */
export function TerminalView({ terminalId, active, focusKey }: { terminalId: string; active: boolean; focusKey: number }) {
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const fit = useRef<FitAddon | null>(null)

  useEffect(() => {
    const el = host.current
    if (!el) return
    const t = new Terminal({
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 12,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      allowProposedApi: true,
      theme: theme()
    })
    const f = new FitAddon()
    t.loadAddon(f)
    t.open(el)
    term.current = t
    fit.current = f

    let ready = false
    const pending: string[] = []
    // Redraw what the shell printed before this view existed, then follow it live.
    const offData = terminalClient.on('data', ({ terminalId: id, data }) => {
      if (id !== terminalId) return
      if (ready) t.write(data)
      else pending.push(data)
    })
    void terminalClient.output(terminalId).then((output) => {
      t.write(output)
      ready = true
      // Output that arrived while the history was loading is already in it.
      pending.length = 0
    }).catch(ignore)
    const offExit = terminalClient.on('exit', ({ terminalId: id, code }) => {
      if (id === terminalId) t.write(`\r\n\x1b[2m[process exited with code ${code}]\x1b[0m\r\n`)
    })
    const input = t.onData((data) => terminalClient.write(terminalId, data))
    const resize = () => {
      if (!el.offsetWidth || !el.offsetHeight) return
      try {
        f.fit()
        terminalClient.resize(terminalId, t.cols, t.rows)
      } catch {
        /* not laid out yet */
      }
    }
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    // Follow the app's light/dark switch.
    const themeObserver = new MutationObserver(() => (t.options.theme = theme()))
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

    return () => {
      observer.disconnect()
      themeObserver.disconnect()
      offData()
      offExit()
      input.dispose()
      t.dispose()
      term.current = null
    }
  }, [terminalId])

  useEffect(() => {
    if (!active) return
    try {
      fit.current?.fit()
      if (term.current) terminalClient.resize(terminalId, term.current.cols, term.current.rows)
    } catch {
      /* not laid out yet */
    }
    term.current?.focus()
  }, [active, focusKey, terminalId])

  return <div ref={host} className={cn('min-h-0 flex-1 overflow-hidden px-2 pt-1', !active && 'hidden')} />
}
