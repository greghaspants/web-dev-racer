# Difficulty picker: default, clicking, remembering, ?cpu=, the "Too easy?" button after a win, phone layout.
import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        errs = []
        async def open_(qs, w=1280, h=800, touch=False):
            page = await (await b.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch)).new_page()
            await page.route("**/fonts.*/**", lambda r: r.abort()); page.on("pageerror", lambda e: errs.append(str(e)))
            await page.goto(URL + qs); await page.wait_for_function("window.hmr", timeout=30000); await page.wait_for_timeout(300)
            return page
        page = await open_("?intro=0&track=localhost")
        state = "() => [hmr.wasm.getDifficulty(), document.querySelector('#lvseg [aria-checked=true]').textContent, document.getElementById('ttlTrack').textContent, document.getElementById('lvwhat').textContent]"
        print('default:', await page.evaluate(state))
        await page.screenshot(path=OUT + 'level_title.png')
        await page.click('#lvseg [data-v="2"]'); print('clicked prod:', await page.evaluate(state))
        await page.reload(); await page.wait_for_function("window.hmr"); await page.wait_for_timeout(300)
        print('after reload:', (await page.evaluate(state))[:2])
        for q in ('dev', 'friday', 'staging', '3', 'nonsense'):
            await page.goto(URL + f"?intro=0&cpu={q}"); await page.wait_for_function("window.hmr"); await page.wait_for_timeout(200)
            print(f'?cpu={q}:', (await page.evaluate(state))[:2])
        # win on dev (autopilot sped up), then take the "Too easy?" offer
        await page.goto(URL + "?intro=0&cpu=dev&track=localhost"); await page.wait_for_function("window.hmr"); await page.wait_for_timeout(300)
        await page.evaluate("hmr.st.sound = false; hmr.wasm.debugPace(1.25); hmr.startRace(); for (let i = 0; i < 20000 && !hmr.wasm.kDone(0); i++) { hmr.wasm.step(16); hmr.wasm.evClear(); }")
        await page.evaluate('hmr.showResults()')  # the fast sim swallows the finish event that normally opens it
        print('results:', await page.evaluate("[hmr.wasm.kFinishPlace(0), document.getElementById('lvupT').textContent, document.getElementById('lvupB').hidden ? '(no button)' : document.getElementById('lvupB').textContent]"))
        await page.screenshot(path=OUT + 'level_results.png')
        await page.click('#lvupB'); await page.wait_for_timeout(600)
        print('after offer: level', await page.evaluate("hmr.wasm.getDifficulty()"), '| racing', await page.evaluate("document.getElementById('results').hidden"), '| saved', await page.evaluate("localStorage.getItem('wdr.cpu')"))
        await page.evaluate("hmr.wasm.debugPace(1)")
        await page.context.close()
        for (w, h, name) in ((390, 844, 'phone'), (844, 390, 'phoneL'), (1180, 820, 'ipad')):
            page = await open_("?intro=0&track=forest", w, h, True)
            await page.screenshot(path=OUT + f'level_{name}.png')
            print(name, 'title card fits:', await page.evaluate("(() => { const c = document.querySelector('#title .card').getBoundingClientRect(), s = document.getElementById('title').getBoundingClientRect(); return c.top >= s.top - 1 && c.bottom <= s.bottom + 1; })()"))
            await page.context.close()
        print('errors', errs or 'none'); await b.close()
asyncio.run(run())
