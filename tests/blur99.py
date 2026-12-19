import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
CLOUDS = "(() => { let n = 0; for (let i = 0; i < 24; i++) {} return n; })()"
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
        F = "document.getElementById('screen').style.filter"
        # a cloud just ahead of me
        await page.evaluate("window.__ev = []; hmr.wasm.debugThrow(15, 0, 2)"); await page.wait_for_timeout(120)
        await page.screenshot(path=OUT + 'blur_cloud.png')
        seen = []
        for i in range(40):
            await page.wait_for_timeout(100)
            seen.append((await page.evaluate("hmr.wasm.kBlur(0)"), await page.evaluate(F)))
            if i == 9: await page.screenshot(path=OUT + 'blur_me.png')
        print('blur ticks / canvas filter over 4 s:', [s for s in seen[::5]])
        ev = await page.evaluate("window.__ev")
        print('events:', [e for e in ev if e[0] == 27], '| chip seen:', await page.evaluate("document.getElementById('blurchip').hidden"), '| filter now:', repr(await page.evaluate(F)))
        # !important is immune
        await page.wait_for_timeout(1500)
        await page.evaluate("hmr.wasm.giveItem(0, 2)"); await page.wait_for_timeout(800)
        await page.evaluate("window.__ev = []; hmr.wasm.debugThrow(15, 0, 2)"); await page.wait_for_timeout(2500)
        print('!important through a cloud: blurred events', len([e for e in await page.evaluate("window.__ev") if e[0] == 27 and e[1] == 0]), 'invinc', await page.evaluate("hmr.wasm.kInvinc(0)"))
        await page.wait_for_timeout(5000)
        # a CPU drives into my cloud
        await page.evaluate("window.__ev = []; hmr.wasm.debugThrow(15, 1, 0)")
        got = None
        for i in range(30):
            await page.wait_for_timeout(100)
            if await page.evaluate("hmr.wasm.kBlur(1)") > 0 and got is None:
                got = i; await page.wait_for_timeout(150)
                await page.screenshot(path=OUT + 'blur_cpu.png')
                tags = await page.evaluate("[...document.querySelectorAll('.tag')].filter(t=>!t.hidden).map(t=>t.textContent)")
        print('CPU 1 blurred after', got, 'x 100 ms | toast:', await page.inner_text('#toast'), '| tags:', tags if got is not None else '-')
        # clouds go away after 15 s
        await page.wait_for_timeout(15500)
        print('clouds still out after 15 s:', await page.evaluate("hmr.wasm.debugClouds ? hmr.wasm.debugClouds() : 'n/a'"))
        print(errs or 'no errors'); await b.close()
asyncio.run(run())
