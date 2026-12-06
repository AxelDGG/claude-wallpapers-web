// Imports the animated SVG wallpapers from an installed "paisajes" mod into wallpapers/.
//
// Usage:
//   node scripts/import-from-mod.mjs <modDir> [--sky <file>] [--keep-text]
//
//   <modDir>     the installed mod folder (required), e.g. the paisajes-anime mod
//   --sky <file> source of the "sky" example scene: a file exporting EJEMPLO (template
//                literal, e.g. the old claude-wallpapers hooks/scenes/ejemplo.ts) or SKY
//                (string literal or template literal). Optional; defaults to
//                <modDir>/hooks/scenes/sky.ts.
//   --keep-text  keep the existing title and blurb of each wallpapers/<id>/meta.json
//                (e.g. the English translations) instead of taking them from the mod.
//                Without it, a re-import OVERWRITES all titles and blurbs with the
//                mod's original Spanish texts. Group labels always come from this script.
//
// Reads (never writes to <modDir>):
//   hooks/lote.ts                 LOTE array (JSON with "svg": S_IDENT references)
//   hooks/scenes/lote/*.ts        export const S_IDENT = "<json string>"
//   hooks/scenes/cumulo.ts        export const CUMULO = "<json string>"
//   hooks/scenes/frieren.ts       export const FRIEREN = "<json string>"
//   hooks/register.tsx            PROPIAS array (metadata of cumulo + frieren)
// The "sky" metadata is hard-coded below.
//
// Writes wallpapers/<id>/scene.svg + meta.json and groups.json. Re-runnable: overwrites.
// Scenes failing validation are skipped and reported; exit code 1 if any failed.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WALL_DIR = path.join(REPO, 'wallpapers')

const GROUPS = [
  { id: 'originals', label: 'Originals' },
  { id: 'shadow', label: 'Shadow Garden' },
  { id: 'boticaria', label: 'The Apothecary Diaries' },
  { id: 'rezero', label: 'Re:Zero' },
  { id: 'frieren', label: 'Frieren' },
  { id: 'konosuba', label: 'Konosuba' },
  { id: 'mushoku', label: 'Mushoku Tensei' },
  { id: 'minecraft', label: 'Minecraft' },
]
const GROUP_IDS = new Set(GROUPS.map(g => g.id))

const FORBIDDEN = ['<?', 'href', 'data:', '<image', 'foreignObject', '\\']
const MAX_LEN = 120000

const die = msg => {
  console.error(`error: ${msg}`)
  process.exit(2)
}

const USAGE = 'usage: node scripts/import-from-mod.mjs <modDir> [--sky <file>]'
const args = process.argv.slice(2)
let modDir = null
let skyFile = null
let keepText = false
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--keep-text') {
    keepText = true
  } else if (a === '--sky') {
    skyFile = args[++i]
    if (!skyFile) die(`--sky needs a file path\n${USAGE}`)
  } else if (a.startsWith('--')) {
    die(`unknown option ${a}\n${USAGE}`)
  } else if (modDir === null) {
    modDir = a
  } else {
    die(`unexpected argument ${a}\n${USAGE}`)
  }
}
if (!modDir) die(`missing <modDir>\n${USAGE}`)
const MOD = path.resolve(modDir)
if (!fs.existsSync(path.join(MOD, 'hooks', 'lote.ts'))) die(`no hooks/lote.ts under ${MOD}\n${USAGE}`)

const read = p => fs.readFileSync(p, 'utf8')

// Map of `export const NAME = "<json string>"` in a TS file -> decoded string.
function stringExports(text) {
  const out = new Map()
  const re = /export const (\w+) = ("(?:[^"\\\n]|\\.)*")/g
  let m
  while ((m = re.exec(text))) out.set(m[1], JSON.parse(m[2]))
  return out
}

