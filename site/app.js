'use strict'
;(() => {
  const grid = document.getElementById('grid')
  const chips = document.getElementById('chips')
  const count = document.getElementById('count')
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let catalog = null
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

  // Animation state: previews run unless the user (or reduced-motion) paused them.
  let paused = reduced.matches
  const thumbs = new Set()

  function setThumb(t, mode) {
    // mode: 'play' (live animated img) | 'still' (frozen frame) | 'idle' (colour placeholder + play button)
    const { w, node } = t
    node.querySelectorAll('img, canvas, .play').forEach((n) => n.remove())
    t.mode = mode
    if (mode === 'play') {
      node.prepend(el('img', { src: w.file, alt: `Animated preview of ${w.title}`, loading: 'lazy', decoding: 'async', width: 1920, height: 1080 }))
    } else {
      const play = el('button', { type: 'button', className: 'btn play', textContent: 'Play preview' })
      play.setAttribute('aria-label', `Play animated preview of ${w.title}`)
      play.addEventListener('click', () => setThumb(t, 'play'))
      node.append(play)
    }
  }

  function freeze(t) {
    const img = t.node.querySelector('img')
    if (!img || !img.complete || !img.naturalWidth) return setThumb(t, 'idle')
    try {
      const c = el('canvas', { width: 960, height: 540 })
      c.getContext('2d').drawImage(img, 0, 0, 960, 540)
      c.setAttribute('role', 'img')
      c.setAttribute('aria-label', `Still preview of ${t.w.title}`)
      c.toDataURL() // throws if tainted
      img.replaceWith(c)
      t.mode = 'still'
      t.node.querySelectorAll('.play').forEach((n) => n.remove())
      const play = el('button', { type: 'button', className: 'btn play', textContent: 'Play preview' })
      play.setAttribute('aria-label', `Play animated preview of ${t.w.title}`)
      play.addEventListener('click', () => setThumb(t, 'play'))
      t.node.append(play)
    } catch { setThumb(t, 'idle') }
  }

  const pauseBtn = document.getElementById('pause')
  function syncPauseBtn() {
    pauseBtn.setAttribute('aria-pressed', String(paused))
    pauseBtn.textContent = paused ? 'Play animations' : 'Pause animations'
  }
  pauseBtn.addEventListener('click', () => {
    paused = !paused
    for (const t of thumbs) paused ? freeze(t) : setThumb(t, 'play')
    syncPauseBtn()
    live.textContent = paused ? 'Animations paused' : 'Animations playing'
  })

  function makeCard(w) {
    const cmd = `/wallpaper install ${w.id}`
    const thumb = el('div', { className: 'thumb' })
    thumb.style.setProperty('--thumb', w.anchors['surface-1'])
    const t = { w, node: thumb, mode: 'idle' }
    thumbs.add(t)
    setThumb(t, paused ? 'idle' : 'play')

    const copy = el('button', { type: 'button', className: 'btn copy', textContent: 'Copy install command' })
    copy.setAttribute('aria-label', `Copy install command for ${w.title}`)
    let timer
    copy.addEventListener('click', async () => {
      const ok = await copyText(cmd)
      copy.textContent = ok ? 'Copied ✓' : cmd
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

  // ---- search + filters ----
  const $ = (id) => document.getElementById(id)
  const qIn = $('q'), qClear = $('q-clear'), sortSel = $('sort'), filtersEl = $('filters'), toggle = $('filters-toggle'), badge = $('filters-badge'), empty = $('empty')
  const state = { q: '', group: 'all', tone: 'all', sort: 'group' }
  const norm = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const hay = new Map()
  let order = []

  function renderChips() {
    const defs = [{ id: 'all', label: 'All' }, ...catalog.groups]
    chips.replaceChildren(...defs.map((g) => {
      const n = g.id === 'all' ? catalog.wallpapers.length : catalog.wallpapers.filter((w) => w.group === g.id).length
      const b = el('button', { type: 'button', className: 'chip', textContent: `${g.label} · ${n}` })
      b.dataset.group = g.id
      b.addEventListener('click', () => { state.group = g.id; applyFilter() })
      return b
    }))
  }

  function readURL() {
    const p = new URLSearchParams(location.search)
    state.q = (p.get('q') || '').slice(0, 100)
    state.group = catalog.groups.some((g) => g.id === p.get('group')) ? p.get('group') : 'all'
    state.tone = ['light', 'dark'].includes(p.get('tone')) ? p.get('tone') : 'all'
    state.sort = p.get('sort') === 'title' ? 'title' : 'group'
  }

  function writeURL() {
    const p = new URLSearchParams()
    if (state.q.trim()) p.set('q', state.q.trim())
    if (state.group !== 'all') p.set('group', state.group)
    if (state.tone !== 'all') p.set('tone', state.tone)
    if (state.sort !== 'group') p.set('sort', state.sort)
    const qs = p.toString()
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash)
  }

  const isFiltered = () => state.q.trim() || state.group !== 'all' || state.tone !== 'all'

  function applyFilter() {
    const terms = norm(state.q).split(/\s+/).filter(Boolean)
    let shown = 0
    for (const [id, card] of cards) {
      const w = card._w
      const on = (state.group === 'all' || w.group === state.group) && (state.tone === 'all' || w.window === state.tone) && terms.every((t) => hay.get(id).includes(t))
      card.hidden = !on
      if (on) shown++
    }
    const want = state.sort === 'title'
      ? [...order].sort((a, b) => norm(cards.get(a)._w.title).localeCompare(norm(cards.get(b)._w.title)))
      : order
    if (grid.firstElementChild?.id !== want[0] || [...grid.children].some((c, i) => c.id !== want[i])) grid.append(...want.map((id) => cards.get(id)))
    for (const b of chips.children) b.setAttribute('aria-pressed', String(b.dataset.group === state.group))
    qIn.value !== state.q && (qIn.value = state.q)
    qClear.hidden = !state.q
    sortSel.value = state.sort
    document.querySelector(`input[name="tone"][value="${state.tone}"]`).checked = true
    const total = cards.size
    count.textContent = shown === total ? `${total} wallpaper${total === 1 ? '' : 's'}` : `${shown} of ${total} wallpapers`
    empty.hidden = shown !== 0
    grid.hidden = shown === 0
    const n = (state.group !== 'all') + (state.tone !== 'all') + (state.sort !== 'group')
    badge.hidden = !n
    badge.textContent = n
    writeURL()
  }

  function clearFilters() { Object.assign(state, { q: '', group: 'all', tone: 'all', sort: 'group' }); applyFilter() }

  let deb
  qIn.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(() => { state.q = qIn.value; applyFilter() }, 150) })
  qIn.addEventListener('keydown', (e) => { if (e.key === 'Escape' && qIn.value) { qIn.value = ''; state.q = ''; applyFilter() } })
  qClear.addEventListener('click', () => { qIn.value = ''; state.q = ''; applyFilter(); qIn.focus() })
  sortSel.addEventListener('change', () => { state.sort = sortSel.value; applyFilter() })
  document.querySelectorAll('input[name="tone"]').forEach((r) => r.addEventListener('change', () => { state.tone = r.value; applyFilter() }))
  $('empty-clear').addEventListener('click', () => { clearFilters(); qIn.focus() })
  toggle.addEventListener('click', () => { const o = filtersEl.classList.toggle('open'); toggle.setAttribute('aria-expanded', String(o)) })

  function highlight() {
    const id = decodeURIComponent(location.hash.slice(1))
    document.querySelectorAll('.card.target').forEach((c) => c.classList.remove('target'))
    const card = id && cards.get(id)
    if (!card) return
    if (card.hidden) clearFilters()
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
    const gl = new Map(catalog.groups.map((g) => [g.id, g.label]))
    for (const w of catalog.wallpapers) {
      const c = makeCard(w)
      c._w = w
      cards.set(w.id, c)
      hay.set(w.id, norm([w.title, w.blurb, w.id, gl.get(w.group) || w.group].join(' ')))
    }
    order = catalog.wallpapers.map((w) => w.id)
    syncPauseBtn()
    grid.setAttribute('aria-busy', 'false')
    if (!cards.size) { grid.replaceChildren(el('p', { className: 'status', textContent: 'No wallpapers yet.' })); return }
    grid.replaceChildren(...cards.values())
    renderChips()
    readURL()
    if (state.group !== 'all' || state.tone !== 'all' || state.sort !== 'group') { filtersEl.classList.add('open'); toggle.setAttribute('aria-expanded', 'true') }
    applyFilter()
    highlight()
    window.addEventListener('hashchange', highlight)
  }
  init()
})()
