import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page = await (await b.new_context(viewport={"width": 1280, "height": 860})).new_page()
        await page.route("**/fonts.*/**", lambda r: r.abort())
        errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
        await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(700)
        await page.evaluate("hmr.loadTrack(0)"); await page.wait_for_timeout(300)
        print('items:', await page.evaluate("[...document.querySelectorAll('#items .item b')].map(b=>b.textContent)"))
        await page.screenshot(path=OUT + 'z_title.png')
        await page.evaluate("hmr.st.ap = true"); await page.click('#go'); await page.wait_for_timeout(6500)
        async def node(label):
            await page.evaluate("window.__ev = []"); await page.evaluate("hmr.wasm.debugThrow(5, 0, 2)"); await page.wait_for_timeout(1800)
            ev = await page.evaluate("window.__ev")
            print(label, 'hit', len([e for e in ev if e[0]==5 and e[1]==0]), 'rode over', len([e for e in ev if e[0]==25 and e[1]==0]), '| toast:', await page.inner_text('#toast'))
        await node('no z-index   vs node_modules:')
        await page.wait_for_timeout(3000)
        await page.evaluate("hmr.wasm.giveItem(0, 14)"); await page.wait_for_timeout(1000)
        print('ztop', await page.evaluate("hmr.wasm.kZTop(0)"), '| chip:', await page.inner_text('#zchip'), '| my tag:', await page.evaluate("[...document.querySelectorAll('.tag')].filter(t=>!t.hidden).map(t=>t.textContent)"))
        await node('z-index      vs node_modules:')
        await page.evaluate("window.__ev = []"); await page.evaluate("hmr.wasm.debugThrow(3, 0, 2)"); await page.wait_for_timeout(1800)
        print('z-index      vs Exception: hit', len([e for e in await page.evaluate("window.__ev") if e[0]==5 and e[1]==0]), '(still hits)')
        # a CPU with z-index shows through the scenery
        await page.evaluate("for (const k of [1,2,3]) hmr.wasm.giveItem(k, 14)"); await page.wait_for_timeout(1500)
        await page.screenshot(path=OUT + 'z_cpu.png')
        print('cpu ztop:', await page.evaluate("[1,2,3].map(k=>hmr.wasm.kZTop(k))"))
        await page.wait_for_timeout(9500)
        print('me later ztop', await page.evaluate("hmr.wasm.kZTop(0)"), '| toast:', await page.inner_text('#toast'))
        # hidden CPU: control vs hidden, several tries each, Exception thrown at it by me
        for label, hide in (('visible CPU', False), ('hidden CPU ', True)):
            hits = 0
            for t in range(4):
                if hide: await page.evaluate("hmr.wasm.giveItem(1, 13)"); await page.wait_for_timeout(800)
                await page.evaluate("window.__ev = []"); await page.evaluate("hmr.wasm.debugThrow(3, 1, 0)"); await page.wait_for_timeout(1500)
                hits += len([e for e in await page.evaluate("window.__ev") if e[0]==5 and e[1]==1])
                await page.wait_for_timeout(2500)
            print(label, 'hit by Exception', hits, 'of 4', '| hidden now', await page.evaluate("hmr.wasm.kHidden(1)"))
        print(errs or 'no errors'); await b.close()
asyncio.run(run())
