# Shared settings for the browser tests: where the built page is, which Chrome to use, where screenshots go.
#   CHROME=/path/to/chrome python3 tests/flow9.py   (leave CHROME unset to use Playwright's own Chromium)
import os, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[1]
URL = os.environ.get('WDR_URL') or (ROOT / 'dist' / 'index.html').as_uri()  # WDR_URL=… to test another build
CHROME = os.environ.get('CHROME') or None
OUT = str(ROOT / 'tests' / 'out') + '/'
os.makedirs(OUT, exist_ok=True)
