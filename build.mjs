// Compile assembly/index.ts to Wasm, then inline it and the fonts (base64) into a single dist/index.html.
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

const wasm = await Bun.file('build/hmr.wasm').bytes();
const html = (await Bun.file('src/index.html').text())
  .replace('/*__FONTS__*/', () => fontCss)
  .replace('__WASM_BASE64__', wasm.toBase64());
if (html.includes('__FONTS__') || html.includes('__WASM_BASE64__')) throw new Error('a build placeholder was not replaced');
await Bun.write('dist/index.html', html);   // creates dist/ if it is missing
console.log(`dist/index.html: ${(html.length / 1024).toFixed(1)} KB (wasm ${(wasm.length / 1024).toFixed(1)} KB, fonts ${(fontCss.length / 1024).toFixed(1)} KB)`);
