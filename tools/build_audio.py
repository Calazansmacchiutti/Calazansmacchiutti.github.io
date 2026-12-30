"""Generate the site narration (MP3) locally from audio/scripts.json with Kokoro-82M.

Kokoro (https://huggingface.co/hexgrad/Kokoro-82M, Apache 2.0) runs on CPU, needs no
API key, and has voices for American English, Brazilian Portuguese and Spanish.
The generated MP3 files are committed to the repo; CI only checks them.

Setup (once, in a virtual environment):
    pip install -r tools/requirements-audio.txt

Usage (from the repo root):
    python tools/build_audio.py                  # generate missing or changed files
    python tools/build_audio.py --force          # regenerate everything
    python tools/build_audio.py --only en/about  # one file
    python tools/build_audio.py --voice pt-BR=pf_dora --voice es=ef_dora

Output: audio/<lang>/<id>.mp3 and audio/manifest.json (file, duration, and a hash of
text + voice + speed, so editing one script regenerates only that file).
"""
import argparse
import hashlib
import json
import pathlib
import time
import warnings

ROOT = pathlib.Path(__file__).resolve().parent.parent
AUDIO = ROOT / "audio"
SCRIPTS = AUDIO / "scripts.json"
MANIFEST = AUDIO / "manifest.json"
MODEL = "hexgrad/Kokoro-82M"
RATE = 24000

# page language -> (folder, Kokoro lang code, default voice)
LANGS = {
    "en": ("en", "a", "am_michael"),
    "pt-BR": ("pt", "p", "pm_alex"),
    "es": ("es", "e", "em_alex"),
}


def text_hash(text, voice, speed):
    return hashlib.sha256(f"{MODEL}|{voice}|{speed}|{text}".encode("utf-8")).hexdigest()[:16]


def to_mp3(audio, path, bitrate=64):
    import lameenc
    import numpy as np
    pcm = (np.clip(audio, -1.0, 1.0) * 32767).astype(np.int16).tobytes()
    enc = lameenc.Encoder()
    enc.set_bit_rate(bitrate)
    enc.set_in_sample_rate(RATE)
    enc.set_channels(1)
    enc.set_quality(2)
    path.write_bytes(enc.encode(pcm) + enc.flush())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", action="append", default=[], help="lang=voice, e.g. en=af_heart")
    ap.add_argument("--speed", type=float, default=1.0)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", help="lang/id, e.g. en/about or pt-BR/overview")
    args = ap.parse_args()

    voices = {lang: v for lang, (_, _, v) in LANGS.items()}
    for item in args.voice:
        lang, v = item.split("=", 1)
        voices[lang] = v

    warnings.filterwarnings("ignore")
    import numpy as np
    from kokoro import KPipeline

    scripts = json.loads(SCRIPTS.read_text(encoding="utf-8"))
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {}

    made = skipped = 0
    for lang, items in scripts.items():
        folder_name, code, _ = LANGS[lang]
        folder = AUDIO / folder_name
        folder.mkdir(parents=True, exist_ok=True)
        entries = manifest.setdefault(lang, {})
        pipe = None
        for sid, text in items.items():
            if args.only and args.only != f"{lang}/{sid}":
                continue
            out = folder / f"{sid}.mp3"
            h = text_hash(text, voices[lang], args.speed)
            if not args.force and out.exists() and entries.get(sid, {}).get("hash") == h:
                skipped += 1
                continue
            if pipe is None:
                pipe = KPipeline(lang_code=code, repo_id=MODEL)
            t0 = time.time()
            chunks = [a.numpy() if hasattr(a, "numpy") else a
                      for _, _, a in pipe(text, voice=voices[lang], speed=args.speed)]
            audio = np.concatenate(chunks)
            to_mp3(audio, out)
            entries[sid] = {
                "file": f"audio/{folder_name}/{sid}.mp3",
                "hash": h,
                "voice": voices[lang],
                "speed": args.speed,
                "duration": round(len(audio) / RATE),
            }
            made += 1
            print(f"  {lang}/{sid}: {len(audio) / RATE:.0f}s in {time.time() - t0:.0f}s", flush=True)
            # save as we go, so an interrupted run keeps what it made
            MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        for sid in [k for k in entries if k not in items]:
            entries.pop(sid)

    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"done: {made} generated, {skipped} unchanged")


if __name__ == "__main__":
    main()
