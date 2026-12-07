import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine as TestEngine } from 'claude-code/testing'

import { svgProblem } from './register'

const SITE = 'https://claude-wallpapers.vercel.app'
const DATA = '/data/wallpapers-for-claude'

const GOOD_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080"><rect width="1920" height="1080" fill="#123456"/></svg>'

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))

  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

function entry(id: string, sha: string) {
  return {
    id,
    group: 'nature',
    title: id === 'aurora' ? 'Aurora' : 'Bad',
    blurb: 'Test wallpaper.',
    window: 'dark',
    glass: { blur: 12, tint: '#101820', opacity: 0.5 },
    anchors: {
      'surface-0': '#101820', 'surface-1': '#16202a', 'surface-2': '#1c2834', 'surface-3': '#22303e',
      'text-primary': '#eef3f8', 'text-secondary': '#c2ccd6', 'text-muted': '#94a0ac',
    },
    roles: { accent: '#5aa0ff', danger: '#ff6b6b', success: '#5fd08a', warning: '#f0b04a', pro: '#a58bff' },
    file: `wallpapers/${id}.svg`,
    chars: 0,
    sha256: sha,
  }
}

/** A path's last part: the engine may spell the data folder its own way. */
function name(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

/** Stands in for the engine: an in-memory disk, store and clock, and a gallery whose files the test chooses. */
async function world(on: On, files: Record<string, string>, store: Record<string, unknown> = {}, isOffline = false) {
  const disk = new Map<string, string>()
  const fetched: string[] = []
  const themes: string[] = []
  const wallpapers = await Promise.all(Object.entries(files).map(async ([id, svg]) => entry(id, await sha256(svg))))
  const catalog = { version: 1, updated: '2026-12-01T00:00:00Z', groups: [{ id: 'nature', label: 'Nature' }], wallpapers }

  mock.store(on, store)
  const clock = mock.clock(on, { now: 1_000_000 })
  const toasts: string[] = []
  on('command.register', () => ({ value: { command: 'wallpaper' } }))
  on('ui.log', () => ({ value: undefined }))
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text ?? ''))

    return { value: undefined }
  })
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: DATA } }))
  on('fs.write', (_, e) => {
    disk.set(name(e.path), e.text)

    return { value: undefined }
  })
  on('fs.read', (_, e) => {
    const text = disk.get(name(e.path))

    if (text === undefined) {
      throw new Error(`ENOENT: ${e.path}`)
    }

    return { value: text }
  })
  on('fs.remove', (_, e) => {
    disk.delete(name(e.path))

    return { value: undefined }
  })
  on('http.fetch', (_, e) => {
    fetched.push(e.url)

    if (isOffline) {
      throw new Error('getaddrinfo ENOTFOUND')
    }
    const respond = (status: number, text: string) => ({ value: { status, ok: status < 300, headers: {}, text } })

    if (e.url === `${SITE}/catalog.json`) {
      return respond(200, JSON.stringify(catalog))
    }
    for (const [id, svg] of Object.entries(files)) {
      if (e.url === `${SITE}/wallpapers/${id}.svg`) {
        return respond(200, svg)
      }
    }

    return respond(404, 'not found')
  })
  on('theme.set', (_, e) => {
    themes.push(e.backdrop?.scene ?? '')

    return { value: { isDrawn: true, requestId: 'r' } }
  })
  on('theme.clear', () => {
    themes.push('off')

    return { value: { isDrawn: true, requestId: 'r' } }
  })
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'test' } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  return { disk, fetched, themes, toasts, clock, catalog }
}

async function run($: TestEngine, args: string): Promise<string> {
  const { text } = await $.command.run({
    command: 'wallpaper',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  })

  return text ?? ''
}

test('install downloads, stores and applies a wallpaper from the gallery', async ($, on) => {
  const w = await world(on, { aurora: GOOD_SVG })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const text = await run($, 'install aurora')

  expect(text).toContain('Installed Aurora')
  expect(w.disk.get('aurora.svg')).toBe(GOOD_SVG)
  expect(w.fetched).toContain(`${SITE}/catalog.json`)
  expect(w.fetched).toContain(`${SITE}/wallpapers/aurora.svg`)
  expect(w.themes[w.themes.length - 1]).toBe('aurora')

  const list = await run($, 'list')
  expect(list).toContain('aurora: Aurora')
  expect(list).toContain('Installed wallpapers (1)')
})

