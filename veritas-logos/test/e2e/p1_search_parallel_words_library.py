import asyncio, sys, json
from playwright.async_api import async_playwright
import os
# Chrome to drive: set CHROME to its path, or leave unset for Playwright's own Chromium.
LAUNCH = {"executable_path": os.environ["CHROME"], "args": ["--no-sandbox"]} if os.environ.get("CHROME") else {}
base, w = sys.argv[1], int(sys.argv[2])
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**LAUNCH)
        ctx = await b.new_context(viewport={"width": w, "height": 900 if w > 1000 else 844})
        pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        # Seed an older guide and note as the pre-redesign app stored them.
        await pg.goto(base + "#read-john-3"); await pg.wait_for_selector("#v16")
        await pg.evaluate("""(()=>{const d=JSON.parse(localStorage.getItem('veritas.logos.v2'));
          d.guides=[{id:'gold',title:'Older guide: Romans 8',format:'inductive',lens:'all',translation:'BSB',createdAt:'2026-10-01T00:00:00Z',updatedAt:'2026-10-02T00:00:00Z',sections:[{id:'s1',kind:'passage',heading:'Romans 8:28',origin:'assembled',ref:'Romans 8:28'}]}];
          d.notes={'45:8:28':{key:'45:8:28',ref:'Romans 8:28',text:'All things work together: an older note.',updatedAt:'2026-10-02T00:00:00Z'}};
          localStorage.setItem('veritas.logos.v2',JSON.stringify(d));})()""")
        # 1. Search → Reader → back to Search with the query kept.
        await pg.goto(base + "#explore"); await pg.reload(); await pg.wait_for_selector("#search")
        await pg.fill("#search", "Acts 28:3–6"); await pg.wait_for_selector(".search-open")
        print("1 first action:", await pg.locator(".search-open strong").inner_text())
        await pg.press("#search", "Enter"); await pg.wait_for_selector("#v3 .verse-text")
        print("  reader:", await pg.evaluate("location.hash"), "| selected", await pg.evaluate("[...document.querySelectorAll('.verse.picked,.verse.target')].map(e=>e.id)"))
        await pg.go_back(); await pg.wait_for_selector("#search")
        print("  back in Search, query kept:", await pg.input_value("#search"))
        await pg.fill("#search", "Acts 30:1"); await pg.wait_for_timeout(900)
        print("  invalid ref:", await pg.locator(".search-page .note.warn").inner_text())
        await pg.fill("#search", "viper"); await pg.wait_for_selector(".results h3")
        print("  groups for 'viper':", await pg.locator(".results h3").all_inner_texts())
        await pg.fill("#search", "older note"); await pg.wait_for_timeout(1200)
        print("  My Notes hit:", await pg.locator(".results h3").all_inner_texts())
        # 2. Parallel BSB/KJV on and off, place kept.
        await pg.goto(base + "#read-acts-28-3-6"); await pg.wait_for_selector("#v3 .verse-text"); await pg.wait_for_timeout(600)
        y0 = await pg.evaluate("Math.round(document.getElementById('v3').getBoundingClientRect().top)")
        await pg.click(".parallel-toggle"); await pg.wait_for_selector("#v3 .compare")
        print("2 parallel on:", (await pg.locator("#v3 .compare").first.inner_text())[:60].replace("\n"," "), "| pressed", await pg.get_attribute(".parallel-toggle", "aria-pressed"))
        if w > 1000: print("  column heads:", await pg.locator(".col-heads span").all_inner_texts())
        await pg.click(".parallel-toggle"); await pg.wait_for_timeout(400)
        print("  parallel off: compare rows", await pg.locator(".compare").count(), "| v3 still selected", await pg.evaluate("!!document.querySelector('#v3.picked,#v3.target')"), "| hash", await pg.evaluate("location.hash"))
        # 3. Greek term and its occurrences, from the verse.
        await pg.goto(base + "#read-acts-28-3"); await pg.wait_for_selector("#v3 .verse-text"); await pg.wait_for_timeout(400)
        await pg.goto(base + "#word-g2191"); await pg.wait_for_selector(".word-study h1")
        print("3 word:", await pg.locator(".word-study h1").inner_text(), "|", await pg.locator(".word-sound").inner_text(), "|", await pg.locator(".word-gloss").inner_text(), "|", await pg.locator(".stat-row").inner_text())
        await pg.wait_for_selector(".hit")
        print("  occurrences listed:", await pg.locator(".hit").count(), "| origin marked:", await pg.locator(".hit-origin strong").all_inner_texts(), "| details closed:", not await pg.locator(".word-details").get_attribute("open"))
        await pg.click(".back-to-reading"); await pg.wait_for_selector("#v3 .verse-text")
        print("  back to reading:", await pg.evaluate("location.hash"))
        # 4. Older guide and note from My Library.
        await pg.goto(base + "#library"); await pg.wait_for_selector(".recent-work")
        print("4 Recent:", (await pg.locator(".recent-work").inner_text())[:200].replace("\n"," | "))
        await pg.locator(".recent-work a", has_text="Older guide: Romans 8").click(); await pg.wait_for_timeout(1200)
        print("  guide opens:", "Romans 8:28" in await pg.locator("main").inner_text())
        await pg.go_back(); await pg.wait_for_selector(".recent-work")
        await pg.locator(".recent-work a", has_text="Romans 8:28").first.click(); await pg.wait_for_selector("#v28")
        print("  note opens passage:", await pg.evaluate("location.hash"), "| note tag", await pg.locator("#v28 .tag").count() > 0)
        print("errors:", errs)
        assert not errs, errs
        await b.close()
asyncio.run(main())
