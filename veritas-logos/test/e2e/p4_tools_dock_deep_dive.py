import asyncio, sys, os
from playwright.async_api import async_playwright
# The Tools tab, the Reader's search dock, the tool box and Deep dive view.
# Usage: python3 p4_tools_dock_deep_dive.py http://localhost:8080/ 390 [shots-dir]
LAUNCH = {"executable_path": os.environ["CHROME"], "args": ["--no-sandbox"]} if os.environ.get("CHROME") else {}
base, w = sys.argv[1], int(sys.argv[2])
shots = sys.argv[3] if len(sys.argv) > 3 else None
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**LAUNCH)
        ctx = await b.new_context(viewport={"width": w, "height": 900 if w > 1000 else 844})
        pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        async def shot(name):
            if shots: await pg.screenshot(path=f"{shots}/{w}-{name}.png")
        await pg.goto(base + "#read-john-13-34"); await pg.wait_for_selector("#v34 .verse-text")
        await pg.evaluate("localStorage.removeItem('vl.tools');localStorage.removeItem('vl.deepDive');localStorage.removeItem('vl.deepDive.noAsk');sessionStorage.clear()")
        await pg.reload(); await pg.wait_for_selector("#v34 .verse-text")
        # 1. Tools in the Reader opens the small search box; again closes it.
        opener = ".tabbar a[href='#tools']" if w < 1100 else ".desk-nav a[href='#explore']"
        print("1 tabs:", await pg.locator(".tabbar a span").all_inner_texts())
        await pg.click(opener); await pg.wait_for_selector(".vdock-box")
        print("  box open, top tools:", await pg.locator(".vdock-top-tool span").all_inner_texts(), "| still on", await pg.evaluate("location.hash"))
        await shot("1-box")
        await pg.click(opener); await pg.wait_for_timeout(200)
        print("  second tap closes:", await pg.locator(".vdock-box").count() == 0)
        # 2. A search opens the half view; the Reader stays live.
        await pg.click(opener); await pg.fill(".vdock-field input", "love one another"); await pg.press(".vdock-field input", "Enter")
        await pg.wait_for_selector(".vdock-pane.split .hit")
        print("2 split:", await pg.locator(".vdock-pane .hit").count(), "hits | reader verses", await pg.locator(".verse").count(), "| side", await pg.locator(".vdock-pane.side").count() == 1)
        await shot("2-split")
        await pg.locator(".vdock-pane .hit").nth(1).click(); await pg.wait_for_timeout(700)
        print("  result opens in the Reader above:", await pg.evaluate("location.hash"), "| pane kept", await pg.locator(".vdock-pane").count() == 1)
        await pg.click(".vdock-actions [aria-label='Full screen']"); await pg.wait_for_selector(".vdock-pane.full")
        print("  full screen; main inert:", await pg.evaluate("document.querySelector('main').hasAttribute('inert')"))
        await shot("3-full")
        await pg.click(".vdock-actions [aria-label^='Close']"); await pg.wait_for_timeout(200)
        print("  closed; reader full:", await pg.locator(".vdock-pane").count() == 0, "| inert", await pg.evaluate("document.querySelector('main').hasAttribute('inert')"))
        # 3. Tool box: blocks, usage order, edit and pin.
        await pg.goto(base + "#tools"); await pg.wait_for_selector(".tool-grid .tool-block")
        print("3 blocks:", await pg.locator(".tool-grid .tool-block strong").all_inner_texts())
        await shot("4-toolbox")
        await pg.click(".tools-head button"); await pg.wait_for_selector(".tool-grid.editing")
        await pg.click("[aria-label='Move Timeline earlier']"); await pg.wait_for_timeout(100)
        await pg.click("[aria-label='Pin Lexicon here']")
        await shot("5-edit")
        print("  after moving Timeline:", await pg.locator(".tool-grid .tool-block strong").all_inner_texts())
        await pg.click(".tools-head button")
        # 4. Deep dive off: opening a page asks; "Turn on" opens it as a tab for this session with the notice.
        await pg.click(".tool-block:has-text('Lexicon')"); await pg.wait_for_selector(".deep-prompt")
        await shot("6-prompt")
        await pg.click(".deep-prompt .btn.primary"); await pg.wait_for_selector(".vdock-tabs")
        print("4 tabs:", await pg.locator(".vdock-tab").all_inner_texts(), "| hash", await pg.evaluate("location.hash"), "| notice", await pg.locator(".deep-notice").count())
        await shot("7-tabs")
        await pg.click(".vdock-tabs button:has-text('Reader')"); await pg.wait_for_timeout(200)
        print("  Reader tab: pane hidden", await pg.locator(".vdock-pane").count() == 0)
        await pg.goto(base + "#tools"); await pg.click(".tool-block:has-text('Timeline')"); await pg.wait_for_selector(".vdock-pane.full")
        print("  second tool, no prompt:", await pg.locator(".deep-prompt").count() == 0, "| tabs", await pg.locator(".vdock-tab").all_inner_texts())
        await pg.click(".vdock-actions [aria-label^='Share']"); await pg.wait_for_selector(".vdock-pane.split")
        await shot("8-tabs-split")
        print("  split with tabs; seg:", await pg.locator(".vdock-seg button").all_inner_texts())
        # 5. The Aa checkbox keeps it on.
        await pg.click(".vdock-tabs button:has-text('Reader')")
        await pg.click("button[aria-controls='reading-options']"); await pg.wait_for_selector(".deep-option")
        await shot("9-aa")
        print("5 Aa:", (await pg.locator(".deep-option").inner_text()).replace("\n", " "))
        await pg.check(".deep-option input"); print("  kept:", await pg.evaluate("localStorage.getItem('vl.deepDive')"))
        await pg.uncheck(".deep-option input"); await pg.wait_for_timeout(100)
        print("  off closes tabs:", await pg.locator(".vdock-tab").count() == 0)
        # 6. Not now + don't ask again.
        await pg.goto(base + "#tools"); await pg.click(".tool-block:has-text('Timeline')"); await pg.wait_for_selector(".deep-prompt")
        await pg.check(".deep-prompt input"); await pg.click(".deep-prompt .btn:not(.primary)"); await pg.wait_for_timeout(600)
        print("6 not now:", await pg.evaluate("location.hash"), "| noAsk", await pg.evaluate("localStorage.getItem('vl.deepDive.noAsk')"))
        await pg.goto(base + "#tools"); await pg.click(".tool-block:has-text('Lexicon')"); await pg.wait_for_timeout(500)
        print("  no prompt again:", await pg.locator(".deep-prompt").count() == 0, await pg.evaluate("location.hash"))
        # 7. Reader blocks: Related opens the study panel's Related tab.
        await pg.goto(base + "#read-john-13-34"); await pg.wait_for_selector("#v34 .verse-text")
        await pg.click(opener); await pg.click(".vdock-top-tool:has-text('Related')"); await pg.wait_for_timeout(900)
        print("7 related tab:", await pg.locator("[role=tab][aria-selected=true]").all_inner_texts())
        print("errors:", errs)
        await b.close()
asyncio.run(main())
