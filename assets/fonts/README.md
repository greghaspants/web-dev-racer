# Bundled fonts

Latin subsets (variable weight, WOFF2) of three open fonts, inlined into `dist/index.html` by `build.mjs`,
so the game makes no requests to a font host. All three are under the SIL Open Font License 1.1; the license
texts are next to the files and must stay with them.

| File | Font | Weights used | Source |
|---|---|---|---|
| `dm-sans-latin-wght-normal.woff2` | DM Sans | 400, 500, 700 | `@fontsource-variable/dm-sans` |
| `jetbrains-mono-latin-wght-normal.woff2` | JetBrains Mono | 400, 700, 800 | `@fontsource-variable/jetbrains-mono` |
| `pixelify-sans-latin-wght-normal.woff2` | Pixelify Sans | 500, 700 | `@fontsource-variable/pixelify-sans` |

To update: `npm i @fontsource-variable/<name>` somewhere temporary and copy `files/<name>-latin-wght-normal.woff2`
and `LICENSE` over the ones here. Characters outside Latin (arrows, symbols) fall back to the system font, as before.
