# pointer-events: none (item 18): drag, cut, right-click, click() and grab go straight through; thrown things still hit.
# For each attack: the racer in 2nd uses it on the leader, once with the leader protected and once without.
import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
NAMES = {6: 'Drag & Drop', 10: 'Cut & paste', 9: 'right-click', 8: 'click() ripple', 11: 'Grab & pan'}
LANDED = {6: (9,), 10: (18,), 9: (17,), 8: (5,), 11: (5,)}  # E_DRAG, E_CUT, E_MENU, E_HIT
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page = await (await b.new_context(viewport={"width": 1280, "height": 800})).new_page()
        errs = []
        await page.route("**/fonts.*/**", lambda r: r.abort()); page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL + "?intro=0&track=localhost"); await page.wait_for_function("window.hmr", timeout=30000)
        await page.evaluate("hmr.st.ap = true"); await page.click('#go'); await page.wait_for_timeout(6000)
        # your own: chip, sign over the kart, expiry
        await page.evaluate("window.__ev = []; hmr.wasm.debugUse(0, 18)"); await page.wait_for_timeout(400)
        await page.screenshot(path=OUT + 'noptr_self.png')
        print('self: kNoPtr', await page.evaluate("hmr.wasm.kNoPtr(0)"), '| chip', repr(await page.inner_text('#nopchip')))
        place = "k => hmr.wasm.kPlace(k)"
        for attack in (6, 10, 9, 8, 11):
            for protect in (True, False):
                for _ in range(40):  # wait until nobody is still protected from the last round
                    busy = await page.evaluate("[0,1,2,3].some(k => hmr.wasm.kNoPtr(k) > 0)")
                    if not busy: break
                    await page.wait_for_timeout(250)
                L, A = await page.evaluate("[1,2].map(p => [0,1,2,3].find(k => hmr.wasm.kPlace(k) === p))")
                dist = await page.evaluate(f"Math.hypot(hmr.wasm.kX({L}) - hmr.wasm.kX({A}), hmr.wasm.kY({L}) - hmr.wasm.kY({A}))")
                await page.evaluate("window.__ev = []")
                if protect: await page.evaluate(f"hmr.wasm.debugUse({L}, 18)")
                await page.evaluate(f"hmr.wasm.debugUse({A}, {attack})")
                await page.wait_for_timeout(1400 if attack == 11 else 300)
                ev = await page.evaluate("window.__ev")
                blocked = [e for e in ev if e[0] == 32 and e[1] == L]
                landed = [e for e in ev if e[0] in LANDED[attack] and e[1] == L]
                print(f"{NAMES[attack]:15} leader {'protected  ' if protect else 'unprotected'} gap {dist:5.0f} | blocked {len(blocked)} landed {len(landed)}")
                await page.wait_for_timeout(3200)
        # thrown things still hit a protected racer
        await page.wait_for_timeout(1000)
        await page.evaluate("window.__ev = []; hmr.wasm.debugUse(0, 18); hmr.wasm.debugThrow(3, 0, 2)"); await page.wait_for_timeout(1500)
        print('Exception at a protected racer: hit', sum(1 for e in await page.evaluate("window.__ev") if e[0] == 5 and e[1] == 0))
        await page.wait_for_timeout(8000)
        print('expiry event (33) for racer 0:', any(e[0] == 33 and e[1] == 0 for e in await page.evaluate("window.__ev")))
        print('errors', errs or 'none'); await b.close()
asyncio.run(run())
