import asyncio
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True, args=["--autoplay-policy=user-gesture-required"])
        page = await (await b.new_context(viewport={"width":1100,"height":800})).new_page()
        await page.route("**/fonts.*/**", lambda r: r.abort())
        errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL)
        print('intro visible at load:', await page.evaluate("!document.getElementById('intro').hidden"))
        await page.wait_for_function("window.hmr", timeout=60000)
        print('scene after boot:', await page.evaluate("hmr.intro.scene"), 'sound ready:', await page.evaluate("hmr.Sound.ready"))
        await page.wait_for_timeout(1500)
        # a click on the film: next scene, and sound starts with the drums held back
        await page.mouse.click(550, 400)
        await page.wait_for_timeout(300)
        print('after click: scene', await page.evaluate("hmr.intro.scene"), 'ready', await page.evaluate("hmr.Sound.ready"), 'hold', await page.evaluate("hmr.Sound.song()?.hold"))
        # game keys must not start a race under the intro
        await page.keyboard.press('ArrowUp'); await page.keyboard.press('KeyE')
        print('race started under intro?', await page.evaluate("!document.getElementById('title').hidden ? 'no' : 'YES'"))
        await page.keyboard.press('Space'); await page.wait_for_timeout(200); await page.keyboard.press('Space')
        await page.wait_for_timeout(2600)
        print('scene', await page.evaluate("hmr.intro.scene"), 'hold after racers', await page.evaluate("hmr.Sound.song()?.hold"))
        await page.keyboard.press('ArrowLeft'); await page.wait_for_timeout(200)
        print('back one: scene', await page.evaluate("hmr.intro.scene"))
        await page.keyboard.press('Escape'); await page.wait_for_timeout(700)
        print('after Esc: on', await page.evaluate("hmr.intro.on"), 'overlay hidden', await page.evaluate("document.getElementById('intro').hidden"), 'scroll locked', await page.evaluate("document.documentElement.classList.contains('intro-lock')"), 'title shown', await page.evaluate("!document.getElementById('title').hidden"))
        await page.wait_for_timeout(1800)
        print('music after fade', await page.evaluate("hmr.Sound.song() && 'ok'"))
        await page.locator('#stage').screenshot(path=OUT + 'after_skip.png')
        # replay, then skip with the button
        await page.click('#replay'); await page.wait_for_timeout(500)
        print('replay: on', await page.evaluate("hmr.intro.on"), 'scene', await page.evaluate("hmr.intro.scene"), 'hold', await page.evaluate("hmr.Sound.song()?.hold"))
        await page.click('#iskip'); await page.wait_for_timeout(700)
        print('skip button: on', await page.evaluate("hmr.intro.on"))
        # and a race still runs
        await page.click('#go'); await page.evaluate("hmr.st.ap = true"); await page.wait_for_timeout(6000)
        print('racing tick', await page.evaluate("hmr.wasm.getRaceTick()"), 'speed', await page.evaluate("hmr.wasm.kSpeed(0).toFixed(2)"))
        print(errs or 'no errors')
        await b.close()
asyncio.run(run())
