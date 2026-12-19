# How often git push --force is rolled and used, per CPU level (player on a 1.1x autopilot), and what that does to the player's results.
#   python3 tests/force920_levels.py [races-per-track] [levels] [pace]
import asyncio, sys, statistics as S
from playwright.async_api import async_playwright
from _env import URL, CHROME
SIM = """async ([d, track, pace]) => {
  hmr.loadTrack(track); await new Promise(r => setTimeout(r, 50));
  hmr.wasm.setDifficulty(d); hmr.wasm.debugPace(pace); hmr.startRace();
  const w = hmr.wasm, had = [0,0,0,0], used = [0,0,0,0], rolled = [0,0,0,0];
  for (let i = 0; i < 20000; i++) {
    w.step(16); w.evClear();
    for (let k = 0; k < 4; k++) { const it = w.kItem(k) === 19;
      if (it && !had[k]) rolled[k]++; if (!it && had[k]) used[k]++; had[k] = it ? 1 : 0; }
    if ([0,1,2,3].every(k => w.kDone(k))) break;
  }
  return {res: [0,1,2,3].map(k => [w.kDone(k), w.kFinishTick(k), w.kFinishPlace(k)]), rolled, used};
}"""
async def run():
    R = int(sys.argv[1]) if len(sys.argv) > 1 else 3
    levels = [int(x) for x in sys.argv[2].split(',')] if len(sys.argv) > 2 else [0, 1, 2, 3]
    pace = float(sys.argv[3]) if len(sys.argv) > 3 else 1.1
    names = ['dev', 'staging', 'prod', 'Friday deploy']
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page = await (await b.new_context(viewport={"width": 640, "height": 400})).new_page()
        errs = []
        await page.route("**/fonts.*/**", lambda r: r.abort()); page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL + "?intro=0&res=low"); await page.wait_for_function("window.hmr", timeout=30000)
        for d in levels:
            places, races, cpu_used, me_used, bad = [], 0, 0, 0, 0
            for t in range(4):
                for _ in range(R):
                    o = await page.evaluate(SIM, [d, t, pace]); races += 1
                    if not all(r[0] for r in o['res']): bad += 1; continue
                    places.append(o['res'][0][2]); me_used += o['used'][0]; cpu_used += sum(o['used'][1:])
            print(f"{names[d]:14} {races} races | player place avg {S.mean(places):.2f}, wins {sum(1 for x in places if x == 1)}/{len(places)} | push-force used per race: CPUs {cpu_used/races:.2f}, player {me_used/races:.2f} | unfinished {bad}")
        print('errors', errs or 'none'); await b.close()
asyncio.run(run())
