#!/usr/bin/env python3
"""Generate a fresh macOS Safari host project without signing or installing it."""

import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
NAME = "TranslateDS"
RESOURCES = (
    "LICENSE", "LICENSES/OpenCC.txt", "THIRD_PARTY_NOTICES.md",
    "background.js", "content.js", "content.css",
    "popup.html", "popup.js", "popup.css",
    "options.html", "options.js", "options.css", "ui.css",
    "lib/api.js", "lib/segment.js", "lib/settings.js",
    "icons/icon-16.png", "icons/icon-32.png", "icons/icon-48.png", "icons/icon-128.png",
)


def prepare(ext):
    ext.mkdir()
    for name in RESOURCES:
        dst = ext / name
        dst.parent.mkdir(exist_ok=True)
        shutil.copyfile(ROOT / name, dst)
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    manifest.pop("minimum_chrome_version", None)
    manifest.pop("commands", None)
    manifest["background"] = {"page": "background.html"}
    manifest["options_ui"] = {"page": "options.html"}
    (ext / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (ext / "background.html").write_text(
        '<!doctype html><meta charset="utf-8"><title>Translate DS</title>\n'
        '<script type="module" src="background.js"></script>\n',
        encoding="utf-8",
    )
    return manifest["version"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="A new directory outside the checkout")
    parser.add_argument("--bundle-id", default="org.example.TranslateDS")
    parser.add_argument("--build", action="store_true", help="Also compile an unsigned Release build")
    args = parser.parse_args()
    output = args.output.expanduser().resolve()
    if output.is_relative_to(ROOT):
        parser.error("Choose an output directory outside the checkout.")
    if output.exists():
        parser.error("Output already exists. Choose a new directory.")
    if not re.fullmatch(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+", args.bundle_id):
        parser.error("Invalid bundle identifier.")
    subprocess.run(["xcrun", "--find", "safari-web-extension-converter"], check=True)
    output.mkdir(parents=True)
    ext = output / "extension"
    version = prepare(ext)
    projects = output / "project"
    projects.mkdir()
    subprocess.run([
        "xcrun", "safari-web-extension-converter", str(ext),
        "--project-location", str(projects), "--app-name", NAME,
        "--bundle-identifier", args.bundle_id, "--macos-only",
        "--copy-resources", "--no-open", "--no-prompt",
    ], check=True)
    project = projects / NAME / f"{NAME}.xcodeproj"
    if not project.is_dir():
        raise SystemExit(f"Project was not found at {project}. Check the converter output.")
    print(f"Project: {project}", flush=True)
    if args.build:
        subprocess.run([
            "xcodebuild", "-project", str(project), "-scheme", NAME,
            "-configuration", "Release", "-derivedDataPath", str(output / "build"),
            "CODE_SIGNING_ALLOWED=NO", "CODE_SIGNING_REQUIRED=NO",
            f"MARKETING_VERSION={version}", "build",
        ], check=True)


if __name__ == "__main__":
    main()
