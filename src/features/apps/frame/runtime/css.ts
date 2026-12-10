/**
 * An app's own CSS (main compiles its Tailwind classes) next to Renshi's stylesheet, which the frame links. Tailwind orders
 * its utilities so `md:block` beats `hidden`; the app's copy of `hidden`, coming after Renshi's stylesheet, would beat
 * Renshi's `md:block` everywhere (Renshi's sidebar disappeared once, when pages ran in Renshi's window). So the app's sheet keeps
 * only the classes Renshi lacks, and the theme variables (`linkAppStyles`).
 */

/** Marks the app's own sheets: never counted as Renshi's. */
const APP_SHEET = 'data-renshi-app-css'

/** Renshi's selectors, worked out once per set of Renshi's sheets (a few thousand rules: not on every page's open). */
let renshiSelectors: { sheets: CSSStyleSheet[]; known: Set<string> } | undefined

/** Every selector of Renshi's stylesheets in the document (a sheet from another origin without CORS is skipped). */
export function knownSelectors(doc: Document): Set<string> {
  const sheets = Array.from(doc.styleSheets).filter((sheet) => !(sheet.ownerNode as Element | null)?.hasAttribute?.(APP_SHEET))
  if (renshiSelectors && renshiSelectors.sheets.length === sheets.length && renshiSelectors.sheets.every((sheet, i) => sheet === sheets[i])) return renshiSelectors.known
  const out = new Set<string>()
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) out.add(rule.selectorText)
      if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules)
    }
  }
  for (const sheet of sheets) {
    try {
      walk(sheet.cssRules)
    } catch {
      // Unreadable: the frame links Renshi's sheets in CORS mode, so none of Renshi's.
    }
  }
  renshiSelectors = { sheets, known: out }
  return out
}

/**
 * Deletes from a sheet the style rules whose selector is `known`, inside groups (`@media`…) too, but only in the
 * `utilities` layer when it is in layers: the theme's and base layers' rules stay.
 */
export function pruneKnownRules(owner: CSSStyleSheet | CSSGroupingRule, known: Set<string>) {
  const rules = owner.cssRules
  for (let i = rules.length - 1; i >= 0; i--) {
    const rule = rules[i]
    if (rule instanceof CSSLayerBlockRule && rule.name !== 'utilities') continue
    if (rule instanceof CSSStyleRule && known.has(rule.selectorText)) owner.deleteRule(i)
    else if (rule instanceof CSSGroupingRule) pruneKnownRules(rule, known)
  }
}

/**
 * The frame's `app.css` (served by main from the app's build, same origin), linked after Renshi's sheets and pruned
 * against them before the page renders. Resolves to its removal (a new build links its own).
 */
export function linkAppStyles(doc: Document, href: string): Promise<() => void> {
  const link = doc.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  link.setAttribute(APP_SHEET, '')
  const remove = () => link.remove()
  return new Promise((resolve) => {
    const done = () => {
      if (link.sheet) pruneKnownRules(link.sheet, knownSelectors(doc))
      resolve(remove)
    }
    link.onload = done
    // No CSS (an empty build's) is no reason not to render.
    link.onerror = done
    doc.head.append(link)
  })
}
