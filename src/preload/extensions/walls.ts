/**
 * Preload of extensions' service workers and `chrome-extension://` pages on identity partitions (registered by
 * features/browsers/main/extensions, built as `out/preload/extension-walls.cjs`). Wave 1, task C
 * (docs/architecture/browser-extensions-plan.md): the `messages` wall. In the extension's own world, before its code
 * runs, an extension without agent access stops hearing from and reaching the tabs of a browser a chat controls
 * (`runtime.onMessage` / `onConnect` from them; `tabs.*`, `scripting.*`, `debugger.attach` aimed at them).
 */
export {}
