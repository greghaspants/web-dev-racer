import asyncio, sys, json
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
VPS = {"ipadL": (1180, 820), "ipadP": (820, 1180), "phoneP": (390, 844), "phoneL": (844, 390), "desk": (1280, 860)}
tag = sys.argv[1]; which = sys.argv[2].split(',') if len(sys.argv) > 2 else list(VPS)
extra = sys.argv[3] if len(sys.argv) > 3 else ""
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        for k in which:
            w, h = VPS[k]; touch = k != 'desk'
            ctx = await b.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch and k.startswith('phone'))
            page = await ctx.new_page(); await page.route("**/fonts.*/**", lambda r: r.abort())
            errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
            await page.goto(URL); await page.wait_for_function("window.hmr", timeout=30000)
            await page.evaluate("hmr.intro.end()"); await page.wait_for_timeout(900)
            await page.evaluate("hmr.loadTrack(0)"); await page.wait_for_timeout(300)
            if extra: await page.evaluate(extra)
            await page.screenshot(path=OUT + f"{tag}_{k}_title.png")
            await page.evaluate("hmr.st.ap = true"); await page.click('#go')
            await page.wait_for_timeout(7000)
            await page.screenshot(path=OUT + f"{tag}_{k}_race.png")
            info = await page.evaluate("(() => { const c = document.getElementById('screen').getBoundingClientRect(); return [Math.round(c.width), Math.round(c.height), Math.round(c.top), document.getElementById('screen').width, document.getElementById('screen').height]; })()")
            print(k, f'{w}x{h}', 'canvas css', info[:2], 'top', info[2], 'render', info[3:], f'area {info[0]*info[1]/(w*h)*100:.0f}%', errs or '')
            await ctx.close()
        await b.close()
asyncio.run(run())
