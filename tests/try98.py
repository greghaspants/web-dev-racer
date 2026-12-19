import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        ctx = await b.new_context(viewport={"width": 1280, "height": 860}); page = await ctx.new_page()
        await page.route("**/fonts.*/**", lambda r: r.abort())
        errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
        await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(700)
        print('items on title:', await page.evaluate("[...document.querySelectorAll('#items .item b')].map(b=>b.textContent)"))
        await page.click('#go'); await page.wait_for_timeout(5200)
        await page.keyboard.down('ArrowUp'); await page.wait_for_timeout(1500)
        await page.evaluate("hmr.wasm.giveItem(0, 12)"); await page.wait_for_timeout(300)
        print('slot:', await page.inner_text('#slot'))
        await page.keyboard.press('KeyE'); await page.wait_for_timeout(400)
        print('guard after E:', await page.evaluate("hmr.wasm.kGuard(0)"), 'chip:', await page.inner_text('#trychip'))
        await page.screenshot(path=OUT + 'try_on.png')
        for kind in (3, 4, 5):
            await page.evaluate(f"hmr.wasm.debugThrow({kind}, 0, 2)"); await page.wait_for_timeout(1100)
            print(f'kind {kind}: spin', await page.evaluate("hmr.wasm.kSpin ? hmr.wasm.kSpin(0) : 'n/a'"), 'toast:', await page.inner_text('#toast'))
        await page.screenshot(path=OUT + 'try_caught.png')
        await page.wait_for_timeout(5600)
        print('guard later:', await page.evaluate("hmr.wasm.kGuard(0)"), 'toast:', await page.inner_text('#toast'), 'chip hidden:', await page.evaluate("document.getElementById('trychip').hidden"))
        await page.evaluate("hmr.wasm.debugThrow(3, 0, 2)"); await page.wait_for_timeout(1100)
        print('unguarded exception toast:', await page.inner_text('#toast'))
        # CPU uses try when something is coming
        await page.evaluate("hmr.wasm.giveItem(1, 12)"); await page.wait_for_timeout(1500)
        print('cpu1 still holding try:', await page.evaluate("hmr.wasm.kItem(1)"), 'guard', await page.evaluate("hmr.wasm.kGuard(1)"))
        await page.evaluate("hmr.wasm.debugThrow(4, 1, 0)"); await page.wait_for_timeout(1500)
        print('cpu1 after promise: item', await page.evaluate("hmr.wasm.kItem(1)"), 'guard', await page.evaluate("hmr.wasm.kGuard(1)"), 'toast:', await page.inner_text('#toast'))
        # roll distribution
        print(errs or 'no errors'); await b.close()
asyncio.run(run())
