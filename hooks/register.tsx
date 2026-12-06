import type { EngineInterface, Register, ThemeBackdropGlass, ThemeColors } from 'claude-code'

import type { Tab } from '../types'
import { makeColors } from './make-colors.js'
import { SKY } from './scenes/sky'

// ---------------------------------------------------------------------------
// Constants

const PLUGIN = 'wallpapers-for-claude'
/** Where the wallpapers live. `/wallpaper source <url>` overrides it, for testing against a local server. */
const SITE = 'https://claude-wallpapers.vercel.app'
const COMMAND = 'wallpaper'
const PANE = 'wallpapers'
const DEFAULT = 'sky'
const SYNC_MS = 4000
const CATALOG_TTL_MS = 10 * 60 * 1000
/** How long a failed catalog fetch is remembered before the site is asked again. */
const FAILURE_MEMORY_MS = 30 * 1000
const FETCH_TIMEOUT_MS = 20_000
/** Scene rules shared with the website. The app's hard limit is 131,072 characters. */
const MAX_CHARS = 120_000
const FORBIDDEN = ['<?', 'href', 'data:', '<image', 'foreignobject', '\\'] as const

/** $.store keys (kept across sessions). */
const STORE = {
  global: 'wallpaper',
  scope: 'scope',
  installed: 'installed',
  catalog: 'catalog',
  source: 'source',
} as const

/** Where a pick lands: every chat, or this one alone. */
type Scope = 'global' | 'chat'

type Anchors = { 'surface-0': string; 'text-primary': string } & Partial<
  Record<'surface-1' | 'surface-2' | 'surface-3' | 'text-secondary' | 'text-muted', string>
>
type Roles = Partial<Record<'accent' | 'danger' | 'success' | 'warning' | 'pro', string>>

/** One wallpaper's description: a catalog entry, an installed one, or the built-in sky. */
type Wallpaper = {
  id: string
  group: string
  title: string
  blurb: string
  window: 'light' | 'dark'
  glass: ThemeBackdropGlass
  anchors: Anchors
  roles: Roles
  file?: string
  chars?: number
  sha256?: string
}

type Catalog = { groups: { id: string; label: string }[]; wallpapers: Wallpaper[] }

const BUILT_IN: Wallpaper = {
  id: DEFAULT,
  group: 'built-in',
  title: 'Sky',
  blurb: 'A clear sky over green hills: clouds drift slowly, the sun breathes and the grass sways.',
  glass: { blur: 18, tint: '#eaf2fc', opacity: 0.5 },
  window: 'light',
  anchors: {
    'surface-0': '#e6effa', 'surface-1': '#eff5fc', 'surface-2': '#f7fafe', 'surface-3': '#f7fafe',
    'text-primary': '#0e1d3b', 'text-secondary': '#2a3c60', 'text-muted': '#475878',
  },
  roles: { accent: '#1858c8', danger: '#c0392b', success: '#3d8a34', warning: '#b7791f', pro: '#6a52c4' },
}

// ---------------------------------------------------------------------------
// Checking what comes from the network or from older versions' storage

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const HEX = /^#[0-9a-fA-F]{3,8}$/
const ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/

/** The id as a safe file name, or undefined when it holds anything but `[a-z0-9-]`. */
export function cleanId(raw: string): string | undefined {
  const id = raw.trim().toLowerCase()

  return ID.test(id) ? id : undefined
}

function hexes<K extends string>(value: unknown, keys: readonly K[]): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {}

  if (isRecord(value)) {
    for (const key of keys) {
      const color = value[key]

      if (typeof color === 'string' && HEX.test(color)) {
        out[key] = color
      }
    }
  }

  return out
}

/** A wallpaper description from untrusted JSON, or undefined when it isn't one. */
function asWallpaper(value: unknown): Wallpaper | undefined {
  if (!isRecord(value) || typeof value.id !== 'string') {
    return undefined
  }
  const id = cleanId(value.id)
  const anchors = hexes(value.anchors, ['surface-0', 'surface-1', 'surface-2', 'surface-3', 'text-primary', 'text-secondary', 'text-muted'] as const)
  const surface0 = anchors['surface-0']
  const textPrimary = anchors['text-primary']

  if (id === undefined || id !== value.id || surface0 === undefined || textPrimary === undefined) {
    return undefined
  }
  const glassIn = isRecord(value.glass) ? value.glass : {}
  const glass: ThemeBackdropGlass = {}

  if (typeof glassIn.blur === 'number' && Number.isFinite(glassIn.blur)) {
    glass.blur = glassIn.blur
  }
  if (typeof glassIn.opacity === 'number' && Number.isFinite(glassIn.opacity)) {
    glass.opacity = glassIn.opacity
  }
  if (typeof glassIn.tint === 'string' && HEX.test(glassIn.tint)) {
    glass.tint = glassIn.tint
  }

  return {
    id,
    group: typeof value.group === 'string' ? value.group : '',
    title: typeof value.title === 'string' && value.title.trim() !== '' ? value.title : id,
    blurb: typeof value.blurb === 'string' ? value.blurb : '',
    window: value.window === 'dark' ? 'dark' : 'light',
    glass,
    anchors: { ...anchors, 'surface-0': surface0, 'text-primary': textPrimary },
    roles: hexes(value.roles, ['accent', 'danger', 'success', 'warning', 'pro'] as const),
    ...(typeof value.file === 'string' ? { file: value.file } : {}),
    ...(typeof value.chars === 'number' ? { chars: value.chars } : {}),
    ...(typeof value.sha256 === 'string' ? { sha256: value.sha256.toLowerCase() } : {}),
  }
}

