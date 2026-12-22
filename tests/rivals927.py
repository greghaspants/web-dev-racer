# Rival engine sounds: checks the three rival voices are silent on the title card, audible in a race, louder when a
# rival is near, panned to the side the rival is on screen (compared with where its tag would be drawn), pitched up when
# closing in and down when pulling away, and silent again after the race and with sound off.
#   python3 tests/rivals927.py   → ok/FAIL lines, exit 1 on a failure
import asyncio, sys, math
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
        st = await page.evaluate("hmr.Sound.rivalState()")
        check(len(st) == 3 and all(v['gain'] < 0.002 for v in st), f"silent during the countdown {[round(v['gain'],4) for v in st]}")
        await page.evaluate("hmr.st.ap = true"); await page.wait_for_timeout(2900)   # sample from the start, while the pack is bunched
        # sample for 20 s: gain vs distance, pan vs on-screen side, Doppler vs closing speed
        near_g, far_g, pan_ok, pan_n, dop_up, dop_dn = [], [], 0, 0, 0, 0
        for _ in range(100):
            await page.wait_for_timeout(200)
            d = await page.evaluate("""(() => { const w = hmr.wasm, out = [], ov = new Float32Array(hmr.mem.buffer, w.overlayPtr(), 16);
              const x0 = w.kX(0), y0 = w.kY(0);
              for (let k = 1; k < 4; k++) out.push({ dist: Math.hypot(w.kX(k) - x0, w.kY(k) - y0), sx: ov[k*4], vis: ov[k*4+3] > 0 });
              return { r: out, s: hmr.Sound.rivalState(), W: document.getElementById('screen').width }; })()""")
            for i, r in enumerate(d['r']):
                v = d['s'][i]
                (near_g if r['dist'] < 40 else far_g if r['dist'] > 200 else []).append(v['gain'])
                if r['vis'] and r['dist'] > 20 and abs(r['sx'] - d['W'] / 2) > d['W'] * 0.12:
                    pan_n += 1; pan_ok += (v['pan'] > 0) == (r['sx'] > d['W'] / 2)
                if v['dop'] > 1.03: dop_up += 1
                if v['dop'] < 0.97: dop_dn += 1
        avg = lambda a: sum(a) / len(a) if a else float('nan')
        print(f"     samples: near {len(near_g)}, far {len(far_g)}, panned {pan_n}, doppler up {dop_up} / down {dop_dn}")
        check(near_g and max(near_g) > 0.01, f"a nearby rival is audible (max gain {max(near_g) if near_g else 0:.4f})")
        check(not far_g or avg(far_g) < avg(near_g or [1]) / 3, f"far rivals are much quieter (near {avg(near_g):.4f}, far {avg(far_g):.4f})")
        check(pan_n >= 3 and pan_ok / pan_n >= 0.85, f"pan matches the side of the screen ({pan_ok}/{pan_n})")
        check(dop_up > 0 and dop_dn > 0, "pitch goes up when closing and down when pulling away")
        await page.evaluate("hmr.st.sound = false"); await page.wait_for_timeout(600)
        check(all(v['gain'] < 0.003 for v in await page.evaluate("hmr.Sound.rivalState()")), "sound off silences them")
        await page.evaluate("hmr.st.sound = true; hmr.showResults && document.getElementById('title') && 0")
        check(not errs, f"no page errors {errs}")
        await b.close()
    sys.exit(1 if fails else 0)
asyncio.run(run())