// ---- SVG sources -----------------------------------------------------------
const svgByIdent = new Map()
const loteDir = path.join(MOD, 'hooks', 'scenes', 'lote')
for (const f of fs.readdirSync(loteDir).filter(f => f.endsWith('.ts'))) {
  for (const [k, v] of stringExports(read(path.join(loteDir, f)))) svgByIdent.set(k, v)
}
for (const f of ['cumulo.ts', 'frieren.ts']) {
  for (const [k, v] of stringExports(read(path.join(MOD, 'hooks', 'scenes', f)))) svgByIdent.set(k, v)
}

// ---- LOTE -------------------------------------------------------------------
function loteEntries() {
  const text = read(path.join(MOD, 'hooks', 'lote.ts'))
  const start = text.indexOf('export const LOTE')
  if (start < 0) die('LOTE not found in hooks/lote.ts')
  const eq = text.indexOf('= [', start)
  if (eq < 0) die('LOTE array literal not found')
  const open = eq + 2
  const close = text.lastIndexOf(']')
  const body = text
    .slice(open, close + 1)
    .replace(/"svg":\s*(S_\w+)/g, '"svg": "@@$1"')
  const arr = JSON.parse(body)
  return arr.map(e => ({ ...e, _svgRef: e.svg.replace(/^@@/, '') }))
}

// ---- PROPIAS (cumulo, frieren) from register.tsx ----------------------------
function propiasEntries() {
  const text = read(path.join(MOD, 'hooks', 'register.tsx'))
  const start = text.indexOf('const PROPIAS')
  if (start < 0) die('PROPIAS not found in hooks/register.tsx')
  const eq = text.indexOf('= [', start)
  if (eq < 0) die('PROPIAS array literal not found')
  const open = eq + 2
  const close = text.indexOf('\n]', open) + 2
  let s = text.slice(open, close)
  s = s
    .replace(/\/\/[^\n]*$/gm, '') // line comments
    .replace(/'([^'"\n]*)'/g, '"$1"') // single -> double quoted strings
    .replace(/svg:\s*(\w+)/g, '"svg": "@@$1"') // svg: CUMULO -> reference
    .replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":') // bare keys -> quoted
    .replace(/,(\s*[}\]])/g, '$1') // trailing commas
  const arr = JSON.parse(s)
  return arr.map(e => ({ ...e, _svgRef: e.svg.replace(/^@@/, '') }))
}

// ---- sky (example scene) ----------------------------------------------------
// Reads the sky SVG from --sky <file> (EJEMPLO template or SKY string), else from
// <modDir>/hooks/scenes/sky.ts (SKY string).
function skySvg() {
  const file = skyFile ? path.resolve(skyFile) : path.join(MOD, 'hooks', 'scenes', 'sky.ts')
  if (!fs.existsSync(file)) die(`sky scene file not found: ${file}\n${USAGE}`)
  const text = read(file)

  const tpl = text.match(/export const (?:EJEMPLO|SKY) = `([\s\S]*?)`/)
  if (tpl) return tpl[1].replace(/\\`/g, '`').replace(/\\\$/g, '$').replace(/\\\\/g, '\\')

  const v = stringExports(text).get('SKY') ?? stringExports(text).get('EJEMPLO')
  if (v !== undefined) return v
  die(`no EJEMPLO or SKY export in ${file}\n${USAGE}`)
}

const SKY_META = {
  id: 'sky',
  group: 'originals',
  title: 'Sky',
  blurb: 'A clear sky over green hills; clouds drift slowly, the sun breathes and the grass sways.',
  window: 'light',
  glass: { blur: 18, tint: '#eaf2fc', opacity: 0.5 },
  anchors: {
    'surface-0': '#e6effa',
    'surface-1': '#eff5fc',
    'surface-2': '#f7fafe',
    'surface-3': '#f7fafe',
    'text-primary': '#0e1d3b',
    'text-secondary': '#2a3c60',
    'text-muted': '#475878',
  },
  roles: { accent: '#1858c8', danger: '#c0392b', success: '#3d8a34', warning: '#b7791f', pro: '#6a52c4' },
}

// ---- assemble ---------------------------------------------------------------
const sources = []
for (const e of [...propiasEntries(), ...loteEntries()]) {
  const svg = svgByIdent.get(e._svgRef)
  const { _svgRef, anime, ...rest } = e
  sources.push({
    id: rest.id,
    group: anime,
    title: rest.title,
    blurb: rest.blurb,
    window: rest.window,
    glass: rest.glass,
    anchors: rest.anchors,
    roles: rest.roles,
    svg: svg ?? null,
    svgRef: _svgRef,
  })
}
sources.push({ ...SKY_META, svg: skySvg(), svgRef: 'EJEMPLO' })

// ---- validation -------------------------------------------------------------
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)

