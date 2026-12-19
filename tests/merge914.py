# git merge (item 16): merges you ahead of the racer in front; conflicts on a hit; CPUs use it; lab has 16 rows.
import asyncio, collections
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
async def fresh(b, qs="?intro=0&track=localhost"):
    page = await (await b.new_context(viewport={"width": 1280, "height": 800})).new_page()
    errs = []
    await page.route("**/fonts.*/**", lambda r: r.abort())
    page.on("pageerror", lambda e: errs.append(str(e)))
    await page.goto(URL + qs); await page.wait_for_function("window.hmr", timeout=30000)
    return page, errs
async def merge_once(page, label):
    before = await page.evaluate("hmr.wasm.kPlace(0)")
    await page.evaluate("hmr.st.ap = false; window.__ev = []; hmr.wasm.giveItem(0, 16)"); await page.wait_for_timeout(60)
    await page.keyboard.press('e'); await page.wait_for_timeout(60); await page.evaluate("hmr.st.ap = true")
    t0 = await page.evaluate("performance.now()"); shot = False
    for _ in range(80):
        await page.wait_for_timeout(100)
        if not shot and await page.evaluate("hmr.wasm.kMerge(0)") > 0:
            await page.wait_for_timeout(500); await page.screenshot(path=OUT + f'merge_{label}.png'); shot = True
        ev = await page.evaluate("window.__ev")
        done = [e for e in ev if e[0] == 30 and e[1] == 0]
        if done: break
    ev = await page.evaluate("window.__ev")
    start = [e for e in ev if e[0] == 29 and e[1] == 0]
    secs = (await page.evaluate("performance.now()") - t0) / 1000
    print(f"{label}: place {before} -> {await page.evaluate('hmr.wasm.kPlace(0)')} | start {start} | end {done} | {secs:.1f}s | toast: {await page.inner_text('#toast')!r}")
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page, errs = await fresh(b)
        print('lab rows', await page.locator('.lrow').count(), '| title items', await page.locator('#items .item').count(), '|', await page.inner_text('#labState'))
        await page.evaluate("hmr.st.ap = true"); await page.click('#go'); await page.wait_for_timeout(6500)
        await merge_once(page, 'first')
        await page.wait_for_timeout(3000)
        await merge_once(page, 'second')
        # conflict: an Exception hits you mid-merge
        await page.wait_for_timeout(1500)
        await page.evaluate("hmr.st.ap = false; window.__ev = []; hmr.wasm.giveItem(0, 16)"); await page.wait_for_timeout(60); await page.keyboard.press('e'); await page.wait_for_timeout(30)
        merging = await page.evaluate("hmr.wasm.kMerge(0)"); await page.evaluate("hmr.st.ap = true")
        await page.evaluate("hmr.wasm.debugThrow(3, 0, 2)"); await page.wait_for_timeout(1200)
        ev = await page.evaluate("window.__ev")
        print('conflict: merging', merging, '| end', [e for e in ev if e[0] == 30 and e[1] == 0], '| hit', [e for e in ev if e[0] == 5 and e[1] == 0], '| kMerge now', await page.evaluate("hmr.wasm.kMerge(0)"))
        # from 1st: "Already up to date" and a small nudge
        for _ in range(100):
            if await page.evaluate("hmr.wasm.kPlace(0)") == 1: break
            await page.wait_for_timeout(100)
        await page.evaluate("hmr.st.ap = false; window.__ev = []; hmr.wasm.giveItem(0, 16)"); await page.wait_for_timeout(60); await page.keyboard.press('e'); await page.wait_for_timeout(60); await page.evaluate("hmr.st.ap = true")
        await page.wait_for_timeout(300)
        print('from 1st:', [e for e in await page.evaluate("window.__ev") if e[0] in (29, 30)], '| boost', await page.evaluate("hmr.wasm.kBoost(0)"), '| toast', repr(await page.inner_text('#toast')))
        print('errors', errs or 'none'); await page.context.close()
        # old saved lab mask 0xFFFE ("all on" before item 16) still means all on
        page, errs = await fresh(b)
        await page.evaluate("localStorage.setItem('wdr.items', String(0xFFFE))"); await page.reload(); await page.wait_for_function("window.hmr")
        print('old all-on mask ->', hex(await page.evaluate("hmr.wasm.getItemMask()")), '|', await page.inner_text('#labState'))
        # CPUs with only git merge on, a full minute
        await page.click('[data-only="16"]')
        await page.evaluate("hmr.st.ap = true; window.__ev = []"); await page.click('#go'); await page.wait_for_timeout(70000)
        ev = await page.evaluate("window.__ev")
        starts = collections.Counter(e[1] for e in ev if e[0] == 29); ends = collections.Counter(('merged', 'timeout', 'conflict')[e[3]] for e in ev if e[0] == 30)
        print('only-merge race: merges started per kart', dict(starts), '| outcomes', dict(ends), '| up-to-date', sum(1 for e in ev if e[0] == 29 and e[3] == 1), '| errors', errs or 'none')
        await b.close()
asyncio.run(run())
