// The values this mod keeps in $.state.

/** The backdrop showing in this session: its id, '' before any, 'off' once cleared. */
export type Actual = string

/** The anime whose pictures the panel shows: its key, '' to follow the backdrop showing. */
export type Grupo = string

/** This chat's own backdrop: a scene id or 'off'; '' follows the global one. Kept with the conversation. */
export type Propio = string

declare module 'claude-code' {
  interface PluginState {
    'paisajes-anime': {
      actual: Actual
      grupo: Grupo
      propio: Propio
    }
  }
}
