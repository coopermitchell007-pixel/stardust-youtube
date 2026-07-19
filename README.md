# Stardust YT ▶

**Themed YouTube for the desktop** — a sibling of [Stardust](../YTM+) (YouTube Music)
that wraps [youtube.com](https://www.youtube.com) with space themes, glassmorphism,
a real **ad blocker**, Discord Rich Presence, global hotkeys, and a mini player.

## Features

- **Ad blocker** (on by default)
  - Network-level blocking of ad / tracker endpoints
  - In-page skip: clicks Skip, mutes + seeks through unskippable ads, dismisses Premium upsells
  - CSS hide for feed / banner / companion ad slots
- **Built-in space themes** — Nebula Drift, Spiral Galaxy, Event Horizon, Aurora Veil
- **Theme SDK** — drop `theme.json` + `theme.css` folders into the user themes directory
- **Animated starfield** — parallax stars, twinkle, shooting stars
- **Event Horizon** — live black-hole canvas (accretion disk + spiraling particles)
- **Glassmorphism** — frosted masthead / guide with adjustable blur
- **Live customizer** — accent picker, star density, glass, layout toggles
- **Hide Shorts shelves** / **hide comments** / **auto theater mode**
- **Discord Rich Presence** — show what you're watching (optional `discord-rpc`)
- **Global hotkeys** — media keys + ⌘/Ctrl+Shift shortcuts
- **Mini player** — frameless always-on-top controls with spectrum bars

## Run it

```bash
cd YT+
npm install
npm start
```

The floating **▶** button (bottom-right) opens the control panel.

## Hotkeys

| Shortcut | Action |
|----------|--------|
| Media Play/Pause · `⌘/Ctrl+Shift+Space` | Play / pause |
| Media Next · `⌘/Ctrl+Shift+→` | Next video |
| Media Previous · `⌘/Ctrl+Shift+←` | Restart / back |
| `⌘/Ctrl+Shift+M` | Mute |
| `⌘/Ctrl+Shift+F` | Fullscreen |
| `⌘/Ctrl+Shift+T` | Theater mode |
| `⌘/Ctrl+Shift+C` | Copy video link |

## Building installers

```bash
npm run dist:mac     # → dist/*.dmg, dist/*.zip
npm run dist:win     # → dist/*.exe
npm run dist:linux   # → dist/*.AppImage
npm run dist         # current platform
```

## Creating a theme

A theme is a folder with `theme.json` (+ optional `theme.css`). Put it in the
user themes folder (Panel → **Open themes folder**) and hit **Reload**.

```json
{
  "id": "my-theme",
  "name": "My Theme",
  "author": "you",
  "accent": "#ff5ca8",
  "background": "linear-gradient(180deg, #1a0820, #05060f)",
  "glass": { "blur": 20, "opacity": 0.5 },
  "starfield": {
    "enabled": true,
    "count": 240,
    "color": "#ffd6f0",
    "speed": 0.25,
    "size": 1.6,
    "twinkle": true,
    "shootingStars": true
  }
}
```

`theme.css` is injected on top of the base layer — target any YouTube element
and use `var(--stardust-accent)` for the active accent color.

## How it works

| Piece | File |
|-------|------|
| Electron main / windows / IPC / hotkeys | `src/main.js` |
| Page injection (panel, starfield, ad skip, scraping) | `src/preload.js` |
| Base CSS (YouTube transparency, glass, panel) | `src/overlay/overlay.css` |
| Network ad/tracker blocking | `src/adblock.js` |
| Theme discovery (built-in + user) | `src/themes.js` |
| Settings persistence | `src/config.js` |
| Discord Rich Presence | `src/discord.js` |
| Mini player | `src/miniplayer/` |
| Built-in themes | `src/themes/<id>/` |

## Notes

- Sign in with Google works — the session is stored in Electron's `persist:stardust-yt` partition.
- This is an unofficial client and is not affiliated with YouTube or Google.
- Pair with **Stardust** (`YTM+/`) for YouTube Music with the same look and feel.