function asCatalog(value: unknown): Catalog | undefined {
  if (!isRecord(value) || !Array.isArray(value.wallpapers)) {
    return undefined
  }
  const groups = Array.isArray(value.groups)
    ? value.groups.flatMap(group =>
        isRecord(group) && typeof group.id === 'string'
          ? [{ id: group.id, label: typeof group.label === 'string' ? group.label : group.id }]
          : [],
      )
    : []
  const seen = new Set<string>()
  const wallpapers = value.wallpapers.flatMap(entry => {
    const wallpaper = asWallpaper(entry)

    if (wallpaper === undefined || wallpaper.id === DEFAULT || seen.has(wallpaper.id)) {
      return []
    }
    seen.add(wallpaper.id)

    return [wallpaper]
  })

  return { groups, wallpapers }
}

/** What's wrong with a scene file, or undefined when it keeps the rules. */
export function svgProblem(text: string): string | undefined {
  if (!text.startsWith('<svg')) {
    return "it doesn't start with <svg"
  }
  if (text.length > MAX_CHARS) {
    return `it is ${text.length.toLocaleString('en-US')} characters, over the ${MAX_CHARS.toLocaleString('en-US')} limit`
  }
  const lower = text.toLowerCase()
  const bad = FORBIDDEN.find(word => lower.includes(word))

  if (bad !== undefined) {
    return `it contains "${bad}", which wallpapers may not use`
  }
  if (!/<\/svg>\s*$/.test(text)) {
    return "it doesn't end with </svg>"
  }

  return backdropProblem(text)
}

/** Words the engine's Backdrop refuses (or that could hide what it refuses), compared lowercased. */
const ENGINE_FORBIDDEN = [
  'base64', 'feimage', '@font-face', '@import', 'image-set(', 'src(', 'cross-fade(',
  '<!doctype', '<!entity', '<![cdata[', '<script',
] as const

/**
 * The engine's own rules for a Backdrop's Svg, beyond the shared scene rules: a scene that
 * breaks one would install fine and then draw nothing. Stricter than the engine in places.
 */
