/**
 * Preload of extensions' service workers and `chrome-extension://` pages on identity partitions (registered by
 * features/browsers/main/extensions, built as `out/preload/extension-namespace.cjs`). Wave 1, task A
 * (docs/architecture/browser-extensions-plan.md): Chromium 156 gives extension contexts their own `browser` namespace,
 * which electron-chrome-extensions does not patch (1Password's background threw on `browser.windows`); this points each
 * of `browser`'s APIs at `chrome`'s. A workaround: `extensions-workarounds` of the plan says what checks it.
 */
export {}
