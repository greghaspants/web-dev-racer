# float: left (item 17): a 2 s straight line to a waypoint further up the track, lifted over terrain, untouchable.
#   python3 tests/float914.py                      all four tracks, six floats each
#   python3 tests/float914.py canyon falls         just those
#   python3 tests/float914.py cpu                  a minute on Commit Forest with only float: left switched on
import asyncio, collections, math, sys
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT

async def open_page(b, errs, qs):
    page = await (await b.new_context(viewport={"width": 1280, "height": 800})).new_page()
    await page.route("**/fonts.*/**", lambda r: r.abort()); page.on("pageerror", lambda e: errs.append(str(e)))
    await page.goto(URL + qs); await page.wait_for_function("window.hmr", timeout=30000)
    return page

async def floats(b, errs, track):
    page = await open_page(b, errs, f"?intro=0&track={track}")
    await page.evaluate("hmr.st.ap = true"); await page.click('#go'); await page.wait_for_timeout(5000)
    print(track)
    for n in range(6):
        await page.evaluate("hmr.st.ap = false; window.__ev = []; hmr.wasm.giveItem(0, 17)"); await page.wait_for_timeout(50)
        await page.keyboard.press('e'); await page.wait_for_timeout(50); await page.evaluate("hmr.st.ap = true")
        if n == 1: await page.evaluate("hmr.wasm.debugThrow(3, 0, 2)")  # an Exception thrown at a floating kart
        pts = []
        for i in range(28):
            pts.append(await page.evaluate("[hmr.wasm.kX(0), hmr.wasm.kY(0), hmr.wasm.kZ(0), hmr.wasm.kFloat(0), hmr.wasm.kSpeed(0)]"))
            if n == 0 and i == 8: await page.screenshot(path=OUT + f'float_{track}.png')
            await page.wait_for_timeout(100)
        ev = await page.evaluate("window.__ev")
        fl = [e for e in ev if e[0] == 31 and e[1] == 0]
        fpts = [q for q in pts if q[3] > 0]
        dev = 0
        if len(fpts) > 2:  # how far the floating points stray from a straight line
            (x0, y0), (x1, y1) = fpts[0][:2], fpts[-1][:2]; L = math.hypot(x1 - x0, y1 - y0) or 1
            dev = max(abs((x1 - x0) * (y0 - q[1]) - (x0 - q[0]) * (y1 - y0)) / L for q in fpts)
        after = [q[4] for q in pts if q[3] == 0][-6:]
        print('  ', dict(skip=fl[0][2] if fl else None, secs=round(len(fpts) / 10, 1), off_line=round(dev, 2),
                         rise=round(max(q[2] for q in pts) - pts[0][2], 1), hit=sum(1 for e in ev if e[0] == 5 and e[1] == 0),
                         respawn=sum(1 for e in ev if e[0] == 11 and e[1] == 0), wall=sum(1 for e in ev if e[0] == 12 and e[1] == 0), grabbed=sum(1 for e in ev if e[0] in (9, 18) and e[1] == 0), done=await page.evaluate('hmr.wasm.kDone(0)'),
                         min_speed_after=round(min(after), 2) if after else None))
        await page.wait_for_timeout(500)
    await page.context.close()

async def cpu(b, errs):
    page = await open_page(b, errs, "?intro=0&track=forest")
    await page.click('[data-only="17"]'); await page.evaluate("hmr.st.ap = true; window.__ev = []"); await page.click('#go')
    await page.wait_for_timeout(65000)
    ev = await page.evaluate("window.__ev")
    print('only-float race: floats per kart', dict(collections.Counter(e[1] for e in ev if e[0] == 31)),
          '| skips', sorted(e[2] for e in ev if e[0] == 31), '| respawns', sum(1 for e in ev if e[0] == 11),
          '| laps', [await page.evaluate(f"hmr.wasm.kLap({k})") for k in range(4)])
    await page.click('#labAll')
    await page.context.close()

async def run():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        for what in sys.argv[1:] or ['localhost', 'canyon', 'forest', 'falls']:
            await (cpu(b, errs) if what == 'cpu' else floats(b, errs, what))
        print('errors', errs or 'none'); await b.close()
asyncio.run(run())