function backdropProblem(text: string): string | undefined {
  const lower = text.toLowerCase()
  const bad = ENGINE_FORBIDDEN.find(word => lower.includes(word))

  if (bad !== undefined) {
    return `it contains "${bad}", which the app refuses in a wallpaper`
  }
  if (/url\(\s*(?!['"]?\s*#)/i.test(text)) {
    return 'it uses url() with something other than a local #fragment'
  }
  if (/&(?!(?:amp|lt|gt|quot|apos);)#?[a-z0-9]+;/i.test(text)) {
    return 'it uses a character reference other than &amp; &lt; &gt; &quot; &apos;'
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) {
    return 'it contains a control character'
  }
  if (/\son[a-z]+\s*=/i.test(text)) {
    return 'it has an event-handler attribute (on...=)'
  }
  const opens = text.match(/<style[\s>]/gi)?.length ?? 0
  const closes = text.match(/<\/style\s*>/gi)?.length ?? 0

  if (opens !== closes) {
    return 'it has a <style> with no end tag'
  }
  for (const [, body = ''] of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
    if (body.includes('<')) {
      return 'it has an element inside <style>'
    }
  }
  const outside = text.replace(/<style[^>]*>[\s\S]*?<\/style\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')

  for (const [, attrs = ''] of outside.matchAll(/<[a-zA-Z][\w:.-]*((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    for (const [, name = '', value] of attrs.replace(/\/\s*$/, '').matchAll(/([^\s=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)) {
      if (value === undefined) {
        return `it has an attribute with no value (${name})`
      }
      if (/[<>]/.test(value)) {
        return `its ${name} attribute holds < or >`
      }
    }
  }

  return undefined
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))

  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// ---------------------------------------------------------------------------
// Where things are kept

/** The site the gallery comes from: the override set with `/wallpaper source`, or SITE. */
async function siteOf($: EngineInterface): Promise<string> {
  const stored = await $.store.get(STORE.source)

  return typeof stored === 'string' && /^https?:\/\//.test(stored) ? stored : SITE
}

/** The folder installed wallpapers are written to: the plugin's data folder, kept across updates. */
async function dataDir($: EngineInterface): Promise<string> {
  const dir = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA

  if (dir === undefined || dir === '') {
    throw new Error("the plugin's data folder isn't available")
  }

  return dir.replace(/[\\/]+$/, '')
}

async function fileOf($: EngineInterface, id: string): Promise<string> {
  return `${await dataDir($)}/${id}.svg`
}

/** The installed wallpapers, oldest first; whatever an older version stored is dropped. */
async function installedList($: EngineInterface): Promise<Wallpaper[]> {
  const stored = await $.store.get(STORE.installed)

  if (!Array.isArray(stored)) {
    return []
  }
  const seen = new Set<string>()

  return stored.flatMap(entry => {
    const wallpaper = asWallpaper(entry)

    if (wallpaper === undefined || wallpaper.id === DEFAULT || seen.has(wallpaper.id)) {
      return []
    }
    seen.add(wallpaper.id)

    return [wallpaper]
  })
}

async function saveInstalled($: EngineInterface, list: readonly Wallpaper[]): Promise<void> {
  await $.store.set(STORE.installed, list)
}

/** Every wallpaper this machine can show: the built-in sky, then the installed ones. */
async function all($: EngineInterface): Promise<Wallpaper[]> {
  return [BUILT_IN, ...(await installedList($))]
}

async function find($: EngineInterface, name: string): Promise<Wallpaper | undefined> {
  const key = name.trim().toLowerCase()

  return (await all($)).find(wallpaper => wallpaper.id === key || wallpaper.title.toLowerCase() === key)
}

/** Scene text read from disk, kept in memory for the backdrop and the thumbnails. */
const svgCache = new Map<string, string>()
const thumbCache = new Map<string, string>()
const lookCache = new Map<string, { theme: ThemeColors; problems: string[] }>()

function forget(id: string): void {
  svgCache.delete(id)
  thumbCache.delete(id)
  lookCache.delete(id)
}

async function svgOf($: EngineInterface, wallpaper: Wallpaper): Promise<string> {
  if (wallpaper.id === DEFAULT) {
    return SKY
  }
  let svg = svgCache.get(wallpaper.id)

  if (svg === undefined) {
    svg = (await $.fs.read(await fileOf($, wallpaper.id))).trim()
    const problem = svgProblem(svg)

    if (problem !== undefined) {
      throw new Error(`its file isn't a valid wallpaper (${problem})`)
    }
    svgCache.set(wallpaper.id, svg)
  }

  return svg
}

/** A wallpaper's picture for the panel, without its animation. */
async function thumbnail($: EngineInterface, wallpaper: Wallpaper): Promise<string | undefined> {
  let svg = thumbCache.get(wallpaper.id)

  if (svg === undefined) {
    const full = await svgOf($, wallpaper).catch(() => undefined)

    if (full === undefined) {
      return undefined
    }
    svg = full.replace(/<style[\s\S]*?<\/style>/g, '')
    thumbCache.set(wallpaper.id, svg)
  }

  return svg
}

/** The app colors of a wallpaper, worked out the first time it is shown. */
function lookOf(wallpaper: Wallpaper): { theme: ThemeColors; problems: string[] } {
  let look = lookCache.get(wallpaper.id)

  if (look === undefined) {
    look = makeColors({
      label: wallpaper.title,
      only: wallpaper.window,
      roles: wallpaper.roles,
      [wallpaper.window]: { gray: { anchors: wallpaper.anchors } },
    })
    lookCache.set(wallpaper.id, look)
  }

  return look
}

// ---------------------------------------------------------------------------
// The gallery

/** The last failed catalog fetch, kept a while so an offline panel doesn't wait on every redraw. */
let lastFailure: { site: string; at: number; error: Error } | undefined

/**
 * The site's catalog, cached in the store for ten minutes. When the site can't be reached,
 * the last catalog seen is used (`isStale`), and the failure is remembered for a short while
 * so redraws don't each wait on the network. `fresh` always asks the site and never falls back.
 * Throws an Error with a message for people.
 */
async function loadCatalog($: EngineInterface, fresh = false): Promise<{ catalog: Catalog; isStale: boolean }> {
  const site = await siteOf($)
  const now = await $.clock.now()
  const cached = await $.store.get(STORE.catalog)
  const kept = isRecord(cached) && cached.site === site && typeof cached.at === 'number' ? asCatalog(cached.data) : undefined
  const keptAt = isRecord(cached) && typeof cached.at === 'number' ? cached.at : 0

  if (!fresh && kept !== undefined && now - keptAt < CATALOG_TTL_MS) {
    return { catalog: kept, isStale: false }
  }
  if (!fresh && lastFailure !== undefined && lastFailure.site === site && now - lastFailure.at < FAILURE_MEMORY_MS) {
    if (kept !== undefined) {
      return { catalog: kept, isStale: true }
    }
    throw lastFailure.error
  }
  try {
    const catalog = await fetchCatalog($, site)

    lastFailure = undefined
    await $.store.set(STORE.catalog, { site, at: now, data: catalog })

    return { catalog, isStale: false }
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error))

    lastFailure = { site, at: now, error: failure }
    if (!fresh && kept !== undefined) {
      return { catalog: kept, isStale: true }
    }
    throw failure
  }
}

async function catalogOf($: EngineInterface, fresh = false): Promise<Catalog> {
  return (await loadCatalog($, fresh)).catalog
}

async function fetchCatalog($: EngineInterface, site: string): Promise<Catalog> {
  const url = `${site}/catalog.json`
  let response

  try {
    response = await $.http.fetch(url, { timeoutMs: FETCH_TIMEOUT_MS, headers: { accept: 'application/json' } })
  } catch (error) {
    throw new Error(`Couldn't reach the gallery at ${site} (${message(error)}). Check your connection and try again.`)
  }
  if (!response.ok) {
    throw new Error(`The gallery at ${site} answered ${response.status} for catalog.json. Try again later.`)
  }
  let parsed: unknown

  try {
    parsed = JSON.parse(response.text)
  } catch {
    throw new Error(`The gallery's catalog at ${url} isn't valid JSON.`)
  }
  const catalog = asCatalog(parsed)

  if (catalog === undefined) {
    throw new Error(`The gallery's catalog at ${url} isn't in the expected format.`)
  }

  return catalog
}

/** The scene file's URL: the entry's `file`, under the site, http or https only. */
function sceneUrl(site: string, wallpaper: Wallpaper): string {
  const file = wallpaper.file !== undefined && /^[A-Za-z0-9_./-]+\.svg$/.test(wallpaper.file) && !wallpaper.file.includes('..')
    ? wallpaper.file
    : `wallpapers/${wallpaper.id}.svg`

  return `${site}/${file.replace(/^\/+/, '')}`
}

/** Downloads and checks one wallpaper's scene. Throws an Error with a message for people. */
async function download($: EngineInterface, site: string, wallpaper: Wallpaper): Promise<string> {
  const url = sceneUrl(site, wallpaper)
  let response

  try {
    response = await $.http.fetch(url, { timeoutMs: FETCH_TIMEOUT_MS })
  } catch (error) {
    throw new Error(`Couldn't download "${wallpaper.id}" (${message(error)}). Check your connection and try again.`)
  }
  if (!response.ok) {
    throw new Error(`Couldn't download "${wallpaper.id}": the gallery answered ${response.status}.`)
  }
  const svg = response.text.replace(/^﻿/, '').trim()
  const problem = svgProblem(svg)

  if (problem !== undefined) {
    throw new Error(`"${wallpaper.id}" was not installed: its file isn't a valid wallpaper (${problem}).`)
  }
  if (wallpaper.sha256 !== undefined && wallpaper.sha256 !== '' && (await sha256Hex(response.text)) !== wallpaper.sha256) {
    throw new Error(`"${wallpaper.id}" was not installed: the file doesn't match the catalog's checksum. Try again in a few minutes.`)
  }

  return svg
}

/** Installs a wallpaper from the gallery and shows it. */
async function install($: EngineInterface, raw: string): Promise<string> {
  if (raw.trim() === '') {
    return `Usage: /${COMMAND} install <id>. Browse ids with /${COMMAND} (Gallery tab) or at ${await siteOf($)}.`
  }
  const id = cleanId(raw)

  if (id === undefined) {
    return `"${raw.trim()}" isn't a wallpaper id: ids use only a-z, 0-9 and "-".`
  }
  if (id === DEFAULT) {
    return `"${DEFAULT}" is built in. ${await pick($, DEFAULT)}`
  }
  try {
    const site = await siteOf($)
    const catalog = await catalogOf($)
    const entry = catalog.wallpapers.find(wallpaper => wallpaper.id === id)

    if (entry === undefined) {
      return `There's no wallpaper "${id}" in the gallery at ${site}.`
    }
    const svg = await download($, site, entry)

    await $.fs.write(await fileOf($, id), svg)
    forget(id)
    svgCache.set(id, svg)
    const list = (await installedList($)).filter(wallpaper => wallpaper.id !== id)
    await saveInstalled($, [...list, entry])
    $.ui.invalidate('ui.render')

    return `Installed ${entry.title}. ${await pick($, id)}`
  } catch (error) {
    return message(error)
  }
}

/** Removes an installed wallpaper; if it was showing, the sky takes its place. */
async function remove($: EngineInterface, raw: string): Promise<string> {
  const id = cleanId(raw)

  if (id === DEFAULT) {
    return `"${DEFAULT}" is built in and can't be removed.`
  }
  const list = await installedList($)
  const gone = list.find(wallpaper => wallpaper.id === id)

  if (id === undefined || gone === undefined) {
    return `"${raw.trim()}" isn't installed.\n${await listText($)}`
  }
  await saveInstalled($, list.filter(wallpaper => wallpaper.id !== id))
  forget(id)

  try {
    await $.fs.remove(await fileOf($, id))
  } catch {
    // Already gone: the entry was what mattered.
  }
  const lines = [`Removed ${gone.title}.`]

  if ((await $.store.get(STORE.global)) === id) {
    await $.store.set(STORE.global, DEFAULT)
  }
  const { value: own = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'own' })

  if (own === id) {
    await $.state.set({ plugin: 'wallpapers-for-claude', key: 'own' }, DEFAULT, { lasts: 'transcript' })
  }
  const { value: current = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'current' })

  if (current === id) {
    lines.push(await show($, DEFAULT))
  }
  $.ui.invalidate('ui.render')

  return lines.join(' ')
}

/** Downloads again every installed wallpaper whose file changed in the catalog. */
async function update($: EngineInterface): Promise<string> {
  const list = await installedList($)

  if (list.length === 0) {
    return `Nothing installed to update. Browse the gallery with /${COMMAND}.`
  }
  let catalog: Catalog

  try {
    catalog = await catalogOf($, true)
  } catch (error) {
    return message(error)
  }
  const site = await siteOf($)
  const lines: string[] = []
  const next: Wallpaper[] = []
  const { value: current = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'current' })
  let isCurrentChanged = false

  for (const mine of list) {
    const entry = catalog.wallpapers.find(wallpaper => wallpaper.id === mine.id)

    if (entry === undefined) {
      lines.push(`  ${mine.id}: no longer in the gallery (kept as is)`)
      next.push(mine)
      continue
    }
    if (entry.sha256 !== undefined && entry.sha256 === mine.sha256) {
      next.push(mine)
      continue
    }
    try {
      const svg = await download($, site, entry)

      await $.fs.write(await fileOf($, entry.id), svg)
      forget(entry.id)
      svgCache.set(entry.id, svg)
      next.push(entry)
      lines.push(`  ${entry.id}: updated`)
      isCurrentChanged ||= entry.id === current
    } catch (error) {
      next.push(mine)
      lines.push(`  ${mine.id}: ${message(error)}`)
    }
  }
  await saveInstalled($, next)

  if (isCurrentChanged) {
    await show($, current)
  }
  $.ui.invalidate('ui.render')

  return lines.length === 0 ? 'Every installed wallpaper is up to date.' : ['Update:', ...lines].join('\n')
}

// ---------------------------------------------------------------------------
// Showing one, here or everywhere

async function apply($: EngineInterface, wallpaper: Wallpaper): Promise<string> {
  const look = lookOf(wallpaper)
  const unpainted = look.problems.find(line => line.startsWith("Desktop won't paint"))

  if (unpainted !== undefined) {
    $.ui.log(`${PLUGIN}: ${wallpaper.id}: ${unpainted}`)
  }
  const set = await $.theme.set({
    backdrop: { scene: wallpaper.id, glass: wallpaper.glass },
    overrideColorScheme: wallpaper.window,
    colors: look.theme,
  })
  await $.state.set({ plugin: 'wallpapers-for-claude', key: 'current' }, wallpaper.id)

  return set.isDrawn
    ? `${wallpaper.title} applied.`
    : `${wallpaper.title} saved, but this window doesn't draw wallpapers (${set.reason}).`
}

/** What an id resolves to here: 'off', an installed id, or the sky for anything unknown. */
async function resolve($: EngineInterface, id: string): Promise<string> {
  return id === 'off' ? 'off' : ((await find($, id))?.id ?? DEFAULT)
}

/**
 * Shows the sky in place of a wallpaper that can't be shown, and moves the stored picks that
 * name it (this chat's own, the global one) to the sky too, so the sync doesn't retry it every
 * few seconds and the person is told once.
 */
async function fallBack($: EngineInterface, wallpaper: Wallpaper, reason: string, isToasted: boolean): Promise<string> {
  const { value: own = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'own' })

  if (own === wallpaper.id) {
    await $.state.set({ plugin: 'wallpapers-for-claude', key: 'own' }, DEFAULT, { lasts: 'transcript' })
  }
  if ((await $.store.get(STORE.global)) === wallpaper.id) {
    await $.store.set(STORE.global, DEFAULT)
  }
  const text = `${wallpaper.title} ${reason}; showing ${BUILT_IN.title} instead. Reinstall it with /${COMMAND} install ${wallpaper.id}. ${await apply($, BUILT_IN)}`

  if (isToasted) {
    $.ui.toast(text)
  }

  return text
}

/**
 * Shows a wallpaper by id, or clears it for 'off'. Unknown ids show the sky; one whose file is
 * missing or can't be applied falls back to the sky for good (see fallBack). `isToasted` says
 * so in a toast, for callers whose text nobody sees (the session start, the sync).
 */
async function show($: EngineInterface, id: string, isToasted = false): Promise<string> {
  if (id === 'off') {
    await $.theme.clear()
    await $.state.set({ plugin: 'wallpapers-for-claude', key: 'current' }, 'off')

    return 'Wallpaper off.'
  }
  const wallpaper = (await find($, id)) ?? BUILT_IN

  try {
    await svgOf($, wallpaper)
  } catch (error) {
    const reason = /ENOENT|not found|no such file/i.test(message(error)) ? "couldn't be found on disk" : `couldn't be read (${message(error)})`

    return fallBack($, wallpaper, reason, isToasted)
  }
  try {
    return await apply($, wallpaper)
  } catch (error) {
    if (wallpaper.id === DEFAULT) {
      throw error
    }

    return fallBack($, wallpaper, `couldn't be applied (${message(error)})`, isToasted)
  }
}

/** The global wallpaper, the one every chat without its own shows. */
async function globalId($: EngineInterface): Promise<string> {
  const stored = await $.store.get(STORE.global)

  return typeof stored === 'string' && stored !== '' ? stored : DEFAULT
}

async function scopeOf($: EngineInterface): Promise<Scope> {
  return (await $.store.get(STORE.scope)) === 'chat' ? 'chat' : 'global'
}

async function setScope($: EngineInterface, scope: Scope): Promise<void> {
  await $.store.set(STORE.scope, scope)
  $.ui.invalidate('ui.render')
}

/** Puts a wallpaper (or 'off') on every chat, or on this chat alone, as the scope says. */
async function pick($: EngineInterface, id: string): Promise<string> {
  if ((await scopeOf($)) === 'chat') {
    await $.state.set({ plugin: 'wallpapers-for-claude', key: 'own' }, id, { lasts: 'transcript' })

    return `${await show($, id)} (this chat only)`
  }
  await $.store.set(STORE.global, id)
  await $.state.set({ plugin: 'wallpapers-for-claude', key: 'own' }, '', { lasts: 'transcript' })

  return `${await show($, id)} (all chats)`
}

/** Drops this chat's own wallpaper: it follows the global one again. */
async function followGlobal($: EngineInterface): Promise<string> {
  await $.state.set({ plugin: 'wallpapers-for-claude', key: 'own' }, '', { lasts: 'transcript' })

  return `${await show($, await globalId($))} (following all chats)`
}

/** What this chat should show: its own pick, or the global one. */
async function due($: EngineInterface): Promise<string> {
  const { value: own = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'own' })

  return typeof own === 'string' && own !== '' ? own : globalId($)
}

/** Catches up with a global pick made in another chat. */
async function sync($: EngineInterface): Promise<void> {
  const want = await resolve($, await due($))
  const { value: now = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'current' })

  if (want !== now) {
    await show($, want, true)
  }
}

