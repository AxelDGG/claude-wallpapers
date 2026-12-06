import type { EngineInterface, Register, ThemeColors } from 'claude-code'

import { LOTE } from './lote'
import type { EscenaDef } from './lote'
import { makeColors } from './make-colors.js'
import { EJEMPLO } from './scenes/ejemplo'

/** One backdrop as the mod uses it: the definition, and its app colors once worked out. */
type Escena = EscenaDef & { look?: { theme: ThemeColors; problems: string[] } }

/** Scenes that ship with the plugin. Add your own here, or generate them into lote.ts with herramientas/integrar.py. */
const PROPIAS: readonly EscenaDef[] = [
  {
    id: 'cielo',
    anime: 'ejemplo',
    title: 'Cielo',
    blurb: 'Un cielo claro sobre colinas verdes; las nubes cruzan despacio, el sol respira y el pasto se mece.',
    svg: EJEMPLO,
    glass: { blur: 18, tint: '#eaf2fc', opacity: 0.5 },
    window: 'light',
    anchors: {
      'surface-0': '#e6effa', 'surface-1': '#eff5fc', 'surface-2': '#f7fafe', 'surface-3': '#f7fafe',
      'text-primary': '#0e1d3b', 'text-secondary': '#2a3c60', 'text-muted': '#475878',
    },
    roles: { accent: '#1858c8', danger: '#c0392b', success: '#3d8a34', warning: '#b7791f', pro: '#6a52c4' },
  },
]

const ESCENAS: Escena[] = [...PROPIAS, ...LOTE].map(def => ({ ...def }))

/** Groups shown in the panel, by each scene's `anime` key. Add a line per group you create. */
const ANIMES: Record<string, string> = {
  ejemplo: 'Ejemplo',
}

const COMMAND = 'paisaje'
const PANEL_COMMAND = 'paisajes'
const PANE = 'paisajes'
const KEY = 'escena'
const DEFAULT = 'cielo'
const MODO_KEY = 'modo'
const SYNC_MS = 4000
const MEDIDAS_KEY = 'medidas'

/** Where a pick lands: every chat, or this one alone. */
type Modo = 'global' | 'chat'

/** Each scene's picture for the panel, without its animation, made the first time it is drawn. */
const miniaturas = new Map<string, string>()

function miniatura(escena: Escena): string {
  let svg = miniaturas.get(escena.id)

  if (svg === undefined) {
    svg = escena.svg.replace(/<style[\s\S]*?<\/style>/g, '')
    miniaturas.set(escena.id, svg)
  }

  return svg
}

/** The app colors of a scene, worked out the first time it is shown. */
function lookOf(escena: Escena): { theme: ThemeColors; problems: string[] } {
  if (escena.look === undefined) {
    escena.look = makeColors({
      label: escena.title,
      only: escena.window,
      roles: escena.roles,
      [escena.window]: { gray: { anchors: escena.anchors } },
    })
  }

  return escena.look
}

function find(name: string): Escena | undefined {
  const key = name.trim().toLowerCase()

  return ESCENAS.find(escena => escena.id === key || escena.title.toLowerCase() === key)
}

function list(): string {
  const lines = [`Paisajes (${ESCENAS.length}):`]

  for (const [anime, label] of Object.entries(ANIMES)) {
    const own = ESCENAS.filter(escena => escena.anime === anime)

    if (own.length > 0) {
      lines.push(`${label}:`, ...own.map(escena => `  ${escena.id}: ${escena.title}`))
    }
  }
  lines.push(
    `Usa /${PANEL_COMMAND} para el panel, /${COMMAND} <nombre>, /${COMMAND} aleatorio, /${COMMAND} siguiente, /${COMMAND} off, /${COMMAND} global, /${COMMAND} chat o /${COMMAND} seguir.`,
  )

  return lines.join('\n')
}

async function apply($: EngineInterface, escena: Escena): Promise<string> {
  const look = lookOf(escena)
  const unpainted = look.problems.find(line => line.startsWith("Desktop won't paint"))

  if (unpainted !== undefined) {
    $.ui.log(`paisajes-anime: ${escena.id}: ${unpainted}`)
  }
  const set = await $.theme.set({
    backdrop: { scene: escena.id, glass: escena.glass },
    overrideColorScheme: escena.window,
    colors: look.theme,
  })
  await $.state.set({ plugin: 'paisajes-anime', key: 'actual' }, escena.id)

  return set.isDrawn ? `${escena.title} aplicado.` : `${escena.title} guardado, pero esta ventana no dibuja fondos (${set.reason}).`
}

