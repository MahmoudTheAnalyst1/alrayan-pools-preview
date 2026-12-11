from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
import re
import sys

ROOT = Path(".").resolve()
PROJECT_PREFIX = "/alrayan-pools-preview/"
EXPECTED_ALT = {
    "images/client-library/hero/luxury-villa-pool.webp": "مسبح فيلا فاخر عند الغروب تحيط به أشجار النخيل",
    "images/client-library/hero/night-pool.webp": "مسبح مضاء ليلاً أمام فيلا فاخرة",
    "images/client-library/services/pool_construction.webp": "فريق عمل في موقع إنشاء حوض سباحة خرساني",
    "images/client-library/services/filtration_equipment.webp": "نظام ترشيح ومضخات وصمامات لتدوير مياه المسبح",
    "images/client-library/maintenance/pool_cleaning.webp": "فني ينظف سطح المسبح بشبكة التنظيف",
    "images/client-library/maintenance/pool_tile_repair.webp": "فني يعالج بلاط وتشطيب حافة المسبح",
    "images/client-library/maintenance/water_quality_testing.webp": "فني يفحص جودة مياه المسبح بأدوات القياس",
    "images/client-library/projects/pool-renovation-before-after.webp": "مقارنة قبل وبعد لتجديد مسبح: مياه خضراء ثم مياه زرقاء صافية",
    "images/client-library/projects/resort-pool.webp": "مسبح منتجع تحيط به أشجار النخيل ومقاعد الاسترخاء",
    "images/client-library/gallery/waterfall-pool.webp": "شلال صخري ينساب إلى مسبح محاط بالنخيل",
    "images/client-library/gallery/waterfall-detail.webp": "شلالات حجرية بإضاءة دافئة على حافة المسبح",
    "images/client-library/gallery/underwater-lighting.webp": "إنارة تحت الماء على جدار مسبح مكسو بالفسيفساء الزرقاء",
}

class Collector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs = []
        self.imgs = []
        self.has_project_base = False
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "base" and a.get("href"):
            self.has_project_base = True
        if tag == "script" and a.get("src"):
            self.refs.append(("script", a["src"]))
        if tag == "link" and a.get("href"):
            self.refs.append(("link", a["href"]))
        if tag in ("img", "source") and a.get("src"):
            self.refs.append(("image", a["src"]))
        if tag == "img":
            self.imgs.append(a)
            for candidate in a.get("srcset", "").split(","):
                candidate = candidate.strip().split()
                if candidate:
                    self.refs.append(("image", candidate[0]))
        if tag == "a" and a.get("href"):
            self.refs.append(("anchor", a["href"]))

def local_target(ref, html_path, base_at_root):
    u = urlsplit(ref)
    if u.scheme or u.netloc or not u.path:
        return None
    path = u.path
    if path.startswith(PROJECT_PREFIX):
        path = path[len(PROJECT_PREFIX):]
        target = ROOT / path
    elif path.startswith("/"):
        target = ROOT / path.lstrip("/")
    elif base_at_root:
        target = ROOT / path
    else:
        target = html_path.parent / path
    if ref.endswith("/") or target.is_dir():
        target = target / "index.html"
    return target.resolve()

errors = []
html_files = sorted(p for p in ROOT.rglob("*.html") if ".git" not in p.parts and "templates" not in p.parts)
image_refs = set()
image_usage = {}
checked = 0
rtl_pages = 0
for page in html_files:
    parser = Collector()
    try:
        parser.feed(page.read_text(encoding="utf-8"))
    except Exception as exc:
        errors.append(f"HTML parse: {page.relative_to(ROOT)}: {exc}")
        continue
    text = page.read_text(encoding="utf-8")
    rel_page = page.relative_to(ROOT).as_posix()
    if re.search(r"images/(?:hero|services|gallery|projects|maintenance)/", text, re.I):
        errors.append(f"Legacy image path outside client-library: {rel_page}")
    if "pool-renovation-before-after" in text:
        if rel_page != "index.html":
            errors.append(f"Before/after image referenced outside projects page: {rel_page}")
        else:
            occurrence = text.find("pool-renovation-before-after")
            section_start = text.rfind("<section", 0, occurrence)
            section_tag = text[section_start:text.find(">", section_start) + 1] if section_start >= 0 else ""
            if 'id="projects"' not in section_tag and "id='projects'" not in section_tag:
                errors.append("Before/after image is not inside the homepage projects section")
    if 'dir="rtl"' in text or "dir='rtl'" in text:
        rtl_pages += 1
    base_at_root = parser.has_project_base or "projectBase" in text or "cities" in page.parts
    for image in parser.imgs:
        src, alt = image.get("src", ""), image.get("alt", "")
        if not alt.strip():
            errors.append(f"Missing/empty image alt: {page.relative_to(ROOT)} -> {src or '(missing src)'}")
        if src in EXPECTED_ALT and alt != EXPECTED_ALT[src]:
            errors.append(f"Alt does not match manifest: {page.relative_to(ROOT)} -> {src}")
        if image.get("width") != "551" or image.get("height") != "230":
            errors.append(f"Image dimensions must be 551x230: {page.relative_to(ROOT)} -> {src}")
        style = image.get("style", "").lower().replace(" ", "")
        if "aspect-ratio:551/230" not in style or "object-fit:cover" not in style:
            errors.append(f"Missing aspect-ratio/object-fit: {page.relative_to(ROOT)} -> {src}")
        if not image.get("srcset", "").endswith("@2x.webp 2x"):
            errors.append(f"Missing @2x srcset: {page.relative_to(ROOT)} -> {src}")
        is_cover = page.relative_to(ROOT).as_posix() == "index.html" and "lux-hero-image" in image.get("class", "")
        expected_loading = "eager" if is_cover else "lazy"
        if image.get("loading") != expected_loading:
            errors.append(f"Incorrect loading mode (expected {expected_loading}): {page.relative_to(ROOT)} -> {src}")
        if "pool-renovation-before-after.webp" in src and page.relative_to(ROOT).as_posix() != "index.html":
            errors.append(f"Before/after image outside projects page: {page.relative_to(ROOT)} -> {src}")
    for kind, ref in parser.refs:
        target = local_target(ref, page, base_at_root)
        if target is None:
            continue
        checked += 1
        if kind == "image":
            image_refs.add(ref)
            image_usage.setdefault(ref, set()).add(str(page.relative_to(ROOT)))
        if not target.exists():
            errors.append(f"Broken {kind}: {page.relative_to(ROOT)} -> {ref}")

# Check image paths selected dynamically by script.js and CSS url() references.
for source in [ROOT / "script.js", ROOT / "style.css"]:
    if not source.exists():
        continue
    content = source.read_text(encoding="utf-8")
    for ref in re.findall(r'images/[A-Za-z0-9_./-]+[.](?:webp|png|avif|jpe?g|svg)', content, re.I):
        image_refs.add(ref)
        if not (ROOT / ref).exists():
            errors.append(f"Missing dynamic image: {source.name} -> {ref}")

print(f"HTML pages checked: {len(html_files)}")
print(f"RTL pages: {rtl_pages}")
print(f"Local links/assets checked: {checked}")
print(f"Unique image references: {len(image_refs)}")
print("Image references and page counts:")
for ref in sorted(image_refs):
    target = ROOT / ref
    status = "OPEN" if target.is_file() else "MISSING"
    pages = len(image_usage.get(ref, set()))
    print(f" - {ref} [{status}; {pages} HTML pages]")
if errors:
    print("VALIDATION ERRORS:")
    for error in errors:
        print(" - " + error)
    sys.exit(1)
print("Site link and image reference validation: PASS")