function validate(s) {
  const problems = []
  if (typeof s.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(s.id)) problems.push(`bad id ${JSON.stringify(s.id)}`)
  if (!GROUP_IDS.has(s.group)) problems.push(`unknown group ${JSON.stringify(s.group)}`)
  if (typeof s.title !== 'string' || !s.title) problems.push('missing title')
  if (typeof s.blurb !== 'string' || !s.blurb) problems.push('missing blurb')
  if (s.window !== 'light' && s.window !== 'dark') problems.push(`bad window ${JSON.stringify(s.window)}`)
  if (!isObj(s.glass) || typeof s.glass.blur !== 'number' || typeof s.glass.tint !== 'string' || typeof s.glass.opacity !== 'number')
    problems.push('bad glass')
  if (!isObj(s.anchors) || typeof s.anchors['surface-0'] !== 'string' || typeof s.anchors['text-primary'] !== 'string')
    problems.push('bad anchors')
  if (!isObj(s.roles)) problems.push('bad roles')
  if (typeof s.svg !== 'string') {
    problems.push(`svg source not found (${s.svgRef})`)
  } else {
    if (!s.svg.startsWith('<svg')) problems.push('svg does not start with "<svg"')
    for (const f of FORBIDDEN) if (s.svg.includes(f)) problems.push(`svg contains forbidden ${JSON.stringify(f)}`)
    if (s.svg.length > MAX_LEN) problems.push(`svg too long (${s.svg.length} > ${MAX_LEN})`)
  }
  return problems
}

// ---- write ------------------------------------------------------------------
const seen = new Set()
const written = []
const failed = []

fs.mkdirSync(WALL_DIR, { recursive: true })
for (const s of sources) {
  const problems = []
  if (seen.has(s.id)) problems.push(`duplicate id ${s.id}`)
  problems.push(...validate(s))
  seen.add(s.id)
  if (problems.length) {
    failed.push({ id: s.id, problems })
    continue
  }
  const dir = path.join(WALL_DIR, s.id)
  fs.mkdirSync(dir, { recursive: true })
  // --keep-text: reuse the title/blurb already in meta.json, if there is one.
  let { title, blurb } = s
  const metaPath = path.join(dir, 'meta.json')
  if (keepText && fs.existsSync(metaPath)) {
    const old = JSON.parse(read(metaPath))
    if (typeof old.title === 'string' && old.title) title = old.title
    if (typeof old.blurb === 'string' && old.blurb) blurb = old.blurb
  }
  const meta = {
    id: s.id,
    group: s.group,
    title,
    blurb,
    window: s.window,
    glass: s.glass,
    anchors: s.anchors,
    roles: s.roles,
  }
  fs.writeFileSync(path.join(dir, 'scene.svg'), s.svg, 'utf8')
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8')
  written.push(s)
}

fs.writeFileSync(path.join(REPO, 'groups.json'), JSON.stringify(GROUPS, null, 2) + '\n', 'utf8')

// ---- summary ----------------------------------------------------------------
console.log(`Imported from ${MOD}`)
console.log(`Scenes written: ${written.length} of ${sources.length}`)
console.log('Per group:')
for (const g of GROUPS) {
  const n = written.filter(s => s.group === g.id).length
  console.log(`  ${g.id.padEnd(10)} ${String(n).padStart(3)}  (${g.label})`)
}
if (failed.length) {
  console.log(`Failed validation: ${failed.length}`)
  for (const f of failed) console.log(`  ${f.id}: ${f.problems.join('; ')}`)
  process.exit(1)
}
console.log('All scenes valid. groups.json written.')
