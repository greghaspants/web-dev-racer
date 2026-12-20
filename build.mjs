// Compile assembly/index.ts to Wasm, then inline it and the fonts (base64) into a single dist/index.html (+ dist/og.png).
//   bun run build
import * as asc from 'assemblyscript/asc';

// AssemblyScript runs in-process (no `npx`, no child process). It writes build/hmr.wasm and build/hmr.wat itself.
const { error, stderr } = await asc.main([
  'assembly/index.ts', '-o', 'build/hmr.wasm', '-t', 'build/hmr.wat',
  '-O3', '--runtime', 'stub', '--noAssert', '--initialMemory', '1500',
], { stdout: process.stdout, stderr: process.stderr });
if (error) { console.error(String(error.message ?? error)); process.exit(1); }

// Fonts live in assets/fonts (latin, variable weight, OFL) and are embedded so the page never calls a font host.
const FONTS = [
  ['DM Sans', 'dm-sans-latin-wght-normal.woff2', '100 1000'],
  ['JetBrains Mono', 'jetbrains-mono-latin-wght-normal.woff2', '100 800'],
  ['Pixelify Sans', 'pixelify-sans-latin-wght-normal.woff2', '400 700'],
];
const fontBytes = await Promise.all(FONTS.map(([, file]) => Bun.file('assets/fonts/' + file).bytes()));
const fontCss = FONTS.map(([family, file, weights], i) =>
  `@font-face{font-family:"${family}";font-style:normal;font-weight:${weights};font-display:swap;` +
  `src:url(data:font/woff2;base64,${fontBytes[i].toBase64()}) format("woff2")}`).join('\n');

// Link-preview tags (Open Graph, used by LinkedIn, Slack, iMessage and others). Crawlers need an ABSOLUTE image URL, so the
// image and page URL are only added when SITE_URL is set (CI sets it from the Pages base URL). Locally and in the artifact
// the title and description tags still go in, and the card falls back to text only.
const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const OG_TITLE = 'Web Dev Racer';
const OG_DESC = 'A kart racer where mouse cursors race on computer mice down scrollbar roads. Four web-dev tracks and power-ups like git push --force and try…catch. Plays in your browser.';
const OG_ALT = 'A cursor kart racing down a road lined with item checkboxes and a .gitignore sign';
const site = (process.env.SITE_URL ?? '').trim().replace(/\/?$/, '/');
const og = [
  ['property', 'og:type', 'website'], ['property', 'og:site_name', OG_TITLE], ['property', 'og:title', OG_TITLE],
  ['property', 'og:description', OG_DESC], ['name', 'twitter:title', OG_TITLE], ['name', 'twitter:description', OG_DESC],
  ...(site.length > 1 ? [
    ['property', 'og:url', site], ['property', 'og:image', site + 'og.png'], ['property', 'og:image:width', '1200'],
    ['property', 'og:image:height', '630'], ['property', 'og:image:alt', OG_ALT], ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:image', site + 'og.png'],
  ] : [['name', 'twitter:card', 'summary']]),
].map(([k, n, v]) => `<meta ${k}="${n}" content="${esc(v)}">`).join('\n');

const wasm = await Bun.file('build/hmr.wasm').bytes();
const html = (await Bun.file('src/index.html').text())
  .replace('/*__FONTS__*/', () => fontCss)
  .replace('<!--__OG__-->', () => og)
  .replace('__WASM_BASE64__', wasm.toBase64());
if (html.includes('__FONTS__') || html.includes('__OG__') || html.includes('__WASM_BASE64__')) throw new Error('a build placeholder was not replaced');
await Bun.write('dist/index.html', html);
await Bun.write('dist/og.png', Bun.file('assets/og.png'));   // the link-preview image, served next to the page   // creates dist/ if it is missing
console.log(`dist/index.html: ${(html.length / 1024).toFixed(1)} KB (wasm ${(wasm.length / 1024).toFixed(1)} KB, fonts ${(fontCss.length / 1024).toFixed(1)} KB)`);
