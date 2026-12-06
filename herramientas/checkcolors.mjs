// usage: node checkcolors.mjs <meta.json>  -> prints blocking color problems (lines starting "Desktop won't paint"), or OK
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
const here = dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const { makeColors } = await import(pathToFileURL(join(here, 'make-colors.js')).href)
const meta = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const mode = meta.window
const r = makeColors({ label: meta.title, only: mode, roles: meta.roles, [mode]: { gray: { anchors: meta.anchors } } })
const blocking = r.problems.filter(l => l.startsWith("Desktop won't paint"))
console.log(blocking.length ? blocking.join('\n') : `OK (${r.problems.length} minor notes, all still paint)`)
