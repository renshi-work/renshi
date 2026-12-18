import type { FramePort } from './port'

/** The longest a new overlay waits, unseen, for Renshi to lift the frame. */
const HOLD_MS = 50

/** What an open overlay of the page is when it takes the keys (its commands' keys wait). */
const KEY_HOLDERS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

type Box = { x: number; y: number; width: number; height: number }

/**
 * The page's overlays (dialogs, menus, popovers, select lists in portals on `<body>`, and the toasts) reported to Renshi,
 * which lifts the frame over the window while any is open (docs/adr/0007, overlay mode). `page`: the element the page
 * renders in, whose toasts count and nothing else. A new overlay stays unseen until Renshi acknowledges, so it never
 * shows clipped to the page's place. `modal`: a Radix dialog or menu made the rest of the page inert.
 */
export function watchOverlays(win: Window, port: FramePort, page: HTMLElement): { open(): boolean; holdsKeys(): boolean } {
  const doc = win.document
  let sent = ''
  let lifted = false
  let held: HTMLElement[] = []
  let frame = 0
  const reveal = () => {
    for (const el of held) el.style.removeProperty('opacity')
    held = []
  }
  const measure = () => {
    frame = 0
    const portals = [...doc.body.children].filter((el): el is HTMLElement => el !== page && el instanceof HTMLElement && !['SCRIPT', 'STYLE', 'LINK'].includes(el.tagName))
    const toasts = [...(page.querySelector('[data-renshi-toasts]')?.querySelectorAll<HTMLElement>('[data-sonner-toast]') ?? [])]
    const shown = [...portals, ...toasts].map((el) => [el, el.getBoundingClientRect()] as const).filter(([, r]) => r.width > 0 && r.height > 0)
    const rects: Box[] = shown.map(([, r]) => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }))
    const modal = !!rects.length && win.getComputedStyle(doc.body).pointerEvents === 'none'
    const popup = shown.some(([el]) => portals.includes(el))
    const key = rects.length ? JSON.stringify([rects, modal, popup]) : ''
    if (key === sent) return
    if (!sent && rects.length && !lifted) {
      // Opacity, not visibility: a dialog's field must still take its autoFocus.
      held = shown.map(([el]) => el)
      for (const el of held) el.style.setProperty('opacity', '0', 'important')
      setTimeout(reveal, HOLD_MS)
    }
    if (!rects.length) lifted = false
    sent = key
    port.tell('overlay', { overlay: rects.length ? { rects, modal, popup } : null })
  }
  const schedule = () => {
    frame ||= win.requestAnimationFrame(measure)
  }
  new MutationObserver(schedule).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'data-state', 'data-side'] })
  for (const type of ['transitionend', 'animationend', 'resize']) win.addEventListener(type, schedule, true)
  port.on('overlayAck', () => {
    lifted = true
    reveal()
  })
  // A press on Renshi outside the page's popover or menu: Radix dismisses on the click that follows a press outside it.
  port.on('outsidePress', () => {
    const press = { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0 } as const
    doc.body.dispatchEvent(new PointerEvent('pointerdown', press))
    doc.body.dispatchEvent(new PointerEvent('pointerup', press))
    doc.body.dispatchEvent(new MouseEvent('click', press))
  })
  // A menu, dialog or list of the page takes the keys; a tooltip or a toast does not.
  const holdsKeys = () =>
    [...doc.body.children].some((el) => el !== page && el instanceof HTMLElement && (el.matches(KEY_HOLDERS) || !!el.querySelector(KEY_HOLDERS)) && el.checkVisibility())
  return { open: () => sent !== '', holdsKeys }
}
