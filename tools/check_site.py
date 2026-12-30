"""Static checks for the portfolio, run by CI on every push and pull request.

- The three language versions have the same sections (article ids).
- Every local link, image, script and stylesheet points to a file that exists.
- Each page declares its language.
- audio/scripts.json has the same entries in every language, each matching a section.
- Every file listed in audio/manifest.json exists (and warns when a script changed
  after its audio was generated).

Exit code 1 lists every problem found.
"""
import hashlib
import json
import pathlib
import sys
from html.parser import HTMLParser
from urllib.parse import unquote, urlparse

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODEL = "hexgrad/Kokoro-82M"  # must match tools/build_audio.py
PAGES = {"index.html": "en", "index-pt.html": "pt-BR", "index-es.html": "es"}


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.lang = None
        self.articles = []
        self.refs = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "html":
            self.lang = a.get("lang")
        if tag == "article" and a.get("id"):
            self.articles.append(a["id"])
        for key in ("href", "src"):
            if a.get(key):
                self.refs.append((tag, a[key]))
        onclick = a.get("onclick") or ""
        for fn in ("openLightbox('", "window.open('"):
            if fn in onclick:
                self.refs.append((tag, onclick.split(fn, 1)[1].split("'", 1)[0]))


def local_path(ref):
    u = urlparse(ref)
    if u.scheme or ref.startswith(("#", "//", "mailto:", "javascript:")):
        return None
    path = unquote(u.path)
    return path or None


def main():
    problems = []
    ids = {}
    for name, lang in PAGES.items():
        p = Page()
        p.feed((ROOT / name).read_text(encoding="utf-8"))
        ids[name] = p.articles
        if p.lang != lang:
            problems.append(f"{name}: <html lang> is {p.lang!r}, expected {lang!r}")
        if len(set(p.articles)) != len(p.articles):
            problems.append(f"{name}: duplicate article ids")
        for tag, ref in p.refs:
            path = local_path(ref)
            if path and not (ROOT / path).exists():
                problems.append(f"{name}: <{tag}> points to missing file {path}")

    base = set(ids["index.html"])
    for name, found in ids.items():
        if set(found) != base:
            problems.append(f"{name}: sections differ from index.html "
                            f"(missing {sorted(base - set(found))}, extra {sorted(set(found) - base)})")

    scripts = json.loads((ROOT / "audio/scripts.json").read_text(encoding="utf-8"))
    keys = set(scripts.get("en", {}))
    for lang, items in scripts.items():
        if lang not in PAGES.values():
            problems.append(f"audio/scripts.json: unknown language {lang!r}")
        if set(items) != keys:
            problems.append(f"audio/scripts.json: {lang} entries differ from en")
        for sid, text in items.items():
            if sid != "overview" and sid not in base:
                problems.append(f"audio/scripts.json: {lang}/{sid} has no matching section")
            if not text.strip():
                problems.append(f"audio/scripts.json: {lang}/{sid} is empty")
            if len(text) > 4000:
                problems.append(f"audio/scripts.json: {lang}/{sid} is over the 4000-character TTS limit")

    manifest = ROOT / "audio/manifest.json"
    stale = []
    if manifest.exists():
        for lang, items in json.loads(manifest.read_text(encoding="utf-8")).items():
            for sid, entry in items.items():
                if not (ROOT / entry["file"]).exists():
                    problems.append(f"audio/manifest.json: {lang}/{sid} file {entry['file']} is missing")
                text = scripts.get(lang, {}).get(sid)
                if text is not None and "voice" in entry:
                    h = hashlib.sha256(f"{MODEL}|{entry['voice']}|{entry.get('speed', 1.0)}|{text}"
                                       .encode("utf-8")).hexdigest()[:16]
                    if h != entry.get("hash"):
                        stale.append(f"{lang}/{sid}")
    # Audio is generated locally, so a script edited without regenerating is a warning, not a failure.
    for item in stale:
        print(f"::warning::audio for {item} is older than its script; run python tools/build_audio.py")

    if problems:
        print("Site check failed:")
        for p in problems:
            print(" -", p)
        sys.exit(1)
    print(f"Site check passed: {len(PAGES)} pages, {len(base)} sections each, "
          f"{sum(len(v) for v in scripts.values())} narration scripts.")


if __name__ == "__main__":
    main()
