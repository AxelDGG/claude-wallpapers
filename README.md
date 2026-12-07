# wallpapers-for-claude

Animated wallpapers for the Claude desktop app (plugin `wallpapers-for-claude`, repository `claude-wallpapers`). A scene (pure, animated SVG) is drawn behind the chat and the
whole app is recolored to match it. Wallpapers are downloaded on demand from the gallery at
**https://claude-wallpapers.vercel.app**; once installed they work offline. None is bundled: until you install one,
the plugin leaves the app's own background alone, and `/wallpaper` points you to the Gallery tab.

> Unofficial: a community mod, not made or endorsed by Anthropic.

## Requirements

A recent Claude Code: tested on **2.1.335** (the build the desktop app ships). Older builds such as 2.1.278 don't have
the `Backdrop` render component or `$.process.hookEnv`, so nothing is drawn and downloads can't be saved; update
Claude Code (or use the desktop app's bundled build) instead.

## Install

From this repository as a marketplace:

```
/plugin marketplace add AxelDGG/claude-wallpapers
/plugin install wallpapers-for-claude@wallpapers-for-claude
```

Or, while developing, point Claude Code at a local clone:

```powershell
$env:CLAUDE_CODE_PLUGIN_DIRS = "C:\path\to\claude-wallpapers"
```

Wallpapers draw in the desktop app (and mobile); in a terminal the commands still work, but nothing is drawn behind
the chat.

## The `/wallpaper` command

| Command | What it does |
| --- | --- |
| `/wallpaper` | Open the panel (Installed and Gallery tabs). In a window without panels, lists what's installed. |
| `/wallpaper <id>` | Apply an installed wallpaper. |
| `/wallpaper list` | List installed wallpapers. |
| `/wallpaper web` | Link to the gallery website. |
| `/wallpaper install <id>` | Download a wallpaper from the gallery, then apply it. The website's copy button gives you this command. |
| `/wallpaper remove <id>` | Delete an installed wallpaper (if it was showing, the wallpaper turns off). |
| `/wallpaper update` | Re-download installed wallpapers that changed on the gallery. |
| `/wallpaper random` / `next` | Apply a random / the next installed wallpaper. |
| `/wallpaper off` | No wallpaper; the app's own theme. |
| `/wallpaper global` / `chat` | Whether picks apply to all chats (default) or to this chat only. |
| `/wallpaper follow` | This chat drops its own pick and follows the all-chats wallpaper again. |
| `/wallpaper source <url>` / `source reset` | Use another gallery (e.g. `http://localhost:3000` while testing the website), or go back to the default. |
| `/wallpaper help` | The list above. |

## Where downloads go

Installed scenes are written to the plugin's data folder (`CLAUDE_PLUGIN_DATA`, kept across plugin updates) as
`<id>.svg`; their names, colors and checksums are kept in the plugin's store. The catalog is cached for ten minutes.
If the wallpaper showing can't be read any more (its file was deleted, say), the wallpaper turns off and one toast
says how to reinstall it.

Every downloaded file is checked before it is written: it must start with `<svg`, be at most 120,000 characters,
match the catalog's SHA-256, and contain none of `<?`, `href`, `data:`, `<image`, `foreignObject` or a backslash.
Ids are limited to `a-z`, `0-9` and `-`.

## Layout

```
.claude-plugin/plugin.json        manifest
.claude-plugin/marketplace.json   marketplace entry
hooks/hooks.json                  names the hooks module
hooks/register.tsx                the command, panel, downloads and backdrop
hooks/register.test.tsx           tests (claude plugin test .)
hooks/make-colors.js              app colors from a few anchors (generated; don't edit)
types/index.d.ts                  the values kept in $.state
```

## Developing

```powershell
claude --version   # 2.1.335 or newer
claude plugin validate .
claude plugin test .
```

If the `claude` on your PATH is older, run the desktop app's bundled build instead, e.g.
`%LOCALAPPDATA%\Claude-Data\<id>\claude-code\2.1.335\<hash>\claude.exe plugin test .`

New wallpapers are made and published in the website's repository, not here.
