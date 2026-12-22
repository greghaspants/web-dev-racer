# Desktop "press E" tag next to the power-up name in the item slot: shows while you hold an item, goes away after 3 key uses (remembered), never on touch.
import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
VIS = "(() => { const e = document.getElementById('keyhint'); return !e.hidden && getComputedStyle(e).display !== 'none'; })()"
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        for name, w, h, touch, mob in [('desk', 1280, 860, False, False), ('phoneP', 390, 844, True, True), ('ipadL', 1180, 820, True, False)]:
            ctx = await b.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=mob)
            page = await ctx.new_page(); await page.route("**/fonts.*/**", lambda r: r.abort())
            errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
            await page.goto(URL + "?intro=0"); await page.wait_for_function("window.hmr", timeout=30000)
            if touch: await page.tap('#go')
            else: await page.click('#go')
            await page.evaluate("hmr.st.ap = true"); await page.wait_for_timeout(5500)
            none = await page.evaluate(VIS)
            await page.evaluate("hmr.wasm.giveItem(0, 1)"); await page.wait_for_timeout(400)
            holding = await page.evaluate(VIS)
            if not touch: await page.locator('#stage').screenshot(path=OUT + f'keyhint_{name}.png')
            uses = []
            if not touch:
                for i in range(4):
                    await page.evaluate("hmr.wasm.giveItem(0, 1)"); await page.wait_for_timeout(300)
                    uses.append(await page.evaluate(VIS))
                    await page.keyboard.press('KeyE'); await page.wait_for_timeout(500)
            print(name, '| no item:', none, '| holding item:', holding, '| shown before each of 4 uses:', uses, '| tips saved:', await page.evaluate("localStorage.getItem('wdr.itemtips')"), errs or 'no errors')
            await ctx.close()
        await b.close()
asyncio.run(run())
