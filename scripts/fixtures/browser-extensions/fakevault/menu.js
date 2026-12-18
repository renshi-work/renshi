chrome.runtime.sendMessage({ type: 'getItems' }).then((items) => {
  const list = document.getElementById('items')
  list.textContent = ''
  if (!items || !items.length) return (list.textContent = 'No items')
  for (const item of items) {
    const b = document.createElement('button')
    b.id = 'item-' + item.id
    b.textContent = `Fake Vault: ${item.title} (${item.username})`
    b.style.cssText = 'display:block;width:100%;padding:10px;border:0;background:#f3e8ff;text-align:left;cursor:pointer'
    b.onclick = () => chrome.runtime.sendMessage({ type: 'fill', itemId: item.id })
    list.append(b)
  }
}, () => (document.getElementById('items').textContent = 'No answer'))