test('an invalid scene file is refused and nothing is written', async ($, on) => {
  const w = await world(on, {
    bad: '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>',
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const text = await run($, 'install bad')

  expect(text).toContain("isn't a valid wallpaper")
  expect(w.disk.size).toBe(0)
  expect(await run($, 'list')).not.toContain('bad')
})

test('ids that are not [a-z0-9-] never reach the disk or the network', async ($, on) => {
  const w = await world(on, { aurora: GOOD_SVG })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const text = await run($, 'install ../../evil')

  expect(text).toContain("isn't a wallpaper id")
  expect(w.fetched.length).toBe(0)
})

test('an unknown id and an unreachable gallery give clear messages', async ($, on) => {
  await world(on, { aurora: GOOD_SVG })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(await run($, 'install nope')).toContain('There\'s no wallpaper "nope"')
  expect(await run($, 'source http://localhost:9')).toContain('Gallery source set')
  expect(await run($, 'install aurora')).toContain('answered 404')
})

test('removing the wallpaper showing turns the wallpaper off', async ($, on) => {
  const w = await world(on, { aurora: GOOD_SVG })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'install aurora')
  const text = await run($, 'remove aurora')

  expect(text).toContain('Removed Aurora')
  expect(text).toContain('Wallpaper off')
  expect(w.disk.has('aurora.svg')).toBe(false)
  expect(w.themes[w.themes.length - 1]).toBe('off')
  expect(await run($, 'list')).toContain('No wallpapers installed yet')
})

test('values stored by the old paisajes-anime version leave the wallpaper off', async ($, on) => {
  const w = await world(on, { aurora: GOOD_SVG }, {
    wallpaper: 'cielo',
    installed: [{ id: 'Not An Id!' }, 'garbage', 42],
    scope: 'modo',
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  expect(w.themes).toEqual(['off'])
  expect(w.toasts.length).toBe(0)
  expect(await run($, 'list')).toContain('No wallpapers installed yet')
  await w.clock.advance(20_000)
  expect(w.themes).toEqual(['off'])
})

const PANE = {
  plugin: 'wallpapers-for-claude',
  component: 'Pane',
  requestId: 'wallpapers',
  props: {
    title: 'Wallpapers',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

test('the panel lists the gallery by group, with Install and Installed buttons', async ($, on) => {
  await world(on, { aurora: GOOD_SVG, other: GOOD_SVG })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await run($, 'install aurora')

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    await ui.press({ key: 'tab-gallery' })
    expect(await ui.find({ type: 'Text', text: /^Nature$/ })).toBeDefined()
    expect((await ui.find({ key: 'install-aurora' }))?.text).toBe('Installed')
    expect((await ui.find({ key: 'install-other' }))?.text).toBe('Install')
    await ui.unmount()
  }
})

test('the gallery tab says so when the catalog cannot be fetched', async ($, on) => {
  await world(on, {}, {}, true)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'tab-gallery' })

  expect(await ui.find({ type: 'Text', text: /isn't reachable/ })).toBeDefined()
  expect(await ui.find({ key: 'retry' })).toBeDefined()
  await ui.unmount()
})

test('a fresh install shows no wallpaper and points to the gallery', async ($, on) => {
  const w = await world(on, { aurora: GOOD_SVG })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(w.themes).toEqual(['off'])
  expect(w.toasts.length).toBe(0)
  for (const args of ['', 'list', 'random', 'next']) {
    expect(await run($, args)).toContain('No wallpapers installed yet. Open the Gallery tab or run /wallpaper web.')
  }
  expect(w.themes).toEqual(['off'])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(await ui.find({ type: 'Text', text: /No wallpapers installed yet/ })).toBeDefined()
  expect(await ui.find({ key: 'random' })).toBeUndefined()
  await ui.press({ key: 'go-gallery' })
  expect((await ui.find({ key: 'install-aurora' }))?.text).toBe('Install')
  await ui.unmount()
})

test('scenes the app would refuse to draw are rejected', () => {
  const wrap = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`

  expect(svgProblem(wrap('<rect fill="url(#g)"/>'))).toBeUndefined()
  expect(svgProblem(wrap('<rect fill="url(https://x.example/a.svg)"/>'))).toContain('url()')
  expect(svgProblem(wrap('<text>&#65;</text>'))).toContain('character reference')
  expect(svgProblem(wrap('<text>&amp;</text>'))).toBeUndefined()
  expect(svgProblem(wrap('<style><![CDATA[a{}]]></style>'))).toContain('cdata')
  expect(svgProblem(wrap('<style>a{}<rect/></style>'))).toContain('inside <style>')
  expect(svgProblem(wrap('<style>a{}'))).toContain('no end tag')
  expect(svgProblem(wrap('<rect hidden/>'))).toContain('no value')
  expect(svgProblem(wrap('<rect onload="x()"/>'))).toContain('event-handler')
  expect(svgProblem(wrap('<filter><feImage/></filter>'))).toContain('feimage')
})

test('an installed wallpaper whose file is gone turns the wallpaper off once, not every sync', async ($, on) => {
  const aurora = entry('aurora', 'abc')
  const w = await world(on, {}, { wallpaper: 'aurora', installed: [aurora] })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(w.themes).toEqual(['off'])
  expect(w.toasts.length).toBe(1)
  expect(w.toasts[0]).toContain('wallpaper is off')
  expect(w.toasts[0]).toContain('install aurora')
  expect(await run($, 'list')).toContain('  aurora: Aurora')
  const applied = w.themes.length

  await w.clock.advance(20_000)
  expect(w.themes.length).toBe(applied)
  expect(w.toasts.length).toBe(1)
})

test('offline, the gallery shows the last catalog seen and asks the network once a while', async ($, on) => {
  const old = { site: SITE, at: 0, data: { groups: [{ id: 'nature', label: 'Nature' }], wallpapers: [entry('aurora', 'abc')] } }
  const w = await world(on, {}, { catalog: old }, true)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'tab-gallery' })
  expect(await ui.find({ type: 'Text', text: /Offline/ })).toBeDefined()
  expect((await ui.find({ key: 'install-aurora' }))?.text).toBe('Install')
  await ui.press({ key: 'tab-installed' })
  await ui.press({ key: 'tab-gallery' })
  expect(w.fetched.filter(url => url.endsWith('/catalog.json')).length).toBe(1)
  await ui.unmount()
})
