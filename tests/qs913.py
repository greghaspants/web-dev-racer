import asyncio
from playwright.async_api import async_playwright
from _env import URL as BASE, CHROME, OUT
async def load(b, qs="", w=1280, h=860, dpr=1, touch=False, cores=8, mem=8):
    ctx = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr, has_touch=touch, is_mobile=touch)
    await ctx.add_init_script(f"Object.defineProperty(navigator,'hardwareConcurrency',{{get:()=>{cores}}}); Object.defineProperty(navigator,'deviceMemory',{{get:()=>{mem}}});")
    page = await ctx.new_page(); errs = []
    await page.route("**/fonts.*/**", lambda r: r.abort()); page.on("pageerror", lambda e: errs.append(str(e)))
    await page.goto(BASE + qs); await page.wait_for_function("window.hmr", timeout=30000)
    return page, errs
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        # query params
        for qs in ["?track=falls&intro=0", "?track=2&skipintro", "?track=forest&intro=off", "?track=localhost", "?track=canyon&intro=1", "?track=9", "?track=zzz", "?nointro"]:
            page, errs = await load(b, qs); await page.wait_for_timeout(500)
            r = await page.evaluate("({track: hmr.st.track, intro: hmr.intro.on, introHidden: document.getElementById('intro').hidden, lock: document.documentElement.classList.contains('intro-lock'), title: document.getElementById('ttlTrack').textContent, tab: document.querySelector('.tab[aria-selected=true]').dataset.track})")
            print(f"{qs:28}", r, errs or '')
            await page.context.close()
        # default resolution per device
        cases = [("iPhone 390x844@3 touch", dict(w=390,h=844,dpr=3,touch=True,cores=6,mem=4)),
                 ("small phone 360x640@2", dict(w=360,h=640,dpr=2,touch=True,cores=4,mem=2)),
                 ("iPad 1180x820@2", dict(w=1180,h=820,dpr=2,touch=True,cores=6,mem=4)),
                 ("laptop 1366x768@1", dict(w=1366,h=768,dpr=1)),
                 ("desktop 1920x1080@1", dict(w=1920,h=1080,dpr=1)),
                 ("macbook 1512x860@2", dict(w=1512,h=860,dpr=2)),
                 ("macbook but 2 cores", dict(w=1512,h=860,dpr=2,cores=2)),
                 ("4K 3840x2160@1", dict(w=1920,h=992,dpr=2))]
        for name, kw in cases:
            page, errs = await load(b, "?intro=0", **kw)
            r = await page.evaluate("[hmr.st.res, document.querySelector('#res [aria-pressed=true]').textContent]")
            print(f"{name:26}", r, errs or '')
            await page.context.close()
        # forcing and remembering
        page, _ = await load(b, "?intro=0&res=high"); print('?res=high ->', await page.evaluate("hmr.st.res"))
        await page.click('#res button[data-v="0"]'); await page.reload(); await page.wait_for_function("window.hmr")
        print('after choosing 320x180 and reload (no ?res):', await page.evaluate("hmr.st.res"), '| with ?res=high still wins:')
        await page.goto(BASE + "?intro=0&res=high"); await page.wait_for_function("window.hmr"); print(await page.evaluate("hmr.st.res"))
        # a race runs at the picked size
        await page.evaluate("hmr.st.ap = true"); await page.click('#go'); await page.wait_for_timeout(4000)
        print('race ok, tick/speed:', await page.evaluate("[hmr.wasm.kLap(0), +hmr.wasm.kSpeed(0).toFixed(2)]"), 'canvas', await page.evaluate("[document.getElementById('cv')?.width, document.querySelector('canvas#cv, #screen canvas')?.width]"))
        await b.close()
asyncio.run(run())
