# Right-click "Slow down": the 4 s slow-down must only count down while the racer is driving. If it ticks away while they are
# held in the air (Drag & Drop), respawning or floating, the dialog and toast appear but nothing happens.
#   python3 tests/slow929.py   → ok/FAIL lines, exit 1 on a failure
import asyncio, sys
from playwright.async_api import async_playwright
from _env import URL, CHROME
fails = []
def check(ok, msg):
    print(('ok   ' if ok else 'FAIL ') + msg)
    if not ok: fails.append(msg)
JS = """async (track) => {
  hmr.loadTrack(track); await new Promise(r => setTimeout(r, 50));
  const w = hmr.wasm; w.setDifficulty(0); hmr.startRace();
  for (let i = 0; i < 400; i++) { w.step(16); w.evClear(); }
  // last place grabs everyone ahead (Drag & Drop holds them in the air), then right-clicks the one just ahead
  let last = -1; for (let k = 0; k < 4; k++) if (w.kPlace(k) === 4) last = k;
  w.debugUse(last, 6); w.step(16);
  let ahead = -1; for (let k = 0; k < 4; k++) if (w.kPlace(k) === 3) ahead = k;
  const held = w.kRespawn(ahead) > 0;
  w.debugUse(last, 9);
  const start = w.kThrottle(ahead); let resp = w.kRespawn(ahead), minDuring = start, n = 0;
  while (w.kRespawn(ahead) > 0 && n++ < 400) { w.step(16); w.evClear(); minDuring = Math.min(minDuring, w.kThrottle(ahead)); }
  return { held, start, afterHold: w.kThrottle(ahead), minDuring, ticksHeld: n };
}"""
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page = await (await b.new_context(viewport={"width": 1100, "height": 800})).new_page(); errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL + ("&" if "?" in URL else "?") + "intro=0"); await page.wait_for_function("window.hmr", timeout=60000)
        for tr in range(4):
            r = await page.evaluate(JS, tr)
            print("    ", r)
            if not r['held'] or r['start'] == 0:
                print(f"     track {tr}: setup didn't land (held {r['held']}, slow {r['start']}), skipped"); continue
            check(r['afterHold'] == r['start'], f"track {tr}: slow-down kept all {r['start']} steps while held for {r['ticksHeld']} steps (now {r['afterHold']})")
        check(not errs, f"no page errors {errs[:2]}")
        await b.close()
asyncio.run(run())
sys.exit(1 if fails else 0)
