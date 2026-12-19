# Draws a model from the sprite set at four headings onto a canvas and saves a PNG, for eyeballing sprite changes.
#   python3 tests/models920.py [model index, default 7 = node_modules]   → tests/out/model_<n>.png
import asyncio, sys, base64
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
async def run():
    idx = int(sys.argv[1]) if len(sys.argv) > 1 else 7
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page = await (await b.new_context(viewport={"width": 900, "height": 400})).new_page(); errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL + "?intro=0"); await page.wait_for_function("window.hmr", timeout=30000)
        data = await page.evaluate("""(i) => { const c = document.createElement('canvas'); c.width = 1200; c.height = 360; const g = c.getContext('2d');
          g.fillStyle = '#7d8696'; g.fillRect(0, 0, c.width, c.height);
          [0, 0.8, 1.6, 2.4, 3.14, 4.0].forEach((yaw, n) => hmr.drawModel(g, hmr.MODELS[i], yaw, 100 + n * 200, 250, 22));
          return c.toDataURL('image/png'); }""", idx)
        open(OUT + f'model_{idx}.png', 'wb').write(base64.b64decode(data.split(',')[1]))
        print('saved', OUT + f'model_{idx}.png', errs or 'no errors'); await b.close()
asyncio.run(run())
