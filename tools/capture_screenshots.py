"""Render the actual webview in a browser using only simulated host messages."""
from pathlib import Path
import os
import subprocess
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
GALLERY = """# v2.1.2 webview screenshots

Actual extension HTML rendered in a browser with a simulated VS Code host and
sample model state. This is not a live LLM or VS Code integration demonstration.

## English

![English webview](webview-en.png)

## فارسی

![نمای فارسی](webview-fa.png)
"""


def launch(playwright):
    if os.environ.get("CHROMIUM_PATH"):
        return playwright.chromium.launch(executable_path=os.environ["CHROMIUM_PATH"])
    if os.name == "nt":
        for env in ("ProgramFiles(x86)", "ProgramFiles"):
            root = os.environ.get(env)
            if root and (Path(root) / "Microsoft/Edge/Application/msedge.exe").is_file():
                return playwright.chromium.launch(channel="msedge")
    return playwright.chromium.launch()


def main():
    with tempfile.TemporaryDirectory(prefix="agent-webview-") as directory, sync_playwright() as pw:
        work = Path(directory)
        browser = launch(pw)
        try:
            for language, direction, status, plan in (
                ("en", "ltr", "Running", "In progress"),
                ("fa", "rtl", "در حال اجرا", "در حال انجام"),
            ):
                html = work / f"{language}.html"
                subprocess.run(["node", str(ROOT / "tools/render-preview.js"), language,
                                str(html)], cwd=ROOT, check=True)
                page = browser.new_page(viewport={"width": 760, "height": 1000},
                                        device_scale_factor=1)
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.goto(html.as_uri())
                page.wait_for_function("document.querySelector('#progressLabel').textContent === '64%'")
                assert page.locator("html").get_attribute("lang") == language
                assert page.locator("html").get_attribute("dir") == direction
                assert page.locator("#start").is_disabled()
                assert page.locator("#resume").is_disabled()
                assert page.locator("#rollback").is_disabled()
                assert page.locator("#stop").is_enabled()
                assert page.locator("#currentFile").inner_text() == "tests/test_tasks.py"
                assert status in page.locator("#meta").inner_text()
                assert plan in page.locator("#plan").inner_text()
                assert page.locator("#previewNotice").is_visible()
                assert not errors, errors
                page.screenshot(path=str(work / f"webview-{language}.png"), full_page=True)
                # Preview host simulation checks outgoing UI messages without executing anything.
                page.locator("#prompt").fill("draft")
                page.locator("#language").click()
                outgoing = page.evaluate("window.previewMessages")
                assert outgoing[-1] == {"type": "changeLanguage", "language": "fa" if language == "en" else "en"}
                assert page.evaluate("window.previewState.draft") == "draft"
                assert not errors, errors
                page.close()
                print(f"PASS: {language} webview, layout, sample state, buttons and language message")
        finally:
            browser.close()
        for language in ("en", "fa"):
            name = f"webview-{language}.png"
            (ASSETS / name).write_bytes((work / name).read_bytes())
        (ASSETS / "SCREENSHOTS.md").write_text(GALLERY, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
