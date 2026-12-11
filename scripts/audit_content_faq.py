#!/usr/bin/env python3
"""Audit visible FAQ parity and repeated copy across the 91 emirate service pages."""
from collections import defaultdict
from html.parser import HTMLParser
from html import unescape
from pathlib import Path
import json
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
ARABIC_EMIRATES = {
    "dubai": "دبي", "abu-dhabi": "أبوظبي", "sharjah": "الشارقة",
    "ajman": "عجمان", "ras-al-khaimah": "رأس الخيمة",
    "fujairah": "الفجيرة", "umm-al-quwain": "أم القيوين",
}

def clean(value):
    return re.sub(r"\s+", " ", unescape(value or "")).strip()

class AuditParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.faqs, self.paragraphs, self.h1 = [], [], []
        self.current = None
        self.in_summary = False
        self.in_h1 = False
        self.in_p = False
        self.in_article = False
        self.details_depth = 0
        self.in_script = False
        self.script_type = ""
        self.script_parts = []
        self.jsonld = []
        self.summary_parts = []
        self.answer_parts = []
        self.paragraph_parts = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "article":
            self.in_article = True
        elif tag == "details":
            self.details_depth += 1
            self.current = {"q": "", "a": ""}
            self.summary_parts, self.answer_parts = [], []
        elif tag == "summary" and self.current is not None:
            self.in_summary = True
        elif tag == "h1":
            self.in_h1 = True
            self.h1 = []
        elif tag == "p" and self.in_article and self.details_depth == 0:
            self.in_p = True
            self.paragraph_parts = []
        elif tag == "script" and (attrs.get("type") or "").lower() == "application/ld+json":
            self.in_script = True
            self.script_parts = []

    def handle_data(self, data):
        if self.current is not None:
            if self.in_summary:
                self.summary_parts.append(data)
            else:
                self.answer_parts.append(data)
        if self.in_h1:
            self.h1.append(data)
        if self.in_p:
            self.paragraph_parts.append(data)
        if self.in_script:
            self.script_parts.append(data)

    def handle_endtag(self, tag):
        if tag == "summary" and self.current is not None:
            self.in_summary = False
            self.current["q"] = clean(" ".join(self.summary_parts))
        elif tag == "details":
            if self.current is not None:
                self.current["a"] = clean(" ".join(self.answer_parts))
                if self.current["q"] or self.current["a"]:
                    self.faqs.append(self.current)
                self.current = None
            self.details_depth = max(0, self.details_depth - 1)
        elif tag == "article":
            self.in_article = False
        elif tag == "h1" and self.in_h1:
            self.in_h1 = False
            self.h1 = [clean(" ".join(self.h1))]
        elif tag == "p" and self.in_p:
            self.in_p = False
            paragraph = clean(" ".join(self.paragraph_parts))
            if paragraph:
                self.paragraphs.append(paragraph)
        elif tag == "script" and self.in_script:
            self.in_script = False
            self.jsonld.append("".join(self.script_parts))

def get_faq_schema(blocks):
    faqs = []
    for raw in blocks:
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            continue
        graph = data.get("@graph", []) if isinstance(data, dict) else []
        if not graph and isinstance(data, dict):
            graph = [data]
        for entity in graph:
            if isinstance(entity, dict) and entity.get("@type") == "FAQPage":
                for item in entity.get("mainEntity", []):
                    if not isinstance(item, dict):
                        continue
                    answer = item.get("acceptedAnswer", {})
                    faqs.append({"q": clean(item.get("name")), "a": clean(answer.get("text") if isinstance(answer, dict) else "")})
    return faqs

service_pages = sorted(p for p in (ROOT / "cities").glob("*/*.html") if p.name != "index.html")
errors, mismatches = [], []
duplicate_answers, duplicate_paragraphs = defaultdict(list), defaultdict(list)
emirate_gaps = []
for path in service_pages:
    rel = path.relative_to(ROOT).as_posix()
    slug = path.parent.name
    parser = AuditParser()
    parser.feed(path.read_text(encoding="utf-8"))
    schema_faq = get_faq_schema(parser.jsonld)
    if parser.faqs != schema_faq:
        mismatches.append(rel)
    emirate = ARABIC_EMIRATES.get(slug)
    page_title = re.search(r"<title[^>]*>(.*?)</title>", path.read_text(encoding="utf-8"), re.I | re.S)
    title = clean(page_title.group(1)) if page_title else ""
    h1 = parser.h1[0] if parser.h1 else ""
    if emirate and emirate not in title and emirate not in h1:
        emirate_gaps.append(rel)
    for faq in parser.faqs:
        if faq["a"]:
            duplicate_answers[faq["a"]].append(rel + " :: " + faq["q"])
    for paragraph in set(parser.paragraphs):
        if len(paragraph) >= 90:
            duplicate_paragraphs[paragraph].append(rel)

print(f"Service pages inspected: {len(service_pages)}")
print(f"FAQ parity: {len(service_pages) - len(mismatches)}/{len(service_pages)} pages exact match")
print(f"Pages with FAQ/schema mismatch: {len(mismatches)}")
for rel in mismatches:
    print("FAQ_MISMATCH " + rel)
print(f"Pages missing emirate name in title and H1: {len(emirate_gaps)}")
for rel in emirate_gaps:
    print("LOCAL_RELEVANCE_REVIEW " + rel)
answer_groups = [(text, refs) for text, refs in duplicate_answers.items() if len(refs) > 1]
paragraph_groups = [(text, refs) for text, refs in duplicate_paragraphs.items() if len(refs) > 1]
print(f"Repeated FAQ answer groups: {len(answer_groups)}")
for text, refs in sorted(answer_groups, key=lambda item: len(item[1]), reverse=True)[:12]:
    print(f"REPEATED_FAQ_ANSWER ({len(refs)} pages): " + " | ".join(refs[:8]))
print(f"Repeated long paragraph groups: {len(paragraph_groups)}")
for text, refs in sorted(paragraph_groups, key=lambda item: len(item[1]), reverse=True)[:12]:
    print(f"REPEATED_PARAGRAPH ({len(refs)} pages): " + " | ".join(refs[:8]))
if mismatches:
    print("CONTENT_FAQ_AUDIT FAIL")
    sys.exit(1)
print("CONTENT_FAQ_AUDIT PASS")
