"""Generate the site narration (MP3) from audio/scripts.json with OpenAI text-to-speech.

Usage (from the repo root):
    python tools/build_audio.py                  # generate missing or changed files
    python tools/build_audio.py --force          # regenerate everything
    python tools/build_audio.py --only en/about  # one file
    python tools/build_audio.py --voice coral    # try another voice

The API key is read from the OPENAI_API_KEY environment variable, or from the
file given with --key-file. The key is never written to the repo.

Output: audio/<lang>/<id>.mp3 and audio/manifest.json, which the page reads to
decide which "Listen" buttons to show. A file is only regenerated when its text,
voice or model changes, so editing one paragraph costs one request.
"""
import argparse
import hashlib
import json
import os
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
AUDIO = ROOT / "audio"
SCRIPTS = AUDIO / "scripts.json"
MANIFEST = AUDIO / "manifest.json"

# Folder per page language (matches <html lang> on each page).
FOLDERS = {"en": "en", "pt-BR": "pt", "es": "es"}

STYLE = {
    "en": "Speak in clear, neutral English at a calm, steady pace, like a professional narrator reading a portfolio. No dramatic emphasis.",
    "pt-BR": "Fale em português do Brasil, com sotaque neutro, ritmo calmo e constante, como um narrador profissional lendo um portfólio. Sem ênfase dramática.",
    "es": "Habla en español latinoamericano neutro, con ritmo calmado y constante, como un narrador profesional leyendo un portafolio. Sin énfasis dramático.",
}


def digest(text, voice, model):
    return hashlib.sha256(f"{model}|{voice}|{text}".encode("utf-8")).hexdigest()[:16]


def duration_seconds(path):
    try:
        from mutagen.mp3 import MP3
        return round(MP3(path).info.length)
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", default="ash")
    ap.add_argument("--model", default="gpt-4o-mini-tts")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", help="lang/id, e.g. en/about or pt-BR/overview")
    ap.add_argument("--key-file", help="text file containing only the API key")
    args = ap.parse_args()

    key = os.environ.get("OPENAI_API_KEY")
    if args.key_file:
        key = pathlib.Path(args.key_file).read_text(encoding="utf-8").strip()
    if not key:
        sys.exit("Set OPENAI_API_KEY or pass --key-file.")

    from openai import OpenAI
    client = OpenAI(api_key=key)

    scripts = json.loads(SCRIPTS.read_text(encoding="utf-8"))
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {}

    made = skipped = 0
    for lang, items in scripts.items():
        folder = AUDIO / FOLDERS[lang]
        folder.mkdir(parents=True, exist_ok=True)
        entries = manifest.setdefault(lang, {})
        for sid, text in items.items():
            if args.only and args.only != f"{lang}/{sid}":
                continue
            out = folder / f"{sid}.mp3"
            h = digest(text, args.voice, args.model)
            if not args.force and out.exists() and entries.get(sid, {}).get("hash") == h:
                skipped += 1
                continue
            print(f"  {lang}/{sid} ...", flush=True)
            with client.audio.speech.with_streaming_response.create(
                model=args.model,
                voice=args.voice,
                input=text,
                instructions=STYLE[lang],
                response_format="mp3",
            ) as resp:
                resp.stream_to_file(out)
            entries[sid] = {
                "file": f"audio/{FOLDERS[lang]}/{sid}.mp3",
                "hash": h,
                "duration": duration_seconds(out),
            }
            made += 1
        # drop entries whose script was removed
        for sid in [k for k in entries if k not in items]:
            entries.pop(sid)

    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"done: {made} generated, {skipped} unchanged")


if __name__ == "__main__":
    main()
