import sys, asyncio
from playwright.async_api import async_playwright
import os
# Chrome to drive: set CHROME to its path, or leave unset for Playwright's own Chromium.
LAUNCH = {"executable_path": os.environ["CHROME"], "args": ["--no-sandbox"]} if os.environ.get("CHROME") else {}
base, prefix, w = sys.argv[1], sys.argv[2], int(sys.argv[3])
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**LAUNCH)
        ctx = await b.new_context(viewport={"width": w, "height": 900 if w>1000 else 844})
        pg = await ctx.new_page()
        errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(base + "#read-john-3")
        await pg.wait_for_selector("#v14")
        taps = 0
        await pg.click("#v14"); taps+=1
        if w < 1100:
            await pg.click("#v15", timeout=5000)   # extend the range without a long press
            await pg.click(".verse-related-action"); taps+=1
        else:
            await pg.click("#v15", modifiers=["Shift"])  # desktop: Shift-click extends
            await pg.click("#study-tab-related"); taps+=1
        await pg.wait_for_selector(".related-ref", timeout=15000)
        refs = await pg.locator(".related-ref").all_inner_texts()
        print("panel heading:", await pg.locator(".dock-head strong, .sheet h2, .sheet-head h2").first.inner_text())
        print("taps to Related:", taps, "| first related:", [r.strip("▸▾ ") for r in refs[:6]])
        num = pg.locator(".related-ref", has_text="Numbers 21:9").first
        await num.click()
        await pg.wait_for_selector(".related-preview .scripture")
        print("preview:", (await pg.locator(".related-preview").first.inner_text())[:110].replace("\n"," "))
        await pg.screenshot(path=f"{prefix}-related-preview-{w}.png")
        await pg.locator(".related-body .btn", has_text="Add to guide").first.click()
        await pg.locator(".guide-pick .btn.primary").click()
        await pg.wait_for_selector(".guide-added")
        confirmation = await pg.locator(".guide-added").first.inner_text()
        print("confirmation:", confirmation)
        assert "Open guide" in confirmation, confirmation
        await pg.screenshot(path=f"{prefix}-added-{w}.png")
        guides = await pg.evaluate("Object.values(JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>localStorage.getItem(k).includes('\"guides\"'))))).length")
        data = await pg.evaluate("(()=>{const k=Object.keys(localStorage).find(k=>localStorage.getItem(k).includes('\"guides\"'));return JSON.parse(localStorage.getItem(k)).guides.map(g=>[g.title,g.sections.map(s=>s.ref+' | '+(s.body||''))])})()")
        print("saved guides:", data)
        # close the panel
        if w < 1100:
            await pg.locator(".sheet-wrap [aria-label='Close'], .sheet [aria-label='Close']").last.click()
        else:
            await pg.click("[aria-label='Close study panel']")
        await pg.wait_for_timeout(500)
        picked = await pg.evaluate("[...document.querySelectorAll('.verse.picked')].map(e=>e.id)")
        focus = await pg.evaluate("document.activeElement && (document.activeElement.id || document.activeElement.className)")
        print("after close: picked", picked, "| focus on", focus, "| hash", await pg.evaluate("location.hash"))
        assert await pg.evaluate("location.hash") == "#read-john-3"
        assert ("v14" in picked) if w < 1100 else focus == "v15", (picked, focus)
        await pg.screenshot(path=f"{prefix}-closed-{w}.png")
        # open guide link
        print("page errors:", errs)
        assert not errs, errs
        await b.close()
asyncio.run(main())
