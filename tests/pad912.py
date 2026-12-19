import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        for track in (0, 1):
            page = await (await b.new_context(viewport={"width": 960, "height": 600})).new_page()
            await page.route("**/fonts.*/**", lambda r: r.abort())
            errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
            await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
            await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(600)
            await page.evaluate(f"hmr.loadTrack({track})"); await page.wait_for_timeout(300)
            await page.click('[data-only="15"]')   # only blur: so any un-blur can only come from a pad
            await page.evaluate("hmr.st.ap = true; window.__ev = []"); await page.click('#go'); await page.wait_for_timeout(70000)
            ev = await page.evaluate("window.__ev")
            print('track', track, 'blur hits', sum(1 for e in ev if e[0]==27), '| cleared by pad (E_UNBLUR)', sum(1 for e in ev if e[0]==28), '| pad events', sum(1 for e in ev if e[0]==13), 'errors', errs or 'none')
            await page.context.close()
        await b.close()
asyncio.run(run())
