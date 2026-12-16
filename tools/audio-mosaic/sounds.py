"""Make sounds.json, the list of the game's sounds mosaic.py fits with, from the game's dependencies script.

Each sound's id is its index in the game's sound list (what a sound trigger's `Sound` is), with its display name, the
file it plays, and where that file is in the audio sprite ([start ms, length ms]). The script also names the audio
sprite's folder; with --download, the sprite is fetched from the game's site next to sounds.json.

    python3 sounds.py --fetch [--cache ~/.cache/audio-mosaic]
    python3 sounds.py dependencies.<hash>.js [--download]

--fetch gets the current dependencies script from the game's site (the page reads its name from
happy-wheels-js/version.json; it changes with game updates) and the audio sprite: three requests. Or give a copy of
the script, and --download for the sprite.
"""
import argparse
import json
import os
import re
import urllib.request

SITE = "https://totaljerkface.com/happy-wheels-js/"
# Python's default user agent is refused; this one says what is asking
AGENT = {"User-Agent": "LevelXMLUtils sounds.py (fetches the sound list for audio-mosaic)"}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=AGENT)).read()


def sprite_map(script):
    """The sprite map, JSON.parse('{"_":{"ArrowFire1":[0,293.4],...}}'). The outer key is minified ("_", later "p"),
    so take the largest object in a JSON.parse literal whose values are all [start ms, length ms]."""
    best = {}
    for text in re.findall(r"""JSON\.parse\('(\{[^']*)'\)""", script):
        try:
            outer = json.loads(text)
        except ValueError:
            continue
        for inner in outer.values() if isinstance(outer, dict) else ():
            if (isinstance(inner, dict) and len(inner) > len(best)
                    and all(isinstance(v, list) and len(v) == 2 for v in inner.values())):
                best = inner
    return best


def parse(script):
    # The names of the game's fields change with its minifier (_sfxDictionary became $$T, _sfxLookup $$aan), so each
    # piece is found by its shape and by what it points to, not by name.
    spans = sprite_map(script)
    if not spans:
        raise SystemExit("no audio sprite map in the script")
    # the dictionary: <map>.set("arrow fire 1","ArrowFire1"), a display name to a file in the sprite map
    names = {k: v for k, v in re.findall(r'\.set\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)', script) if v in spans}
    # the list, indexed by sound id: the longest flat array of names that are all in the dictionary (it is declared
    # empty first and filled in later; the category lists nest it in [[...],...] and start with a category name)
    lists = [re.findall(r'"([^"]+)"', body) for body in re.findall(r'=\s*\[("[^\[\]]*)\]', script)]
    lookup = max((l for l in lists if l and all(n in names for n in l)), key=len, default=[])
    if not names or not lookup:
        raise SystemExit("no sound list in the script")
    src = re.search(r'"(assets-[^"/]+/audiosprite\.small\.ogg)"', script)
    sounds = []
    for i, name in enumerate(lookup):
        file = names.get(name)
        if file is None or file not in spans:
            raise SystemExit(f"sound {i} ({name}) is not in the sprite map")
        sounds.append({"id": i, "name": name, "file": file, "span": spans[file]})
    return sounds, src.group(1) if src else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("script", nargs="?", help="the game's dependencies.<hash>.js (or --fetch)")
    ap.add_argument("--fetch", action="store_true", help="get the script and the audio sprite from the game's site")
    ap.add_argument("--cache", default=os.path.expanduser("~/.cache/audio-mosaic"))
    ap.add_argument("--download", action="store_true", help="also fetch the audio sprite from the game's site")
    args = ap.parse_args()
    if args.fetch:
        version = json.loads(get(SITE + "version.json"))
        script = get(f"{SITE}js/dependencies.{version['dependencies']}.js").decode("utf-8")
        args.download = True
    elif args.script:
        script = open(args.script, encoding="utf-8").read()
    else:
        ap.error("give the script or --fetch")
    sounds, sprite = parse(script)
    os.makedirs(args.cache, exist_ok=True)
    out = os.path.join(args.cache, "sounds.json")
    json.dump(sounds, open(out, "w"))
    print(f"{len(sounds)} sounds -> {out}")
    if sprite:
        print(f"audio sprite: {SITE}{sprite}")
    if args.download:
        if not sprite:
            raise SystemExit("the script doesn't name the audio sprite")
        path = os.path.join(args.cache, "audiosprite.small.ogg")
        with open(path, "wb") as f:
            f.write(get(SITE + sprite))
        # the mixes are rendered from a 48 kHz copy, made again from the new sprite
        stale = os.path.join(args.cache, "sprite48k.f32")
        if os.path.exists(stale):
            os.remove(stale)
        print(f"-> {path}")


if __name__ == "__main__":
    main()
