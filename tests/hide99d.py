import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
OV = "(() => { const ov = new Float32Array(hmr.mem.buffer, hmr.wasm.overlayPtr(), 16); return [0,1,2,3].map(k => ov[k*4+3]); })()"
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page = await (await b.new_context(viewport={"width": 1280, "height": 860})).new_page()
        await page.route("**/fonts.*/**", lambda r: r.abort())
        errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
        await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(700)
        await page.evaluate("hmr.loadTrack(0)"); await page.wait_for_timeout(300)
        await page.evaluate("hmr.st.ap = true"); await page.click('#go'); await page.wait_for_timeout(6200)
        # !important blink frames
        await page.evaluate("hmr.wasm.giveItem(0, 2)"); await page.wait_for_timeout(900)
        print('invinc', await page.evaluate("hmr.wasm.kInvinc(0)"))
        for n in range(3):
            await page.screenshot(path=OUT + f'h_imp{n}.png'); await page.wait_for_timeout(110)
        await page.wait_for_timeout(5500)
        # CPU goes hidden: which CPUs are on screen?
        vis = await page.evaluate(OV); print('on screen before:', vis)
        k = next((i for i in (1, 2, 3) if vis[i] > 0), 1)
        await page.screenshot(path=OUT + 'h_cpu_before.png')
        await page.evaluate("window.__ev = []")
        await page.evaluate(f"hmr.wasm.giveItem({k}, 13)"); await page.wait_for_timeout(900)
        print(f'cpu {k} hidden:', await page.evaluate(f"hmr.wasm.kHidden({k})"), 'on screen now:', await page.evaluate(OV), 'toast:', await page.inner_text('#toast'))
        await page.screenshot(path=OUT + 'h_cpu_after.png')
        # an Exception still hits a hidden CPU
        await page.evaluate("window.__ev = []"); await page.evaluate(f"hmr.wasm.debugThrow(3, {k}, 0)"); await page.wait_for_timeout(2000)
        print('hidden CPU hit by Exception:', len([e for e in await page.evaluate("window.__ev") if e[0] == 5 and e[1] == k]))
        await page.wait_for_timeout(6500)
        print(f'cpu {k} hidden later:', await page.evaluate(f"hmr.wasm.kHidden({k})"))
        # me hidden (autopilot uses it after half a second)
        await page.evaluate("hmr.wasm.giveItem(0, 13)"); await page.wait_for_timeout(1000)
        print('me hidden:', await page.evaluate("hmr.wasm.kHidden(0)"), '| chip:', await page.inner_text('#hidchip'), '| tag:', await page.evaluate("[...document.querySelectorAll('.tag')].filter(t=>!t.hidden).map(t=>t.textContent)"))
        await page.screenshot(path=OUT + 'h_me.png')
        await page.evaluate("window.__ev = []"); await page.evaluate("hmr.wasm.debugThrow(3, 0, 2)"); await page.wait_for_timeout(2000)
        print('hidden me hit by Exception:', len([e for e in await page.evaluate("window.__ev") if e[0] == 5 and e[1] == 0]))
        await page.wait_for_timeout(6500)
        print('me later:', await page.evaluate("hmr.wasm.kHidden(0)"), '| toast:', await page.inner_text('#toast'))
        print(errs or 'no errors'); await b.close()
asyncio.run(run())
