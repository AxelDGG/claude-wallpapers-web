#!/usr/bin/env node
// Builds the static site into public/. Zero dependencies, Node >= 22.
//   node scripts/build.mjs
// Env overrides (for testing): WALLPAPERS_DIR, GROUPS_FILE.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const wallpapersDir = resolve(process.env.WALLPAPERS_DIR || join(root, 'wallpapers'))
const groupsFile = resolve(process.env.GROUPS_FILE || join(root, 'groups.json'))
const siteDir = join(root, 'site')
const outDir = join(root, 'public')

const MAX_CHARS = 120000
// Same rule as the plugin: lowercase letters/digits/dashes, no leading/trailing dash, max 64 chars.
const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/
// Ids that would collide with element ids of the gallery page (cards use the wallpaper id as DOM id).
const RESERVED_IDS = new Set(['install', 'gallery', 'grid', 'count', 'chips', 'status', 'install-h', 'gallery-h'])
const HEX_RE = /^#[0-9a-fA-F]{3,8}$/
const ANCHORS = ['surface-0', 'surface-1', 'surface-2', 'surface-3', 'text-primary', 'text-secondary', 'text-muted']
const ROLES = ['accent', 'danger', 'success', 'warning', 'pro']
// Compared against the lowercased scene, like the plugin does.
const FORBIDDEN = [['<?', '"<?" (XML/PI)'], ['href', '"href"'], ['data:', '"data:"'], ['<image', '<image>'], ['foreignobject', 'foreignObject'],
  ['\\', 'backslash'], ['<script', '<script>'], ['<!doctype', 'DOCTYPE'], ['<![cdata[', 'CDATA'], ['<!entity', 'ENTITY'], ['feimage', 'feImage'],
  ['@import', '@import'], ['@font-face', '@font-face']]
const NAMED_ENTITIES = new Set(['amp', 'lt', 'gt', 'quot', 'apos'])

