import asyncio, collections
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
async def fresh(b, w=1100, h=700):
    page = await (await b.new_context(viewport={"width": w, "height": h})).new_page()
    errs = []
    await page.route("**/fonts.*/**", lambda r: r.abort())
    page.on("pageerror", lambda e: errs.append(str(e)))
    await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
    await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(600)
    return page, errs
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page, errs = await fresh(b)
        print('rows', await page.locator('.lrow').count(), '| state:', await page.inner_text('#labState'))
        print('title:', await page.inner_text('#ttlTrack'))
        await page.locator('#lab').scroll_into_view_if_needed()
        await page.screenshot(path=OUT + 'lab-all.png')
        # only blur
        await page.click('[data-only="15"]')
        print('mask', await page.evaluate("hmr.wasm.getItemMask()"), '| state:', await page.inner_text('#labState'))
        print('checked boxes', await page.evaluate("[...document.querySelectorAll('.lrow input')].filter(i=>i.checked).map(i=>i.dataset.i)"))
        print('title:', await page.inner_text('#ttlTrack'))
        # untick/tick one by hand
        await page.check('#lab1 input'); await page.check('#lab3 input'); await page.uncheck('#lab15 input')
        print('mask after hand toggles', hex(await page.evaluate("hmr.wasm.getItemMask()")), '(want 0xa)')
        await page.screenshot(path=OUT + 'lab-some.png')
        # persistence
        await page.reload(); await page.wait_for_function("window.hmr", timeout=30000); await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(600)
        print('mask after reload', hex(await page.evaluate("hmr.wasm.getItemMask()")))
        await page.click('#labAll'); print('all on ->', hex(await page.evaluate("hmr.wasm.getItemMask()")))
        # race with only blur: who gets what
        await page.click('[data-only="15"]'); await page.evaluate("hmr.intro.end && hmr.intro.end()"); await page.wait_for_timeout(400)
        await page.evaluate("hmr.st.ap = true; window.__ev = []"); await page.click('#go')
        seen_blur = 0; mine = collections.Counter()
        for _ in range(60):
            await page.wait_for_timeout(1000)
            if await page.evaluate("hmr.wasm.kBlur(0)") > 0: seen_blur += 1
        ev = await page.evaluate("window.__ev")
        used = collections.Counter(e[2] for e in ev if e[0] == 4); got = collections.Counter(e[2] for e in ev if e[0] == 3)
        print('only-blur race: used', dict(used), '| E_BLUR events', sum(1 for e in ev if e[0]==27), '| player blurred seconds', seen_blur, '| place', await page.evaluate("hmr.wasm.kPlace(0)"))
        print('errors', errs or 'none'); await page.context.close()
        # all off
        page, errs = await fresh(b)
        await page.click('#labNone'); print('state:', await page.inner_text('#labState'), '| title:', await page.inner_text('#ttlTrack'))
        await page.evaluate("hmr.st.ap = true; window.__ev = []"); await page.click('#go'); await page.wait_for_timeout(40000)
        ev = await page.evaluate("window.__ev")
        print('all-off race: item uses', sum(1 for e in ev if e[0]==4), 'item events', sum(1 for e in ev if e[0]==3), 'box events', sum(1 for e in ev if e[0]==16), 'tick', await page.evaluate("hmr.wasm.kLap(0)"), 'errors', errs or 'none')
        await page.context.close()
        # phone width layout
        page, errs = await fresh(b, 390, 800)
        await page.locator('#lab').scroll_into_view_if_needed(); await page.screenshot(path=OUT + 'lab-phone.png')
        print('phone overflow x:', await page.evaluate("document.documentElement.scrollWidth > innerWidth"))
        await b.close()
asyncio.run(run())
