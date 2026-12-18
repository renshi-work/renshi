// Fake Vault's content script: an icon in the login field, an inline menu (an extension iframe), and the keyboard
// trick (ArrowDown opens the menu, Enter fills the first item), like 1Password's.
(() => {
  const password = document.querySelector('input[type=password]')
  if (!password) return
  const user = document.querySelector('input[type=email], input[type=text], input[name=username]')
  chrome.runtime.sendMessage({ type: 'seen', url: location.href })
  const field = user ?? password
  const icon = document.createElement('div')
  icon.setAttribute('data-fakevault-icon', '')
  const shadow = icon.attachShadow({ mode: 'closed' })
  const img = document.createElement('img')
  img.src = chrome.runtime.getURL('icon.svg')
  img.style.cssText = 'width:18px;height:18px;display:block;cursor:pointer'
  shadow.append(img)
  let menu = null
  const place = () => {
    const r = field.getBoundingClientRect()
    icon.style.cssText = `position:absolute;z-index:2147483647;left:${r.right + scrollX - 26}px;top:${r.top + scrollY + (r.height - 18) / 2}px`
    if (menu) menu.style.cssText = `position:absolute;z-index:2147483647;left:${r.left + scrollX}px;top:${r.bottom + scrollY + 4}px;width:${r.width}px;height:96px;border:1px solid #7c3aed;border-radius:6px;background:#fff`
  }
  const open = () => {
    if (menu) return
    menu = document.createElement('iframe')
    menu.setAttribute('data-fakevault-menu', '')
    menu.src = chrome.runtime.getURL('menu.html')
    document.body.append(menu)
    place()
  }
  const close = () => {
    menu?.remove()
    menu = null
  }
  document.body.append(icon)
  place()
  addEventListener('resize', place)
  img.addEventListener('click', () => (menu ? close() : open()))
  for (const f of [user, password].filter(Boolean)) {
    f.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        open()
        e.preventDefault()
      } else if (e.key === 'Enter' && menu) {
        e.preventDefault()
        chrome.runtime.sendMessage({ type: 'fillFirst' })
      } else if (e.key === 'Escape') close()
    })
  }
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type !== 'doFill') return
    for (const [f, v] of [[user, msg.username], [password, msg.password]]) {
      if (!f) continue
      f.value = v
      f.dispatchEvent(new Event('input', { bubbles: true }))
      f.dispatchEvent(new Event('change', { bubbles: true }))
    }
    close()
  })
})()
