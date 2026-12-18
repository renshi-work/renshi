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
window.attackResult = (async () => {
  const background = await chrome.runtime.sendMessage({ type: 'attack', tabId, url }).catch((e) => ({ error: e.message }))
  const page = await direct()
  const all = { background, page }
  document.getElementById('out').textContent = JSON.stringify(all, null, 2)
  return all
})()