async function randomize($: EngineInterface): Promise<string> {
  const { value: now = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'current' })
  const list = await all($)
  const others = list.filter(wallpaper => wallpaper.id !== now)
  const wallpaper = others[Math.floor(Math.random() * others.length)] ?? BUILT_IN

  return pick($, wallpaper.id)
}

async function advance($: EngineInterface): Promise<string> {
  const { value: now = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'current' })
  const list = await all($)
  const at = list.findIndex(wallpaper => wallpaper.id === now)

  return pick($, (list[(at + 1) % list.length] ?? BUILT_IN).id)
}

async function listText($: EngineInterface): Promise<string> {
  const { value: now = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'current' })
  const list = await all($)
  const lines = [`Installed wallpapers (${list.length}):`]

  for (const wallpaper of list) {
    lines.push(`  ${wallpaper.id === now ? '*' : ' '} ${wallpaper.id}: ${wallpaper.title}${wallpaper.id === DEFAULT ? ' (built in)' : ''}`)
  }
  lines.push(`More at ${await siteOf($)}: copy one's command, e.g. /${COMMAND} install <id>.`)

  return lines.join('\n')
}

const HELP = [
  `/${COMMAND}              open the panel`,
  `/${COMMAND} <id>         apply an installed wallpaper`,
  `/${COMMAND} list         list installed wallpapers`,
  `/${COMMAND} web          link to the gallery`,
  `/${COMMAND} install <id> download one from the gallery`,
  `/${COMMAND} remove <id>  delete an installed one`,
  `/${COMMAND} update       re-download those that changed`,
  `/${COMMAND} random | next | off`,
  `/${COMMAND} global | chat   where picks apply; follow: this chat follows all chats again`,
  `/${COMMAND} source <url> | source reset   use another gallery (for testing)`,
].join('\n')