/** Shows a scene by id, or clears the backdrop for 'off'. */
async function mostrar($: EngineInterface, id: string): Promise<string> {
  if (id === 'off') {
    await $.theme.clear()
    await $.state.set({ plugin: 'paisajes-anime', key: 'actual' }, 'off')

    return 'Fondo quitado.'
  }
  const escena = find(id) ?? find(DEFAULT)

  return escena === undefined ? 'No hay paisajes.' : apply($, escena)
}

/** The global backdrop, the one every chat without its own shows. */
async function globalId($: EngineInterface): Promise<string> {
  const stored = await $.store.get(KEY)

  return typeof stored === 'string' ? stored : DEFAULT
}

/** Where a pick lands: 'global' (every chat) or 'chat' (this one alone). */
async function modoDe($: EngineInterface): Promise<Modo> {
  return (await $.store.get(MODO_KEY)) === 'chat' ? 'chat' : 'global'
}

/** Puts a scene (or 'off') on every chat, or on this chat alone, as the mode says. */
async function elegir($: EngineInterface, id: string): Promise<string> {
  if ((await modoDe($)) === 'chat') {
    await $.state.set({ plugin: 'paisajes-anime', key: 'propio' }, id, { lasts: 'transcript' })
    const text = await mostrar($, id)

    return `${text} (solo este chat)`
  }
  await $.store.set(KEY, id)
  await $.state.set({ plugin: 'paisajes-anime', key: 'propio' }, '', { lasts: 'transcript' })
  const text = await mostrar($, id)

  return `${text} (global: todos los chats)`
}

/** Drops this chat's own backdrop: it follows the global one again. */
async function seguirGlobal($: EngineInterface): Promise<string> {
  await $.state.set({ plugin: 'paisajes-anime', key: 'propio' }, '', { lasts: 'transcript' })

  return mostrar($, await globalId($))
}

/** What this chat shows: its own pick, or the global one. */
async function debido($: EngineInterface): Promise<string> {
  const { value: propio = '' } = await $.state.get({ plugin: 'paisajes-anime', key: 'propio' })

  return propio !== '' ? propio : globalId($)
}

/** Catches up with a global pick made in another chat. */
async function sincronizar($: EngineInterface): Promise<void> {
  const quiero = await debido($)
  const { value: now = '' } = await $.state.get({ plugin: 'paisajes-anime', key: 'actual' })

  if (quiero !== now) {
    await mostrar($, quiero)
  }
}

async function choose($: EngineInterface, escena: Escena): Promise<string> {
  return elegir($, escena.id)
}

async function randomize($: EngineInterface): Promise<string> {
  const { value: now = '' } = await $.state.get({ plugin: 'paisajes-anime', key: 'actual' })
  const others = ESCENAS.filter(escena => escena.id !== now)
  const escena = others[Math.floor(Math.random() * others.length)] ?? ESCENAS[0]

  return escena === undefined ? 'No hay paisajes.' : choose($, escena)
}

async function advance($: EngineInterface): Promise<string> {
  const { value: now = '' } = await $.state.get({ plugin: 'paisajes-anime', key: 'actual' })
  const at = ESCENAS.findIndex(escena => escena.id === now)
  const escena = ESCENAS[(at + 1) % ESCENAS.length]

  return escena === undefined ? 'No hay paisajes.' : choose($, escena)
}

async function turnOff($: EngineInterface): Promise<string> {
  return elegir($, 'off')
}

/** The part of the window's width the scene keeps while this plugin's panel is open. */
const PARTE_CON_PANEL = 0.7

/**
 * Keeps the last sizes the window reported for the backdrop, to learn whether
 * the desktop app says when a side panel narrows it.
 */
function anotar($: EngineInterface, surface: string, viewport: unknown, parte: number): void {
  void (async () => {
    const before = await $.store.get(MEDIDAS_KEY)
    const list = Array.isArray(before) ? before.slice(-29) : []

    await $.store.set(MEDIDAS_KEY, [...list, { t: await $.clock.now(), surface, viewport: viewport ?? null, parte }])
  })().catch(() => undefined)
}

/** Whether this plugin's panel is showing beside the chat, so the scene makes room for it. */
async function panelAbierto($: EngineInterface): Promise<boolean> {
  return (await $.ui.panes()).some(pane => pane.id === PANE && pane.isShown && pane.isPlaced)
}

