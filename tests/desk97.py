import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
st = lambda p: p.evaluate("(() => { const c = document.getElementById('screen'), r = c.getBoundingClientRect(), l = document.getElementById('legend').getBoundingClientRect(); return { big: document.getElementById('win').classList.contains('big'), canvas: [Math.round(r.width), Math.round(r.height)], render: [c.width, c.height], legendTop: Math.round(l.top), legendH: Math.round(l.height), vh: innerHeight, lock: document.documentElement.classList.contains('play-lock') }; })()")
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        for (w, h) in [(1280, 860), (1920, 1080), (900, 640), (1366, 600)]:
            ctx = await b.new_context(viewport={"width": w, "height": h}); page = await ctx.new_page()
            await page.route("**/fonts.*/**", lambda r: r.abort())
            errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
            await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
            await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(900)
            print(f'{w}x{h} title:', (await st(page))['big'])
            await page.click('#go'); await page.wait_for_timeout(5500)
            print('   racing:', await st(page), errs or '')
            await page.screenshot(path=OUT + f'd97_{w}.png')
            await ctx.close()
        ctx = await b.new_context(viewport={"width": 1280, "height": 860}); page = await ctx.new_page()
        await page.route("**/fonts.*/**", lambda r: r.abort())
        errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
        await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(900)
        # keyboard start: Enter on the focused button, and the title's ArrowUp
        await page.keyboard.press('ArrowUp'); await page.wait_for_timeout(600); print('start with ArrowUp ->', (await st(page))['big'])
        await page.keyboard.press('Escape'); await page.wait_for_timeout(500); print('Esc ->', await st(page))
        print('race still live after Esc:', await page.evaluate("hmr.wasm.kPlace(0) > 0 && !document.getElementById('title').hidden === false"))
        await page.evaluate("hmr.showResults()"); await page.wait_for_timeout(500); await page.click('#again'); await page.wait_for_timeout(800)
        print('Race again ->', (await st(page))['big'])
        await page.keyboard.press('KeyF'); await page.wait_for_timeout(300); print('F toggles off ->', (await st(page))['big'])
        await page.keyboard.press('KeyF'); await page.wait_for_timeout(300); print('F toggles on ->', (await st(page))['big'])
        # E uses an item
        await page.wait_for_timeout(5500)
        await page.evaluate("hmr.wasm.giveItem(0, 1)"); await page.wait_for_timeout(200); before = await page.evaluate("hmr.wasm.kItem(0)")
        await page.keyboard.press('KeyE'); await page.wait_for_timeout(400); print('item before/after E:', before, await page.evaluate("hmr.wasm.kItem(0)"))
        print(errs or 'no errors'); await b.close()
asyncio.run(run())