// ---------------------------------------------------------------------------
// The panel and the backdrop

/** The part of the window's width the scene keeps while this plugin's panel is open. */
const WIDTH_WITH_PANEL = 0.7

/** Whether this plugin's panel is showing beside the chat, so the scene makes room for it. */
async function isPanelOpen($: EngineInterface): Promise<boolean> {
  return (await $.ui.panes()).some(pane => pane.id === PANE && pane.isShown && pane.isPlaced)
}

/**
 * The scene fitted into the left part of the window when something covers the right:
 * the picture is laid into `part` of the width, its right edge (where the characters
 * stand) beside the panel, and the covered strip is painted in the scene's tint.
 */
function fit(wallpaper: Wallpaper, svg: string, part: number): string {
  if (part >= 0.95) {
    return svg
  }
  const open = /^<svg[^>]*>/.exec(svg)

  if (open === null) {
    return svg
  }
  const attrs = open[0]
    .slice(4, -1)
    .replace(/\s(xmlns|preserveAspectRatio|width|height|x|y)="[^"]*"/g, '')
  // The root keeps the scenes' own 1920x1080 frame; the picture is laid into the
  // left part of it, its right edge kept.
  const width = Math.round(1920 * part)
  const fill = (wallpaper.glass.tint ?? wallpaper.anchors['surface-0']).replace(/[^#0-9a-zA-Z]/g, '')
  const inner = `<svg x="0" y="0" width="${width}" height="1080" preserveAspectRatio="xMaxYMid slice"${attrs}>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice"><rect width="1920" height="1080" fill="${fill}"/>${inner}${svg.slice(open[0].length)}</svg>`
}

/** Opens the panel and says whether this window shows it, or lists instead. */
async function openPanel($: EngineInterface): Promise<string> {
  const opened = await $.ui.open({ id: PANE, title: 'Wallpapers', focus: true })
  $.ui.invalidate('ui.render')

  return opened.isPlaced ? 'Wallpapers panel open.' : `This window doesn't show panels yet.\n${await listText($)}`
}

/** Runs a panel action and says how it went in a toast. */
async function act($: EngineInterface, work: Promise<string>): Promise<void> {
  $.ui.toast(await work.catch(error => `Something went wrong: ${message(error)}`))
  $.ui.invalidate('ui.render')
}

async function runCommand($: EngineInterface, args: string): Promise<string> {
  const trimmed = args.trim()
  const [first = '', ...restWords] = trimmed.split(/\s+/)
  const word = first.toLowerCase()
  const rest = restWords.join(' ')

  switch (word) {
    case '':
      return openPanel($)
    case 'help':
      return HELP
    case 'list':
      return listText($)
    case 'web':
    case 'site':
      return `Browse wallpapers at ${await siteOf($)}, then run the command a wallpaper's copy button gives you (/${COMMAND} install <id>).`
    case 'install':
      return install($, rest)
    case 'remove':
    case 'uninstall':
      return rest === '' ? `Usage: /${COMMAND} remove <id>` : remove($, rest)
    case 'update':
      return update($)
    case 'random':
      return randomize($)
    case 'next':
      return advance($)
    case 'off':
      return pick($, 'off')
    case 'global':
      await setScope($, 'global')

      return 'Picks now apply to all chats.'
    case 'chat':
      await setScope($, 'chat')

      return 'Picks now apply to this chat only.'
    case 'follow':
      return followGlobal($)
    case 'source': {
      if (rest === '') {
        return `The gallery source is ${await siteOf($)}. Change it with /${COMMAND} source <url>, or /${COMMAND} source reset.`
      }
      if (rest.toLowerCase() === 'reset') {
        await $.store.delete(STORE.source)
        await $.store.delete(STORE.catalog)
        $.ui.invalidate('ui.render')

        return `Gallery source reset to ${SITE}.`
      }
      let url: URL

      try {
        url = new URL(rest)
      } catch {
        return `"${rest}" isn't a URL. Example: /${COMMAND} source http://localhost:3000`
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return 'The gallery source must be an http or https URL.'
      }
      const site = `${url.origin}${url.pathname}`.replace(/\/+$/, '')
      await $.store.set(STORE.source, site)
      await $.store.delete(STORE.catalog)
      $.ui.invalidate('ui.render')

      return `Gallery source set to ${site}. /${COMMAND} source reset goes back to ${SITE}.`
    }
    default: {
      const wallpaper = await find($, trimmed)

      if (wallpaper === undefined) {
        const id = cleanId(trimmed)
        const hint = id === undefined ? '' : ` To download it: /${COMMAND} install ${id}`

        return `No installed wallpaper "${trimmed}".${hint}\n${await listText($)}\n\n${HELP}`
      }

      return pick($, wallpaper.id)
    }
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({
        name: COMMAND,
        description: 'Animated wallpapers: open the panel, or list, install <id>, remove <id>, update, random, next, off, global, chat, follow, web.',
        argumentHint: '[list | install <id> | remove <id> | update | <id> | random | next | off | global | chat | follow | web]',
      })
    } catch (error) {
      $.ui.log(`${PLUGIN}: /${COMMAND} unavailable (${message(error)})`)
    }

    try {
      await show($, await due($), true)
    } catch (error) {
      $.ui.log(`${PLUGIN}: couldn't set the wallpaper (${message(error)})`)
    }

    // A global pick made in another chat reaches this one within a few seconds.
    $.clock.every(SYNC_MS, () => sync($).catch(() => undefined))

    return next(e)
  })

  on('command.run', { command: COMMAND }, async ($, e) => ({ text: await runCommand($, e.args), isTextDisplayOnly: true }))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Button, Text, Link } = table
    const Svg = 'Svg' in table ? table.Svg : undefined
    const { value: now = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'current' })
    const { value: own = '' } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'own' })
    const { value: tabValue } = await $.state.get({ plugin: 'wallpapers-for-claude', key: 'tab' })
    const tab: Tab = tabValue === 'gallery' ? 'gallery' : 'installed'
    const scope = await scopeOf($)
    const site = await siteOf($)
    const list = await all($)
    const showing = list.find(wallpaper => wallpaper.id === now)
    const setTab = (next: Tab) => $.state.set({ plugin: 'wallpapers-for-claude', key: 'tab' }, next)

    const header = (
      <Box key="header" flexDirection="column" gap={1}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" flexWrap="wrap">
          <Text bold>Wallpapers</Text>
          <Text dimColor>
            {now === 'off' || showing === undefined ? 'No wallpaper' : `Now: ${showing.title}`}
            {own === '' ? ' · all chats' : ' · this chat only'}
          </Text>
        </Box>
        <Box flexDirection="row" gap={0}>
          <Button key="scope-global" variant={scope === 'global' ? 'primary' : 'secondary'} onPress={() => setScope($, 'global')}>
            All chats
          </Button>
          <Button key="scope-chat" variant={scope === 'chat' ? 'primary' : 'secondary'} onPress={() => setScope($, 'chat')}>
            This chat
          </Button>
        </Box>
        {own === '' ? null : (
          <Button key="follow" plain dimColor onPress={() => act($, followGlobal($))}>Follow all chats again</Button>
        )}
        <Box flexDirection="row" gap={1}>
          <Button key="tab-installed" variant={tab === 'installed' ? 'primary' : 'secondary'} onPress={() => setTab('installed')}>
            {`Installed (${list.length})`}
          </Button>
          <Button key="tab-gallery" variant={tab === 'gallery' ? 'primary' : 'secondary'} onPress={() => setTab('gallery')}>
            Gallery
          </Button>
        </Box>
      </Box>
    )

    if (tab === 'gallery') {
      let catalog: Catalog | undefined
      let isStale = false
      let problem = ''

      try {
        ({ catalog, isStale } = await loadCatalog($))
      } catch (error) {
        problem = message(error)
      }
      const installedIds = new Set(list.map(wallpaper => wallpaper.id))
      const groups = catalog === undefined
        ? []
        : [
            ...catalog.groups,
            // Entries whose group the catalog doesn't name still show, under "Other".
            ...(catalog.wallpapers.some(w => !catalog.groups.some(g => g.id === w.group)) ? [{ id: '', label: 'Other' }] : []),
          ].map(group => ({
            ...group,
            entries: (catalog?.wallpapers ?? []).filter(w =>
              group.id === '' ? !(catalog?.groups ?? []).some(g => g.id === w.group) : w.group === group.id,
            ),
          })).filter(group => group.entries.length > 0)

      return (
        <Box flexDirection="column" gap={1} paddingX={1}>
          {header}
          <Text dimColor>
            Browse previews at <Link href={site}>{site.replace(/^https?:\/\//, '')}</Link>
          </Text>
          {isStale ? (
            <Text dimColor>Offline: showing the gallery as last seen.</Text>
          ) : null}
          {catalog === undefined ? (
            <Box key="offline" flexDirection="column" gap={1}>
              <Text>The gallery isn't reachable right now. Your installed wallpapers still work.</Text>
              <Text dimColor>{problem}</Text>
              <Button key="retry" variant="secondary" onPress={() => catalogOf($, true).then(() => undefined, () => undefined).then(() => $.ui.invalidate('ui.render'))}>
                Try again
              </Button>
            </Box>
          ) : groups.length === 0 ? (
            <Text dimColor>The gallery is empty for now.</Text>
          ) : (
            groups.map(group => (
              <Box key={`group-${group.id}`} flexDirection="column" gap={0}>
                <Text bold>{group.label}</Text>
                {group.entries.map(entry => {
                  const isInstalled = installedIds.has(entry.id)

                  return (
                    <Box key={`entry-${entry.id}`} flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
                      <Box flexDirection="column" flexShrink={1}>
                        <Text>{entry.title}</Text>
                        {entry.blurb === '' ? null : <Text dimColor>{entry.blurb}</Text>}
                      </Box>
                      <Button
                        key={`install-${entry.id}`}
                        variant={isInstalled ? 'secondary' : 'primary'}
                        dimColor={isInstalled}
                        onPress={() => act($, isInstalled ? pick($, entry.id) : install($, entry.id))}
                      >
                        {isInstalled ? 'Installed' : 'Install'}
                      </Button>
                    </Box>
                  )
                })}
              </Box>
            ))
          )}
        </Box>
      )
    }

    const thumbs = new Map<string, string | undefined>()

    if (Svg !== undefined) {
      for (const wallpaper of list) {
        thumbs.set(wallpaper.id, await thumbnail($, wallpaper))
      }
    }
    const pairs: Wallpaper[][] = []

    for (let i = 0; i < list.length; i += 2) {
      pairs.push(list.slice(i, i + 2))
    }

    const card = (wallpaper: Wallpaper) => {
      const isOn = wallpaper.id === now
      const thumb = thumbs.get(wallpaper.id)

      return (
        <Box key={`card-${wallpaper.id}`} flexDirection="column" gap={0} width="50%" flexShrink={1}>
          {Svg === undefined || thumb === undefined ? null : (
            <Box position="relative" borderStyle={isOn ? 'round' : undefined} borderColor={isOn ? 'suggestion' : undefined}>
              <Svg source={thumb} alt={wallpaper.title} />
              <Box
                position="absolute"
                bottom={0}
                left={0}
                right={0}
                justifyContent="center"
                display={isOn ? 'flex' : 'none'}
                hover={isOn ? undefined : { display: 'flex' }}
              >
                <Button key={wallpaper.id} variant={isOn ? 'primary' : 'secondary'} onPress={() => act($, pick($, wallpaper.id))}>
                  {isOn ? 'On' : 'Apply'}
                </Button>
              </Box>
            </Box>
          )}
          <Box flexDirection="row" justifyContent="space-between" gap={1}>
            <Button key={`name-${wallpaper.id}`} plain dimColor={!isOn} onPress={() => act($, pick($, wallpaper.id))}>
              {isOn ? `✓ ${wallpaper.title}` : wallpaper.title}
            </Button>
            {wallpaper.id === DEFAULT ? null : (
              <Button key={`remove-${wallpaper.id}`} plain dimColor onPress={() => act($, remove($, wallpaper.id))}>
                Remove
              </Button>
            )}
          </Box>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        {header}
        {pairs.map(pair => (
          <Box key={`row-${pair[0]?.id ?? ''}`} flexDirection="row" gap={1}>
            {pair.map(card)}
          </Box>
        ))}
        {list.length > 1 ? null : (
          <Text dimColor>Only the built-in sky so far. Open the Gallery tab to install more.</Text>
        )}
        <Box flexDirection="row" gap={1} marginTop={1}>
          <Button key="random" variant="secondary" dimColor onPress={() => act($, randomize($))}>Random</Button>
          <Button key="next" variant="secondary" dimColor onPress={() => act($, advance($))}>Next</Button>
          <Button key="off" variant="secondary" dimColor onPress={() => act($, pick($, 'off'))}>Off</Button>
        </Box>
      </Box>
    )
  })

  // Closing the panel gives the scene its whole window back.
  on('ui.close', { id: PANE }, async ($, e, next) => {
    const closed = await next(e)
    $.ui.invalidate('ui.render')

    return closed
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if (e.surface !== 'desktop' && e.surface !== 'mobile') {
      return next(e)
    }
    if (!e.props.plugin.startsWith(PLUGIN)) {
      return next(e)
    }
    const wallpaper = await find($, e.props.scene)
    const svg = wallpaper === undefined ? undefined : await svgOf($, wallpaper).catch(() => undefined)

    if (wallpaper === undefined || svg === undefined) {
      return next(e)
    }
    const { Svg } = $.ui.resolve(e)
    const part = (await isPanelOpen($)) ? WIDTH_WITH_PANEL : 1

    return <Svg source={fit(wallpaper, svg, part)} alt={`${wallpaper.title}: ${wallpaper.blurb}`} />
  })
}
