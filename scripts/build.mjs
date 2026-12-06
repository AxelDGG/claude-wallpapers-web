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
const ID_RE = /^[a-z0-9-]+$/
const ANCHORS = ['surface-0', 'surface-1', 'surface-2', 'surface-3', 'text-primary', 'text-secondary', 'text-muted']
const ROLES = ['accent', 'danger', 'success', 'warning', 'pro']
const FORBIDDEN = [['<?', '"<?" (XML/PI)'], ['href', '"href"'], ['data:', '"data:"'], ['<image', '<image>'], ['foreignObject', 'foreignObject'], ['\\', 'backslash']]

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

  if (!ID_RE.test(folder)) err(`folder name "${folder}" must match ${ID_RE}`)
  if (meta) {
    if (meta.id !== folder) err(`meta.id "${meta.id}" must equal folder name "${folder}"`)
    if (!groupIds.has(meta.group)) err(`group "${meta.group}" is not in groups.json`)
    for (const k of ['title', 'blurb']) if (!isStr(meta[k])) err(`meta.${k} must be a non-empty string`)
    if (meta.window !== 'light' && meta.window !== 'dark') err('meta.window must be "light" or "dark"')
    const g = meta.glass
    if (!g || typeof g !== 'object') err('meta.glass is required ({ blur, tint, opacity })')
    else for (const k of ['blur', 'tint', 'opacity']) if (g[k] === undefined || g[k] === null || g[k] === '') err(`meta.glass.${k} is required`)
    if (!meta.anchors || typeof meta.anchors !== 'object') err('meta.anchors is required')
    else for (const k of ANCHORS) if (!isStr(meta.anchors[k])) err(`meta.anchors["${k}"] is required`)
    if (!meta.roles || typeof meta.roles !== 'object') err('meta.roles is required')
    else for (const k of ROLES) if (!isStr(meta.roles[k])) err(`meta.roles.${k} is required`)
  }
  if (svg !== null) {
    if (!svg.startsWith('<svg')) err('scene.svg must start with "<svg"')
    for (const [needle, label] of FORBIDDEN) if (svg.includes(needle)) err(`scene.svg contains forbidden ${label}`)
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
