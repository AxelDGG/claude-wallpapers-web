'use strict'
;(() => {
  const grid = document.getElementById('grid')
  const chips = document.getElementById('chips')
  const count = document.getElementById('count')
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let catalog = null
  let active = 'all'
  const cards = new Map()

  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props)
    for (const k of kids) n.append(k)
    return n
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true } catch { /* fall through */ }
    const ta = el('textarea', { value: text })
    ta.style.cssText = 'position:fixed;opacity:0'
    document.body.append(ta)
    ta.select()
    let ok = false
    try { ok = document.execCommand('copy') } catch { /* ignore */ }
    ta.remove()
    return ok
  }

  function mountImg(thumb, w) {
    const img = el('img', { src: w.file, alt: `Animated preview of ${w.title}`, loading: 'lazy', decoding: 'async', width: 1920, height: 1080 })
    thumb.prepend(img)
    return img
  }

  function makeCard(w) {
    const cmd = `/wallpaper install ${w.id}`
    const thumb = el('div', { className: 'thumb' })
    thumb.style.setProperty('--thumb', w.anchors['surface-1'])
    if (reduced.matches) {
      // Motion is baked into the SVG, so under reduced motion previews load only on request.
      const play = el('button', { type: 'button', className: 'btn play', textContent: 'Play preview' })
      play.setAttribute('aria-label', `Play animated preview of ${w.title}`)
      play.addEventListener('click', () => { mountImg(thumb, w); play.remove() })
      thumb.append(play)
    } else {
      mountImg(thumb, w)
    }

    const copy = el('button', { type: 'button', className: 'btn copy', textContent: 'Copy install command' })
    copy.setAttribute('aria-label', `Copy install command for ${w.title}`)
    let timer
    copy.addEventListener('click', async () => {
      const ok = await copyText(cmd)
      copy.textContent = ok ? 'Copied ✓' : 'Press Ctrl+C: ' + cmd
      copy.classList.toggle('done', ok)
      live.textContent = ok ? `Copied ${cmd}` : ''
      clearTimeout(timer)
      timer = setTimeout(() => { copy.textContent = 'Copy install command'; copy.classList.remove('done'); live.textContent = '' }, 2000)
    })
    const dl = el('a', { className: 'btn', href: w.file, download: `${w.id}.svg`, textContent: 'Download .svg' })
    dl.setAttribute('aria-label', `Download ${w.title} as .svg`)

    const card = el('article', { className: 'card', id: w.id },
      thumb,
      el('div', { className: 'body' },
        el('div', { className: 'title-row' },
          el('h3', { textContent: w.title }),
          el('span', { className: `badge ${w.window}`, textContent: w.window, title: `Works with the ${w.window} app theme` })),
        el('p', { className: 'blurb', textContent: w.blurb }),
        el('div', { className: 'actions' }, copy, dl)))
    card.dataset.group = w.group
    return card
  }

  const live = el('div', { className: 'sr' })
  live.setAttribute('role', 'status')
  document.body.append(live)

  function renderChips() {
    const defs = [{ id: 'all', label: 'All' }, ...catalog.groups]
    chips.replaceChildren(...defs.map((g) => {
      const n = g.id === 'all' ? catalog.wallpapers.length : catalog.wallpapers.filter((w) => w.group === g.id).length
      const b = el('button', { type: 'button', className: 'chip', textContent: `${g.label} · ${n}` })
      b.dataset.group = g.id
      b.setAttribute('aria-pressed', String(g.id === active))
      b.addEventListener('click', () => { active = g.id; applyFilter() })
      return b
    }))
  }

  function applyFilter() {
    let shown = 0
    for (const [, card] of cards) {
      const on = active === 'all' || card.dataset.group === active
      card.hidden = !on
      if (on) shown++
    }
    for (const b of chips.children) b.setAttribute('aria-pressed', String(b.dataset.group === active))
    count.textContent = `${shown} wallpaper${shown === 1 ? '' : 's'}`
  }

  function highlight() {
    const id = decodeURIComponent(location.hash.slice(1))
    document.querySelectorAll('.card.target').forEach((c) => c.classList.remove('target'))
    const card = id && cards.get(id)
    if (!card) return
    if (card.hidden) { active = 'all'; applyFilter() }
    card.classList.add('target')
    card.scrollIntoView({ block: 'center', behavior: reduced.matches ? 'auto' : 'smooth' })
  }

  async function init() {
    try {
      const res = await fetch('catalog.json', { cache: 'no-cache' })
      if (!res.ok) throw new Error(res.status)
      catalog = await res.json()
    } catch (e) {
      grid.setAttribute('aria-busy', 'false')
      grid.replaceChildren(el('p', { className: 'status', textContent: 'Could not load the wallpaper catalog. Please try again later.' }))
      return
    }
    for (const w of catalog.wallpapers) cards.set(w.id, makeCard(w))
    grid.setAttribute('aria-busy', 'false')
    if (!cards.size) { grid.replaceChildren(el('p', { className: 'status', textContent: 'No wallpapers yet.' })); return }
    grid.replaceChildren(...cards.values())
    renderChips()
    applyFilter()
    highlight()
    window.addEventListener('hashchange', highlight)
  }
  init()
})()
