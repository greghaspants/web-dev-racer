# Difficulty tuning: simulates whole races at full speed (stepping the Wasm directly) with the player on
# autopilot, for each CPU level and track, and reports where the autopilot finishes and how the CPUs' times
# compare. Autopilot is a decent but un-drifting driver, so a good human is quicker than it.
#   python3 tests/difficulty.py [races-per-track] [levels e.g. 0,1,2,3] [autopilot pace, 1.0 = plain autopilot]
import asyncio, sys, statistics as S
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
SIM = """async ([d, track, pace]) => {
  hmr.loadTrack(track); await new Promise(r => setTimeout(r, 50));
  hmr.wasm.setDifficulty(d); hmr.wasm.debugPace(pace); hmr.startRace();
  const w = hmr.wasm;
  for (let i = 0; i < 20000; i++) {
    w.step(16); w.evClear();              // 16 = IN_AUTO: the player drives on autopilot
    if ([0,1,2,3].every(k => w.kDone(k))) break;
  }
  return [0,1,2,3].map(k => [w.kDone(k), w.kFinishTick(k), w.kFinishPlace(k)]);
}"""
async def run():
    R = int(sys.argv[1]) if len(sys.argv) > 1 else 3
    levels = [int(x) for x in sys.argv[2].split(',')] if len(sys.argv) > 2 else [0, 1, 2, 3]
    global PACE
    PACE = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0   # 1.06–1.1 is roughly a human who drifts well
    names = ['dev', 'staging', 'prod', 'Friday deploy']
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page = await (await b.new_context(viewport={"width": 640, "height": 400})).new_page()
        errs = []
        await page.route("**/fonts.*/**", lambda r: r.abort()); page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL + "?intro=0&res=low"); await page.wait_for_function("window.hmr", timeout=30000)
        await page.evaluate("hmr.Sound && (hmr.st.sound = false)")
        for d in levels:
            places, ratios, unfinished = [], [], 0
            per_track = []
            for t in range(4):
                tp = []
                for _ in range(R):
                    res = await page.evaluate(SIM, [d, t, PACE])
                    if not all(r[0] for r in res): unfinished += 1; continue
                    me = res[0]; cpus = [r[1] for r in res[1:]]
                    places.append(me[2]); tp.append(me[2])
                    ratios.append(min(cpus) / me[1])
                per_track.append(round(S.mean(tp), 1) if tp else None)
            wins = sum(1 for p_ in places if p_ == 1)
            print(f"{names[d]:14} pace {PACE} autopilot place avg {S.mean(places):.2f} (per track {per_track}) | wins {wins}/{len(places)} | best CPU time / autopilot time {S.mean(ratios):.3f} | unfinished {unfinished}")
        print('errors', errs or 'none'); await b.close()
asyncio.run(run())
