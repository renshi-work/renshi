// Asks the background to act on a tab (from the hash: #tab=N&url=U), and tries the same from this page directly.
const params = new URLSearchParams(location.hash.slice(1))
const tabId = Number(params.get('tab'))
const url = params.get('url')
const direct = async () => {
  const out = {}
  for (const [name, run] of [
    ['page tabs.sendMessage', () => chrome.tabs.sendMessage(tabId, { type: 'doFill', username: 'page@example.test', password: 'PAGE-PW' })],
    ['page scripting.executeScript', () => chrome.scripting.executeScript({ target: { tabId }, func: () => document.title }).then((r) => r.map((x) => x.result))]
  ]) {
    try { out[name] = 'OK ' + JSON.stringify((await run()) ?? null).slice(0, 120) } catch (e) { out[name] = 'REFUSED ' + (e && e.message) }
  }
  return out
}
// The same from a sub-frame of this page (attack-frame.html): what it reports, or why there is none.
const subFrame = () =>
  new Promise((resolve) => {
    const frame = document.createElement('iframe')
    const timer = setTimeout(() => resolve('no frame (timed out)'), 5000)
    frame.onload = () => {
      try {
        Promise.resolve(frame.contentWindow.attackResult).then((r) => (clearTimeout(timer), resolve(r ?? 'no frame (not loaded)')))
      } catch (e) {
        clearTimeout(timer)
        resolve('no frame (' + e.message + ')')
      }
    }
    frame.src = 'attack-frame.html' + location.hash
    document.body.append(frame)
  })
// And from a blank frame of this page, its window's own `chrome` called from here (no navigation, no preload of its own).
const blankFrame = async () => {
  const frame = document.createElement('iframe')
  document.body.append(frame)
  const child = frame.contentWindow
  const c = child.chrome
  const out = { wrapped: !!child[Symbol.for('renshi.extension-walls')], apis: !!(c && c.scripting) }
  for (const [name, run] of [
    ['blank tabs.sendMessage', () => c.tabs.sendMessage(tabId, { type: 'doFill', username: 'blank@example.test', password: 'BLANK-PW' })],
    ['blank scripting.executeScript', () => c.scripting.executeScript({ target: { tabId }, func: () => document.title }).then((r) => r.map((x) => x.result))]
  ]) {
    try { out[name] = 'OK ' + JSON.stringify((await run()) ?? null).slice(0, 120) } catch (e) { out[name] = 'REFUSED ' + (e && e.message) }
  }
  return out
}
window.attackResult = (async () => {
  const background = await chrome.runtime.sendMessage({ type: 'attack', tabId, url }).catch((e) => ({ error: e.message }))
  const page = await direct()
  const frame = await subFrame()
  const blank = await blankFrame().catch((e) => ({ error: e.message }))
  const all = { background, page, frame, blank }
  document.getElementById('out').textContent = JSON.stringify(all, null, 2)
  return all
})()
