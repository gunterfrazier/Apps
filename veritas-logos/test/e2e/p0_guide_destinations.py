import asyncio, sys, os
from playwright.async_api import async_playwright
# Guide saving from Related: a new guide, an existing guide, a repeat, a failed save with retry, and a reload.
# Usage: python3 p0_guide_destinations.py http://localhost:8080/ 390
LAUNCH = {"executable_path": os.environ["CHROME"], "args": ["--no-sandbox"]} if os.environ.get("CHROME") else {}
base, w = sys.argv[1], int(sys.argv[2])
GUIDES = "(()=>{const k=Object.keys(localStorage).find(k=>(localStorage.getItem(k)||'').includes('\"guides\"'));return k?JSON.parse(localStorage.getItem(k)).guides.map(g=>[g.title,g.sections.map(s=>s.ref+' | '+(s.body||''))]):[]})()"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**LAUNCH)
        pg = await (await b.new_context(viewport={"width": w, "height": 900 if w > 1000 else 844})).new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        async def open_related(ref):
            await pg.goto(base + "#read-john-3"); await pg.wait_for_selector("#v14")
            await pg.click("#v14")
            if w < 1100: await pg.click(".verse-related-action")
            else: await pg.click("#study-tab-related")
            await pg.wait_for_selector(".related-ref", timeout=15000)
            await pg.locator(".related-ref", has_text=ref).first.click()
            await pg.wait_for_selector(".related-preview .scripture")
            await pg.locator(".related-body .btn", has_text="to guide").first.click()
            await pg.wait_for_selector(".guide-pick")
        async def confirm(): 
            await pg.wait_for_selector(".guide-added"); return (await pg.locator(".guide-added").first.inner_text()).replace("\n", " ")
        await pg.goto(base + "#read-john-3"); await pg.evaluate("localStorage.clear()")
        # 1. A new guide, tapped twice quickly.
        await open_related("Numbers 21:9"); await pg.locator(".guide-pick .btn.primary").evaluate("b => { b.click(); b.click(); }")
        print("1 new:", await confirm())
        # 2. An existing guide.
        await open_related("John 12:32"); await pg.locator(".guide-pick .btn:not(.primary)").first.click()
        print("2 existing:", await confirm())
        # 3. The same passage again to the same guide.
        await open_related("Numbers 21:9"); await pg.locator(".guide-pick .btn:not(.primary)").first.click()
        print("3 repeat:", await confirm())
        # 4. Storage refuses the save, then retry once it works again.
        await open_related("2 Kings 18:4")
        await pg.evaluate("() => { window.__set = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); }; return 1; }")
        await pg.locator(".guide-pick .btn:not(.primary)").first.click()
        print("4 failed:", await confirm())
        await pg.evaluate("() => { Storage.prototype.setItem = window.__set; return 1; }")
        await pg.locator(".guide-added .link-btn").click(); await pg.wait_for_timeout(300)
        print("  retry:", await confirm())
        # 5. After a reload, and opening the guide.
        await pg.reload(); await pg.wait_for_timeout(600)
        data = await pg.evaluate(GUIDES); print("5 saved:", data)
        assert len(data) == 1 and len(data[0][1]) == 3, data
        await pg.goto(base + "#guides"); await pg.locator("a[href^='#guide-']").first.click(); await pg.wait_for_timeout(800)
        print("  guide page has Numbers 21:9:", "Numbers 21:9" in await pg.locator("main").inner_text())
        print("errors:", errs); assert not errs
        await b.close()
asyncio.run(main())
