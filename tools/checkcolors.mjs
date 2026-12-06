// usage: node tools/checkcolors.mjs <path/to/meta.json>
// Reads a wallpaper meta.json (window, anchors, roles, title) and prints the blocking color problems
// (lines starting "Desktop won't paint"), or OK. Exit code 1 when blocking.
import { readFileSync } from 'node:fs'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
const here = dirname(fileURLToPath(import.meta.url))
const file = process.argv[2]
if (!file) { console.error('usage: node tools/checkcolors.mjs <meta.json>'); process.exit(2) }
const { makeColors } = await import(pathToFileURL(join(here, 'make-colors.js')).href)
const meta = JSON.parse(readFileSync(file, 'utf8'))
const mode = meta.window
if (mode !== 'light' && mode !== 'dark') { console.error('meta.window must be "light" or "dark"'); process.exit(2) }
const r = makeColors({ label: meta.title ?? meta.id, only: mode, roles: meta.roles, [mode]: { gray: { anchors: meta.anchors } } })
const blocking = r.problems.filter(l => l.startsWith("Desktop won't paint"))
console.log(blocking.length ? blocking.join('\n') : `OK (${r.problems.length} minor notes, all still paint)`)
if (blocking.length) process.exit(1)
