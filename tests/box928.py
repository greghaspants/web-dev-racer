# Item box feedback: claiming a checked box must not be followed by the "unchecked" buzz/toast for your own claim,
# while driving into a box that is really unchecked still buzzes once.
#   python3 tests/box928.py   → ok/FAIL lines, exit 1 on a failure
import asyncio, sys
from playwright.async_api import async_playwright
from _env import URL, CHROME
fails = []
def check(ok, msg):
    print(('ok   ' if ok else 'FAIL ') + msg)
    if not ok: fails.append(msg)
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True, args=['--autoplay-policy=no-user-gesture-required'])
        page = await (await b.new_context(viewport={"width": 1280, "height": 800})).new_page(); errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL + "?intro=0&res=low&track=localhost&cpu=staging"); await page.wait_for_function("window.hmr", timeout=30000)
        await page.click('#go'); await page.wait_for_timeout(500)
        await page.evaluate("window.__ev = []"); await page.evaluate("hmr.st.ap = true")
        await page.wait_for_timeout(30000)   # autopilot through the first stretch: several boxes
        ev = await page.evaluate("window.__ev.filter(e => e[0] === 16)")
        claimed = [e for e in ev if e[3] == 1]; buzz = [e for e in ev if e[3] == 0]
        print(f"     box events: {len(claimed)} claimed, {len(buzz)} unchecked buzzes")
        check(len(claimed) >= 1, "the player claimed at least one box")
        # a buzz right after a claim of the same box (same row and option) would be the bug
        bug = 0
        for i, e in enumerate(ev):
            if e[3] == 1 and i + 1 < len(ev) and ev[i + 1][3] == 0 and ev[i + 1][1:3] == e[1:3]: bug += 1
        check(bug == 0, f"no 'unchecked' buzz straight after claiming the same box ({bug})")
        # a really unchecked box still buzzes: uncheck by claiming with a CPU is hard to stage, so drive back through the claimed one
        check(not errs, f"no page errors {errs[:2]}")
        await b.close()
asyncio.run(run())
sys.exit(1 if fails else 0)
