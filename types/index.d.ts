// The values this mod keeps in $.state.

/** The wallpaper showing in this session: its id, '' before any, 'off' once cleared. */
export type Current = string

/** The gallery group the panel has open: its id, '' to follow the wallpaper showing. */
export type Group = string

/** This chat's own wallpaper: an id or 'off'; '' follows the global one. Kept with the conversation. */
export type Own = string

/** The panel's open tab. */
export type Tab = 'installed' | 'gallery'

declare module 'claude-code' {
  interface PluginState {
    'wallpapers-for-claude': {
      current: Current
      group: Group
      own: Own
      tab: Tab
    }
  }
}
