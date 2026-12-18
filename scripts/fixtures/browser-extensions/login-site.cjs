// The loopback login site of the browser-extensions checks (a form that POSTs; the page says what arrived). From the POC.
// The local test site: a login form that POSTs, and a page saying what arrived (the password masked: the full body
// is kept here, for the check, never in a page).
const http = require('http')
const page = (title, body) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:15px system-ui;margin:40px;max-width:420px">${body}</body>`
module.exports = function startSite() {
  const received = []
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url.startsWith('/login')) {
      res.writeHead(200, { 'content-type': 'text/html' })
      return res.end(page('Test login', `<h1>Test site</h1><form method="post" action="/login">
        <label>Email<br><input type="email" name="username" id="username" autocomplete="username" style="width:100%;padding:8px"></label><br><br>
        <label>Password<br><input type="password" name="password" id="password" autocomplete="current-password" style="width:100%;padding:8px"></label><br><br>
        <button type="submit" id="submit">Sign in</button></form>`))
    }
    if (req.method === 'POST' && req.url === '/login') {
      let body = ''
      req.on('data', (d) => (body += d))
      req.on('end', () => {
        const form = new URLSearchParams(body)
        received.push({ at: Date.now(), username: form.get('username'), password: form.get('password') })
        res.writeHead(200, { 'content-type': 'text/html' })
        const pw = form.get('password') ?? ''
        res.end(page('Signed in', `<h1>What arrived</h1><p id="arrived-user">username: ${form.get('username') || '(empty)'}</p><p id="arrived-pw">password: ${pw ? pw.length + ' characters' : '(empty)'}</p>`))
      })
      return
    }
    res.writeHead(404).end()
  })
  return new Promise((resolve) => (server.unref(), server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, received, close: () => server.close() }))))
}
