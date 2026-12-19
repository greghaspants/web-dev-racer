import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
F = "document.getElementById('screen').style.filter"
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page = await (await b.new_context(viewport={"width": 1280, "height": 860})).new_page()
        await page.route("**/fonts.*/**", lambda r: r.abort())
        errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
        await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(700)
        await page.evaluate("hmr.loadTrack(0)"); await page.wait_for_timeout(300)
        await page.evaluate("hmr.st.ap = true"); await page.click('#go'); await page.wait_for_timeout(7000)
        # 1. blurred, then Hot Reload clears it
        await page.evaluate("window.__ev = []; hmr.wasm.debugThrow(15, 0, 2)")
        for _ in range(40):
            await page.wait_for_timeout(50)
            if await page.evaluate("hmr.wasm.kBlur(0)") > 100: break
        print('blurred:', await page.evaluate("hmr.wasm.kBlur(0)"), await page.evaluate(F))
        await page.evaluate("hmr.wasm.giveItem(0, 1)"); await page.wait_for_timeout(700)
        await page.evaluate("window.__ev.length = 0; hmr.wasm.giveItem(0, 1)"); await page.wait_for_timeout(100)
        await page.keyboard.press('e'); await page.wait_for_timeout(250)
        ev = await page.evaluate("window.__ev")
        print('after Hot Reload: kBlur', await page.evaluate("hmr.wasm.kBlur(0)"), 'sharp', await page.evaluate("hmr.wasm.kSharp(0)"), 'filter', repr(await page.evaluate(F)), '| E_UNBLUR', sum(1 for e in ev if e[0]==28), '| toast:', await page.evaluate("document.querySelector('.toast, #toast')?.textContent"))
        # 2. while boosting, a cloud doesn't blur
        await page.evaluate("window.__ev.length = 0; hmr.wasm.debugThrow(15, 0, 2)"); await page.wait_for_timeout(1000)
        print('cloud during Hot Reload boost: blur events', sum(1 for e in await page.evaluate("window.__ev") if e[0]==27 and e[1]==0), 'kBlur', await page.evaluate("hmr.wasm.kBlur(0)"))
        # 3. once the boost has worn off a cloud blurs again
        await page.wait_for_timeout(2500)
        await page.evaluate("window.__ev.length = 0; hmr.wasm.debugThrow(15, 0, 2)"); await page.wait_for_timeout(1500)
        print('after boost over: blur events', sum(1 for e in await page.evaluate("window.__ev") if e[0]==27 and e[1]==0), 'kBlur', await page.evaluate("hmr.wasm.kBlur(0)"))
        print('errors', errs or 'none'); await b.close()
asyncio.run(run())