// Engine ("Backdrop") rules beyond the plugin's word list. Returns a list of problems.
function engineProblems(svg) {
  const out = []
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(svg)) out.push('contains control characters')
  for (const m of svg.matchAll(/&([^;\s<>&]*);?/g)) {
    if (!NAMED_ENTITIES.has(m[1]) || !m[0].endsWith(';')) { out.push(`character reference "${m[0]}" is not allowed (only &amp; &lt; &gt; &quot; &apos;)`); break }
  }
  for (const m of svg.matchAll(/url\(\s*(['"]?)\s*([^)'"]*)/gi)) {
    if (!m[2].startsWith('#')) { out.push(`url(${m[2]}) must be a #fragment reference`); break }
  }
  if (/\son[a-z]+\s*=/i.test(svg)) out.push('contains an on*= event-handler attribute')
  // Tokenize tags: attributes need a quoted value free of < and >, and <style> may only hold text.
  let i = 0
  while ((i = svg.indexOf('<', i)) !== -1) {
    if (svg.startsWith('<!--', i)) { const e = svg.indexOf('-->', i + 4); if (e < 0) { out.push('unterminated comment'); break } i = e + 3; continue }
    const m = /^<\/?([a-zA-Z][\w:.-]*)/.exec(svg.slice(i, i + 80))
    if (!m) { out.push(`stray "<" near "${svg.slice(i, i + 20)}"`); break }
    const closing = svg[i + 1] === '/'
    let j = i + m[0].length
    let selfClose = false
    for (;;) {
      while (/\s/.test(svg[j] ?? '')) j++
      if (j >= svg.length) { out.push(`unterminated tag <${m[1]}>`); return out }
      if (svg[j] === '>') { j++; break }
      if (svg[j] === '/' && svg[j + 1] === '>') { selfClose = true; j += 2; break }
      const a = /^[^\s=/>"'<]+/.exec(svg.slice(j, j + 200))
      if (!a || closing) { out.push(`malformed attribute in <${m[1]}> near "${svg.slice(j, j + 20)}"`); return out }
      j += a[0].length
      while (/\s/.test(svg[j] ?? '')) j++
      if (svg[j] !== '=') { out.push(`attribute "${a[0]}" in <${m[1]}> has no value`); return out }
      j++
      while (/\s/.test(svg[j] ?? '')) j++
      const q = svg[j]
      if (q !== '"' && q !== "'") { out.push(`attribute "${a[0]}" in <${m[1]}> is not quoted`); return out }
      const e = svg.indexOf(q, j + 1)
      if (e < 0) { out.push(`attribute "${a[0]}" in <${m[1]}> is unterminated`); return out }
      if (/[<>]/.test(svg.slice(j + 1, e))) { out.push(`attribute "${a[0]}" in <${m[1]}> contains < or >`); return out }
      j = e + 1
    }
    i = j
    if (!closing && !selfClose && m[1].toLowerCase() === 'style') {
      const end = svg.slice(i).search(/<\/style\s*>/i)
      if (end < 0) { out.push('unterminated <style>'); break }
      if (svg.slice(i, i + end).includes('<')) out.push('<style> must contain only text, no elements')
      i += end
    }
  }
  return out
}

const { makeColors } = await import(pathToFileURL(join(root, 'tools', 'make-colors.js')).href)

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''))
const isStr = (v) => typeof v === 'string' && v.trim() !== ''
const fatal = (msg) => { console.error(`build: ${msg}`); process.exit(1) }

if (!existsSync(groupsFile)) fatal(`groups file not found: ${groupsFile}`)
let groups
try { groups = readJson(groupsFile) } catch (e) { fatal(`cannot parse ${groupsFile}: ${e.message}`) }
if (!Array.isArray(groups) || !groups.every((g) => g && isStr(g.id) && isStr(g.label))) fatal('groups.json must be [{ id, label }, ...]')
const groupIds = new Set(groups.map((g) => g.id))

if (!existsSync(wallpapersDir)) fatal(`wallpapers folder not found: ${wallpapersDir}`)
const folders = readdirSync(wallpapersDir).filter((n) => statSync(join(wallpapersDir, n)).isDirectory()).sort()

const errors = []
const scenes = []

for (const folder of folders) {
  const errs = []
  const err = (m) => errs.push(m)
  const dir = join(wallpapersDir, folder)
  let meta = null
  let svg = null
  try { meta = readJson(join(dir, 'meta.json')) } catch (e) { err(`meta.json: ${e.code === 'ENOENT' ? 'missing' : e.message}`) }
  try { svg = readFileSync(join(dir, 'scene.svg'), 'utf8') } catch (e) { err(`scene.svg: ${e.code === 'ENOENT' ? 'missing' : e.message}`) }

  if (!ID_RE.test(folder)) err(`folder name "${folder}" must be lowercase letters, digits and dashes (no leading/trailing dash, max 64 chars)`)
  if (RESERVED_IDS.has(folder)) err(`id "${folder}" is reserved (collides with a page element)`)
  if (meta) {
    if (meta.id !== folder) err(`meta.id "${meta.id}" must equal folder name "${folder}"`)
    if (!groupIds.has(meta.group)) err(`group "${meta.group}" is not in groups.json`)
    for (const k of ['title', 'blurb']) if (!isStr(meta[k])) err(`meta.${k} must be a non-empty string`)
    if (meta.window !== 'light' && meta.window !== 'dark') err('meta.window must be "light" or "dark"')
    const g = meta.glass
    if (!g || typeof g !== 'object') err('meta.glass is required ({ blur, tint, opacity })')
    else {
      for (const k of ['blur', 'opacity']) if (typeof g[k] !== 'number' || !Number.isFinite(g[k])) err(`meta.glass.${k} must be a finite number`)
      if (typeof g.tint !== 'string' || !HEX_RE.test(g.tint)) err('meta.glass.tint must be a #hex color')
    }
    if (!meta.anchors || typeof meta.anchors !== 'object') err('meta.anchors is required')
    else for (const k of ANCHORS) if (!HEX_RE.test(meta.anchors[k] ?? '')) err(`meta.anchors["${k}"] must be a #hex color`)
    if (!meta.roles || typeof meta.roles !== 'object') err('meta.roles is required')
    else for (const k of ROLES) if (!HEX_RE.test(meta.roles[k] ?? '')) err(`meta.roles.${k} must be a #hex color`)
  }
  if (svg !== null) {
    if (!svg.startsWith('<svg')) err('scene.svg must start with "<svg"')
    if (!svg.trimEnd().toLowerCase().endsWith('</svg>')) err('scene.svg must end with "</svg>"')
    const lower = svg.toLowerCase()
    for (const [needle, label] of FORBIDDEN) if (lower.includes(needle)) err(`scene.svg contains forbidden ${label}`)
    for (const p of engineProblems(svg)) err(`scene.svg ${p}`)
    if (svg.length > MAX_CHARS) err(`scene.svg is ${svg.length} chars (max ${MAX_CHARS})`)
  }
  if (meta && errs.length === 0) {
    try {
      const mode = meta.window
      const r = makeColors({ label: meta.title, only: mode, roles: meta.roles, [mode]: { gray: { anchors: meta.anchors } } })
      for (const p of r.problems.filter((l) => l.startsWith("Desktop won't paint"))) err(`colors: ${p}`)
    } catch (e) { err(`colors: makeColors threw: ${e.message}`) }
  }

  if (errs.length) errors.push({ folder, errs })
  else scenes.push({ meta, svg })
}

if (errors.length) {
  console.error(`\nbuild failed: ${errors.length} of ${folders.length} scene(s) invalid\n`)
  for (const { folder, errs } of errors) {
    console.error(`  ✗ ${folder}`)
    for (const m of errs) console.error(`      - ${m}`)
  }
  console.error('')
  process.exit(1)
}

const dupes = scenes.map((s) => s.meta.id).filter((id, i, a) => a.indexOf(id) !== i)
if (dupes.length) fatal(`duplicate ids: ${dupes.join(', ')}`)

const groupOrder = new Map(groups.map((g, i) => [g.id, i]))
scenes.sort((a, b) => groupOrder.get(a.meta.group) - groupOrder.get(b.meta.group) || a.meta.id.localeCompare(b.meta.id))
const usedGroups = groups.filter((g) => scenes.some((s) => s.meta.group === g.id))

rmSync(outDir, { recursive: true, force: true })
mkdirSync(join(outDir, 'wallpapers'), { recursive: true })

const wallpapers = scenes.map(({ meta, svg }) => {
  writeFileSync(join(outDir, 'wallpapers', `${meta.id}.svg`), svg)
  return {
    id: meta.id, group: meta.group, title: meta.title, blurb: meta.blurb, window: meta.window,
    glass: meta.glass, anchors: meta.anchors, roles: meta.roles,
    file: `wallpapers/${meta.id}.svg`, chars: svg.length,
    sha256: createHash('sha256').update(svg, 'utf8').digest('hex'),
  }
})

const catalog = { version: 1, updated: new Date().toISOString(), groups: usedGroups.map(({ id, label }) => ({ id, label })), wallpapers }
writeFileSync(join(outDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n')

if (existsSync(siteDir)) cpSync(siteDir, outDir, { recursive: true })

console.log(`built ${wallpapers.length} wallpaper(s) in ${usedGroups.length} group(s) -> ${outDir}`)
