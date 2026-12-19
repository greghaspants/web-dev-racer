import asyncio, collections
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        total = collections.Counter(); errs = []
        for track in range(4):
            page = await (await b.new_context(viewport={"width": 960, "height": 600})).new_page()
            await page.route("**/fonts.*/**", lambda r: r.abort())
            page.on("pageerror", lambda e: errs.append(str(e)))
            await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
            await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(600)
            await page.evaluate(f"hmr.loadTrack({track})"); await page.wait_for_timeout(300)
            await page.evaluate("hmr.st.ap = true; window.__ev = []"); await page.click('#go')
            await page.wait_for_timeout(75000)
            ev = await page.evaluate("window.__ev")
            used = collections.Counter(e[2] for e in ev if e[0] == 4); total.update(used)
            print('track', track, 'lap', await page.evaluate("hmr.wasm.kLap(0)"), 'used', dict(sorted(used.items())),
                  'caught', sum(1 for e in ev if e[0]==22), 'rode over', sum(1 for e in ev if e[0]==25), 'unhid', sum(1 for e in ev if e[0]==24))
            await page.context.close()
        print('all', dict(sorted(total.items())), errs or 'no errors'); await b.close()
asyncio.run(run())
