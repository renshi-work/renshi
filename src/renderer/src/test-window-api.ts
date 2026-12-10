/**
 * For tests in Node: renderer modules call window.api, and listen on window, when they load (event listeners). Import
 * this first; every call answers nothing.
 */
const anything: object = new Proxy(() => {}, { get: () => anything, apply: () => anything })
Object.assign(globalThis, { window: { api: anything, addEventListener: () => {}, removeEventListener: () => {} } })
