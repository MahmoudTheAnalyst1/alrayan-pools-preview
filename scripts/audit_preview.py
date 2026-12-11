#!/usr/bin/env python3
"""Static checks for the non-indexable Al Rayan preview build."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
import json
import re
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
PREVIEW_HOST = "mahmoudtheanalyst1.github.io"
PREVIEW_PREFIX = "/alrayan-pools-preview/"

class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.robots = []
        self.bases = []
        self.titles = []
        self.h1 = 0
        self.canonicals = []
        self.descriptions = []
        self.jsonld = []
        self._title = False
        self._script = False
        self._script_type = ""
        self._script_text = []
        self._title_text = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "base":
            self.bases.append(a.get("href") or "")
        if tag == "meta" and (a.get("name") or "").lower() == "robots":
            self.robots.append((a.get("content") or "").lower().replace(" ", ""))
        if tag == "meta" and (a.get("name") or "").lower() == "description":
            self.descriptions.append(a.get("content") or "")
        if tag == "link" and "canonical" in (a.get("rel") or "").lower().split():
            self.canonicals.append(a.get("href") or "")
        if tag == "h1":
            self.h1 += 1
        if tag == "title":
            self._title = True
            self._title_text = []
        if tag == "script" and (a.get("type") or "").lower() == "application/ld+json":
            self._script = True
            self._script_text = []
    def handle_data(self, data):
        if self._title:
            self._title_text.append(data)
        if self._script:
            self._script_text.append(data)
    def handle_endtag(self, tag):
        if tag == "title" and self._title:
            self.titles.append("".join(self._title_text).strip())
            self._title = False
        if tag == "script" and self._script:
            self.jsonld.append("".join(self._script_text))
            self._script = False

def fail(message):
    errors.append(message)

errors = []
pages = sorted(p for p in ROOT.rglob("*.html") if "templates" not in p.parts and ".git" not in p.parts)
titles = {}
canonical_count = 0
jsonld_count = 0
for path in pages:
    rel = path.relative_to(ROOT).as_posix()
    parser = Page()
    source = path.read_text(encoding="utf-8")
    try:
        parser.feed(source)
    except Exception as exc:
        fail(f"{rel}: HTML parse error: {exc}")
        continue

    if parser.robots != ["noindex,follow"]:
        fail(f"{rel}: expected exactly one robots noindex,follow meta; found {parser.robots!r}")
    if not is_redirect_stub and parser.bases != ["/alrayan-pools-preview/"]:
        fail(f"{rel}: expected one static preview base URL; found {parser.bases!r}")
    if is_redirect_stub and parser.bases:
        fail(f"{rel}: redirect stub must keep relative target resolution; found base {parser.bases!r}")

    is_redirect_stub = re.fullmatch(r"(abu-dhabi|ajman|dubai|fujairah|ras-al-khaimah|sharjah|umm-al-quwain)/index\.html", rel)
    if rel != "404.html" and not is_redirect_stub:
        if len(parser.titles) != 1 or not parser.titles[0]:
            fail(f"{rel}: expected exactly one non-empty title")
        elif parser.titles[0] in titles:
            fail(f"{rel}: duplicate title also used by {titles[parser.titles[0]]}")
        else:
            titles[parser.titles[0]] = rel
        if parser.h1 != 1:
            fail(f"{rel}: expected one H1, found {parser.h1}")
        if not parser.descriptions or not parser.descriptions[0].strip():
            fail(f"{rel}: missing meta description")

    for canonical in parser.canonicals:
        canonical_count += 1
        parsed = urlsplit(canonical)
        if parsed.scheme != "https" or parsed.netloc != PREVIEW_HOST or not parsed.path.startswith(PREVIEW_PREFIX):
            fail(f"{rel}: canonical is not scoped to preview host/path: {canonical}")

    for raw in parser.jsonld:
        jsonld_count += 1
        try:
            json.loads(raw)
        except json.JSONDecodeError as exc:
            fail(f"{rel}: invalid JSON-LD: {exc}")

robots = (ROOT / "robots.txt").read_text(encoding="utf-8")
if re.search(r"^\s*Sitemap\s*:", robots, re.I | re.M):
    fail("robots.txt must not advertise a preview sitemap")
sitemap_root = ET.parse(ROOT / "sitemap.xml").getroot()
if sitemap_root.findall("{http://www.sitemaps.org/schemas/sitemap/0.9}url"):
    fail("Preview sitemap must not list URLs while the preview is noindex")

print(f"HTML pages inspected: {len(pages)}")
print(f"Unique page titles: {len(titles)}")
print(f"Canonical URLs inspected: {canonical_count}")
print(f"JSON-LD blocks parsed: {jsonld_count}")
print(f"Robots noindex coverage: {len(pages) - sum('expected exactly one robots' in e for e in errors)}/{len(pages)}")
if errors:
    print("PREVIEW AUDIT FAIL")
    for error in errors:
        print(" - " + error)
    sys.exit(1)
print("PREVIEW AUDIT PASS")