/**
 * The scene fitted into the left part of the window when something covers the right:
 * the picture is laid into `parte` of the width, its right edge (where the characters
 * stand) beside the panel, and the covered strip is painted in the scene's tint.
 */
function encajar(escena: Escena, parte: number): string {
  if (parte >= 0.95) {
    return escena.svg
  }
  const open = /^<svg[^>]*>/.exec(escena.svg)

  if (open === null) {
    return escena.svg
  }
  const attrs = open[0]
    .slice(4, -1)
    .replace(/\s(xmlns|preserveAspectRatio|width|height|x|y)="[^"]*"/g, '')
  // The root keeps the scenes' own 1920x1080 frame, as every original does; the
  // picture is laid into the left part of it, its right edge kept.
  const ancho = Math.round(1920 * parte)
  const fill = (escena.glass.tint ?? escena.anchors['surface-0']).replace(/[^#0-9a-zA-Z]/g, '')
  const inner = `<svg x="0" y="0" width="${ancho}" height="1080" preserveAspectRatio="xMaxYMid slice"${attrs}>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice"><rect width="1920" height="1080" fill="${fill}"/>${inner}${escena.svg.slice(open[0].length)}</svg>`
}

/** Opens the panel and says whether this window shows it, or how to pick without it. */
async function openPanel($: EngineInterface): Promise<string> {
  const opened = await $.ui.open({ id: PANE, title: 'Paisajes', focus: true })
  $.ui.invalidate('ui.render')

  return opened.isPlaced
    ? 'Panel de paisajes abierto.'
    : `Esta ventana no muestra paneles todavía. Mientras tanto:
${list()}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({
        name: COMMAND,
        description: 'Elige un fondo anime. "list" los muestra, "aleatorio" o "siguiente" cambian, "panel" abre el selector, "off" lo quita, "global" o "chat" dicen a qué chats se aplica, "seguir" vuelve al global.',
      })
      await $.command.register({ name: PANEL_COMMAND, description: 'Abre el panel lateral para elegir el fondo anime.' })
    } catch (error) {
      $.ui.log(`paisajes-anime: comandos no disponibles (${String(error)})`)
    }

    try {
      await mostrar($, await debido($))
    } catch (error) {
      $.ui.log(`paisajes-anime: no se pudo poner el fondo (${String(error)})`)
    }

    // A global pick made in another chat reaches this one within a few seconds.
    $.clock.every(SYNC_MS, () => sincronizar($).catch(() => undefined))

    return next(e)
  })

  on('command.run', { command: PANEL_COMMAND }, async $ => ({ text: await openPanel($), isTextDisplayOnly: true }))

  on('command.run', { command: COMMAND }, async ($, e) => {
    const words = e.args.trim().toLowerCase()

    if (words === '' || words === 'list' || words === 'lista') {
      return { text: list(), isTextDisplayOnly: true }
    }

    if (words === 'panel') {
      return { text: await openPanel($), isTextDisplayOnly: true }
    }

    if (words === 'off') {
      return { text: await turnOff($), isTextDisplayOnly: true }
    }

    if (words === 'global' || words === 'chat') {
      await $.store.set(MODO_KEY, words)
      $.ui.invalidate('ui.render')

      return {
        text: words === 'global' ? 'Lo que elijas se aplicará a todos los chats.' : 'Lo que elijas se aplicará solo a este chat.',
        isTextDisplayOnly: true,
      }
    }

    if (words === 'seguir') {
      return { text: await seguirGlobal($), isTextDisplayOnly: true }
    }

    if (words === 'aleatorio' || words === 'random') {
      return { text: await randomize($), isTextDisplayOnly: true }
    }

    if (words === 'siguiente' || words === 'next') {
      return { text: await advance($), isTextDisplayOnly: true }
    }

    const escena = find(words)

    if (escena === undefined) {
      return { text: `No hay un paisaje llamado "${words}".\n${list()}`, isTextDisplayOnly: true }
    }

    return { text: await choose($, escena), isTextDisplayOnly: true }
  })

  // The side panel: a row of anime, then the chosen one's pictures, each with the button that shows it.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Button, Text } = table
    const Svg = 'Svg' in table ? table.Svg : undefined
    // The backdrop showing ('' none yet, 'off' cleared) and the anime picked; the panel redraws when either changes.
    const { value: now = '' } = await $.state.get({ plugin: 'paisajes-anime', key: 'actual' })
    const { value: elegido = '' } = await $.state.get({ plugin: 'paisajes-anime', key: 'grupo' })
    const { value: propio = '' } = await $.state.get({ plugin: 'paisajes-anime', key: 'propio' })
    const modo = await modoDe($)
    const showing = ESCENAS.find(escena => escena.id === now)
    const animes = Object.entries(ANIMES).filter(([anime]) => ESCENAS.some(escena => escena.anime === anime))
    const abierto = animes.find(([anime]) => anime === elegido) ?? animes.find(([anime]) => anime === showing?.anime) ?? animes[0]
    const own = abierto === undefined ? [] : ESCENAS.filter(escena => escena.anime === abierto[0])

    const { Select } = table
    const pares: Escena[][] = []

    for (let i = 0; i < own.length; i += 2) {
      pares.push(own.slice(i, i + 2))
    }

    const tarjeta = (escena: Escena) => {
      const puesto = escena.id === now

      return (
        <Box key={`tarjeta-${escena.id}`} flexDirection="column" gap={0} width="50%" flexShrink={1}>
          {Svg === undefined ? null : (
            <Box
              position="relative"
              borderStyle={puesto ? 'round' : undefined}
              borderColor={puesto ? 'suggestion' : undefined}
            >
              <Svg source={miniatura(escena)} alt={escena.title} />
              <Box
                position="absolute"
                bottom={0}
                left={0}
                right={0}
                justifyContent="center"
                display={puesto ? 'flex' : 'none'}
                hover={puesto ? undefined : { display: 'flex' }}
              >
                <Button key={escena.id} variant={puesto ? 'primary' : 'secondary'} onPress={() => choose($, escena)}>
                  {puesto ? 'Puesto' : 'Poner'}
                </Button>
              </Box>
            </Box>
          )}
          <Button key={`nombre-${escena.id}`} plain dimColor={!puesto} onPress={() => choose($, escena)}>
            {puesto ? `✓ ${escena.title}` : escena.title}
          </Button>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" flexWrap="wrap">
          <Text bold>Paisajes</Text>
          <Text dimColor>
            {showing === undefined ? 'Sin fondo' : `Ahora: ${showing.title}`}
            {propio === '' ? ' · global' : ' · solo este chat'}
          </Text>
        </Box>
        <Box flexDirection="row" gap={0}>
          <Button
            key="modo-global"
            variant={modo === 'global' ? 'primary' : 'secondary'}
            onPress={async () => {
              await $.store.set(MODO_KEY, 'global')
              $.ui.invalidate('ui.render')
            }}
          >
            Todos los chats
          </Button>
          <Button
            key="modo-chat"
            variant={modo === 'chat' ? 'primary' : 'secondary'}
            onPress={async () => {
              await $.store.set(MODO_KEY, 'chat')
              $.ui.invalidate('ui.render')
            }}
          >
            Este chat
          </Button>
        </Box>
        {propio === '' ? null : (
          <Button key="seguir" plain dimColor onPress={() => seguirGlobal($)}>Volver al fondo global</Button>
        )}
        <Select
          key="anime"
          label="Anime"
          value={abierto?.[0]}
          options={animes.map(([anime, label]) => ({ value: anime, label }))}
          onSelect={anime => $.state.set({ plugin: 'paisajes-anime', key: 'grupo' }, anime)}
        />
        {pares.map(par => (
          <Box key={`fila-${par[0]?.id ?? ''}`} flexDirection="row" gap={1}>
            {par.map(tarjeta)}
          </Box>
        ))}
        <Box flexDirection="row" gap={1} marginTop={1}>
          <Button key="aleatorio" variant="secondary" dimColor onPress={() => randomize($)}>Aleatorio</Button>
          <Button key="siguiente" variant="secondary" dimColor onPress={() => advance($)}>Siguiente</Button>
          <Button key="off" variant="secondary" dimColor onPress={() => turnOff($)}>Quitar</Button>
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

    const escena = ESCENAS.find(candidate => candidate.id === e.props.scene)

    if (escena === undefined || !e.props.plugin.startsWith('paisajes-anime')) {
      return next(e)
    }

    const { Svg } = $.ui.resolve(e)
    const parte = (await panelAbierto($)) ? PARTE_CON_PANEL : 1
    anotar($, e.surface, e.viewport, parte)

    return <Svg source={encajar(escena, parte)} alt={`${escena.title}: ${escena.blurb}`} />
  })
}
