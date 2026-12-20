# Gamepad support: replaces navigator.getGamepads with a fake "standard" pad the test can press, then checks
# that A starts a race from the title card, A + stick drives and steers, X uses an item, the hint and legend
# switch to pad glyphs, View toggles autopilot, a key press switches back to keyboard, and nothing throws.
#   python3 tests/gamepad925.py        → prints ok/FAIL lines; exits 1 on a failure. Screenshot: tests/out/pad_legend.png
import asyncio, sys
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
FAKE = """
(() => {
  const btn = () => ({ pressed: false, touched: false, value: 0 });
  const pad = { id: 'Fake standard pad', index: 0, connected: true, mapping: 'standard', timestamp: 0,
    axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn),
    vibrationActuator: { playEffect: (t, o) => { (window.__rumbles ||= []).push(o.duration); return Promise.resolve('complete'); } } };
  window.__pad = {
    press(i, on = true) { pad.buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 }; pad.timestamp++; },
    stick(x) { pad.axes[0] = x; pad.timestamp++; },
  };
  navigator.getGamepads = () => [pad, null, null, null];
})();
"""
fails = []
def check(ok, msg):
    print(('ok   ' if ok else 'FAIL ') + msg)
    if not ok: fails.append(msg)
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        ctx = await b.new_context(viewport={"width": 1280, "height": 800})
        await ctx.add_init_script(FAKE)
        page = await ctx.new_page(); errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL + "?intro=0&res=low&track=localhost"); await page.wait_for_function("window.hmr", timeout=30000)
        await page.wait_for_timeout(900)   # the title card has to settle before a press counts
        await page.evaluate("__pad.press(0)"); await page.wait_for_timeout(150); await page.evaluate("__pad.press(0, false)")
        await page.wait_for_timeout(300)
        check(await page.evaluate("document.getElementById('title').hidden"), "A on the title card starts a race")
        check(await page.evaluate("document.documentElement.classList.contains('pad')"), "pad mode is on (html.pad)")
        await page.wait_for_timeout(3300)   # countdown
        a0 = await page.evaluate("hmr.wasm.kAng(0)")
        await page.evaluate("__pad.press(0)"); await page.wait_for_timeout(1500)
        sp = await page.evaluate("hmr.wasm.kSpeed(0)")
        check(sp > 1.5, f"holding A drives (speed {sp:.2f})")
        await page.evaluate("__pad.stick(1)"); await page.wait_for_timeout(600)
        a1 = await page.evaluate("hmr.wasm.kAng(0)")
        await page.evaluate("__pad.stick(0)")
        check(abs(a1 - a0) > 0.2, f"stick right steers (heading changed {a1 - a0:+.2f})")
        await page.evaluate("hmr.wasm.giveItem(0, 4)"); await page.wait_for_timeout(200)
        hint = await page.evaluate("[document.getElementById('keyhint').hidden, document.getElementById('keyhint').textContent]")
        check(hint[0] is False and 'X' in hint[1], f"item hint shows the X button: {hint}")
        await page.evaluate("window.__ev = []; __pad.press(2)"); await page.wait_for_timeout(120); await page.evaluate("__pad.press(2, false)")
        await page.wait_for_timeout(200)
        used = await page.evaluate("__ev.filter(e => e[0] === 4 && e[1] === 0).length")
        check(used == 1 and await page.evaluate("hmr.wasm.kItem(0)") == 0, f"X uses the item once (uses {used})")
        await page.locator('#win').screenshot(path=OUT + 'pad_legend.png')
        leg = await page.evaluate("[getComputedStyle(document.getElementById('padlegend')).display, getComputedStyle(document.getElementById('legend')).display]")
        check(leg[0] != 'none' and leg[1] == 'none', f"pad legend shown instead of the keyboard one: {leg}")
        await page.evaluate("__pad.press(8)"); await page.wait_for_timeout(100); await page.evaluate("__pad.press(8, false)"); await page.wait_for_timeout(100)
        check(await page.evaluate("hmr.st.ap") is True, "View toggles autopilot")
        await page.evaluate("__pad.press(8)"); await page.wait_for_timeout(100); await page.evaluate("__pad.press(8, false)"); await page.wait_for_timeout(100)
        await page.evaluate("__pad.press(0, false)")
        await page.keyboard.down('ArrowUp'); await page.wait_for_timeout(200); await page.keyboard.up('ArrowUp')
        check(not await page.evaluate("document.documentElement.classList.contains('pad')"), "a key press switches back to keyboard mode")
        # half-way on the stick steers less than full lock
        async def turn(x):
            await page.evaluate("hmr.st.ap = false; __pad.press(0)")
            b0 = await page.evaluate("hmr.wasm.kAng(0)")
            await page.evaluate(f"__pad.stick({x})"); await page.wait_for_timeout(400)
            b1 = await page.evaluate("hmr.wasm.kAng(0)"); await page.evaluate("__pad.stick(0)"); await page.wait_for_timeout(500)
            return abs(b1 - b0)
        half, full = await turn(0.55), await turn(1.0)
        check(0 < half < full, f"half stick turns less than full stick ({half:.2f} < {full:.2f})")
        await page.screenshot(path=OUT + 'pad_page.png')
        # results card: A races again (after it has settled)
        await page.evaluate("__pad.press(0, false); document.getElementById('results').hidden = false")
        await page.evaluate("__pad.press(0)"); await page.wait_for_timeout(120); await page.evaluate("__pad.press(0, false)")
        await page.wait_for_timeout(150)
        check(await page.evaluate("!document.getElementById('results').hidden"), "a press right as results appear is ignored")
        await page.wait_for_timeout(800)
        await page.evaluate("__pad.press(0)"); await page.wait_for_timeout(120); await page.evaluate("__pad.press(0, false)"); await page.wait_for_timeout(300)
        check(await page.evaluate("document.getElementById('results').hidden"), "A on the results card races again")
        check(not errs, f"no page errors {errs}")
        await b.close()
    sys.exit(1 if fails else 0)
asyncio.run(run())
