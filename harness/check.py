#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Check a folder of Sara's art exports against the harness contract.

    python3 check.py <folder> [--manifest out.json]

Exit code 0 = everything matches the contract, 1 = something needs a redraw.
"""
import sys, os, json, re
from PIL import Image

W, H = 2100, 600
CELL_W, CELL_H, BASE, PLAYER_H = 240, 260, 220, 180
ROOM = {"far": "far", "bg": "far", "back": "far", "mid": "mid", "middle": "mid",
        "near": "near", "front": "near", "shadow": "shadow"}
ANIMS = ["idle", "walk", "sit", "eat", "run", "drink"]
UPRIGHT = ["idle", "walk", "run"]   # only these must be 180 tall; sit and eat are shorter on purpose


def classify(name):
    base = os.path.splitext(name)[0].lower().replace(" ", "_")
    parts = [p for p in re.split(r"[_\-.]+", base) if p]
    if not parts:
        return None
    last = parts[-1]
    if last in ROOM:
        return {"kind": "layer", "slot": ROOM[last], "prefix": "_".join(parts[:-1]) or "room"}
    if last in ANIMS:
        return {"kind": "anim", "anim": last, "prefix": "_".join(parts[:-1]) or "char"}
    return None


def boxes_of(im):
    """alpha bounding box of every 240-wide cell"""
    im = im.convert("RGBA")
    a = im.split()[-1]
    out = []
    n = max(1, round(im.width / CELL_W))
    for i in range(n):
        cell = a.crop((i * CELL_W, 0, min(im.width, (i + 1) * CELL_W), im.height))
        out.append(cell.getbbox())
    return out, n


def main():
    args = [a for a in sys.argv[1:]]
    man_path = None
    prefix = ""
    if "--prefix" in args:
        i = args.index("--prefix")
        prefix = args[i + 1].rstrip("/") + "/"
        del args[i:i + 2]
    if "--manifest" in args:
        i = args.index("--manifest")
        man_path = args[i + 1]
        del args[i:i + 2]
    if not args:
        print(__doc__)
        return 1
    folder = args[0]
    files = sorted(f for f in os.listdir(folder) if f.lower().endswith((".png", ".webp")))
    if not files:
        print("no png/webp files in", folder)
        return 1

    bad = 0
    man = {"format": "cbi-art/1", "room": None, "cell": {"w": CELL_W, "h": CELL_H, "baseline": BASE, "player_h": PLAYER_H},
           "canvas": {"w": W, "h": H, "floor": 470}, "layers": {}, "anims": {}}
    print(f"{'file':34} {'kind':10} {'size':12} verdict")
    print("-" * 92)
    for f in files:
        c = classify(f)
        path = os.path.join(folder, f)
        if not c:
            print(f"{f:34} {'?':10} {'':12} unknown name - will be ignored")
            bad += 1
            continue
        im = Image.open(path)
        w, h = im.size
        if c["kind"] == "layer":
            ok = (w == W and h == H)
            note = "ok" if ok else f"WRONG SIZE, must be {W}x{H} (off by {w-W:+d}x{h-H:+d})"
            if ok:
                man["layers"][c["slot"]] = {"file": prefix + f, "w": w, "h": h}
                if not man.get("room") and c["prefix"] not in ("room", ""):
                    man["room"] = c["prefix"]
            print(f"{f:34} {'layer.'+c['slot']:10} {w}x{h:<7} {note}")
            if not ok:
                bad += 1
        else:
            bb, n = boxes_of(im)
            hs = [b[3] - b[1] for b in bb if b]
            bots = [b[3] for b in bb if b]
            probs = []
            if h != CELL_H:
                probs.append(f"sheet height {h} != {CELL_H}")
            if w % CELL_W:
                probs.append(f"width {w} not a multiple of {CELL_W}")
            if not hs:
                probs.append("empty cells")
            else:
                if c["anim"] in UPRIGHT and (min(hs) < PLAYER_H - 15 or max(hs) > PLAYER_H + 15):
                    probs.append(f"character height {min(hs)}-{max(hs)}, must be ~{PLAYER_H}")
                if max(bots) - min(bots) > 8:
                    probs.append(f"baseline moves {max(bots)-min(bots)}px across frames")
                if len(hs) != len(bb):
                    probs.append("some cells empty")
            if not probs:
                man["anims"][c["anim"]] = {
                    "file": prefix + f,
                    "frames": [{"index": i, "x": i * CELL_W, "y": 0,
                                "w": CELL_W, "h": CELL_H,
                                "art_h": bb[i][3] - bb[i][1],
                                "art_bottom": bb[i][3]}
                               for i in range(n) if bb[i]]}
            print(f"{f:34} {'anim.'+c['anim']:10} {w}x{h:<7} {'ok - '+str(n)+' frames, h='+str(min(hs))+'..'+str(max(hs)) if not probs else '; '.join(probs)}")
            if probs:
                bad += 1
    print("-" * 92)
    have = [s for s in ["far", "mid", "near"] if s in man["layers"]]
    print("layers present:", ", ".join(have) if have else "none")
    print("anims present:", ", ".join(man["anims"]) if man["anims"] else "none")
    missing = [s for s in ("far", "mid") if s not in man["layers"]]
    if missing:
        print("MISSING: " + ", ".join(missing) + " (far and mid are required, near is optional)")
        bad += 1
    if man_path:
        with open(man_path, "w", encoding="utf-8") as fh:
            json.dump(man, fh, ensure_ascii=False, indent=2)
        print("manifest ->", man_path)
    print("RESULT:", "clean, can go in the game" if bad == 0 else f"{bad} problem(s) to fix")
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
