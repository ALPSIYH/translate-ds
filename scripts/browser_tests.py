#!/usr/bin/env python3
"""Run synthetic extension fixtures with no remote requests or local HTTP server."""

import argparse
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://translate.test"
SUITES = ("segment", "content", "auto", "popup", "options")


def serve(route):
    request = route.request
    url = urlsplit(request.url)
    source = (ROOT / url.path.lstrip("/")).resolve()
    if (url.scheme != "https" or url.netloc != "translate.test"
            or request.method != "GET" or not source.is_relative_to(ROOT)
            or source.suffix not in {".html", ".js", ".css", ".png"}
            or not source.is_file()):
        route.abort()
        return
    mime = mimetypes.guess_type(source.name)[0] or "application/octet-stream"
    route.fulfill(path=source, content_type=mime)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chrome", action="store_true", help="Use a local Chrome installation")
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome" if args.chrome else None)
        context = browser.new_context(service_workers="block")
        context.route("**/*", serve)
        failed = []
        for name in SUITES:
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(f"{ORIGIN}/test/{name}-test.html")
            page.wait_for_function("/^(PASS|FAIL) /.test(document.title)", timeout=20000)
            print(name, page.title())
            if not page.title().startswith("PASS ") or errors:
                print(*errors, *page.locator(".bad").all_text_contents(), sep="\n")
                failed.append(name)
            page.close()
        browser.close()
        if failed:
            raise SystemExit("Failed suites: " + ", ".join(failed))


if __name__ == "__main__":
    main()
