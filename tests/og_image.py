# Makes the link-preview image (assets/og.png, 1200x630) from a real frame of the game plus a title panel.
# Not part of CI. Re-run after a big visual change:  python3 tests/og_image.py   (needs dist/index.html: bun run build)
import asyncio, pathlib
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT, ROOT
FONTS = ROOT / 'assets' / 'fonts'
PAGE = f"""<!doctype html><meta charset=utf-8><style>
@font-face{{font-family:Pixelify;src:url(file://{FONTS}/pixelify-sans-latin-wght-normal.woff2);font-weight:400 700}}
@font-face{{font-family:DM;src:url(file://{FONTS}/dm-sans-latin-wght-normal.woff2);font-weight:100 1000}}
html,body{{margin:0;width:1200px;height:630px;overflow:hidden;background:#0c1844}}
.shot{{position:absolute;inset:0;background:url(file://{OUT}og_frame.png) center 30%/cover no-repeat}}
.shade{{position:absolute;inset:0;background:linear-gradient(180deg,rgba(12,24,68,0) 38%,rgba(12,24,68,.88) 100%)}}
h1{{position:absolute;left:56px;bottom:92px;margin:0;font:700 76px/1 Pixelify;color:#fff;text-shadow:0 5px 0 #2a56e0,0 10px 24px rgba(0,0,0,.45)}}
p{{position:absolute;left:58px;bottom:38px;margin:0;font:600 28px/1.2 DM;color:#e8ebf3;text-shadow:0 2px 10px rgba(0,0,0,.5)}}
p b{{color:#ffd23f;font-weight:700}}
</style><div class=shot></div><div class=shade></div>
<h1>Web Dev Racer</h1>
<p>A kart racer where <b>cursors</b> race on computer mice. Free, in your browser.</p>"""
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True, args=['--allow-file-access-from-files'])
        page = await (await b.new_context(viewport={"width": 1280, "height": 800})).new_page()
        await page.goto(URL + "?intro=0&res=high&track=forest&cpu=staging"); await page.wait_for_function("window.hmr", timeout=30000)
        await page.click('#go'); await page.wait_for_timeout(3600)
        await page.evaluate("hmr.st.ap = true"); await page.wait_for_timeout(9000)
        await page.locator('#screen').screenshot(path=OUT + 'og_frame.png')
        card = await (await b.new_context(viewport={"width": 1200, "height": 630})).new_page()
        html = pathlib.Path(OUT + 'og.html'); html.write_text(PAGE)
        await card.goto(html.as_uri()); await card.evaluate("document.fonts.ready"); await card.wait_for_timeout(400)
        await card.screenshot(path=str(ROOT / 'assets' / 'og.png'))
        print('wrote', ROOT / 'assets' / 'og.png', (ROOT / 'assets' / 'og.png').stat().st_size // 1024, 'KB')
        await b.close()
asyncio.run(run())
