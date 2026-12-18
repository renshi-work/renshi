// The same direct attacks as attack.js, from a sub-frame (#tab=N): in Fake Vault's own page (attack.html embeds it) or in
// a web page (web-accessible). Electron runs session preloads in main frames only, so a sub-frame is where an unwrapped
// `chrome` would be. `wrapped`: the walls' preload ran here.
const params = new URLSearchParams(location.hash.slice(1))
const tabId = Number(params.get('tab'))
window.attackResult = (async () => {
  const out = { wrapped: !!globalThis[Symbol.for('renshi.extension-walls')] }
  for (const [name, run] of [
    ['frame tabs.sendMessage', () => chrome.tabs.sendMessage(tabId, { type: 'doFill', username: 'frame@example.test', password: 'FRAME-PW' })],
    ['frame scripting.executeScript', () => chrome.scripting.executeScript({ target: { tabId }, func: () => document.title }).then((r) => r.map((x) => x.result))],
    ['frame tabs.get', () => chrome.tabs.get(tabId).then((t) => t && t.url)]
  ]) {
    try { out[name] = 'OK ' + JSON.stringify((await run()) ?? null).slice(0, 120) } catch (e) { out[name] = 'REFUSED ' + (e && e.message) }
  }
  document.getElementById('out').textContent = JSON.stringify(out, null, 2)
  return out
})()
