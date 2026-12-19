import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        for name, w, h, touch, mob in [('phoneP', 390, 844, True, True), ('ipadL', 1180, 820, True, False), ('desk', 1280, 860, False, False)]:
            ctx = await b.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=mob)
            page = await ctx.new_page(); await page.route("**/fonts.*/**", lambda r: r.abort())
            errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
            await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
            await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(700)
            vis = lambda: page.evaluate("(() => { const e = document.getElementById('gohint'); return !e.hidden && getComputedStyle(e).display !== 'none'; })()")
            print(name, 'title:', await vis())
            if touch: await page.tap('#go')
            else: await page.click('#go')
            await page.wait_for_timeout(1500); r1 = await vis()
            await page.wait_for_timeout(5000); r2 = await vis()
            await page.screenshot(path=OUT + f'hint_{name}.png')
            speed0 = await page.evaluate("hmr.wasm.kSpeed(0)")
            if touch:
                await page.tap('[data-k=left]'); await page.wait_for_timeout(1200)
            else:
                await page.keyboard.down('ArrowUp'); await page.wait_for_timeout(1200)
            print(name, 'countdown:', r1, '| after GO, not moving yet:', r2, f'(speed {speed0:.2f}) | after first input:', await vis(), f'(speed {await page.evaluate("hmr.wasm.kSpeed(0)"):.2f})', errs or '')
            await ctx.close()
        await b.close()
asyncio.run(run())
